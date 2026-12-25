import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CONTEXT_WINDOW,
  estimateTokensFromChars,
  formatTokens,
  freshTokensOf,
  meterInfo,
  meterTone,
  toneColor,
} from './meter'

describe('freshTokensOf', () => {
  it('prefers the accumulated whole-reply fresh split and ignores cached prompt tokens', () => {
    expect(freshTokensOf({ turnTokens: { fresh: 75, cached: 70 } })).toBe(75)
    expect(
      freshTokensOf({
        tokens: { promptTokens: 100, completionTokens: 20, cachedPromptTokens: 60 },
        turnTokens: { fresh: 60, cached: 60 },
      }),
    ).toBe(60)
  })

  it('falls back to last-call usage minus cached tokens for older transcripts', () => {
    expect(freshTokensOf({ tokens: { promptTokens: 100, completionTokens: 20 } })).toBe(120)
    expect(freshTokensOf({ tokens: { promptTokens: 100, completionTokens: 20, cachedPromptTokens: 60 } })).toBe(60)
    expect(freshTokensOf({ tokens: { promptTokens: 10, completionTokens: 2, cachedPromptTokens: 99 } })).toBe(2)
    expect(freshTokensOf({ tokens: null })).toBe(0)
    expect(freshTokensOf({})).toBe(0)
  })
})

describe('formatTokens', () => {
  it('formats small and large counts compactly', () => {
    expect(formatTokens(0)).toBe('0')
    expect(formatTokens(850)).toBe('850')
    expect(formatTokens(999)).toBe('999')
    expect(formatTokens(1000)).toBe('1k')
    expect(formatTokens(8192)).toBe('8.2k')
    expect(formatTokens(14200)).toBe('14.2k')
    expect(formatTokens(32700)).toBe('32.7k')
    expect(formatTokens(123456)).toBe('123k')
    expect(formatTokens(1_200_000)).toBe('1.2M')
    expect(formatTokens(-5)).toBe('0')
  })
})

describe('meterTone', () => {
  it('switches at 70% and 90%', () => {
    expect(meterTone(0)).toBe('ok')
    expect(meterTone(0.69)).toBe('ok')
    expect(meterTone(0.7)).toBe('warn')
    expect(meterTone(0.89)).toBe('warn')
    expect(meterTone(0.9)).toBe('danger')
    expect(meterTone(1.4)).toBe('danger')
  })

  it('maps tones to the documented colours', () => {
    expect(toneColor('ok')).toBe('var(--bone-50)')
    expect(toneColor('warn')).toBe('#D9A441')
    expect(toneColor('danger')).toBe('#CC3925')
  })
})

describe('estimateTokensFromChars', () => {
  it('uses chars ÷ 4 rounded up', () => {
    expect(estimateTokensFromChars('')).toBe(0)
    expect(estimateTokensFromChars('abcd')).toBe(1)
    expect(estimateTokensFromChars('abcde')).toBe(2)
    expect(estimateTokensFromChars('x'.repeat(400))).toBe(100)
  })
})

describe('meterInfo', () => {
  it('hides the meter when the window is unknown', () => {
    expect(meterInfo({ estimateTokens: 500, window: null })).toBeNull()
    expect(meterInfo({ estimateTokens: 500, window: 0 })).toBeNull()
    expect(meterInfo({ estimateTokens: 500 })).toBeNull()
  })

  it('uses real usage when available (no ≈)', () => {
    const m = meterInfo({ promptTokens: 12_000, completionTokens: 2200, estimateTokens: 999, window: 32_700 })!
    expect(m).toMatchObject({ used: 14200, exact: true, pct: 43, tone: 'ok' })
    expect(m.compact).toBe('14.2k / 32.7k (43%)')
    expect(m.title).toBe('Context 14.2k / 32.7k (43%)')
  })

  it('falls back to the estimate with a ≈ prefix', () => {
    const m = meterInfo({ promptTokens: null, completionTokens: null, estimateTokens: 1024, window: DEFAULT_CONTEXT_WINDOW })!
    expect(m).toMatchObject({ used: 1024, exact: false, pct: 13, tone: 'ok' })
    expect(m.compact).toBe('≈ 1k / 8.2k (13%)')
    expect(m.title).toContain('Context ≈')
  })

  it('turns amber at 70% and red at 90%', () => {
    const warn = meterInfo({ promptTokens: 5735, completionTokens: 0, window: 8192 })! // just over 70%
    expect(warn.tone).toBe('warn')
    expect(warn.pct).toBe(70)
    const danger = meterInfo({ promptTokens: 7373, completionTokens: 0, window: 8192 })! // 90.0%
    expect(danger.tone).toBe('danger')
    expect(danger.pct).toBe(90)
  })

  it('clamps the percentage at 0 and reports over-100% honestly', () => {
    const over = meterInfo({ promptTokens: 20_000, completionTokens: 0, window: 8192 })!
    expect(over.pct).toBe(244)
    expect(over.tone).toBe('danger')
    const zero = meterInfo({ estimateTokens: 0, window: 8192 })!
    expect(zero.pct).toBe(0)
    expect(zero.tone).toBe('ok')
  })
})
