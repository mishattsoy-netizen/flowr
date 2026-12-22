/** Pure layout/truncation helpers for the chat prompt rail (right-side mini-map of user prompts). */

export const PROMPT_TOOLTIP_MAX_CHARS = 140
/** Top/bottom inset of marks inside the rail. */
export const PROMPT_RAIL_PAD = 4
/** Minimum vertical distance between two mark centres (also the hit-target height). */
export const PROMPT_RAIL_MIN_GAP = 8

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

/**
 * Map marks (0..1 fractions of the scroll content) onto rail pixels `0..height`, keeping at least
 * `minGap` px between neighbours. Fractions are sorted; the result stays inside [pad, height - pad].
 */
export function layoutMarks(
  fractions: number[],
  height: number,
  pad: number = PROMPT_RAIL_PAD,
  minGap: number = PROMPT_RAIL_MIN_GAP,
): number[] {
  const n = fractions.length
  if (n === 0) return []
  const usable = Math.max(0, height - 2 * pad)
  const order = fractions.map((f, i) => ({ f: Math.max(0, Math.min(1, f)), i })).sort((a, b) => a.f - b.f)
  const ys = order.map(({ f }) => pad + f * usable)
  for (let k = 1; k < n; k++) ys[k] = Math.max(ys[k], ys[k - 1] + minGap)
  const maxY = height - pad
  if (ys[n - 1] > maxY) {
    ys[n - 1] = maxY
    for (let k = n - 2; k >= 0; k--) ys[k] = Math.min(ys[k], ys[k + 1] - minGap)
  }
  if (ys[0] < pad) {
    ys[0] = pad
    for (let k = 1; k < n; k++) ys[k] = Math.max(ys[k], ys[k - 1] + minGap)
  }
  const out = new Array<number>(n)
  for (let k = 0; k < n; k++) out[order[k].i] = ys[k]
  return out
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
