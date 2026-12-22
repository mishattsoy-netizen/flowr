/** Pure helpers for in-chat search (Slice 5k.4). */

/** The header search button appears in chats at least this long. */
export const CHAT_SEARCH_MIN_MESSAGES = 6
export const CHAT_SEARCH_MIN_CHARS = 2500

export interface TextMatch {
  start: number
  end: number
}

/** A chat is "long" enough for the search button when it has many messages or lots of text. */
export function isLongChat(messages: { content?: string }[]): boolean {
  if (messages.length >= CHAT_SEARCH_MIN_MESSAGES) return true
  let chars = 0
  for (const m of messages) {
    chars += (m.content ?? '').length
    if (chars >= CHAT_SEARCH_MIN_CHARS) return true
  }
  return false
}

/** Case-insensitive, non-overlapping plain-substring matches of `query` in `text`. */
export function findMatches(text: string, query: string): TextMatch[] {
  const q = query.trim().toLowerCase()
  if (!q || !text) return []
  const lower = text.toLowerCase()
  const out: TextMatch[] = []
  let from = 0
  while (from <= lower.length - q.length) {
    const idx = lower.indexOf(q, from)
    if (idx < 0) break
    out.push({ start: idx, end: idx + q.length })
    from = idx + q.length
  }
  return out
}
