/**
 * Unified fullscreen header tab order (documents + chat sessions mixed in one persisted list).
 * Keys: `doc:<entityId>` for document tabs, `chat:<sessionKey>` for chat session tabs.
 *
 * The stored list is a preference: stale keys (closed tabs / removed chats / main pages) are
 * dropped on read, and any currently open tab missing from the list is appended afterwards —
 * documents first, then chats — so the display is always complete.
 */

export const HEADER_DOC_PREFIX = 'doc:'
export const HEADER_CHAT_PREFIX = 'chat:'
export const MAIN_PAGE_IDS = ['dashboard', 'chat', 'tracker', 'plugins', 'brain', 'routines', 'browser'] as const

export function isMainPageId(id: string | null | undefined): boolean {
  return !!id && (MAIN_PAGE_IDS as readonly string[]).includes(id)
}

export function docHeaderKey(id: string): string {
  return HEADER_DOC_PREFIX + id
}

export function chatHeaderKey(key: string): string {
  return HEADER_CHAT_PREFIX + key
}

export function parseHeaderKey(key: string): { kind: 'doc' | 'chat'; id: string } | null {
  if (key.startsWith(HEADER_DOC_PREFIX)) {
    const id = key.slice(HEADER_DOC_PREFIX.length)
    return id ? { kind: 'doc', id } : null
  }
  if (key.startsWith(HEADER_CHAT_PREFIX)) {
    const id = key.slice(HEADER_CHAT_PREFIX.length)
    return id ? { kind: 'chat', id } : null
  }
  return null
}

/**
 * Build the displayed fullscreen tab order: stored keys (only those still open, deduped) in
 * order, then unknown open keys appended — docs in `docIds` order, then chats in `chatKeys` order.
 */
export function buildHeaderOrder(stored: string[], docIds: string[], chatKeys: string[]): string[] {
  const docs = Array.from(new Set(docIds.filter((id) => !!id && !isMainPageId(id)).map(docHeaderKey)))
  const chats = Array.from(new Set(chatKeys.filter((k) => !!k).map(chatHeaderKey)))
  const open = new Set<string>([...docs, ...chats])
  const out: string[] = []
  const seen = new Set<string>()
  for (const key of stored) {
    if (typeof key !== 'string' || seen.has(key) || !open.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  for (const key of docs) {
    if (seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  for (const key of chats) {
    if (seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  return out
}

/** Move `fromKey` to the position of `toKey` (no-op when either key is missing or equal). */
export function moveHeaderKey(order: string[], fromKey: string, toKey: string): string[] {
  if (fromKey === toKey) return order
  const a = order.indexOf(fromKey)
  const b = order.indexOf(toKey)
  if (a < 0 || b < 0 || a === b) return order
  const next = [...order]
  next.splice(a, 1)
  next.splice(b, 0, fromKey)
  return next
}

/** Document ids in the relative order of a unified header order. */
export function docIdsFromHeaderOrder(order: string[], knownDocIds: string[]): string[] {
  const known = new Set(knownDocIds)
  const out: string[] = []
  for (const key of order) {
    const parsed = parseHeaderKey(key)
    if (parsed?.kind === 'doc' && known.has(parsed.id) && !out.includes(parsed.id)) out.push(parsed.id)
  }
  for (const id of knownDocIds) if (!out.includes(id)) out.push(id)
  return out
}

/** Chat session keys in the relative order of a unified header order. */
export function chatKeysFromHeaderOrder(order: string[], knownChatKeys: string[]): string[] {
  const known = new Set(knownChatKeys)
  const out: string[] = []
  for (const key of order) {
    const parsed = parseHeaderKey(key)
    if (parsed?.kind === 'chat' && known.has(parsed.id) && !out.includes(parsed.id)) out.push(parsed.id)
  }
  for (const key of knownChatKeys) if (!out.includes(key)) out.push(key)
  return out
}
