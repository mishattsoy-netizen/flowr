'use client'

import { create } from 'zustand'
import { useStore } from '@/data/store'
import {
  FOCUS_TAB_ID,
  addNormalTab,
  desiredRightEntityId,
  focusPush,
  focusStep,
  nextActiveAfterClose,
  orderedStripTabs,
  targetKey,
  targetTitle,
  type FocusState,
  type PaneTab,
  type PaneTarget,
} from '@/lib/pane/tabs'

/**
 * Right-pane work surface tabs (Slice 5m.7a).
 * Self-contained store next to the main app store: the tab strip state lives here, while the legacy
 * `splitViewRightId` in the app store mirrors the active entity tab (null for viewers/skills/files).
 * Persisted per machine in localStorage (normal tabs + active tab; Focus history is not restored).
 */

const STORAGE_KEY = 'flowr.rightPane.v1'

/** Main surfaces that are never pane document tabs (they render as column surfaces instead). */
const SURFACE_ENTITY_IDS = new Set(['chat', 'tracker', 'dashboard', 'plugins', 'browser', 'brain', 'routines'])
export function isPaneSurfaceId(id: string | null | undefined): boolean {
  return !!id && SURFACE_ENTITY_IDS.has(id)
}

const PSEUDO_TITLES: Record<string, string> = {
  chat: 'Chat',
  browser: 'Browser',
  brain: 'Memory',
  tracker: 'Tasks',
  dashboard: 'Home',
  plugins: 'Plugins',
  routines: 'Routines',
}

/** Code-mode dock panels stacked under the workspace column in split view (5m.8b). */
export type DockPanelId = 'terminal' | 'plan'
export interface DockPanelState {
  /** Expanded (false = collapsed to its summary header). Docks cannot be hidden — only collapsed. */
  open: boolean
  /** Height as a fraction of the workspace column height (used while expanded). */
  fraction: number
}
export interface DockState {
  terminal: DockPanelState
  plan: DockPanelState
}
export const DOCK_DEFAULTS: DockState = {
  terminal: { open: true, fraction: 0.35 },
  plan: { open: true, fraction: 0.15 },
}
const DOCK_MIN_FRACTION = 0.12
/** Docks together may use at most half of the workspace column, so the workspace card always
 *  keeps at least 50% of the column height. */
const DOCK_MAX_TOTAL = 0.5

/** Enforce the dock bounds: each dock 12–50 % of the column, open docks together ≤ 50 % (workspace ≥ 50 %). */
export function clampDock(dock: DockState): DockState {
  const t: DockPanelState = { ...dock.terminal }
  const p: DockPanelState = { ...dock.plan }
  t.fraction = Math.min(DOCK_MAX_TOTAL, Math.max(DOCK_MIN_FRACTION, t.fraction))
  p.fraction = Math.min(DOCK_MAX_TOTAL, Math.max(DOCK_MIN_FRACTION, p.fraction))
  if (t.open && p.open && t.fraction + p.fraction > DOCK_MAX_TOTAL) {
    // Shrink the taller one first so the opened panel keeps its height.
    const excess = t.fraction + p.fraction - DOCK_MAX_TOTAL
    if (t.fraction >= p.fraction) {
      t.fraction = Math.max(DOCK_MIN_FRACTION, t.fraction - excess)
      if (t.fraction + p.fraction > DOCK_MAX_TOTAL) p.fraction = Math.max(DOCK_MIN_FRACTION, DOCK_MAX_TOTAL - t.fraction)
    } else {
      p.fraction = Math.max(DOCK_MIN_FRACTION, p.fraction - excess)
      if (t.fraction + p.fraction > DOCK_MAX_TOTAL) t.fraction = Math.max(DOCK_MIN_FRACTION, DOCK_MAX_TOTAL - p.fraction)
    }
  }
  return { terminal: t, plan: p }
}

