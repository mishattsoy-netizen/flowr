import { describe, expect, it } from 'vitest'
import { applyWorkerEvent, workerLimitsFor, workerSummary, type WorkerState } from './workers'

describe('worker event model (delegation foundation)', () => {
  it('spawns, updates, logs and finishes workers without touching the parent shape', () => {
    let workers: WorkerState[] = []
    workers = applyWorkerEvent(workers, { type: 'spawned', worker: { id: 'w1', name: 'Researcher', task: 'Find news' }, at: 100 })
    workers = applyWorkerEvent(workers, { type: 'spawned', worker: { id: 'w2', name: 'Writer', task: 'Draft note' }, at: 101 })
    expect(workers).toHaveLength(2)
    expect(workers[0]).toMatchObject({ status: 'queued', steps: 0, name: 'Researcher' })

    workers = applyWorkerEvent(workers, { type: 'status', id: 'w1', status: 'running', at: 102 })
    workers = applyWorkerEvent(workers, { type: 'step', id: 'w1', currentStep: 'Searching the web…', at: 103 })
    workers = applyWorkerEvent(workers, { type: 'log', id: 'w1', entry: { kind: 'tool', text: 'web_search → 5 results', at: 104 } })
    workers = applyWorkerEvent(workers, { type: 'result', id: 'w1', result: 'Found 5 headlines', at: 105 })
    workers = applyWorkerEvent(workers, { type: 'status', id: 'w2', status: 'waiting_approval', at: 106 })
    workers = applyWorkerEvent(workers, { type: 'failed', id: 'w2', error: 'Denied by user', at: 107 })

    const w1 = workers.find((w) => w.id === 'w1')!
    expect(w1).toMatchObject({ status: 'done', steps: 1, currentStep: 'Searching the web…', result: 'Found 5 headlines' })
    expect(w1.startedAt).toBe(102)
    expect(w1.finishedAt).toBe(105)
    expect(w1.log[0]).toMatchObject({ kind: 'tool', text: 'web_search → 5 results' })
    expect(workers.find((w) => w.id === 'w2')).toMatchObject({ status: 'failed', error: 'Denied by user' })
    expect(workerSummary(workers)).toMatchObject({ total: 2, done: 1, failed: 1, active: false })
  })

  it('cancels one worker, ignores unknown ids, and caps workers by preset', () => {
    let workers: WorkerState[] = []
    workers = applyWorkerEvent(workers, { type: 'spawned', worker: { id: 'w1', name: 'A', task: 'a' } })
    workers = applyWorkerEvent(workers, { type: 'spawned', worker: { id: 'w2', name: 'B', task: 'b' } })
    workers = applyWorkerEvent(workers, { type: 'status', id: 'w1', status: 'running', at: 1 })
    workers = applyWorkerEvent(workers, { type: 'cancelled', id: 'w1', at: 2 })
    workers = applyWorkerEvent(workers, { type: 'cancelled', id: 'missing', at: 3 })
    expect(workers.find((w) => w.id === 'w1')?.status).toBe('cancelled')
    expect(workers.find((w) => w.id === 'w2')?.status).toBe('queued')
    expect(workers).toHaveLength(2)
    expect(workerLimitsFor({ parallelWorkers: 8 })).toEqual({ maxWorkers: 8, perWorkerTimeoutMs: 300000 })
    expect(workerLimitsFor({ parallelWorkers: 99 }).maxWorkers).toBe(8)
    expect(workerLimitsFor({}).maxWorkers).toBe(4)
  })
})
