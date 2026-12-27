/**
 * Shared split-view geometry rules used by SplitViewLayout (columns) and HeaderBar (column headers),
 * so the header always matches its column.
 *
 * Main pages (Memory, Dashboard, Plugins, Tasks) need at least 50% of the split; shrinking that
 * column into the red hide zone starts at 40%. Chat / Browser and content pages keep 30% / 25%.
 * The persisted split position is the user's base width — callers clamp for DISPLAY only.
 */

export const SPLIT_MIN_PCT = 30
export const SPLIT_MAX_PCT = 70
export const SPLIT_HIDE_THRESHOLD_PCT = 25
export const WIDE_MAIN_PAGE_IDS = new Set(['brain', 'dashboard', 'plugins', 'tracker', 'routines'])
export const WIDE_MAIN_PAGE_MIN_PCT = 50
export const WIDE_MAIN_PAGE_HIDE_THRESHOLD_PCT = 40

/** Live divider position as the user drags it (null when no drag is active). */
export interface SplitDragPosition {
  pct: number | null
  hideSide: 'left' | 'right' | null
}

/**
 * Divider position (%) the split column HEADERS must use: the live drag position while the divider
 * is dragged (unclamped inside a red hide zone, exactly like the columns), otherwise the persisted
 * position clamped to the current columns' range. Keeps header geometry identical to the columns
 * on every mousemove — the headers must not trail the columns with a width transition.
 */
export function headerSplitPosition(
  splitViewPosition: number,
  drag: SplitDragPosition,
  leftId: string | null | undefined,
  rightId: string | null | undefined,
): number {
  if (drag.pct != null) return drag.hideSide ? drag.pct : clampSplitLeftPct(drag.pct, leftId, rightId)
  return clampSplitLeftPct(splitViewPosition, leftId, rightId)
}

export interface SplitRange {
  min: number
  max: number
  leftHideThreshold: number
  rightHideThreshold: number
  leftIsWideMainPage: boolean
  rightIsWideMainPage: boolean
}

export function splitLeftRange(
  leftId: string | null | undefined,
  rightId: string | null | undefined,
): SplitRange {
  const leftWide = !!leftId && WIDE_MAIN_PAGE_IDS.has(leftId)
  const rightWide = !!rightId && WIDE_MAIN_PAGE_IDS.has(rightId)
  return {
    min: leftWide ? WIDE_MAIN_PAGE_MIN_PCT : SPLIT_MIN_PCT,
    max: rightWide ? 100 - WIDE_MAIN_PAGE_MIN_PCT : SPLIT_MAX_PCT,
    leftHideThreshold: leftWide ? WIDE_MAIN_PAGE_HIDE_THRESHOLD_PCT : SPLIT_HIDE_THRESHOLD_PCT,
    rightHideThreshold: rightWide ? WIDE_MAIN_PAGE_HIDE_THRESHOLD_PCT : SPLIT_HIDE_THRESHOLD_PCT,
    leftIsWideMainPage: leftWide,
    rightIsWideMainPage: rightWide,
  }
}

export function clampSplitLeftPct(
  pct: number,
  leftId: string | null | undefined,
  rightId: string | null | undefined,
): number {
  const { min, max } = splitLeftRange(leftId, rightId)
  return Math.max(min, Math.min(Math.max(min, max), pct))
}

/** The page the user is looking at right now: the focused split column's content, or the active tab. */
export function focusedEntityId(s: {
  splitViewActive?: boolean
  splitActiveColumn?: 'left' | 'right'
  splitViewLeftId?: string | null
  splitViewRightId?: string | null
  activeEntityId?: string | null
}): string | null {
  if (!s.splitViewActive) return s.activeEntityId ?? null
  return (s.splitActiveColumn === 'right' ? s.splitViewRightId : s.splitViewLeftId) ?? null
}
