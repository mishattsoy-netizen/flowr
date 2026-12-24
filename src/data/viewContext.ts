'use client'

import { useStore } from '@/data/store'
import { usePaneStore } from '@/data/paneStore'
import { getBrowserUrl } from '@/components/browser/BrowserPane'
import type { ViewContext } from '@/lib/agent/viewContext'

/** Derive the single "what the user is viewing" descriptor from the live app state. */
export function currentViewContext(): ViewContext | null {
  try {
    const st = useStore.getState() as unknown as {
      splitViewActive: boolean
      activeEntityId: string | null
      splitViewLeftId: string | null
      splitViewRightId: string | null
      entities: Array<{ id: string; title?: string; type?: string }>
    }
    let entityId: string | null = null
    if (st.splitViewActive) {
      const pane = usePaneStore.getState()
      const activeTab = pane.tabs.find((t) => t.id === pane.activeId) ?? null
      const target = pane.activeId === 'focus' ? (pane.focus?.target ?? null) : (activeTab?.target ?? null)
      if (target) {
        if (target.kind === 'entity') entityId = target.entityId
        else if (target.kind === 'skill') return { kind: 'skill', id: target.name }
        else if (target.kind === 'file') return { kind: 'file', id: target.path }
        else if (target.kind === 'preview') return { kind: 'browser', url: target.url || getBrowserUrl() }
        return null
      }
      // No pane tab: the workspace side is the non-chat column
      entityId = st.activeEntityId === 'chat' ? st.splitViewRightId : st.activeEntityId
    } else {
      entityId = st.activeEntityId
    }
    if (!entityId) return null
    if (entityId === 'chat') return { kind: 'chat' }
    if (entityId === 'dashboard') return { kind: 'home' }
    if (entityId === 'tracker') return { kind: 'tasks' }
    if (entityId === 'brain') return { kind: 'memory' }
    if (entityId === 'plugins') return { kind: 'skills-plugins' }
    if (entityId === 'browser') return { kind: 'browser', url: getBrowserUrl() }
    const ent = st.entities?.find((e) => e.id === entityId)
    const type = ent?.type || ''
    if (type === 'note') return { kind: 'note', id: entityId, title: ent?.title }
    if (type === 'canvas') return { kind: 'canvas', id: entityId, title: ent?.title }
    if (type === 'interactive') return { kind: 'interactive', id: entityId, title: ent?.title }
    if (type === 'workspace') return { kind: 'workspace', id: entityId, title: ent?.title }
    if (type === 'folder') return { kind: 'folder', id: entityId, title: ent?.title }
    return { kind: 'page', id: entityId }
  } catch {
    return null
  }
}
