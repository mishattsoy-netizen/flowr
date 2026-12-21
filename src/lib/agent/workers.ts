/**
 * Subagent / worker event model (Slice 5d.6 foundation).
 * The session + event model supports child worker events now so delegation can plug in later
 * without rearchitecting chat storage or the parent timeline.
 */

export type WorkerStatus = 'queued' | 'running' | 'waiting_approval' | 'done' | 'failed' | 'cancelled'

export interface WorkerLogEntry {
  at: number
  kind: 'status' | 'tool' | 'text' | 'error'
  text: string
}

export interface WorkerState {
  id: string
  name: string
  task: string
  status: WorkerStatus
  startedAt?: number
  finishedAt?: number
  steps: number
  currentStep?: string
  log: WorkerLogEntry[]
  result?: string
  error?: string
}

export type WorkerEvent =
  | { type: 'spawned'; worker: Pick<WorkerState, 'id' | 'name' | 'task'>; at?: number }
  | { type: 'status'; id: string; status: WorkerStatus; currentStep?: string; at?: number }
  | { type: 'step'; id: string; currentStep: string; steps?: number; at?: number }
  | { type: 'log'; id: string; entry: Omit<WorkerLogEntry, 'at'> & { at?: number } }
  | { type: 'result'; id: string; result: string; at?: number }
  | { type: 'failed'; id: string; error: string; at?: number }
  | { type: 'cancelled'; id: string; at?: number }

const TERMINAL: WorkerStatus[] = ['done', 'failed', 'cancelled']

export function isTerminalWorkerStatus(status: WorkerStatus): boolean {
  return TERMINAL.includes(status)
}

/**
 * Pure reducer: apply one worker event to the parent chat's worker list.
 * Unknown worker ids are ignored (late events after cleanup never throw).
 */
export function applyWorkerEvent(workers: WorkerState[], event: WorkerEvent): WorkerState[] {
  if (event.type === 'spawned') {
    if (workers.some((w) => w.id === event.worker.id)) return workers
    return [
      ...workers,
      {
        id: event.worker.id,
        name: event.worker.name,
        task: event.worker.task,
        status: 'queued',
        steps: 0,
        log: [],
      },
    ]
  }
  const idx = workers.findIndex((w) => w.id === event.id)
  if (idx < 0) return workers
  const cur = workers[idx]
  const at = ('at' in event && typeof event.at === 'number' ? event.at : Date.now())
  let next: WorkerState = cur
  switch (event.type) {
    case 'status':
      next = {
        ...cur,
        status: event.status,
        ...(event.currentStep !== undefined ? { currentStep: event.currentStep } : {}),
        ...(event.status === 'running' && cur.startedAt === undefined ? { startedAt: at } : {}),
        ...(isTerminalWorkerStatus(event.status) ? { finishedAt: at } : {}),
      }
      break
    case 'step':
      next = {
        ...cur,
        currentStep: event.currentStep,
        steps: event.steps ?? cur.steps + 1,
      }
      break
    case 'log': {
      const entry: WorkerLogEntry = { at: event.entry.at ?? at, kind: event.entry.kind, text: event.entry.text }
      const log = [...cur.log, entry]
      next = { ...cur, log: log.length > 200 ? log.slice(log.length - 200) : log }
      break
    }
    case 'result':
      next = { ...cur, status: 'done', result: event.result, finishedAt: at }
      break
    case 'failed':
      next = { ...cur, status: 'failed', error: event.error, finishedAt: at }
      break
    case 'cancelled':
      next = { ...cur, status: 'cancelled', finishedAt: at }
      break
  }
  const copy = [...workers]
  copy[idx] = next
  return copy
}

/** Preset-driven limits for future delegation tools. */
export function workerLimitsFor(preset: { parallelWorkers?: number; maxHops?: number }): {
  maxWorkers: number
  perWorkerTimeoutMs: number
} {
  const maxWorkers = Math.max(1, Math.min(8, Math.trunc(preset.parallelWorkers ?? 4)))
  return { maxWorkers, perWorkerTimeoutMs: 5 * 60_000 }
}

export function workerSummary(workers: WorkerState[]): {
  total: number
  running: number
  waiting: number
  done: number
  failed: number
  active: boolean
} {
  return {
    total: workers.length,
    running: workers.filter((w) => w.status === 'running').length,
    waiting: workers.filter((w) => w.status === 'waiting_approval').length,
    done: workers.filter((w) => w.status === 'done').length,
    failed: workers.filter((w) => w.status === 'failed').length,
    active: workers.some((w) => !isTerminalWorkerStatus(w.status)),
  }
}
