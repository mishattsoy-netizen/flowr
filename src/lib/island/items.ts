/**
 * Sidebar activity island — pure item model (Slice 5i.2).
 *
 * Turns the client's per-chat session map + the chat list into the ordered list
 * of things the island can show. Pure and React-free so it can be unit-tested.
 * Priority order matches docs/dynamic-island-scope.md §2:
 *   approval → input → error → running → ready
 * (interrupted journals join the error priority in 5i.5 via the inbox endpoint.)
 */

export type IslandItemKind = 'approval' | 'input' | 'error' | 'running' | 'ready'

/**
 * Error title the chat store stamps on a session whose unfinished turn journal was
 * recovered after a crash/quit. Such rows are "interrupted" failures for the island:
 * they stay visible while fresh, then drop out after {@link ISLAND_FAILURE_MAX_AGE_MS}.
 */
export const INTERRUPTED_ERROR_TITLE = 'Interrupted reply'

/** Failed / interrupted rows older than this are hidden from the island. */
export const ISLAND_FAILURE_MAX_AGE_MS = 24 * 60 * 60 * 1000

/** Item status the island uses for a recovered (crash/quit) interrupted turn. */
export const ISLAND_STATUS_INTERRUPTED = 'interrupted'

/** Structural subset of ChatSessionState the island needs. */
export interface IslandSession {
  key: string
  chatId: string | null
  mode: 'new' | 'temp' | 'chat'
  isStreaming: boolean
  isCompressing?: boolean
  status: string | null
  waitingApproval: boolean
  unread: boolean
  error: { title?: string; message?: string } | null
  stopping?: boolean
  updatedAt?: number
}

/** Structural subset of ChatSummary the island needs. */
export interface IslandConversation {
  id: string
  title: string
  needs_input?: boolean
  error_pending?: boolean
  /** ISO timestamp of the last change (ChatSummary.updated). */
  updated?: string
}

export interface IslandItem {
  /** Stable per chat (or per session key for unsaved new/temp chats). Kind is separate so it can change. */
  id: string
  kind: IslandItemKind
  /** Lower = shown first. */
  priority: number
  chatId: string | null
  sessionKey: string | null
  title: string
  detail: string
  status: string | null
  updatedAt: number
}

export const ISLAND_PRIORITY: Record<IslandItemKind, number> = {
  approval: 1,
  input: 2,
  error: 3,
  running: 4,
  ready: 5,
}

/** Kinds that should pull the island open on their own (needs the user or stuck). */
export function isAttentionKind(kind: IslandItemKind): boolean {
  return kind === 'approval' || kind === 'input' || kind === 'error'
}

function titleFor(
  chatId: string | null,
  session: IslandSession | null,
  titles: Map<string, string>,
): string {
  if (chatId) {
    const t = titles.get(chatId)
    if (t && t.trim()) return t.trim()
  }
  if (session?.mode === 'new') return 'New chat'
  if (session?.mode === 'temp') return 'Temp chat'
  return chatId ? 'Untitled chat' : 'Chat'
}

function parseTime(iso: string | undefined): number {
  if (!iso) return 0
  const t = Date.parse(iso)
  return Number.isFinite(t) ? t : 0
}

function runningDetail(session: IslandSession): string {
  const status = session.status?.trim()
  if (status) return status
  return session.isCompressing ? 'Compressing conversation…' : 'Working…'
}

function errorDetail(error: IslandSession['error']): string {
  const msg = error?.message?.trim()
  if (msg) return msg
  const title = error?.title?.trim()
  return title || 'The last reply failed'
}

/**
 * A chat whose turn just finished while the user was looking somewhere else
 * (client-side epilogue: `unread` only flips on a chat switch, not on leaving
 * the chat view for another page). Title may be empty until the chat list catches up.
 */
export interface IslandReadyChat {
  id: string
  title?: string
  updatedAt?: number
}

