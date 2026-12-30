/**
 * Sidebar auto-fold model (pure, React-free so it can be unit-tested).
 *
 * The sidebar chat list and the Home file tree can hold hundreds of rows; rendering
 * every group open makes switching between the Chat / Code tabs flash and scroll.
 * Rule: every group starts collapsed except the one holding the newest item.
 * Manual toggles are stored as overrides and win over the default while mounted.
 */

export const CHAT_DAY_BUCKETS = ['Today', 'Last 7 days', 'Last 30 days', 'Older'] as const

export type ChatDayBucket = (typeof CHAT_DAY_BUCKETS)[number]

const ONE_DAY_MS = 86_400_000

/** Bucket chats by age of `updated_at` (same labels the sidebar list always used). */
export function groupChatsByDate<T extends { updated_at?: string | null }>(
  convs: T[],
  now: number = Date.now(),
): Record<ChatDayBucket, T[]> {
  const groups: Record<ChatDayBucket, T[]> = { Today: [], 'Last 7 days': [], 'Last 30 days': [], Older: [] }
  for (const c of convs) {
    const at = Date.parse(c.updated_at ?? '')
    const age = now - (Number.isFinite(at) ? at : 0)
    if (age < ONE_DAY_MS) groups.Today.push(c)
    else if (age < ONE_DAY_MS * 7) groups['Last 7 days'].push(c)
    else if (age < ONE_DAY_MS * 30) groups['Last 30 days'].push(c)
    else groups.Older.push(c)
  }
  return groups
}

export interface FoldSection {
  /** Stable group key (day label, project root, or section id). */
  key: string
  /** Rows in the group. 0 = empty group (no header rendered). */
  count: number
  /** Newest activity timestamp (ms) inside the group. */
  latest: number
}

/**
 * Auto-fold defaults: only the newest non-empty group is unfolded; every other
 * non-empty group starts collapsed. Empty groups are omitted.
 * `expandAll` turns folding off (e.g. while a search query is active).
 */
export function autoFoldByRecency(
  sections: FoldSection[],
  options?: { expandAll?: boolean },
): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  const nonEmpty = sections.filter((s) => s.count > 0)
  if (options?.expandAll) {
    for (const s of nonEmpty) out[s.key] = false
    return out
  }
  let newest: FoldSection | null = null
  for (const s of nonEmpty) {
    if (!newest || s.latest > newest.latest) newest = s
  }
  for (const s of nonEmpty) out[s.key] = s.key !== newest!.key
  return out
}

/** Turn a `groupChatsByDate` result into fold sections. */
export function dayGroupSections<T extends { updated_at?: string | null }>(
  groups: Record<string, T[]>,
): FoldSection[] {
  return Object.entries(groups).map(([key, convs]) => ({
    key,
    count: convs.length,
    latest: convs.reduce((max, c) => {
      const at = Date.parse(c.updated_at ?? '')
      return Number.isFinite(at) && at > max ? at : max
    }, 0),
  }))
}

/** Effective collapsed state: a manual toggle (override) wins over the auto-fold default. */
export function resolveCollapsed(
  key: string,
  defaults: Record<string, boolean>,
  overrides: Record<string, boolean | undefined>,
): boolean {
  const manual = overrides[key]
  if (manual !== undefined) return manual
  return defaults[key] ?? false
}

/** Flip a group and record the manual choice (kept while the sidebar stays mounted). */
export function toggleCollapsed(
  key: string,
  defaults: Record<string, boolean>,
  overrides: Record<string, boolean | undefined>,
): Record<string, boolean | undefined> {
  return { ...overrides, [key]: !resolveCollapsed(key, defaults, overrides) }
}

/** Newest `lastModified` inside a folder subtree (the folder itself included). */
export function latestModifiedInSubtree(
  rootId: string,
  entities: Array<{ id: string; parentId?: string | null; lastModified?: number }>,
): number {
  const children = new Map<string, Array<{ id: string; parentId?: string | null; lastModified?: number }>>()
  for (const e of entities) {
    if (!e.parentId) continue
    const list = children.get(e.parentId)
    if (list) list.push(e)
    else children.set(e.parentId, [e])
  }
  const root = entities.find((e) => e.id === rootId)
  let latest = root?.lastModified ?? 0
  const seen = new Set<string>([rootId])
  const stack = [...(children.get(rootId) ?? [])]
  while (stack.length) {
    const cur = stack.pop()!
    if (seen.has(cur.id)) continue
    seen.add(cur.id)
    const at = cur.lastModified ?? 0
    if (at > latest) latest = at
    for (const child of children.get(cur.id) ?? []) stack.push(child)
  }
  return latest
}