function sanitizeDock(raw: unknown): DockState {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const one = (id: DockPanelId): DockPanelState => {
    const d = DOCK_DEFAULTS[id]
    const cur = src[id] && typeof src[id] === 'object' ? (src[id] as Record<string, unknown>) : {}
    const fraction = typeof cur.fraction === 'number' && Number.isFinite(cur.fraction) ? cur.fraction : d.fraction
    return {
      open: typeof cur.open === 'boolean' ? cur.open : d.open,
      fraction,
    }
  }
  return clampDock({ terminal: one('terminal'), plan: one('plan') })
}

export function paneEntityTitle(entityId: string): string {
  const m = useStore.getState() as unknown as { entities?: Array<{ id: string; title?: string }> }
  const e = (m.entities ?? []).find((x) => x.id === entityId)
  return e?.title || PSEUDO_TITLES[entityId] || entityId
}

export function titleForTarget(t: PaneTarget): string {
  return targetTitle(t, t.kind === 'entity' ? paneEntityTitle(t.entityId) : null)
}

function entityExists(entityId: string): boolean {
  if (PSEUDO_TITLES[entityId] || entityId === 'settings') return true
  const m = useStore.getState() as unknown as { entities?: Array<{ id: string }> }
  const ents = m.entities ?? []
  if (ents.length === 0) return true // store not hydrated yet — keep, the renderer shows a placeholder if truly gone
  return ents.some((e) => e.id === entityId)
}

/** Cross-pane / main-view rule: an entity already shown in the main column is never duplicated in the pane. */
function entityIsMain(entityId: string): boolean {
  const m = useStore.getState()
  if (m.splitViewActive) return m.splitViewLeftId === entityId
  return m.activeEntityId === entityId || m.activeTabId === entityId
}

function persist(tabs: PaneTab[], activeId: string | null, dock: DockState = DOCK_DEFAULTS): void {
  if (typeof window === 'undefined') return
  try {
    const active = activeId === FOCUS_TAB_ID ? null : activeId
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        tabs: tabs.map((t) => ({ id: t.id, target: t.target, title: t.title, ...(t.pinned ? { pinned: true } : {}) })),
        activeId: active,
        dock,
      }),
    )
  } catch {
    /* storage unavailable — the pane still works for this run */
  }
}

function isValidTarget(v: unknown): v is PaneTarget {
  if (!v || typeof v !== 'object') return false
  const t = v as Record<string, unknown>
  if (t.kind === 'entity') return typeof t.entityId === 'string' && t.entityId.length > 0
  if (t.kind === 'preview') return t.url === undefined || typeof t.url === 'string'
  if (t.kind === 'skill') return typeof t.name === 'string' && t.name.length > 0
  if (t.kind === 'file') return typeof t.path === 'string' && t.path.length > 0
  if (t.kind === 'diff') return typeof t.path === 'string' && t.path.length > 0
  return false
}

interface PaneStore {
  tabs: PaneTab[]
  activeId: string | null
  focus: FocusState | null
  /** Code-mode dock (Terminal + Plan & Tasks) state — persisted with the tabs. */
  dock: DockState
  hydrated: boolean
  hydrate: () => void
  hasContent: () => boolean
  desiredEntityId: () => string | null
  syncRight: () => void
  /** Open in the pane: default = Focus tab (agent/pills); keep = a normal tab. Ensures split is on. */
  openTarget: (target: PaneTarget, opts?: { keep?: boolean }) => void
  /** Open an entity as a normal tab (external split opens, drops from the sidebar, chat-first default). */
  openEntity: (entityId: string, opts?: { keep?: boolean }) => void
  activate: (id: string) => void
  closeTab: (id: string) => void
  /** Reorder pane tabs (drag in the strip). */
  reorderTab: (fromId: string, toId: string) => void
  pinFocus: () => void
  focusMove: (dir: -1 | 1) => void
  focusBack: () => void
  focusForward: () => void
  /** Patch one dock panel (collapse / hide / resize); persisted. */
  setDockPanel: (id: DockPanelId, patch: Partial<DockPanelState>) => void
}

