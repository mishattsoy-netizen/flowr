'use client'

/**
 * One placement rule for every floating popup (menu, picker, dropdown) in the app.
 *
 * Why this exists
 * ---------------
 * Flowr renders "smaller" on macOS through Electron's `webContents.setZoomFactor(pct / 100)`
 * (Settings → Appearance → Interface scale, 90–110%). That shrinks the layout viewport, so panes
 * and columns are much tighter in CSS px than on a wide desktop window. Popups that were rendered
 * *inline* (`position: absolute` inside a column / pane / scroll container that is
 * `overflow: hidden`) were therefore cut off at the column edge instead of floating over the app.
 *
 * The rule: every popup is portaled to `document.body` (outside any clipped / zoomed / transformed
 * ancestor) and positioned with `position: fixed` from its trigger's `getBoundingClientRect()`,
 * clamped to the viewport with an 8px margin, flipping above the trigger when there is no room
 * below, and capped with `maxHeight` + internal scroll when it is taller than the viewport.
 *
 * Coordinate spaces
 * -----------------
 * `setZoomFactor` changes the CSS viewport consistently — `getBoundingClientRect()` and
 * `window.innerWidth/innerHeight` are already in the same CSS px space, so the scale is 1.
 * A CSS `zoom` (or `transform: scale`) on `<html>`/`<body>` is different: rects and fixed offsets
 * live in the *scaled* space while `innerWidth/innerHeight` and `offsetWidth/offsetHeight` are in
 * *layout* space. `rootScale()` measures that factor so the same math stays correct if a root zoom
 * is ever introduced (it is 1 today, so the common path is unchanged).
 */

export const POPUP_MARGIN = 8

/** Attribute every portaled popup carries so outside-click handlers can treat it as "inside". */
export const POPUP_ATTR = 'data-flowr-popup'

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

export interface PlacementInput {
  /** Trigger box in viewport (scaled) px. A zero-size rect at (x, y) works for point anchors. */
  anchor: Rect
  /** The popup's natural size (already in viewport/scaled px). */
  size: Size
  /** Viewport size in the same px space as `anchor` (see `viewportSize()`). */
  viewport: Size
  /** Side to try first. It still flips when the other side has more room. */
  prefer?: 'above' | 'below'
  /** Which edge of the popup lines up with the anchor: `start` = left, `end` = right. */
  align?: 'start' | 'end'
  /** Gap between the trigger and the popup. */
  gap?: number
  /** Minimum distance kept to every viewport edge. */
  margin?: number
}

export interface Placement {
  left: number
  top: number
  side: 'above' | 'below'
  maxHeight: number
  maxWidth: number
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max))

/** Place a popup next to its trigger, inside the viewport. Pure — unit-tested. */
export function placePopup({
  anchor,
  size,
  viewport,
  prefer = 'below',
  align = 'start',
  gap = 6,
  margin = POPUP_MARGIN,
}: PlacementInput): Placement {
  const vw = Math.max(0, viewport.width)
  const vh = Math.max(0, viewport.height)
  const maxWidth = Math.max(0, vw - margin * 2)
  const width = Math.min(Math.max(0, size.width), maxWidth)
  const naturalHeight = Math.max(0, size.height)
  const viewportRoom = Math.max(0, vh - margin * 2)

  const roomBelow = vh - margin - (anchor.bottom + gap)
  const roomAbove = anchor.top - gap - margin

  // Prefer the requested side; flip when the popup does not fit there but fits (or has more room)
  // on the other side.
  let side: 'above' | 'below'
  if (prefer === 'below') {
    side = naturalHeight <= roomBelow || roomBelow >= roomAbove ? 'below' : 'above'
  } else {
    side = naturalHeight <= roomAbove || roomAbove >= roomBelow ? 'above' : 'below'
  }

  let room = side === 'below' ? roomBelow : roomAbove
  // Neither side has room (tiny window, or the trigger is off-screen): float over the viewport and
  // scroll inside instead of rendering a 0px-tall popup.
  if (room < 1) room = viewportRoom
  const maxHeight = Math.max(0, Math.min(viewportRoom, room))
  const height = Math.min(naturalHeight, maxHeight)

  let top = side === 'below' ? anchor.bottom + gap : anchor.top - gap - height
  top = clamp(top, margin, vh - margin - height)

  let left = align === 'end' ? anchor.right - width : anchor.left
  left = clamp(left, margin, vw - margin - width)

  return {
    left: Math.round(left),
    top: Math.round(top),
    side,
    maxHeight: Math.floor(maxHeight),
    maxWidth: Math.floor(maxWidth),
  }
}