export function buildIslandItems(input: {
  sessions: Record<string, IslandSession>
  conversations: IslandConversation[]
  readyChats?: IslandReadyChat[]
}): IslandItem[] {
  const titles = new Map<string, string>()
  for (const c of input.conversations) titles.set(c.id, c.title)

  const items: IslandItem[] = []
  const covered = new Set<string>()

  for (const session of Object.values(input.sessions)) {
    const chatId = session.chatId
    const itemId = chatId ?? session.key
    const title = titleFor(chatId, session, titles)
    const updatedAt = session.updatedAt ?? 0
    const base = { id: itemId, chatId, sessionKey: session.key, title, updatedAt }

    // Optimistic Stop in flight — the row disappears right away.
    if (session.stopping && !session.isStreaming) continue

    if (session.isStreaming) {
      if (session.waitingApproval) {
        items.push({ ...base, kind: 'approval', priority: ISLAND_PRIORITY.approval, detail: 'Waiting for your approval', status: session.status })
      } else {
        items.push({ ...base, kind: 'running', priority: ISLAND_PRIORITY.running, detail: runningDetail(session), status: session.status })
      }
      if (chatId) covered.add(chatId)
      continue
    }

    if (session.error) {
      const interrupted = session.error.title?.trim() === INTERRUPTED_ERROR_TITLE
      items.push({
        ...base,
        kind: 'error',
        priority: ISLAND_PRIORITY.error,
        detail: errorDetail(session.error),
        status: interrupted ? ISLAND_STATUS_INTERRUPTED : session.status,
      })
      if (chatId) covered.add(chatId)
      continue
    }

    if (session.unread) {
      items.push({ ...base, kind: 'ready', priority: ISLAND_PRIORITY.ready, detail: 'Reply ready', status: null })
      if (chatId) covered.add(chatId)
    }
  }

  for (const conv of input.conversations) {
    // A live/errored session already owns this chat's row.
    if (covered.has(conv.id)) continue
    const base = {
      id: conv.id,
      chatId: conv.id,
      sessionKey: null,
      title: conv.title?.trim() || 'Untitled chat',
      status: null,
      updatedAt: parseTime(conv.updated),
    }
    if (conv.needs_input) {
      items.push({ ...base, kind: 'input', priority: ISLAND_PRIORITY.input, detail: 'Needs your answer' })
    } else if (conv.error_pending) {
      items.push({ ...base, kind: 'error', priority: ISLAND_PRIORITY.error, detail: 'Last reply failed' })
    }
  }

  for (const ready of input.readyChats ?? []) {
    if (covered.has(ready.id) || items.some((i) => i.id === ready.id)) continue
    const title = titles.get(ready.id)?.trim() || ready.title?.trim() || 'Untitled chat'
    items.push({
      id: ready.id,
      kind: 'ready',
      priority: ISLAND_PRIORITY.ready,
      chatId: ready.id,
      sessionKey: null,
      title,
      detail: 'Reply ready',
      status: null,
      updatedAt: ready.updatedAt ?? 0,
    })
  }

  items.sort((a, b) => a.priority - b.priority || b.updatedAt - a.updatedAt || a.title.localeCompare(b.title))
  return items
}

/**
 * True when a failed or interrupted island row is older than `maxAgeMs`.
 * Running / queued / awaiting / completed rows never expire (only failures do).
 * A failure with no timestamp (0 / unknown) is kept — we never hide what we cannot date.
 */
export function isStaleIslandFailure(
  item: IslandItem,
  now: number,
  maxAgeMs: number = ISLAND_FAILURE_MAX_AGE_MS,
): boolean {
  const status = (item.status ?? '').trim().toLowerCase()
  const failed = item.kind === 'error' || status === 'error' || status === ISLAND_STATUS_INTERRUPTED
  if (!failed) return false
  if (!Number.isFinite(item.updatedAt) || item.updatedAt <= 0) return false
  return now - item.updatedAt > maxAgeMs
}

/** Drop failed / interrupted island rows that are older than `maxAgeMs` (default 24h). */
export function filterStaleIslandFailures(
  items: IslandItem[],
  now: number,
  maxAgeMs: number = ISLAND_FAILURE_MAX_AGE_MS,
): IslandItem[] {
  return items.filter((item) => !isStaleIslandFailure(item, now, maxAgeMs))
}

/** Top N rows for the expanded card + how many are hidden. */
export function topIslandItems(items: IslandItem[], limit = 3): { shown: IslandItem[]; more: number } {
  const shown = items.slice(0, Math.max(1, limit))
  return { shown, more: Math.max(0, items.length - shown.length) }
}

/** One-line summary used by the compact pill. */
export function islandSummary(items: IslandItem[]): string {
  const top = items[0]
  if (!top) return 'Nothing running'
  const running = items.filter((i) => i.kind === 'running').length
  if (isAttentionKind(top.kind)) return `${top.title} · ${top.detail}`
  if (top.kind === 'running') {
    return running > 1 ? `${running} chats working` : `${top.title} · ${top.detail}`
  }
  // Ready rows lead with the outcome so "Reply ready" never gets truncated away.
  return `${top.detail} · ${top.title}`
}

/** Stable key for "a new needs-you item arrived" (auto-expand trigger). */
export function attentionKey(items: IslandItem[]): string | null {
  const top = items[0]
  if (!top || !isAttentionKind(top.kind)) return null
  return `${top.id}:${top.kind}`
}
