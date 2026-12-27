import { describe, expect, it } from 'vitest'
import {
  POPUP_MARGIN,
  clampToViewport,
  isInsidePopup,
  placePopup,
  placeSideSubmenu,
  rootScale,
  type Rect,
} from './popupPosition'

const rect = (left: number, top: number, width: number, height: number): Rect => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
})

const VIEWPORT = { width: 1000, height: 700 }

describe('placePopup', () => {
  it('opens below the trigger, left-aligned, with an 8px margin', () => {
    const p = placePopup({
      anchor: rect(100, 100, 32, 32),
      size: { width: 240, height: 200 },
      viewport: VIEWPORT,
      gap: 6,
    })
    expect(p.side).toBe('below')
    expect(p.left).toBe(100)
    expect(p.top).toBe(138)
    expect(p.maxHeight).toBe(700 - POPUP_MARGIN - 138)
    expect(p.maxWidth).toBe(1000 - POPUP_MARGIN * 2)
  })

  it('flips above the trigger when there is no room below and more room above', () => {
    const p = placePopup({
      anchor: rect(100, 600, 32, 32), // 600..632, only 60px below
      size: { width: 240, height: 200 },
      viewport: VIEWPORT,
      gap: 6,
    })
    expect(p.side).toBe('above')
    expect(p.top).toBe(600 - 6 - 200)
    expect(p.maxHeight).toBe(600 - 6 - POPUP_MARGIN)
  })

  it('keeps the preferred side when neither side fits but the preferred one has more room', () => {
    const p = placePopup({
      anchor: rect(100, 300, 32, 32),
      size: { width: 200, height: 600 },
      viewport: VIEWPORT,
      prefer: 'below',
    })
    expect(p.side).toBe('below')
    expect(p.maxHeight).toBe(700 - POPUP_MARGIN - (332 + 6))
    // Taller than the room → capped, so the popup scrolls internally instead of overflowing.
    expect(p.top + p.maxHeight).toBe(700 - POPUP_MARGIN)
  })

  it('flips to below when the trigger is near the top and the popup prefers above', () => {
    const p = placePopup({
      anchor: rect(400, 40, 32, 32),
      size: { width: 288, height: 260 },
      viewport: VIEWPORT,
      prefer: 'above',
      align: 'end',
    })
    expect(p.side).toBe('below')
    expect(p.top).toBe(72 + 6)
    expect(p.left).toBe(400 + 32 - 288)
  })

  it('clamps horizontally: end-aligned near the right edge and start-aligned near the left edge', () => {
    const end = placePopup({
      anchor: rect(970, 100, 40, 32), // right edge at 1010 — off-screen trigger
      size: { width: 424, height: 200 },
      viewport: VIEWPORT,
      align: 'end',
    })
    expect(end.left).toBe(1000 - POPUP_MARGIN - 424)

    const start = placePopup({
      anchor: rect(2, 100, 40, 32),
      size: { width: 240, height: 200 },
      viewport: VIEWPORT,
    })
    expect(start.left).toBe(POPUP_MARGIN)
  })

  it('shrinks the width to the viewport when the popup is wider than the window', () => {
    const p = placePopup({
      anchor: rect(10, 100, 40, 32),
      size: { width: 500, height: 100 },
      viewport: { width: 360, height: 640 },
    })
    expect(p.maxWidth).toBe(360 - POPUP_MARGIN * 2)
    expect(p.left).toBe(POPUP_MARGIN)
  })

  it('floats over the viewport with internal scroll when neither side has any room', () => {
    const p = placePopup({
      anchor: rect(100, -50, 40, 20), // trigger above the viewport
      size: { width: 240, height: 300 },
      viewport: { width: 1000, height: 500 },
    })
    expect(p.maxHeight).toBe(500 - POPUP_MARGIN * 2)
    expect(p.top).toBe(POPUP_MARGIN)
  })
})

describe('clampToViewport', () => {
  it('keeps a box inside the viewport with the given margin', () => {
    expect(clampToViewport(950, 690, { width: 200, height: 100 }, VIEWPORT, 12)).toEqual({ left: 788, top: 588 })
    expect(clampToViewport(-20, 4, { width: 200, height: 100 }, VIEWPORT, 12)).toEqual({ left: 12, top: 12 })
  })
})

describe('placeSideSubmenu', () => {
  const panel = rect(100, 100, 200, 300)

  it('opens to the right of the parent panel, aligned with the row top', () => {
    const p = placeSideSubmenu({ row: rect(110, 140, 180, 30), panel, width: 180, height: 100, viewport: VIEWPORT })
    expect(p).toEqual({ left: 296, top: 136, side: 'right' })
  })

  it('flips to the left when there is no room on the right', () => {
    const nearRight = rect(800, 100, 200, 300)
    const p = placeSideSubmenu({ row: rect(810, 140, 180, 30), panel: nearRight, width: 180, height: 100, viewport: VIEWPORT })
    expect(p.side).toBe('left')
    expect(p.left).toBe(800 + 4 - 180)
  })

  it('clamps vertically inside the viewport', () => {
    const p = placeSideSubmenu({ row: rect(110, 680, 180, 30), panel, width: 180, height: 120, viewport: VIEWPORT })
    expect(p.top).toBe(700 - POPUP_MARGIN - 120)
  })
})

describe('isInsidePopup', () => {
  const el = (matches: string[]) => ({ closest: (sel: string) => (matches.includes(sel) ? {} : null) }) as unknown as Element

  it('treats a node inside a portaled popup as inside', () => {
    expect(isInsidePopup(el(['[data-flowr-popup]']))).toBe(true)
    expect(isInsidePopup(el([]))).toBe(false)
    expect(isInsidePopup(null)).toBe(false)
  })

  it('accepts extra selectors', () => {
    expect(isInsidePopup(el(['[data-add-memory-menu]']), '[data-add-memory-menu]')).toBe(true)
    expect(isInsidePopup(el([]), '[data-add-memory-menu]')).toBe(false)
  })
})

describe('rootScale', () => {
  it('is 1 without a document (node tests) and never throws', () => {
    expect(rootScale()).toBe(1)
  })
})
