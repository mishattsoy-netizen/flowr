import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { jobLogAbsPath, listJobs, type JobRecord } from '@/lib/agent/jobs'

/**
 * Local dev-server status + control helpers (browser-tab status dot, 2026-12-25).
 *  - parseLocalUrl: is this URL a local / LAN server?
 *  - probeUrl: server-side HTTP probe (real status code + latency, no CORS)
 *  - jobsForPort / remembered commands: map a port to the agent's background job
 *  - findListeningPid: OS fallback (netstat / lsof / ss) for servers started outside Flowr
 */

export interface LocalServerTarget {
  host: string
  port: number
  origin: string
}

function isLocalHost(host: string): boolean {
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1' || host === '[::1]') return true
  if (host.endsWith('.local') || host === 'localhost.localdomain') return true
  if (/^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true
  return false
}

/** Local / LAN http(s) URL → { host, port, origin }; null for anything else. */
export function parseLocalUrl(raw: string): LocalServerTarget | null {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    const host = u.hostname.toLowerCase()
    if (!isLocalHost(host)) return null
    const port = u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80
    if (!Number.isFinite(port) || port <= 0) return null
    return { host: u.hostname, port, origin: u.origin }
  } catch {
    return null
  }
}

export interface ProbeResult {
  reachable: boolean
  httpStatus?: number
  latencyMs: number
  error?: string
}

/** Server-side probe: any HTTP response means the server is reachable (real status code + latency). */
export async function probeUrl(url: string, timeoutMs = 2500): Promise<ProbeResult> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  const started = Date.now()
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      signal: ctrl.signal,
      cache: 'no-store',
      headers: { accept: 'text/html,application/json,*/*' },
    })
    try {
      await res.body?.cancel()
    } catch {
      /* body already drained */
    }
    return { reachable: true, httpStatus: res.status, latencyMs: Date.now() - started }
  } catch (err) {
    const e = err as { cause?: { code?: string }; code?: string; message?: string }
    const code = e?.cause?.code || e?.code || ''
    const message = ctrl.signal.aborted
      ? 'timeout'
      : code === 'ECONNREFUSED'
        ? 'connection refused'
        : code === 'ECONNRESET'
          ? 'connection reset'
          : code === 'ENOTFOUND'
            ? 'host not found'
            : e?.message || 'unreachable'
    return { reachable: false, latencyMs: Date.now() - started, error: message }
  } finally {
    clearTimeout(timer)
  }
}

/** True when a background-job command looks like it serves `port` (vite :5173, next dev -p 3000, --port=…). */
export function commandServesPort(command: string, port: number): boolean {
  const p = String(port)
  const re = new RegExp(
    `(?:[:=]\\s*${p}(?!\\d))|(?:--port[=\\s]+${p}(?!\\d))|(?:\\bport[=\\s]+${p}(?!\\d))|(?:-p\\s*${p}(?!\\d))|(?:(?:localhost|127\\.0\\.0\\.1):${p}(?!\\d))`,
    'i',
  )
  if (re.test(command)) return true
  // Bare port argument after a server-ish command: `python -m http.server 8000`, `serve build 4321`.
  if (/(?:http\.server|\bserve\b|dev|preview)/i.test(command) && new RegExp(`(?:^|\\s)${p}(?=\\s|$)`).test(command)) return true
  // `vite` / `vite --host` without an explicit port serves :5173; `next dev` serves :3000 unless -p is given.
  if (port === 5173 && /\bvite\b/i.test(command) && !/--port\b/.test(command) && !/\s-p\s/.test(command)) return true
  if (port === 3000 && /\bnext\s+dev\b/i.test(command) && !/--port\b/.test(command) && !/\s-p\s/.test(command)) return true
  return false
}

export function jobsForPort(jobs: JobRecord[], port: number): JobRecord[] {
  return jobs.filter((j) => commandServesPort(j.command, port))
}

// ---------------------------------------------------------------------------
// remembered "last command per port" (lets the popup start a stopped server again)
// ---------------------------------------------------------------------------

