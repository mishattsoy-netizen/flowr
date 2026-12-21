import * as fs from 'node:fs'
import * as path from 'node:path'

/** Persistent reliability markers under `.flowr/state/reliability.json` (safe mode, config recovery, cleanup). */

export interface ReliabilityState {
  safeMode?: { at: string; reason: string }
  configIssue?: { at: string; message: string; backup?: string }
  lastCleanup?: { at: string; killed: number[]; deadCleared: number }
}

const STATE_REL = path.join('.flowr', 'state', 'reliability.json')

export function reliabilityStatePath(vaultDir: string): string {
  return path.join(vaultDir, STATE_REL)
}

export function readReliabilityState(vaultDir: string): ReliabilityState {
  try {
    const raw = fs.readFileSync(reliabilityStatePath(vaultDir), 'utf8')
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as ReliabilityState) : {}
  } catch {
    return {}
  }
}

export function writeReliabilityState(vaultDir: string, state: ReliabilityState): void {
  try {
    const file = reliabilityStatePath(vaultDir)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
    fs.renameSync(tmp, file)
  } catch {
    /* markers are best-effort */
  }
}

export function patchReliabilityState(vaultDir: string, patch: Partial<ReliabilityState>): ReliabilityState {
  const next = { ...readReliabilityState(vaultDir), ...patch }
  writeReliabilityState(vaultDir, next)
  return next
}

export function clearReliabilityKey(vaultDir: string, key: keyof ReliabilityState): void {
  const cur = readReliabilityState(vaultDir)
  if (!(key in cur)) return
  delete cur[key]
  writeReliabilityState(vaultDir, cur)
}
