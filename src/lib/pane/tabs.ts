/**
 * Right-pane tab rules (Slice 5m.7a). Pure module — used by the pane store and the UI.
 *
 * Classes: Preview (singleton, pinned), normal tabs (cap 6, LRU eviction skipping pinned/active),
 * and one Focus tab (agent/pill transient with its own history; "Keep" promotes it to a normal tab).
 */

export type PaneTarget =
  | { kind: 'entity'; entityId: string }
  | { kind: 'preview'; url?: string }
  | { kind: 'skill'; name: string; title?: string }
  | { kind: 'file'; path: string; title?: string }
  | { kind: 'diff'; path: string; title?: string }

export interface PaneTab {
  id: string
  target: PaneTarget
  title: string
  /** Pinned tabs are never auto-closed (Preview is always pinned). */
  pinned?: boolean
}

export interface FocusState {
  target: PaneTarget
  history: PaneTarget[]
  index: number
}

export const FOCUS_TAB_ID = 'focus'
export const PREVIEW_TAB_ID = 'preview'
export const PANE_MAX_NORMAL_TABS = 6
export const PANE_FOCUS_HISTORY_MAX = 20

/** Stable identity used for dedupe and persistence. */
export function targetKey(t: PaneTarget): string {
  switch (t.kind) {
    case 'entity':
      return `entity:${t.entityId}`
    case 'preview':
      return 'preview'
    case 'skill':
      return `skill:${t.name.toLowerCase()}`
    case 'file':
      return `file:${t.path.replace(/\\/g, '/').toLowerCase()}`
    case 'diff':
      return `diff:${t.path.replace(/\\/g, '/').toLowerCase()}`
  }
}

export function baseName(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.pop() || p
}

export function previewTitle(url?: string): string {
  if (!url) return 'Preview'
  try {
    const u = new URL(url)
    return u.host.replace(/^www\./, '') || 'Preview'
  } catch {
    return 'Preview'
  }
}

/** Display title for a target; entityTitle resolves an entity id to its human title. */
export function targetTitle(t: PaneTarget, entityTitle?: string | null): string {
  switch (t.kind) {
    case 'entity':
      return entityTitle || t.entityId
    case 'preview':
      return previewTitle(t.url)
    case 'skill':
      return t.title || t.name
    case 'file':
      return t.title || baseName(t.path)
    case 'diff':
      return t.title || `${baseName(t.path)} · diff`
  }
}

let seq = 0
export function newTabId(): string {
  seq += 1
  return `tab-${Date.now().toString(36)}-${seq}`
}

export interface AddTabResult {
  tabs: PaneTab[]
  tab: PaneTab
  evicted?: PaneTab
}

/**
 * Add (keep) a target as a normal tab:
 * - dedupe: an open tab for the same target is focused instead of duplicated (preview refreshes its url);
 * - preview is a singleton, pinned and kept first;
 * - normal tabs are capped at 6 — the oldest unpinned, non-active normal tab is evicted.
 */
export function addNormalTab(
  tabs: PaneTab[],
  target: PaneTarget,
  title: string,
  opts: { activeId?: string | null; pinned?: boolean; id?: string } = {},
): AddTabResult {
  const key = targetKey(target)
  const existing = tabs.find((t) => targetKey(t.target) === key)
  if (existing) {
    if (target.kind === 'preview') {
      const refreshed = tabs.map((t) => (t.id === existing.id ? { ...t, target, title } : t))
      return { tabs: refreshed, tab: refreshed.find((t) => t.id === existing.id)! }
    }
    return { tabs, tab: existing }
  }
  const isPreview = target.kind === 'preview'
  const tab: PaneTab = {
    id: opts.id ?? (isPreview ? PREVIEW_TAB_ID : newTabId()),
    target,
    title,
    ...(isPreview || opts.pinned ? { pinned: true } : {}),
  }
  let next = isPreview ? [tab, ...tabs] : [...tabs, tab]
  if (!isPreview) {
    const normal = next.filter((t) => t.target.kind !== 'preview')
    if (normal.length > PANE_MAX_NORMAL_TABS) {
      const victim = normal.find((t) => !t.pinned && t.id !== opts.activeId && t.id !== tab.id)
      if (victim) {
        next = next.filter((t) => t.id !== victim.id)
        return { tabs: next, tab, evicted: victim }
      }
    }
  }
  return { tabs: next, tab }
}

