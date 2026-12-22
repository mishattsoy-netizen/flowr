import { describe, expect, it } from 'vitest'
import { promptAtScroll, promptTooltipText, railDotSize, railMarkWidth, stackMarks } from './promptMarks'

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

describe('railMarkWidth', () => {
  it('keeps every unfocused, unhovered line the same width', () => {
    for (const active of [0, 4, 9]) {
      for (let i = 0; i < 10; i++) {
        if (i === active) continue
        expect(railMarkWidth(i, active, null)).toBe(8)
      }
    }
  })

  it('makes the active line wider than the rest', () => {
    expect(railMarkWidth(3, 3, null)).toBe(12)
    expect(railMarkWidth(2, 3, null)).toBe(8)
  })

  it('grows the hovered line the most and its neighbours a little less', () => {
    expect(railMarkWidth(5, 0, 5)).toBe(14) // hovered, not active
    expect(railMarkWidth(4, 0, 5)).toBe(11) // neighbour
    expect(railMarkWidth(6, 0, 5)).toBe(11)
    expect(railMarkWidth(3, 0, 5)).toBe(9) // distance 2
    expect(railMarkWidth(7, 0, 5)).toBe(9)
    expect(railMarkWidth(8, 0, 5)).toBe(8) // far away stays uniform
    // hovering the active line: active bonus + hover bonus, capped
    expect(railMarkWidth(5, 5, 5)).toBe(18)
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

describe('railDotSize', () => {
  it('keeps dots uniform, bigger for active and hovered', () => {
    expect(railDotSize(0, 9, null)).toBe(3)
    expect(railDotSize(4, 4, null)).toBe(5)
    expect(railDotSize(2, 9, 2)).toBe(5)
    expect(railDotSize(1, 9, 2)).toBe(4)
    expect(railDotSize(0, 9, 2)).toBe(3)
    expect(railDotSize(2, 2, 2)).toBe(6)
  })
})
