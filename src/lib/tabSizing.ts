/**
 * Header tab sizing (Slice 5m.7a4). Pure helpers used by both the main header tabs
 * (`HeaderBar`) and the pane strip (`PaneTabStrip`):
 *  - the active tab keeps its full title (up to a cap, then the title fades);
 *  - inactive tabs share the remaining space equally (CSS `flex: 1 1 0%`, grow to a cap);
 *  - when even the minimum inactive width no longer fits, extra tabs collapse into the
 *    overflow chevron instead of squeezing below a readable size.
 */

export const TAB_FONT_PX = 7.4 // ~ avg char width at 13.5px font-medium
export const TAB_SIDE_PAD = 14 // paddingLeft 10 + paddingRight 4
export const TAB_ICON_W = 15
export const TAB_GAP = 6
export const TAB_CTRL_W = 22 // in-tab control button (options / read-edit / close)
export const TAB_MIN_W = 88
export const TAB_INACTIVE_MAX = 200
export const TAB_ACTIVE_MAX = 280

export function estimateTabWidth(
  titleLen: number,
  opts: { controls?: number; close?: boolean; max?: number; min?: number } = {},
): number {
  const { controls = 0, close = true, max = TAB_ACTIVE_MAX, min = TAB_MIN_W } = opts
  const chrome = TAB_SIDE_PAD + TAB_ICON_W + TAB_GAP + (controls + (close ? 1 : 0)) * TAB_CTRL_W
  const raw = chrome + Math.max(24, Math.max(0, titleLen) * TAB_FONT_PX)
  return Math.max(min, Math.min(max, Math.ceil(raw)))
}

export interface StripPlanInput {
  /** Width of the clipping row that holds the tabs (px). */
  containerWidth: number
  /** Estimated width of the active tab/chip; null when the active view isn't one of the tabs. */
  activeWidth: number | null
  /** Minimum readable width for an inactive tab. */
  inactiveMin: number
  /** How many inactive tabs exist (including an inactive Focus chip when shown). */
  inactiveCount: number
  gap: number
  /**
   * Width of controls that sit outside the clipping row and are always reserved.
   * Leave 0 when you measure the clipping row itself (buttons outside it already excluded).
   */
  overflowWidth?: number
}

export interface StripPlanResult {
  /** How many inactive tabs fit (render these; the rest go to the overflow menu). */
  showInactive: number
  /** True when some inactive tabs didn't fit. */
  showOverflow: boolean
}

/** Decide how many inactive tabs fit next to the active one. */
export function planStrip(input: StripPlanInput): StripPlanResult {
  const { containerWidth, activeWidth, inactiveMin, inactiveCount, gap, overflowWidth = 0 } = input
  if (inactiveCount <= 0) return { showInactive: 0, showOverflow: false }
  const budget = Math.max(0, containerWidth - overflowWidth - (activeWidth ?? 0) - (activeWidth ? gap : 0))
  const allNeed = inactiveCount * inactiveMin + (inactiveCount - 1) * gap
  if (allNeed <= budget) return { showInactive: inactiveCount, showOverflow: false }
  const fit = Math.max(0, Math.floor((budget + gap) / (inactiveMin + gap)))
  if (fit >= inactiveCount) return { showInactive: inactiveCount, showOverflow: false }
  return { showInactive: fit, showOverflow: true }
}
