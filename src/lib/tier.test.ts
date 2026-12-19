import { describe, it, expect } from 'vitest'
import { resolveUserTier, isPaidTier, FREE_TIER } from './tier'

function clientReturning(data: any, error: any = null) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data, error }),
        }),
      }),
    }),
  } as any
}

describe('resolveUserTier', () => {
  it('returns the tier id from the subscription row', async () => {
    const tier = await resolveUserTier(clientReturning({ tier_id: 'pro' }), 'user-1')
    expect(tier).toBe('pro')
  })

  it('defaults to free when the user has no subscription row', async () => {
    const tier = await resolveUserTier(clientReturning(null), 'user-1')
    expect(tier).toBe(FREE_TIER)
  })

  it('defaults to free when the query errors — never fails open to a paid tier', async () => {
    const tier = await resolveUserTier(clientReturning(null, { message: 'boom' }), 'user-1')
    expect(tier).toBe(FREE_TIER)
  })
})

describe('isPaidTier', () => {
  it('treats pro and max as paid', () => {
    expect(isPaidTier('pro')).toBe(true)
    expect(isPaidTier('max')).toBe(true)
  })

  it('treats free and unknown values as unpaid', () => {
    expect(isPaidTier('free')).toBe(false)
    expect(isPaidTier('nonsense')).toBe(false)
  })
})
