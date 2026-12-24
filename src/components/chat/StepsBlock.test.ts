import { describe, expect, it } from 'vitest'
import { FIRST_STATUS_DELAY_MS, firstStatusDelayRemaining, planChipLabel } from './StepsBlock'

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

describe('plan chip label', () => {
  it('reads like the other compact chips', () => {
    expect(planChipLabel({ steps: [{ step: 'a', status: 'done' }, { step: 'b', status: 'done' }, { step: 'c', status: 'done' }] })).toBe(
      'Plan completed · 3 steps',
    )
    expect(
      planChipLabel({ steps: [{ step: 'a', status: 'done' }, { step: 'b', status: 'skipped' }] }),
    ).toBe('Plan completed · 2 steps · 1 skipped')
    expect(planChipLabel({ steps: [{ step: 'a', status: 'done' }, { step: 'b', status: 'in_progress' }, { step: 'c', status: 'pending' }] })).toBe(
      'Plan · 1 of 3 steps',
    )
    expect(planChipLabel({ steps: [{ step: 'only', status: 'done' }] })).toBe('Plan completed · 1 step')
  })
})
