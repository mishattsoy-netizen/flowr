import { describe, expect, it } from 'vitest'
import { FIRST_STATUS_DELAY_MS, firstStatusDelayRemaining } from './StepsBlock'

describe('first status label delay', () => {
  it('waits ~300ms from when the first label started', () => {
    expect(FIRST_STATUS_DELAY_MS).toBe(300)
    expect(firstStatusDelayRemaining(1000, 1000)).toBe(300)
    expect(firstStatusDelayRemaining(1000, 1120)).toBe(180)
    expect(firstStatusDelayRemaining(1000, 1400)).toBe(0)
    expect(firstStatusDelayRemaining(1000, 900)).toBe(300)
    expect(firstStatusDelayRemaining(undefined, 5000)).toBe(300)
  })
})
