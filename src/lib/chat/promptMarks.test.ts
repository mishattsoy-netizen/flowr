import { describe, expect, it } from 'vitest'
import { layoutMarks, markWidth, promptAtScroll, promptTooltipText } from './promptMarks'

describe('promptTooltipText', () => {
  it('collapses whitespace and keeps short text', () => {
    expect(promptTooltipText('  hello\n\n  world  ')).toBe('hello world')
  })
  it('caps at 140 chars with an ellipsis', () => {
    const long = 'a'.repeat(200)
    const out = promptTooltipText(long)
    expect(out.endsWith('…')).toBe(true)
    expect(out.length).toBeLessThanOrEqual(141)
    expect(promptTooltipText(long, 10)).toBe('aaaaaaaaaa…')
  })
})

describe('markWidth', () => {
  it('grows with text length, hover and active state within compact bounds', () => {
    expect(markWidth(0, 100, false, false)).toBe(6)
    expect(markWidth(100, 100, false, false)).toBe(14)
    expect(markWidth(100, 100, true, true)).toBe(17)
    expect(markWidth(1000, 100, true, true)).toBeLessThanOrEqual(17)
  })
})

describe('layoutMarks', () => {
  it('maps fractions proportionally inside the padded rail', () => {
    const ys = layoutMarks([0, 0.5, 1], 206)
    expect(ys[0]).toBeCloseTo(4)
    expect(ys[1]).toBeCloseTo(103)
    expect(ys[2]).toBeCloseTo(202)
  })

  it('keeps a minimum gap when prompts are close together', () => {
    const ys = layoutMarks([0.5, 0.5, 0.5], 200)
    expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(8)
    expect(ys[2] - ys[1]).toBeGreaterThanOrEqual(8)
  })

  it('compresses collisions at the bottom and stays in range', () => {
    const ys = layoutMarks([0.98, 0.99, 1, 1], 100)
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(7.999)
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(4)
    expect(Math.max(...ys)).toBeLessThanOrEqual(96)
  })

  it('returns positions in the original (unsorted) prompt order', () => {
    const ys = layoutMarks([0.9, 0.1], 200)
    expect(ys[0]).toBeGreaterThan(ys[1])
  })

  it('handles empty input', () => {
    expect(layoutMarks([], 200)).toEqual([])
  })
})

describe('promptAtScroll', () => {
  it('returns the last prompt whose top edge is at/above the focus line', () => {
    expect(promptAtScroll([100, 500, 900], 50)).toBe(0)
    expect(promptAtScroll([100, 500, 900], 100)).toBe(0)
    expect(promptAtScroll([100, 500, 900], 120)).toBe(0)
    expect(promptAtScroll([100, 500, 900], 500)).toBe(1)
    expect(promptAtScroll([100, 500, 900], 899)).toBe(1)
    expect(promptAtScroll([100, 500, 900], 2000)).toBe(2)
    expect(promptAtScroll([], 10)).toBe(-1)
  })
})
