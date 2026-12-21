import * as fs from 'node:fs'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'

/**
 * Tracked shell child processes (Slice 5d.5).
 * `run_command` children are recorded in `.flowr/state/processes.json` so quit/shutdown can kill
 * them and startup/health can detect or clean orphans left by a crash.
 */

export interface TrackedProcess {
  pid: number
  command: string
  chatId?: string
  startedAt: string
}

const REL = path.join('.flowr', 'state', 'processes.json')

export function processRegistryPath(vaultDir: string): string {
  return path.join(vaultDir, REL)
}

export function readTrackedProcesses(vaultDir: string): TrackedProcess[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(processRegistryPath(vaultDir), 'utf8')) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((p): p is TrackedProcess => !!p && typeof p === 'object' && typeof (p as { pid?: unknown }).pid === 'number')
      .map((p) => ({
        pid: Math.trunc(p.pid),
        command: typeof p.command === 'string' ? p.command : '',
        ...(typeof p.chatId === 'string' ? { chatId: p.chatId } : {}),
        startedAt: typeof p.startedAt === 'string' ? p.startedAt : '',
      }))
  } catch {
    return []
  }
}

function write(vaultDir: string, list: TrackedProcess[]): void {
  try {
    const file = processRegistryPath(vaultDir)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8')
    fs.renameSync(tmp, file)
  } catch {
    /* best effort */
  }
}

export function trackProcess(vaultDir: string, entry: TrackedProcess): void {
  if (!Number.isFinite(entry.pid) || entry.pid <= 0) return
  const list = readTrackedProcesses(vaultDir).filter((p) => p.pid !== entry.pid)
  list.push(entry)
  write(vaultDir, list)
}

export function untrackProcess(vaultDir: string, pid: number): void {
  const list = readTrackedProcesses(vaultDir)
  const next = list.filter((p) => p.pid !== pid)
  if (next.length !== list.length) write(vaultDir, next)
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    return code === 'EPERM'
  }
}

/** Kill a shell process tree (Windows taskkill /T; POSIX SIGKILL direct child). */
export function killProcessTree(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false
  try {
    if (process.platform === 'win32') {
      const res = spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      return res.status === 0
    }
    process.kill(pid, 'SIGKILL')
    return true
  } catch {
    return false
  }
}

export interface OrphanCleanupResult {
  found: TrackedProcess[]
  alive: number[]
  killed: number[]
}

/**
 * Detect tracked processes still on disk. With `kill: true` kill alive ones (cleanup/quit);
 * dead entries are always removed. Injectable predicates for tests.
 */
export function cleanupOrphanProcesses(
  vaultDir: string,
  opts: { kill?: boolean; alive?: (pid: number) => boolean; killPid?: (pid: number) => boolean } = {},
): OrphanCleanupResult {
  const aliveFn = opts.alive ?? isProcessAlive
  const killFn = opts.killPid ?? killProcessTree
  const found = readTrackedProcesses(vaultDir)
  const alive: number[] = []
  const killed: number[] = []
  for (const p of found) {
    if (aliveFn(p.pid)) {
      alive.push(p.pid)
      if (opts.kill) {
        killFn(p.pid)
        killed.push(p.pid)
      }
    }
  }
  if (opts.kill || !alive.length) {
    // Nothing left to track (all dead, or all killed).
    write(vaultDir, [])
  } else {
    // Keep only still-alive entries (they were not killed).
    write(vaultDir, found.filter((p) => alive.includes(p.pid)))
  }
  return { found, alive, killed }
}
