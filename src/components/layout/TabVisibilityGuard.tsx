'use client'

import { useEffect } from 'react'
import { useStore } from '@/data/store'
import { useChatStore } from '@/data/chatStore'
import { useChatTabsStore } from '@/data/chatTabsStore'
import { isMainPageId } from '@/lib/headerTabs'

/**
 * Invariant: every page/chat surface visible in a workspace or chat column must have a focused,
 * visible header tab. Several entry points (command palette, activity island, health strip,
 * vault refs, branch-from-turn, internal links) can open a chat/document without going through
 * the sidebar tab workflow — this guard reconciles the header tabs after any store change.
 */
export function ensureVisibleTabInvariant(): void {
  const st = useStore.getState()
  const cs = useChatStore.getState()
  const cts = useChatTabsStore.getState()
  cts.hydrate()

  const chatVisible = st.splitViewActive
    ? st.splitViewLeftId === 'chat' || st.splitViewRightId === 'chat'
    : st.activeEntityId === 'chat'

  if (chatVisible && cs.mode === 'chat' && cs.activeChatId) {
    if (!useChatTabsStore.getState().openIds.includes(cs.activeChatId)) {
      useChatTabsStore.getState().add(cs.activeChatId)
    }
  }

  if (!st.splitViewActive && st.activeEntityId === 'chat' && st.activeTabId !== null) {
    useStore.setState({ activeTabId: null })
  }

  const ensureDoc = (id: string | null | undefined, col?: 'left' | 'right') => {
    if (!id || id === 'chat' || id === 'browser' || id === 'launcher' || isMainPageId(id)) return
    const live = useStore.getState()
    const entity = live.entities.find((e) => e.id === id)
    if (!entity || (entity.type !== 'note' && entity.type !== 'canvas')) return
    if (!live.openTabIds.includes(id)) {
      useStore.setState({ openTabIds: [...live.openTabIds, id] })
    }
    if (!live.splitViewActive) {
      if (live.activeTabId !== id || live.activeEntityId !== id) {
        useStore.setState({ activeTabId: id, activeEntityId: id })
      }
    } else if (live.splitActiveColumn === col && live.activeTabId !== id) {
      useStore.setState({ activeTabId: id })
    }
  }

  if (st.splitViewActive) {
    ensureDoc(st.splitViewLeftId, 'left')
    ensureDoc(st.splitViewRightId, 'right')
  } else {
    ensureDoc(st.activeEntityId)
  }
}

export function TabVisibilityGuard() {
  useEffect(() => {
    ensureVisibleTabInvariant()
    const unsubStore = useStore.subscribe((s, prev) => {
      if (
        s.openTabIds !== prev.openTabIds ||
        s.entities !== prev.entities ||
        s.activeEntityId !== prev.activeEntityId ||
        s.activeTabId !== prev.activeTabId ||
        s.splitViewActive !== prev.splitViewActive ||
        s.splitViewLeftId !== prev.splitViewLeftId ||
        s.splitViewRightId !== prev.splitViewRightId ||
        s.splitActiveColumn !== prev.splitActiveColumn
      ) {
        ensureVisibleTabInvariant()
      }
    })
    const unsubChat = useChatStore.subscribe((s, prev) => {
      if (
        s.activeChatId !== prev.activeChatId ||
        s.mode !== prev.mode ||
        s.conversations !== prev.conversations
      ) {
        ensureVisibleTabInvariant()
      }
    })
    const unsubChatTabs = useChatTabsStore.subscribe((s, prev) => {
      if (s.openIds !== prev.openIds) ensureVisibleTabInvariant()
    })
    return () => {
      unsubStore()
      unsubChat()
      unsubChatTabs()
    }
  }, [])

  return null
}