/** Clamp an already-computed top-left position so the box stays inside the viewport. */
export function clampToViewport(
  x: number,
  y: number,
  size: Size,
  viewport: Size,
  margin: number = POPUP_MARGIN,
): { left: number; top: number } {
  const width = Math.min(size.width, Math.max(0, viewport.width - margin * 2))
  const height = Math.min(size.height, Math.max(0, viewport.height - margin * 2))
  return {
    left: Math.round(clamp(x, margin, viewport.width - margin - width)),
    top: Math.round(clamp(y, margin, viewport.height - margin - height)),
  }
}

export interface SideSubmenuInput {
  /** The hovered/clicked row inside the parent menu (viewport px). */
  row: Rect
  /** The parent menu panel (viewport px). Falls back to `row` when absent. */
  panel?: Rect | null
  width: number
  height: number
  viewport: Size
  margin?: number
}

/**
 * Side submenu rule used by every menu: overlap the parent panel's edge by 4px and line up with
 * the triggering row's top; flip to the other side when there is no room, clamp vertically.
 */
export function placeSideSubmenu({
  row,
  panel,
  width,
  height,
  viewport,
  margin = POPUP_MARGIN,
}: SideSubmenuInput): { left: number; top: number; side: 'right' | 'left' } {
  const panelLeft = panel ? panel.left : row.left
  const panelRight = panel ? panel.right : row.right
  let left = panelRight - 4
  let side: 'right' | 'left' = 'right'
  if (left + width > viewport.width - margin) {
    left = panelLeft + 4 - width
    side = 'left'
  }
  if (left < margin) {
    left = Math.max(margin, viewport.width - width - margin)
    side = 'right'
  }
  let top = row.top - 4
  if (top + height > viewport.height - margin) top = viewport.height - margin - height
  if (top < margin) top = margin
  return { left: Math.round(left), top: Math.round(top), side }
}

/**
 * Effective scale between layout px and viewport px. 1 with Electron's `setZoomFactor`
 * (the normal case) and with no root zoom; equals the CSS `zoom` on `<html>`/`<body>` if one is
 * ever applied (Chromium reports rects in the scaled space while innerWidth/offsetWidth are not).
 */
export function rootScale(): number {
  if (typeof document === 'undefined' || typeof window === 'undefined') return 1
  let scale = 1
  const read = (el: Element | null): number => {
    if (!el) return 1
    const z = parseFloat(window.getComputedStyle(el).zoom || '1')
    return Number.isFinite(z) && z > 0 ? z : 1
  }
  scale = read(document.documentElement) * read(document.body)
  return Number.isFinite(scale) && scale > 0 ? scale : 1
}

/** Viewport size in the same px space as `getBoundingClientRect()`. */
export function viewportSize(): Size {
  if (typeof window === 'undefined') return { width: 0, height: 0 }
  const scale = rootScale()
  return { width: window.innerWidth * scale, height: window.innerHeight * scale }
}

/** Viewport-space rect of an element. */
export function rectOf(el: Element): Rect {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
}

/**
 * True when the event target is inside a portaled popup (or matches one of `selectors`).
 * Outside-click handlers must use this: a portaled popup is no longer a DOM descendant of the
 * component that owns it, so `rootRef.contains(target)` alone would close the popup on every
 * click inside it.
 */
export function isInsidePopup(target: EventTarget | null, ...selectors: string[]): boolean {
  const el = target as Element | null
  if (!el || typeof el.closest !== 'function') return false
  if (el.closest(`[${POPUP_ATTR}]`)) return true
  return selectors.some((sel) => {
    try {
      return !!el.closest(sel)
    } catch {
      return false
    }
  })
}