/**
 * Give the pane the right column without displacing the user's view (5m.8 fix).
 * - Not split yet: enter split with the current view on the LEFT (chat stays chat) and the pane on
 *   the RIGHT. Never let the split toggle's remembered chat side / last workspace tab rearrange
 *   the columns — opening a side pane from chat must show chat left + viewer right.
 * - Split already on with chat in the RIGHT column: the pane lives only on the right, so chat moves
 *   to the left column and the pane takes the right one.
 */
function ensurePaneColumn(): void {
  const m = useStore.getState()
  if (!m.splitViewActive) {
    const raw = m.activeEntityId ?? m.activeTabId ?? 'chat'
    const leftId = raw === 'browser' ? 'chat' : raw
    useStore.setState({
      splitViewActive: true,
      splitViewLeftId: leftId,
      splitViewRightId: null,
      splitViewPinned: false,
      splitActiveColumn: 'left',
      ...(leftId === 'chat' ? { splitChatSide: 'left' as const } : {}),
      columnHistory: {
        left: { stack: [leftId], idx: 0 },
        right: { stack: [], idx: -1 },
      },
      // Keep the remembered ratio: in Code mode the fullscreen dock divider shares
      // `splitViewPosition`, so opening the pane adopts the dock's ratio for the columns too.
      activeEntityId: leftId,
      activeTabId: leftId,
      selectedSidebarIds: [],
    })
    return
  }
  if (m.splitViewRightId === 'chat') {
    useStore.setState({
      splitViewLeftId: 'chat',
      splitViewRightId: null,
      splitChatSide: 'left',
      splitActiveColumn: 'left',
      columnHistory: {
        left: { stack: ['chat'], idx: 0 },
        right: { stack: [], idx: -1 },
      },
      activeEntityId: 'chat',
      activeTabId: 'chat',
    })
  }
}

