import { describe, expect, it } from 'vitest'
import { estimateUsageCost, summarizeUsage, type UsageRecord } from './usage'

const at = (y: number, m: number, d: number, h = 12): number => new Date(y, m - 1, d, h, 0, 0).getTime()

function rec(over: Partial<UsageRecord>): UsageRecord {
  return {
    at: at(2026, 12, 21),
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    modelLabel: 'Gemini · gemini-3.5-flash-lite',
    promptTokens: 100,
    completionTokens: 20,
    requests: 1,
    ...over,
  }
}

describe('estimateUsageCost', () => {
  it('estimates cost from per-1M prices and returns null when pricing is unknown', () => {
    expect(estimateUsageCost({ promptTokens: 1_000_000, completionTokens: 500_000 }, { inputPerMillion: 2, outputPerMillion: 8 })).toBe(6)
    expect(estimateUsageCost({ promptTokens: 1000, completionTokens: 0 }, { inputPerMillion: 0, outputPerMillion: 0 })).toBe(0)
    expect(estimateUsageCost({ promptTokens: 1000, completionTokens: 100 }, null)).toBeNull()
    expect(estimateUsageCost({ promptTokens: 1000, completionTokens: 100 }, undefined)).toBeNull()
  })
})

describe('summarizeUsage', () => {
  const now = at(2026, 12, 21, 18)

  it('returns empty buckets of the right shape', () => {
    expect(summarizeUsage([], 'today', now).buckets).toHaveLength(12)
    expect(summarizeUsage([], '7d', now).buckets).toHaveLength(7)
    expect(summarizeUsage([], '30d', now).buckets).toHaveLength(30)
    expect(summarizeUsage([], '7d', now).totals).toEqual({ tokensIn: 0, tokensOut: 0, requests: 0, models: 0 })
  })

  it('aggregates totals, requests and per-model rows for a range', () => {
    const records = [
      rec({ at: at(2026, 12, 21, 10), promptTokens: 200, completionTokens: 50, requests: 2 }),
      rec({ at: at(2026, 12, 20, 9), provider: 'lmstudio', model: 'qwen', modelLabel: 'LM Studio · qwen', promptTokens: 300, completionTokens: 100 }),
      rec({ at: at(2026, 12, 1, 9), promptTokens: 50, completionTokens: 10 }),
      rec({ at: at(2026, 11, 1, 9), promptTokens: 999, completionTokens: 999 }),
    ]
    const s = summarizeUsage(records, '7d', now)
    expect(s.totals).toEqual({ tokensIn: 500, tokensOut: 150, requests: 3, models: 2 })
    expect(s.models[0].model).toBe('qwen')
    expect(s.models[1].model).toBe('gemini-3.5-flash-lite')
    expect(s.buckets.reduce((a, b) => a + b.inTok, 0)).toBe(500)
    // 7d window is Dec 15–21: Dec 1 and Nov 1 are excluded.
    expect(s.buckets.reduce((a, b) => a + b.outTok, 0)).toBe(150)
  })

  it('places today usage into 2-hour buckets', () => {
    const s = summarizeUsage([rec({ at: at(2026, 12, 21, 13), promptTokens: 42, completionTokens: 8 })], 'today', now)
    const idx = s.buckets.findIndex((b) => b.inTok === 42)
    expect(idx).toBe(6) // 12:00–13:59 bucket
    expect(s.buckets[idx].outTok).toBe(8)
    expect(s.totals.tokensIn).toBe(42)
  })

  it('uses monthly buckets and includes older records for All', () => {
    const records = [rec({ at: at(2026, 10, 5), promptTokens: 10, completionTokens: 5 }), rec({ at: at(2026, 12, 21), promptTokens: 20, completionTokens: 5 })]
    const s = summarizeUsage(records, 'all', now)
    expect(s.buckets).toHaveLength(3)
    expect(s.buckets.map((b) => b.label)).toEqual(['Oct', 'Nov', 'Dec'])
    expect(s.totals.tokensIn).toBe(30)
  })

  it('skips future or malformed records', () => {
    const future = rec({ at: at(2026, 12, 22), promptTokens: 500 })
    const bad = { ...rec({}), promptTokens: -1 }
    const s = summarizeUsage([future, bad, rec({ promptTokens: 7, completionTokens: 3 })], '7d', now)
    expect(s.totals.tokensIn).toBe(7)
    expect(s.totals.requests).toBe(1)
  })
})
