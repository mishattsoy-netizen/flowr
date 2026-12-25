/**
 * In-memory scroll memory for the app session.
 *
 * Long pages (chats, notes) are torn down when you switch away and rebuilt on return, which reset
 * them to their default position. This module keeps where the reader was, keyed by a stable id:
 *
 * - Plain pixel offsets (`saveScrollPosition` / `getScrollPosition`) for documents whose content is
 *   stable between visits (notes).
 * - Chat anchors (`saveChatScroll` / `getChatScroll`) for chats: the first message visible at the
 *   viewport top plus its offset from the top edge. Restoring by message (not by pixel) means new
 *   replies that arrived while away cannot shift what the reader was looking at. No stored anchor
 *   means "open at the latest turn".
 *
 * Nothing here is persisted to disk; it lives as long as the app window does.
 */

export interface ChatScrollAnchor {
  messageId: string
  /** Distance in px from the scroller's top edge to the anchor message's top edge (negative = the
   *  message starts slightly above the viewport, which happens after a partial scroll). */
  offset: number
}

const positions = new Map<string, number>()
const chatAnchors = new Map<string, ChatScrollAnchor>()

export function getScrollPosition(key: string): number | null {
  const value = positions.get(key)
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

/** Saves a pixel offset; an offset at/near the top means the default position, so the entry is dropped. */
export function saveScrollPosition(key: string, top: number): void {
  if (!Number.isFinite(top) || top < 1) {
    positions.delete(key)
    return
  }
  positions.set(key, Math.round(top))
}

export function clearScrollPosition(key: string): void {
  positions.delete(key)
}

export function getChatScroll(chatId: string): ChatScrollAnchor | null {
  return chatAnchors.get(chatId) ?? null
}

export function saveChatScroll(chatId: string, anchor: ChatScrollAnchor): void {
  chatAnchors.set(chatId, anchor)
}

/** Drops the anchor: the chat will open at its latest turn again. */
export function clearChatScroll(chatId: string): void {
  chatAnchors.delete(chatId)
}

export interface SettleOptions {
  /** Give up after this many ms even if layout never settles. */
  maxMs?: number
  /** Number of consecutive frames the target must hold before the loop stops. */
  stableFrames?: number
  /** Called once when the loop ends (settled, timed out or cancelled). */
  onDone?: () => void
}

/**
 * Re-applies a scroll target over the next animation frames while late layout (images, fonts, code
 * blocks) settles. `apply` positions the scroller and returns true when the target currently
 * holds. Returns a cancel function; cancel any in-flight restore on user input.
 */
export function settleScroll(
  getScroller: () => HTMLElement | null,
  apply: (scroller: HTMLElement) => boolean,
  opts: SettleOptions = {},
): () => void {
  const maxMs = opts.maxMs ?? 700
  const stableFrames = opts.stableFrames ?? 3
  let cancelled = false
  let raf = 0
  let stable = 0
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const finish = () => {
    if (cancelled) return
    cancelled = true
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    opts.onDone?.()
  }
  const tick = () => {
    raf = 0
    if (cancelled) return
    const el = getScroller()
    if (!el) {
      finish()
      return
    }
    const holds = apply(el)
    stable = holds ? stable + 1 : 0
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if ((holds && stable >= stableFrames) || now - t0 >= maxMs) {
      finish()
      return
    }
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  return () => {
    cancelled = true
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }
}
