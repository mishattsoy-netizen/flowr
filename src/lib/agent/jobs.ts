import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { isProcessAlive, killProcessTree, trackProcess, untrackProcess } from './processRegistry'

/**
 * Background shell jobs (Slice 5m.7c).
 *
 * A background job is a detached shell child started by `run_command { background: true }`:
 * its output is appended to `<vault>/.flowr/logs/jobs/<id>.log`, its pid is tracked in the
 * process registry (so quit/cleanup can kill it) and its record lives in
 * `<vault>/.flowr/state/jobs.json`. Live child handles are kept on `globalThis` so exit
 * handlers and `stop_process` still see a running job across Next.js dev HMR / route bundles.
 */

export type JobStatus = 'running' | 'exited' | 'stopped' | 'killed'

export interface JobRecord {
  id: string
  pid: number
  command: string
  workdir: string
  chatId?: string
  startedAt: string
  endedAt?: string
  exitCode: number | null
  status: JobStatus
  /** Vault-relative (forward slashes) log file, e.g. `.flowr/logs/jobs/<id>.log`. */
  logPath: string
}

/** Finished job records kept in jobs.json (oldest finished jobs are pruned). Running jobs are never pruned. */
export const MAX_FINISHED_JOBS = 20

const STATE_REL = path.join('.flowr', 'state', 'jobs.json')
const LOG_DIR_REL = '.flowr/logs/jobs'

export function jobsStatePath(vaultDir: string): string {
  return path.join(vaultDir, STATE_REL)
}

/** Vault-relative log path (POSIX separators) for a job id. */
export function jobLogRelPath(id: string): string {
  return `${LOG_DIR_REL}/${id}.log`
}

/** Absolute log path for a job record. */
export function jobLogAbsPath(vaultDir: string, job: Pick<JobRecord, 'logPath'>): string {
  return path.isAbsolute(job.logPath) ? job.logPath : path.join(vaultDir, ...job.logPath.split('/'))
}

// ---------------------------------------------------------------------------
// live registry (globalThis so dev HMR / separate route bundles share it)
// ---------------------------------------------------------------------------

interface LiveJob {
  vaultDir: string
  child?: ChildProcess
  stopRequested: boolean
}

const GLOBAL_KEY = '__flowrJobRegistry__'
type GlobalWithJobs = typeof globalThis & { [GLOBAL_KEY]?: Map<string, LiveJob> }

function liveJobs(): Map<string, LiveJob> {
  const g = globalThis as GlobalWithJobs
  if (!g[GLOBAL_KEY]) g[GLOBAL_KEY] = new Map<string, LiveJob>()
  return g[GLOBAL_KEY]
}

// ---------------------------------------------------------------------------
// persisted state
// ---------------------------------------------------------------------------

const STATUSES: readonly JobStatus[] = ['running', 'exited', 'stopped', 'killed']

function sanitize(raw: unknown): JobRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || !r.id) return null
  if (typeof r.pid !== 'number' || !Number.isFinite(r.pid)) return null
  const status = typeof r.status === 'string' && (STATUSES as readonly string[]).includes(r.status) ? (r.status as JobStatus) : 'exited'
  return {
    id: r.id,
    pid: Math.trunc(r.pid),
    command: typeof r.command === 'string' ? r.command : '',
    workdir: typeof r.workdir === 'string' ? r.workdir : '',
    ...(typeof r.chatId === 'string' ? { chatId: r.chatId } : {}),
    startedAt: typeof r.startedAt === 'string' ? r.startedAt : '',
    ...(typeof r.endedAt === 'string' ? { endedAt: r.endedAt } : {}),
    exitCode: typeof r.exitCode === 'number' && Number.isFinite(r.exitCode) ? Math.trunc(r.exitCode) : null,
    status,
    logPath: typeof r.logPath === 'string' && r.logPath ? r.logPath : jobLogRelPath(r.id),
  }
}

/** Raw stored job list (no reconciliation, no sorting). */
export function readJobs(vaultDir: string): JobRecord[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(jobsStatePath(vaultDir), 'utf8')) as unknown
    if (!Array.isArray(parsed)) return []
    const out: JobRecord[] = []
    for (const item of parsed) {
      const job = sanitize(item)
      if (job && !out.some((j) => j.id === job.id)) out.push(job)
    }
    return out
  } catch {
    return []
  }
}

function pruneJobs(list: JobRecord[]): JobRecord[] {
  const running = list.filter((j) => j.status === 'running')
  const finished = list.filter((j) => j.status !== 'running')
  const kept = finished.length > MAX_FINISHED_JOBS ? finished.slice(finished.length - MAX_FINISHED_JOBS) : finished
  return [...running, ...kept]
}

function writeJobs(vaultDir: string, list: JobRecord[]): void {
  try {
    const file = jobsStatePath(vaultDir)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8')
    fs.renameSync(tmp, file)
  } catch {
    /* best effort — a failed state write must never break the tool */
  }
}