export interface RememberedServer {
  command: string
  workdir: string
  updatedAt: number
}

function serversStatePath(vaultDir: string): string {
  return path.join(vaultDir, '.flowr', 'state', 'servers.json')
}

export function readRememberedServers(vaultDir: string): Record<string, RememberedServer> {
  try {
    const parsed = JSON.parse(fs.readFileSync(serversStatePath(vaultDir), 'utf8')) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    const out: Record<string, RememberedServer> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const rec = v as Partial<RememberedServer>
      if (typeof rec.command === 'string' && rec.command.trim()) {
        out[k] = { command: rec.command, workdir: typeof rec.workdir === 'string' ? rec.workdir : vaultDir, updatedAt: Number(rec.updatedAt) || 0 }
      }
    }
    return out
  } catch {
    return {}
  }
}

export function rememberServer(vaultDir: string, port: number, rec: { command: string; workdir: string }): void {
  try {
    const all = readRememberedServers(vaultDir)
    all[String(port)] = { command: rec.command, workdir: rec.workdir, updatedAt: Date.now() }
    fs.mkdirSync(path.dirname(serversStatePath(vaultDir)), { recursive: true })
    fs.writeFileSync(serversStatePath(vaultDir), JSON.stringify(all, null, 2), 'utf8')
  } catch {
    /* best effort */
  }
}

// ---------------------------------------------------------------------------
// OS fallback: who is listening on a port?
// ---------------------------------------------------------------------------

export interface ListeningProcess {
  pid: number
  name?: string
}

function runCapture(command: string, args: string[], timeoutMs = 2000): Promise<string> {
  return new Promise((resolve) => {
    try {
      execFile(command, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout) => {
        resolve(err ? String(stdout || '') : String(stdout || ''))
      })
    } catch {
      resolve('')
    }
  })
}

/** PID of the process listening on a local port, or null. Best effort across Windows / macOS / Linux. */
export async function findListeningPid(port: number): Promise<ListeningProcess | null> {
  const platform = process.platform
  if (platform === 'win32') {
    const out = await runCapture('netstat', ['-ano', '-p', 'TCP'])
    const re = new RegExp(`^\\s*TCP\\s+\\S+:${port}\\s+\\S+\\s+LISTENING\\s+(\\d+)\\s*$`, 'm')
    const m = re.exec(out)
    if (!m) return null
    const pid = Number(m[1])
    if (!Number.isFinite(pid) || pid <= 0) return null
    const list = await runCapture('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'])
    const nm = /^"([^"]+)"/.exec(list.trim())
    return { pid, ...(nm ? { name: nm[1] } : {}) }
  }
  const lsof = await runCapture('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'])
  const lsofPid = lsof.split(/\s+/).map((s) => Number(s)).find((n) => Number.isFinite(n) && n > 0)
  if (lsofPid) return { pid: lsofPid }
  const ss = await runCapture('ss', ['-ltnp'])
  const m = new RegExp(`:${port}\\b[^\\n]*pid=(\\d+)`).exec(ss)
  if (m) return { pid: Number(m[1]) }
  return null
}

/** Last `lines` lines of a job's log (bounded). */
export function jobLogTail(vaultDir: string, job: JobRecord, lines = 40): string {
  try {
    const text = fs.readFileSync(jobLogAbsPath(vaultDir, job), 'utf8')
    const all = text.replace(/\r\n/g, '\n').split('\n')
    return all.slice(-lines).join('\n').trim()
  } catch {
    return ''
  }
}

/** Latest job for a port: a running one if any, else the most recently started match. */
export function pickJobForPort(vaultDir: string, port: number): { running: JobRecord | null; last: JobRecord | null } {
  const jobs = jobsForPort(listJobs(vaultDir), port)
  const running = jobs.find((j) => j.status === 'running') ?? null
  const last =
    running ??
    [...jobs].sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''))[0] ??
    null
  return { running, last }
}