/** Push a target onto the Focus tab's history (repeating the current target only refreshes it). */
export function focusPush(focus: FocusState | null, target: PaneTarget): FocusState {
  if (focus && targetKey(focus.target) === targetKey(target)) {
    const history = [...focus.history]
    history[focus.index] = target
    return { target, history, index: focus.index }
  }
  const base = focus ? focus.history.slice(0, focus.index + 1) : []
  let history = [...base, target]
  if (history.length > PANE_FOCUS_HISTORY_MAX) history = history.slice(history.length - PANE_FOCUS_HISTORY_MAX)
  return { target, history, index: history.length - 1 }
}

/** Move Focus history back (-1) or forward (+1). Returns the same state at the ends. */
export function focusStep(focus: FocusState | null, dir: -1 | 1): FocusState | null {
  if (!focus) return null
  const index = Math.max(0, Math.min(focus.history.length - 1, focus.index + dir))
  if (index === focus.index) return focus
  return { target: focus.history[index], history: focus.history, index }
}

/** Which tab becomes active when `closedId` is closed (neighbour, else Focus, else null). */
export function nextActiveAfterClose(
  tabs: PaneTab[],
  closedId: string,
  currentActiveId: string | null,
  hasFocus: boolean,
): string | null {
  const rest = tabs.filter((t) => t.id !== closedId)
  if (currentActiveId && currentActiveId !== closedId && rest.some((t) => t.id === currentActiveId)) {
    return currentActiveId
  }
  if (rest.length) {
    const idx = tabs.findIndex((t) => t.id === closedId)
    const next = rest[Math.min(Math.max(0, idx), rest.length - 1)]
    return next ? next.id : null
  }
  return hasFocus ? FOCUS_TAB_ID : null
}

/** The target currently shown in the pane (active tab or the Focus target). */
export function activeTarget(tabs: PaneTab[], activeId: string | null, focus: FocusState | null): PaneTarget | null {
  if (activeId === FOCUS_TAB_ID) return focus?.target ?? null
  if (!activeId) return null
  return tabs.find((t) => t.id === activeId)?.target ?? null
}

/** Entity id the legacy `splitViewRightId` should mirror for the current pane state (null for viewers). */
export function desiredRightEntityId(tabs: PaneTab[], activeId: string | null, focus: FocusState | null): string | null {
  const target = activeTarget(tabs, activeId, focus)
  return target && target.kind === 'entity' ? target.entityId : null
}

/** Visible tabs in the strip: preview first, then normal tabs in order (stable). */
export function orderedStripTabs(tabs: PaneTab[]): PaneTab[] {
  const preview = tabs.filter((t) => t.target.kind === 'preview')
  const rest = tabs.filter((t) => t.target.kind !== 'preview')
  return [...preview, ...rest]
}

/**
 * First `limit` tabs stay visible; the active tab is always visible (it replaces the last slot when
 * hidden); everything else sits behind the overflow menu.
 */
export function visibleStripTabs(tabs: PaneTab[], activeId: string | null, limit = 4): { visible: PaneTab[]; hidden: PaneTab[] } {
  if (tabs.length <= limit) return { visible: tabs, hidden: [] }
  const visible = tabs.slice(0, limit)
  if (activeId && activeId !== FOCUS_TAB_ID && !visible.some((t) => t.id === activeId)) {
    const active = tabs.find((t) => t.id === activeId)
    if (active) visible[limit - 1] = active
  }
  const hidden = tabs.filter((t) => !visible.some((v) => v.id === t.id))
  return { visible, hidden }
}