export const usePaneStore = create<PaneStore>()((set, get) => ({
  tabs: [],
  activeId: null,
  focus: null,
  dock: DOCK_DEFAULTS,
  hydrated: false,

  hydrate: () => {
    if (get().hydrated) return
    const tabs: PaneTab[] = []
    let activeId: string | null = null
    let dock: DockState = DOCK_DEFAULTS
    if (typeof window !== 'undefined') {
      try {
        const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null') as
          | { tabs?: unknown; activeId?: unknown; dock?: unknown }
          | null
        dock = sanitizeDock(raw?.dock)
        if (raw && Array.isArray(raw.tabs)) {
          const seen = new Set<string>()
          for (const item of raw.tabs) {
            if (!item || typeof item !== 'object') continue
            const it = item as Record<string, unknown>
            if (!isValidTarget(it.target)) continue
            const id = typeof it.id === 'string' && it.id ? it.id : ''
            if (!id || seen.has(id) || id === FOCUS_TAB_ID) continue
            if (tabs.some((t) => targetKey(t.target) === targetKey(it.target as PaneTarget))) continue
            if (it.target.kind === 'entity' && (isPaneSurfaceId(it.target.entityId) || !entityExists(it.target.entityId))) continue
            const title = typeof it.title === 'string' && it.title ? it.title : titleForTarget(it.target)
            seen.add(id)
            tabs.push({ id, target: it.target, title, ...(it.pinned ? { pinned: true } : {}) })
          }
        }
        if (raw && typeof raw.activeId === 'string' && tabs.some((t) => t.id === raw.activeId)) activeId = raw.activeId
      } catch {
        /* corrupted storage — start clean */
      }
    }
    if (!activeId && tabs.length) activeId = orderedStripTabs(tabs)[0].id
    set({ tabs, activeId, dock, hydrated: true })
  },

  hasContent: () => {
    const s = get()
    return s.tabs.length > 0 || s.focus !== null
  },

  desiredEntityId: () => {
    const s = get()
    return desiredRightEntityId(s.tabs, s.activeId, s.focus)
  },

  syncRight: () => {
    const desired = get().desiredEntityId()
    const m = useStore.getState()
    if (m.splitViewActive && m.splitViewRightId !== desired) useStore.setState({ splitViewRightId: desired })
  },

  openTarget: (target, opts) => {
    get().hydrate()
    if (target.kind === 'entity' && isPaneSurfaceId(target.entityId)) return
    if (target.kind === 'entity' && entityIsMain(target.entityId)) return
    const keep = opts?.keep === true || target.kind === 'preview'
    const s = get()
    if (keep) {
      const res = addNormalTabFor(s, target)
      set({ tabs: res.tabs, activeId: res.tab.id })
    } else {
      set({ focus: focusPush(s.focus, target), activeId: FOCUS_TAB_ID })
    }
    ensurePaneColumn()
    get().syncRight()
    persist(get().tabs, get().activeId, get().dock)
  },

  openEntity: (entityId, opts) => {
    get().openTarget({ kind: 'entity', entityId }, { keep: opts?.keep !== false })
  },

  activate: (id) => {
    get().hydrate()
    const s = get()
    if (id === FOCUS_TAB_ID) {
      if (!s.focus) return
    } else if (!s.tabs.some((t) => t.id === id)) {
      return
    }
    if (s.activeId === id) return
    set({ activeId: id })
    get().syncRight()
    persist(get().tabs, get().activeId, get().dock)
  },

  reorderTab: (fromId, toId) => {
    if (fromId === toId) return
    const cur = get().tabs
    const a = cur.findIndex((t) => t.id === fromId)
    const b = cur.findIndex((t) => t.id === toId)
    if (a < 0 || b < 0) return
    if (cur[0] && cur[0].target.kind === 'preview' && (a === 0 || b === 0)) return
    const next = [...cur]
    const [moved] = next.splice(a, 1)
    next.splice(b, 0, moved)
    set({ tabs: next })
    get().syncRight()
    persist(next, get().activeId, get().dock)
  },

  closeTab: (id) => {
    const s = get()
    if (id === FOCUS_TAB_ID) {
      if (!s.focus) return
      const fallback = s.tabs[s.tabs.length - 1]?.id ?? null
      set({ focus: null, activeId: s.activeId === FOCUS_TAB_ID ? fallback : s.activeId })
      get().syncRight()
      persist(get().tabs, get().activeId, get().dock)
      return
    }
    if (!s.tabs.some((t) => t.id === id)) return
    const nextActive = nextActiveAfterClose(s.tabs, id, s.activeId, !!s.focus)
    set({ tabs: s.tabs.filter((t) => t.id !== id), activeId: nextActive })
    get().syncRight()
    persist(get().tabs, get().activeId, get().dock)
  },

  pinFocus: () => {
    const s = get()
    if (!s.focus) return
    const res = addNormalTabFor(s, s.focus.target)
    set({ tabs: res.tabs, activeId: res.tab.id, focus: null })
    get().syncRight()
    persist(get().tabs, get().activeId, get().dock)
  },

  focusMove: (dir) => {
    const s = get()
    const f = focusStep(s.focus, dir)
    if (!f || f === s.focus) return
    set({ focus: f, activeId: FOCUS_TAB_ID })
    get().syncRight()
    persist(get().tabs, get().activeId, get().dock)
  },

  focusBack: () => get().focusMove(-1),
  focusForward: () => get().focusMove(1),

  setDockPanel: (id, patch) => {
    const cur = get().dock
    const dock: DockState = clampDock({ ...cur, [id]: { ...cur[id], ...patch } })
    set({ dock })
    persist(get().tabs, get().activeId, dock)
  },

}))

function addNormalTabFor(state: PaneStore, target: PaneTarget) {
  return addNormalTab(state.tabs, target, titleForTarget(target), {
    activeId: state.activeId === FOCUS_TAB_ID ? null : state.activeId,
  })
}
