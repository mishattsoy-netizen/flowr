import { describe, expect, it, vi, afterEach } from 'vitest'
import { timeoutSignal } from './shared'

afterEach(() => vi.useRealTimers())

describe('timeoutSignal (idle timeout)', () => {
  it('aborts after the timeout when nothing arrives', () => {
    vi.useFakeTimers()
    const { signal, dispose } = timeoutSignal(undefined, 1000)
    vi.advanceTimersByTime(999)
    expect(signal.aborted).toBe(false)
    vi.advanceTimersByTime(1)
    expect(signal.aborted).toBe(true)
    dispose()
  })

  it('reset() extends the idle deadline so streaming tokens keep the request alive', () => {
    vi.useFakeTimers()
    const { signal, reset, dispose } = timeoutSignal(undefined, 1000)
    vi.advanceTimersByTime(800)
    reset()
    vi.advanceTimersByTime(800)
    expect(signal.aborted).toBe(false)
    vi.advanceTimersByTime(200)
    expect(signal.aborted).toBe(true)
    dispose()
  })

  it('a caller abort still cancels immediately', () => {
    vi.useFakeTimers()
    const caller = new AbortController()
    const { signal, dispose } = timeoutSignal(caller.signal, 10_000)
    caller.abort()
    expect(signal.aborted).toBe(true)
    dispose()
  })
})
