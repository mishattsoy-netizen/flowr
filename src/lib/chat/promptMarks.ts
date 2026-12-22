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

/** Bar width in px for a prompt of `textLength` characters (longer prompt = longer line). */
export function markWidth(textLength: number, maxLength: number, hovered: boolean, active: boolean): number {
  const ratio = maxLength > 0 ? Math.max(0, Math.min(1, textLength / maxLength)) : 0
  const base = 6 + 8 * ratio
  return Math.round(Math.min(17, base + (hovered ? 2 : 0) + (active ? 3 : 0)))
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
