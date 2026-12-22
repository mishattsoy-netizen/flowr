/** Pure layout/truncation helpers for the chat prompt rail (right-side mini-map of user prompts). */

export const PROMPT_TOOLTIP_MAX_CHARS = 140
/** Top/bottom inset of marks inside the rail. */
export const PROMPT_RAIL_PAD = 4
/** Fixed visual gap between stacked lines. */
export const PROMPT_RAIL_GAP = 5
/** Line thickness. */
export const PROMPT_RAIL_BAR = 2

/** Flat one-line tooltip text, capped at `maxChars` with an ellipsis. */
export function promptTooltipText(text: string, maxChars: number = PROMPT_TOOLTIP_MAX_CHARS): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= maxChars) return flat
  return flat.slice(0, maxChars).trimEnd() + '…'
}

/** Chat column narrower than this (split view) switches the rail to the dot strip. */
export const PROMPT_RAIL_BARS_MIN_WIDTH = 640
/** Chat column narrower than this hides the rail entirely. */
export const PROMPT_RAIL_HIDE_BELOW_WIDTH = 380
/** Dot strip metrics (narrow/split mode): 3px dots with a 4px gap, 8px from the window edge. */
export const PROMPT_RAIL_DOT = 3
export const PROMPT_RAIL_DOT_GAP = 4
export const PROMPT_RAIL_DOT_PAD = 3
export const PROMPT_RAIL_DOTS_RIGHT_OFFSET = 8

/** Width of a dot in the compact strip (uniform 3px; active +2; hovered +2, neighbour +1; cap 6). */
export function railDotSize(index: number, activeIndex: number, hoverIndex: number | null): number {
  let s = PROMPT_RAIL_DOT
  if (index === activeIndex) s += 2
  if (hoverIndex !== null) {
    const d = Math.abs(index - hoverIndex)
    if (d === 0) s += 2
    else if (d === 1) s += 1
  }
  return Math.min(6, s)
}

/** Uniform line width for every unfocused, unhovered mark. */
export const PROMPT_RAIL_BASE = 8
/** Extra width for the active (focused) prompt. */
export const PROMPT_RAIL_ACTIVE_BONUS = 4
/** Extra width for the line under the pointer; neighbours grow by less (cards effect). */
export const PROMPT_RAIL_HOVER_BONUS = 6
export const PROMPT_RAIL_NEIGHBOR_BONUS = [3, 1] as const
export const PROMPT_RAIL_MAX_WIDTH = 18

/**
 * Width of one rail line. Every line is the same base width; the active prompt is wider; the
 * hovered line grows the most and its neighbours grow a little less (distance 1 → +3, 2 → +1)
 * so moving up and down the strip feels like a cover-flow of cards.
 */
export function railMarkWidth(index: number, activeIndex: number, hoverIndex: number | null): number {
  let w = PROMPT_RAIL_BASE
  if (index === activeIndex) w += PROMPT_RAIL_ACTIVE_BONUS
  if (hoverIndex !== null) {
    const d = Math.abs(index - hoverIndex)
    if (d === 0) w += PROMPT_RAIL_HOVER_BONUS
    else if (d <= PROMPT_RAIL_NEIGHBOR_BONUS.length) w += PROMPT_RAIL_NEIGHBOR_BONUS[d - 1]
  }
  return Math.min(PROMPT_RAIL_MAX_WIDTH, Math.round(w))
}

export interface RailStack {
  /** Centre y of each line, in rail px (index = prompt order). */
  ys: number[]
  /** Total height of the stack. */
  height: number
  /** Gap actually used between lines (5px unless the strip had to compress to fit `maxHeight`). */
  gap: number
}

/**
 * Even stack of lines: `gap` px of air between every pair (5px by default), bar thickness 2px,
 * `pad` px above the first and below the last line. When `count` doesn't fit into `maxHeight`
 * the gap shrinks evenly (never below 1px) so the strip stays inside the rail.
 */
export function stackMarks(
  count: number,
  maxHeight: number,
  gap: number = PROMPT_RAIL_GAP,
  pad: number = PROMPT_RAIL_PAD,
  bar: number = PROMPT_RAIL_BAR,
): RailStack {
  if (count <= 0) return { ys: [], height: 0, gap }
  const fit = (g: number) => 2 * pad + count * bar + Math.max(0, count - 1) * g
  let g = gap
  if (fit(g) > maxHeight) g = count > 1 ? Math.max(1, Math.floor((maxHeight - 2 * pad - count * bar) / (count - 1))) : g
  const pitch = bar + g
  const ys: number[] = []
  for (let i = 0; i < count; i++) ys.push(pad + bar / 2 + i * pitch)
  return { ys, height: fit(g), gap: g }
}

/**
 * The prompt currently being read: the last prompt whose TOP edge is at/above the focus line (in
 * content px). Switching happens exactly when the next prompt bubble crosses the top of the
 * viewport; before the first prompt reaches the line the first prompt is active. -1 when empty.
 */
export function promptAtScroll(tops: number[], focus: number): number {
  if (tops.length === 0) return -1
  let idx = 0
  for (let i = 0; i < tops.length; i++) {
    if (tops[i] <= focus) idx = i
    else break
  }
  return idx
}
