import { describe, expect, it } from 'vitest'
import { clampSplitLeftPct, headerSplitPosition, splitLeftRange } from './splitLayout'

describe('split column geometry', () => {
  it('clamps the persisted position to the columns range (wide main page keeps 50%)', () => {
    expect(clampSplitLeftPct(50, 'note', 'launcher')).toBe(50)
    expect(clampSplitLeftPct(90, 'note', 'launcher')).toBe(70)
    expect(clampSplitLeftPct(10, 'note', 'launcher')).toBe(30)
    expect(clampSplitLeftPct(40, 'dashboard', 'launcher')).toBe(50)
    expect(splitLeftRange('dashboard', 'launcher').leftHideThreshold).toBe(40)
    expect(splitLeftRange('dashboard', 'launcher').rightHideThreshold).toBe(25)
    expect(splitLeftRange('note', 'dashboard').rightHideThreshold).toBe(40)
  })

  it('idle headers use the persisted clamped position', () => {
    expect(headerSplitPosition(50, { pct: null, hideSide: null }, 'note', 'launcher')).toBe(50)
    expect(headerSplitPosition(90, { pct: null, hideSide: null }, 'note', 'launcher')).toBe(70)
    expect(headerSplitPosition(40, { pct: null, hideSide: null }, 'dashboard', 'launcher')).toBe(50)
  })

  it('while dragging the headers follow the live drag position, not the persisted one', () => {
    // persisted position is irrelevant mid-drag — the live pct wins and clamps like the column
    expect(headerSplitPosition(50, { pct: 42, hideSide: null }, 'note', 'launcher')).toBe(42)
    expect(headerSplitPosition(50, { pct: 10, hideSide: null }, 'note', 'launcher')).toBe(30)
    expect(headerSplitPosition(50, { pct: 55, hideSide: null }, 'dashboard', 'launcher')).toBe(55)
  })

  it('inside the red hide zone the live position is unclamped (same as the columns)', () => {
    expect(headerSplitPosition(50, { pct: 12, hideSide: 'left' }, 'note', 'chat')).toBe(12)
    expect(headerSplitPosition(50, { pct: 96, hideSide: 'right' }, 'note', 'chat')).toBe(96)
  })
})