function sortJobs(list: JobRecord[]): JobRecord[] {
  const startedMs = (j: JobRecord) => {
    const t = Date.parse(j.startedAt)
    return Number.isFinite(t) ? t : 0
  }
  const running = list.filter((j) => j.status === 'running').sort((a, b) => startedMs(b) - startedMs(a))
  const finished = list.filter((j) => j.status !== 'running').sort((a, b) => startedMs(b) - startedMs(a))
  return [...running, ...finished]
}

/** Insert (or replace) a job record and persist it. */
export function registerJob(vaultDir: string, job: JobRecord): void {
  const list = readJobs(vaultDir).filter((j) => j.id !== job.id)
  list.push(job)
  writeJobs(vaultDir, pruneJobs(list))
}

export interface JobReconcileOptions {
  /** Injectable liveness probe (tests). Default: processRegistry.isProcessAlive. */
  alive?: (pid: number) => boolean
  /** Injectable clock (tests). */
  now?: () => number
}

/**
 * All jobs for the vault, running first (newest first within each group).
 * Reconciles stale `running` records: a pid that is no longer alive becomes `exited`
 * with exitCode null and endedAt = now (e.g. the app was restarted while the job ran).
 */
export function listJobs(vaultDir: string, opts: JobReconcileOptions = {}): JobRecord[] {
  const aliveFn = opts.alive ?? isProcessAlive
  const nowMs = (opts.now ?? Date.now)()
  const list = readJobs(vaultDir)
  let changed = false
  for (const job of list) {
    if (job.status !== 'running') continue
    if (aliveFn(job.pid)) continue
    job.status = 'exited'
    job.exitCode = null
    job.endedAt = new Date(nowMs).toISOString()
    untrackProcess(vaultDir, job.pid)
    const live = liveJobs().get(job.id)
    if (live && !live.child) liveJobs().delete(job.id)
    changed = true
  }
  if (changed) writeJobs(vaultDir, pruneJobs(list))
  return sortJobs(list)
}

export function getJob(vaultDir: string, id: string, opts: JobReconcileOptions = {}): JobRecord | undefined {
  return listJobs(vaultDir, opts).find((j) => j.id === id)
}

/**
 * Record that a job's child has ended. A job still marked `running` becomes `exited`;
 * `stopped`/`killed` statuses are preserved (only the exit code is filled in).
 */
export function markJobExited(vaultDir: string, id: string, exitCode: number | null): JobRecord | undefined {
  const list = readJobs(vaultDir)
  const idx = list.findIndex((j) => j.id === id)
  if (idx < 0) return undefined
  const job = list[idx]
  if (job.status === 'running') job.status = 'exited'
  job.exitCode = typeof exitCode === 'number' && Number.isFinite(exitCode) ? Math.trunc(exitCode) : null
  if (!job.endedAt) job.endedAt = new Date().toISOString()
  list[idx] = job
  untrackProcess(vaultDir, job.pid)
  writeJobs(vaultDir, pruneJobs(list))
  return job
}

export interface StopJobOptions {
  alive?: (pid: number) => boolean
  killPid?: (pid: number) => boolean
}

export interface StopJobResult {
  ok: boolean
  error?: 'unknown job' | 'not running' | 'could not stop the process'
  job?: JobRecord
}

/** Kill a running job's process tree and mark it `stopped`. */
export function stopJob(vaultDir: string, id: string, opts: StopJobOptions = {}): StopJobResult {
  const aliveFn = opts.alive ?? isProcessAlive
  const killFn = opts.killPid ?? killProcessTree
  const list = readJobs(vaultDir)
  const idx = list.findIndex((j) => j.id === id)
  if (idx < 0) return { ok: false, error: 'unknown job' }
  const job = list[idx]
  if (job.status !== 'running') return { ok: false, error: 'not running', job }

  if (!aliveFn(job.pid)) {
    job.status = 'exited'
    job.exitCode = null
    job.endedAt = job.endedAt ?? new Date().toISOString()
    list[idx] = job
    untrackProcess(vaultDir, job.pid)
    liveJobs().delete(job.id)
    writeJobs(vaultDir, pruneJobs(list))
    return { ok: false, error: 'not running', job }
  }

  const live = liveJobs().get(job.id)
  if (live) live.stopRequested = true
  const killed = killFn(job.pid)
  if (!killed && aliveFn(job.pid)) return { ok: false, error: 'could not stop the process', job }

  job.status = 'stopped'
  if (!job.endedAt) job.endedAt = new Date().toISOString()
  list[idx] = job
  untrackProcess(vaultDir, job.pid)
  liveJobs().delete(job.id)
  writeJobs(vaultDir, pruneJobs(list))
  return { ok: true, job }
}

// ---------------------------------------------------------------------------
// spawning
// ---------------------------------------------------------------------------

