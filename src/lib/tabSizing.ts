/**
 * Header / strip tab sizing (Slice 5m.7a5). Pure helpers shared by the main header tabs, the pane
 * strip and the chat session tabs:
 *
 *  - every tab has a natural width (title + chrome, capped) and a minimum width of ONE character
 *    (icon + 1 char + its buttons);
 *  - the active tab keeps its natural width (only shrinking when the strip itself is narrower);
 *  - inactive tabs keep their own natural width when it fits — short names don't shrink — and when
 *    space is short, the longest ones share one cap level (water-fill) so a long multi-word title
 *    fades but still shows more than a short-named tab;
 *  - inactive tabs whose one-character minimum no longer fits are hidden into the overflow menu.
 */

export const TAB_FONT_PX = 8.8 // ~ avg char width at the 15px tab font
export const TAB_SIDE_PAD = 15 // paddingLeft 10 + paddingRight 5 (uniform 5px inset around 22px buttons in a 32px chip)
export const TAB_ICON_W = 18 // matches sidebar row icons
export const TAB_GAP = 6
export const TAB_CTRL_W = 22 // in-tab square button (options / close)
export const TAB_MAX_ACTIVE = 280
export const TAB_MAX_INACTIVE = 200
export const TAB_MIN_CHARS = 1

export function estimateTabWidth(
  titleLen: number,
  opts: { controls?: number; close?: boolean; max?: number } = {},
): number {
  const { controls = 0, close = true, max = TAB_MAX_INACTIVE } = opts
  const buttons = controls + (close ? 1 : 0)
  const chrome = TAB_SIDE_PAD + TAB_ICON_W + TAB_GAP + (buttons > 0 ? TAB_GAP : 0) + buttons * TAB_CTRL_W + Math.max(0, buttons - 1) * 4
  const raw = chrome + Math.max(0, titleLen) * TAB_FONT_PX
  return Math.min(max, Math.ceil(raw))
}

/** Minimum width of a tab: icon + controls + ONE character of title ("…" should never be needed).
 *  `chars: 0` — icon-only minimum for tight strips (split workspace header) so more tabs stay visible
 *  before they collapse into the "More tabs" menu. */
export function minTabWidth(opts: { controls?: number; close?: boolean; chars?: number } = {}): number {
  const { chars = TAB_MIN_CHARS, ...rest } = opts
  return estimateTabWidth(chars, { ...rest, max: Number.MAX_SAFE_INTEGER })
}

export interface TabLayoutItem {
  key: string
  /** Width the tab wants (title + chrome, capped). */
  natural: number
  /** Minimum width (one character of title). */
  min: number
  active?: boolean
}

export interface TabLayoutResult {
  widths: Record<string, number>
  /** Keys to render, in the original item order. */
  visible: string[]
  /** Keys that didn't fit even at their one-character minimum, in the original item order. */
  hidden: string[]
}

export function layoutTabs(containerWidth: number, items: TabLayoutItem[], gap: number): TabLayoutResult {
  const widths: Record<string, number> = {}
  const visible: string[] = []
  const hidden: string[] = []
  const width = Math.max(0, containerWidth)
  const activeItems = items.filter((i) => i.active)
  const inactiveItems = items.filter((i) => !i.active)

  // Active items keep their natural width; only a container narrower than the tab shrinks them.
  let used = 0
  for (const a of activeItems) {
    const gapW = used > 0 ? gap : 0
    const w = Math.max(0, Math.floor(Math.min(a.natural, width - used - gapW)))
    widths[a.key] = w
    visible.push(a.key)
    used += gapW + w
  }

  // Greedy include inactive tabs while their one-character minimum fits; the rest are hidden.
  const included: TabLayoutItem[] = []
  for (const it of inactiveItems) {
    const gapW = used > 0 ? gap : 0
    if (used + gapW + it.min <= width) {
      included.push(it)
      used += gapW + it.min
    } else {
      hidden.push(it.key)
    }
  }

  if (included.length > 0) {
    const gaps = gap * (included.length - 1 + (activeItems.length > 0 ? 1 : 0))
    const activeSum = activeItems.reduce((s, a) => s + (widths[a.key] ?? 0), 0)
    const budget = Math.max(0, width - gaps - activeSum)
    // Water-fill: short tabs keep their natural width, the longest ones share one cap level.
    const nats = included.map((it) => it.natural).sort((a, b) => a - b)
    let level = 0
    let prefix = 0
    for (let i = 0; i < nats.length; i++) {
      const cnt = nats.length - i
      const avg = (budget - prefix) / cnt
      if (avg <= nats[i]) {
        level = avg
        break
      }
      prefix += nats[i]
      level = nats[i]
    }
    for (const it of included) {
      const capped = Math.min(it.natural, Math.floor(level))
      widths[it.key] = Math.max(Math.min(it.natural, it.min), capped)
      visible.push(it.key)
    }
  }

  const order = new Map(items.map((it, i) => [it.key, i]))
  visible.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
  return { widths, visible, hidden }
}
