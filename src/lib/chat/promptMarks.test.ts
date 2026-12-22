import { describe, expect, it } from 'vitest'
import { markWidth, promptAtScroll, promptTooltipText, stackMarks } from './promptMarks'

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

describe('stackMarks', () => {
  it('stacks lines evenly with a 5px gap between each pair', () => {
    const s = stackMarks(6, 400)
    expect(s.gap).toBe(5)
    expect(s.ys.length).toBe(6)
    // 2px bar + 5px gap = 7px pitch; first centre = pad(4) + bar/2 (1)
    expect(s.ys).toEqual([5, 12, 19, 26, 33, 40])
    expect(s.height).toBe(2 * 4 + 6 * 2 + 5 * 5)
    for (let i = 1; i < s.ys.length; i++) expect(s.ys[i] - s.ys[i - 1]).toBe(7)
  })

  it('shrinks the gap evenly only when the strip cannot fit the viewport', () => {
    const s = stackMarks(60, 300)
    expect(s.gap).toBeLessThan(5)
    expect(s.gap).toBeGreaterThanOrEqual(1)
    expect(s.height).toBeLessThanOrEqual(300)
    for (let i = 1; i < s.ys.length; i++) expect(s.ys[i] - s.ys[i - 1]).toBe(s.gap + 2)
  })

  it('handles a single mark and empty input', () => {
    expect(stackMarks(1, 400)).toEqual({ ys: [5], height: 10, gap: 5 })
    expect(stackMarks(0, 400)).toEqual({ ys: [], height: 0, gap: 5 })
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