/**
 * Spawn one shell command with the same rules as the foreground `runShellCommand`:
 * on Windows multi-line commands go through PowerShell (cmd.exe silently ignores them),
 * everything else uses `shell: true` (`cmd /c` on Windows, `/bin/sh -c` elsewhere).
 */
export function spawnShellChild(
  command: string,
  opts: { cwd: string; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform },
): ChildProcess {
  const isWin = (opts.platform ?? process.platform) === 'win32'
  const env = opts.env ?? process.env
  if (isWin && (command.includes('\n') || command.includes('\r'))) {
    return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      cwd: opts.cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
  }
  return spawn(command, {
    shell: true,
    cwd: opts.cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
}

export interface StartBackgroundJobOptions {
  command: string
  cwd: string
  env?: NodeJS.ProcessEnv
  chatId?: string
  /** Test seam: replace the default spawn. */
  spawnChild?: (command: string, cwd: string, env: NodeJS.ProcessEnv) => ChildProcess
  /** Called once after the job ends (exit, spawn error), with the final record. */
  onExit?: (job: JobRecord) => void
  /** Test seam: explicit job id. */
  id?: string
}

export type StartBackgroundJobResult = { ok: true; job: JobRecord } | { ok: false; error: string }

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/**
 * Start a shell command in the background: append stdout+stderr to the job log, track the pid,
 * register the job and return immediately. There is no timeout — the job runs until it exits
 * or `stopJob` kills it.
 */
export function startBackgroundJob(vaultDir: string, opts: StartBackgroundJobOptions): StartBackgroundJobResult {
  const id = opts.id ?? randomUUID()
  const logRel = jobLogRelPath(id)
  const logAbs = path.join(vaultDir, ...logRel.split('/'))
  let fd: number
  try {
    fs.mkdirSync(path.dirname(logAbs), { recursive: true })
    fd = fs.openSync(logAbs, 'a')
  } catch (e) {
    return { ok: false, error: `Could not create the job log file: ${errMsg(e)}` }
  }

  const env = opts.env ?? process.env
  let child: ChildProcess
  try {
    child = opts.spawnChild ? opts.spawnChild(opts.command, opts.cwd, env) : spawnShellChild(opts.command, { cwd: opts.cwd, env })
  } catch (e) {
    try {
      fs.closeSync(fd)
    } catch {
      /* ignore */
    }
    return { ok: false, error: `Could not start the command: ${errMsg(e)}` }
  }
  const pid = child.pid
  if (typeof pid !== 'number' || !Number.isFinite(pid) || pid <= 0) {
    try {
      child.kill()
    } catch {
      /* ignore */
    }
    try {
      fs.closeSync(fd)
    } catch {
      /* ignore */
    }
    return { ok: false, error: 'Could not start the command in the background (no process id).' }
  }

  const startedAt = new Date().toISOString()
  const job: JobRecord = {
    id,
    pid,
    command: opts.command,
    workdir: opts.cwd,
    ...(opts.chatId ? { chatId: opts.chatId } : {}),
    startedAt,
    exitCode: null,
    status: 'running',
    logPath: logRel,
  }

  // Append-only write stream on the already-open fd (so every chunk from both pipes lands in order).
  let log: fs.WriteStream | null = null
  try {
    log = fs.createWriteStream(logAbs, { fd, autoClose: true })
    log.on('error', () => {
      /* logging must never throw from an event handler */
    })
  } catch {
    try {
      fs.closeSync(fd)
    } catch {
      /* ignore */
    }
    log = null
  }

  const live: LiveJob = { vaultDir, child, stopRequested: false }
  liveJobs().set(id, live)

  trackProcess(vaultDir, {
    pid,
    command: opts.command,
    startedAt,
    ...(opts.chatId ? { chatId: opts.chatId } : {}),
  })
  registerJob(vaultDir, job)

  const appendLog = (chunk: Buffer | string) => {
    if (!log) return
    try {
      log.write(chunk)
    } catch {
      /* ignore */
    }
  }
  child.stdout?.on('data', (d: Buffer) => appendLog(d))
  child.stderr?.on('data', (d: Buffer) => appendLog(d))

  let finished = false
  const finish = (exitCode: number | null, errText?: string) => {
    if (finished) return
    finished = true
    if (errText) appendLog(`\n[flowr] ${errText}\n`)
    try {
      log?.end()
    } catch {
      /* ignore */
    }
    const cur = liveJobs().get(id)
    if (cur && cur.child === child) liveJobs().delete(id)
    untrackProcess(vaultDir, pid)
    const updated = markJobExited(vaultDir, id, exitCode)
    if (updated && opts.onExit) {
      try {
        opts.onExit(updated)
      } catch {
        /* ignore observer errors */
      }
    }
  }
  child.on('error', (e) => finish(null, `Failed to run command: ${errMsg(e)}`))
  child.on('close', (code) => finish(typeof code === 'number' ? code : null))

  return { ok: true, job }
}
