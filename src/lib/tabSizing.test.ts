import { describe, expect, it } from 'vitest'
import { TAB_ACTIVE_MAX, TAB_INACTIVE_MAX, TAB_MIN_W, estimateTabWidth, planStrip } from './tabSizing'

describe('tab sizing', () => {
  it('estimates tab widths from title length, controls and close button', () => {
    const activeNote = estimateTabWidth(13, { controls: 2, close: true }) // "Untitled Note" + pencil + ⋯ + ×
    expect(activeNote).toBeGreaterThan(170)
    expect(activeNote).toBeLessThanOrEqual(TAB_ACTIVE_MAX)
    const inactive = estimateTabWidth(9, { controls: 0, close: false }) // "AGENTS.md"
    expect(inactive).toBeGreaterThanOrEqual(TAB_MIN_W)
    expect(inactive).toBeLessThan(activeNote)
    // long titles cap at max and short ones clamp at min
    expect(estimateTabWidth(200, { controls: 2, close: true })).toBe(TAB_ACTIVE_MAX)
    expect(estimateTabWidth(0, { controls: 0, close: false, min: 70 })).toBe(70)
  })

  it('shows every inactive tab when they all fit at minimum width', () => {
    const plan = planStrip({ containerWidth: 600, activeWidth: 180, inactiveMin: 88, inactiveCount: 4, gap: 6 })
    // budget = 600 - 180 - 6 = 414; need = 4*88 + 3*6 = 370 <= 414
    expect(plan).toEqual({ showInactive: 4, showOverflow: false })
  })

  it('hides extras into overflow when the budget is too small', () => {
    const plan = planStrip({ containerWidth: 420, activeWidth: 180, inactiveMin: 88, inactiveCount: 4, gap: 6 })
    // budget = 234; need 370 -> overflow; fit = floor((234 + 6) / 94) = 2
    expect(plan).toEqual({ showInactive: 2, showOverflow: true })
    const tight = planStrip({ containerWidth: 300, activeWidth: 180, inactiveMin: 88, inactiveCount: 4, gap: 6 })
    // budget = 114 -> fit = floor(120/94) = 1
    expect(tight).toEqual({ showInactive: 1, showOverflow: true })
    const none = planStrip({ containerWidth: 200, activeWidth: 180, inactiveMin: 88, inactiveCount: 4, gap: 6 })
    // budget = 14 -> 0 fit
    expect(none).toEqual({ showInactive: 0, showOverflow: true })
  })

  it('treats a missing active tab as zero active width and subtracts fixed overflow buttons', () => {
    const plan = planStrip({ containerWidth: 400, activeWidth: null, inactiveMin: 88, inactiveCount: 4, gap: 6 })
    // budget 400; need 370 -> all fit
    expect(plan).toEqual({ showInactive: 4, showOverflow: false })
    // with always-reserved trailing buttons (pane strip: chevron + ⋯)
    const pane = planStrip({ containerWidth: 320, activeWidth: 150, inactiveMin: 88, inactiveCount: 3, gap: 4, overflowWidth: 64 })
    // budget = 320 - 64 - 150 - 4 = 102; fit = floor((102 + 4) / 92) = 1
    expect(pane).toEqual({ showInactive: 1, showOverflow: true })
  })

  it('returns zero inactive when there are none', () => {
    expect(planStrip({ containerWidth: 100, activeWidth: 90, inactiveMin: 88, inactiveCount: 0, gap: 6 })).toEqual({
      showInactive: 0,
      showOverflow: false,
    })
  })

  it('caps inactive tabs below active max', () => {
    expect(TAB_INACTIVE_MAX).toBeLessThan(TAB_ACTIVE_MAX)
  })
})
