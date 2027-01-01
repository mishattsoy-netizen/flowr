'use client'

import { useStore } from '@/data/store'
import { usePaneStore } from '@/data/paneStore'
import { getBrowserUrl } from '@/components/browser/BrowserPane'
import type { ViewContext, ViewContextTab } from '@/lib/agent/viewContext'

type StoreEntity = { id: string; title?: string; type?: string; filePath?: string }

/**
 * Derive the workspace descriptor from live app state: the active item the user is looking at
 * (workspace pane in split view, or the open entity in single view) plus the open tabs — so the
 * agent can resolve "it / this button / expand it / send me this" to the right note or page.
 *
 * Only VISIBLE surfaces count. A tab that merely sits in the header strip is a background tab:
 * it is not on screen, so it is never reported as the active item and never becomes an "open
 * workspace" on its own. Chat alone therefore reports `kind: 'chat'` with no tabs.
 */
export function currentViewContext(): ViewContext | null {
  try {
    const st = useStore.getState() as unknown as {
      splitViewActive: boolean
      activeEntityId: string | null
      activeTabId?: string | null
      splitViewLeftId: string | null
      splitViewRightId: string | null
      splitActiveColumn?: 'left' | 'right'
      openTabIds?: string[]
      entities: StoreEntity[]
    }
    const entities = st.entities ?? []
    const findEnt = (id?: string | null): StoreEntity | undefined => (id ? entities.find((e) => e.id === id) : undefined)
    const entKind = (type?: string): ViewContextTab['kind'] =>
      type === 'note' ? 'note' : type === 'canvas' ? 'canvas' : type === 'page' ? 'page' : type === 'folder' ? 'folder' : 'other'

    /** Split-only pseudo surfaces: they can be visible in a column but never live in the tab strip. */
    const isSplitOnly = (id: string | null | undefined): boolean => id === 'launcher' || id === 'browser'

    let entityId: string | null = null
    let chatFocused = false
    const mode: 'split' | 'single' = st.splitViewActive ? 'split' : 'single'
    /** Surfaces the user can actually see right now (the focused item + the split columns). */
    const visibleIds: string[] = []
    const pushVisible = (id?: string | null) => {
      if (id && !visibleIds.includes(id)) visibleIds.push(id)
    }

    if (st.splitViewActive) {
      const leftId = st.splitViewLeftId
      const rightId = st.splitViewRightId
      const chatCol = leftId === 'chat' ? 'left' : rightId === 'chat' ? 'right' : null
      const focusCol: 'left' | 'right' = st.splitActiveColumn === 'right' ? 'right' : 'left'
      const focusId = focusCol === 'left' ? leftId : rightId
      chatFocused = focusId === 'chat' || (!focusId && chatCol === focusCol)
      // Prefer an entity tab open in the pane store (pane tabs can differ from the column entity).
      let candidate: string | null = null
      try {
        const pane = usePaneStore.getState()
        const activeTab = pane.tabs.find((t) => t.id === pane.activeId) ?? null
        const target = pane.activeId === 'focus' ? (pane.focus?.target ?? null) : (activeTab?.target ?? null)
        if (target && target.kind === 'entity' && target.entityId && target.entityId !== 'chat') candidate = target.entityId
      } catch {
        /* pane store optional */
      }
      if (!candidate) {
        // The workspace side is the non-chat column (or the focused column when neither is chat).
        if (chatCol === 'left') candidate = rightId
        else if (chatCol === 'right') candidate = leftId
        else candidate = focusId ?? leftId
      }
      if (!candidate || candidate === 'chat') {
        const other = chatCol === 'left' ? rightId : chatCol === 'right' ? leftId : null
        candidate = other && other !== 'chat' ? other : null
      }
      entityId = candidate
      pushVisible(entityId)
      pushVisible(leftId)
      pushVisible(rightId)
    } else {
      // Single view: the open entity is the only thing on screen. A background header tab is NOT
      // what the user is looking at, so it never stands in for the active item.
      entityId = st.activeEntityId
      if (!entityId && st.activeTabId && st.activeTabId !== 'chat') entityId = st.activeTabId
      pushVisible(entityId)
    }

    const tabs: ViewContextTab[] = visibleIds.slice(0, 8).map((id) => {
      const e = findEnt(id)
      if (e) {
        return { kind: entKind(e.type), id, title: e.title || 'Untitled', ...(id === entityId ? { active: true } : {}) }
      }
      const pseudo: Record<string, string> = {
        chat: 'chat',
        dashboard: 'home',
        tracker: 'tasks',
        plugins: 'skills-plugins',
        brain: 'memory',
        browser: 'browser',
        launcher: 'other',
      }
      return { kind: pseudo[id] ?? 'other', id, title: id, ...(id === entityId ? { active: true } : {}) }
    })
    if (st.splitViewActive && !tabs.some((t) => t.kind === 'chat')) {
      tabs.push({ kind: 'chat', id: 'chat', title: 'Chat' })
    }

    // A split-only surface (launcher / browser) is not an entity — never fall through to the
    // generic page branch for it.
    if (entityId && isSplitOnly(entityId)) {
      if (entityId === 'browser') return { kind: 'browser', url: getBrowserUrl(), mode, tabs }
      return { kind: 'chat', mode, tabs, chatFocused: true }
    }

    if (!entityId) return tabs.length ? { kind: 'chat', mode, tabs, chatFocused: true } : null
    if (entityId === 'chat') return { kind: 'chat', mode, tabs, chatFocused: true }
    if (entityId === 'dashboard') return { kind: 'home', mode, tabs }
    if (entityId === 'tracker') return { kind: 'tasks', mode, tabs }
    if (entityId === 'brain') return { kind: 'memory', mode, tabs }
    if (entityId === 'plugins') return { kind: 'skills-plugins', mode, tabs }

    const ent = findEnt(entityId)
    if (!ent) return { kind: 'page', id: entityId, mode, tabs, ...(chatFocused ? { chatFocused } : {}) }
    const type = ent.type || ''
    const base = {
      id: entityId,
      title: ent.title || 'Untitled',
      ...(ent.filePath ? { path: ent.filePath } : {}),
      mode,
      tabs,
      ...(chatFocused ? { chatFocused } : {}),
    }
    if (type === 'note') return { kind: 'note', ...base }
    if (type === 'canvas') return { kind: 'canvas', ...base }
    if (type === 'page' || type === 'interactive') return { kind: 'interactive', ...base }
    if (type === 'folder') return { kind: 'folder', ...base }
    return { kind: 'page', ...base }
  } catch {
    return null
  }
}
