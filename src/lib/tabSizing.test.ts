import { describe, expect, it } from 'vitest'
import {
  TAB_FONT_PX,
  TAB_MAX_ACTIVE,
  estimateTabWidth,
  layoutTabs,
  minTabWidth,
  type TabLayoutItem,
} from './tabSizing'

const item = (key: string, natural: number, min: number, active = false): TabLayoutItem => ({ key, natural, min, active })

describe('tab sizing (fluid, smart widths)', () => {
  it('estimates natural widths from title length, controls and close button', () => {
    const activeNote = estimateTabWidth(13, { controls: 2, close: true, max: TAB_MAX_ACTIVE })
    expect(activeNote).toBeGreaterThan(170)
    expect(activeNote).toBeLessThanOrEqual(TAB_MAX_ACTIVE)
    const inactive = estimateTabWidth(9, { controls: 0, close: true })
    expect(inactive).toBeLessThan(activeNote)
    // long titles cap at max
    expect(estimateTabWidth(200, { controls: 2, close: true, max: TAB_MAX_ACTIVE })).toBe(TAB_MAX_ACTIVE)
  })

  it('minimum width is one character of title (not a fixed px floor)', () => {
    const m = minTabWidth({ close: true })
    const one = estimateTabWidth(1, { close: true, max: Number.MAX_SAFE_INTEGER })
    expect(m).toBe(one)
    expect(m).toBeGreaterThan(0)
    expect(m).toBeLessThan(minTabWidth({ controls: 2, close: true }))
    expect(minTabWidth({ close: true }) - Math.ceil(TAB_FONT_PX)).toBeGreaterThan(40) // chrome only
  })

  it('keeps natural widths when everything fits (short tabs never shrink)', () => {
    const items = [item('a', 170, 60, true), item('b', 90, 60), item('c', 70, 60)]
    const r = layoutTabs(600, items, 6)
    expect(r.hidden).toEqual([])
    expect(r.visible).toEqual(['a', 'b', 'c'])
    expect(r.widths).toEqual({ a: 170, b: 90, c: 70 })
  })

  it('active tab keeps its name; long inactive tabs fade more than short ones', () => {
    const items = [item('short', 70, 60), item('long', 200, 60), item('mid', 80, 60), item('act', 160, 100, true)]
    // width 500: gaps 3*6=18, active 160 -> inactive budget 322 for [70, 200, 80] (350 total)
    const r = layoutTabs(500, items, 6)
    expect(r.hidden).toEqual([])
    // short + mid stay natural, long takes the leftover: 322 - 70 - 80 = 172
    expect(r.widths.act).toBe(160)
    expect(r.widths.short).toBe(70)
    expect(r.widths.mid).toBe(80)
    expect(r.widths.long).toBe(172)
    expect(r.widths.long).toBeGreaterThan(r.widths.mid)
    expect(r.widths.long).toBeGreaterThan(r.widths.short)
  })

  it('caps the longest tabs at one shared level when space is tight', () => {
    const items = [item('a', 70, 60), item('b', 80, 60), item('c', 200, 60)]
    // budget 242 (no active): level = 92 → a=70, b=80, c=92
    const r = layoutTabs(250, items, 4)
    expect(r.widths).toEqual({ a: 70, b: 80, c: 92 })
  })

  it('hides tabs that cannot fit at their one-character minimum', () => {
    const items = [item('a', 90, 61), item('b', 90, 61), item('c', 90, 61)]
    // width 130: a fits (61 + gap 4 + 61 = 126), c hidden
    const r = layoutTabs(130, items, 4)
    expect(r.visible).toEqual(['a', 'b'])
    expect(r.hidden).toEqual(['c'])
    expect(r.widths.a).toBe(63)
    expect(r.widths.b).toBe(63)
  })

  it('shrinks the active tab only when the container is narrower than the tab itself', () => {
    const items = [item('a', 170, 100, true), item('b', 90, 61)]
    const narrow = layoutTabs(120, items, 6)
    expect(narrow.widths.a).toBe(120)
    expect(narrow.hidden).toEqual(['b'])
    expect(narrow.visible).toEqual(['a'])
    const zero = layoutTabs(0, items, 6)
    expect(zero.widths.a).toBe(0)
    expect(zero.hidden).toEqual(['b'])
  })

  it('icon-only minimum (chars: 0) keeps more tabs visible in narrow strips', () => {
    const oneChar = minTabWidth({ close: true })
    const iconOnly = minTabWidth({ close: true, chars: 0 })
    expect(iconOnly).toBeLessThan(oneChar)
    const items = [
      item('active', 160, 60, true),
      ...['a', 'b', 'c', 'd'].map((k) => item(k, 200, iconOnly)),
    ]
    const width = 160 + 6 + 3 * (iconOnly + 6) + 4 // room for active + 3 icon-only tabs
    const wide = layoutTabs(width, items, 6)
    expect(wide.visible).toHaveLength(4)
    const narrow = layoutTabs(width, items.map((i) => ({ ...i, min: oneChar })), 6)
    expect(narrow.visible.length).toBeLessThan(wide.visible.length)
  })

  it('keeps item order in visible even when active sits in the middle', () => {
    const items = [item('x', 80, 60), item('act', 150, 90, true), item('y', 80, 60)]
    const r = layoutTabs(600, items, 6)
    expect(r.visible).toEqual(['x', 'act', 'y'])
  })
})
