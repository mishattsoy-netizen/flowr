'use client'

import { useEffect } from 'react'
import { useStore } from '@/data/store'
import { useChatStore } from '@/data/chatStore'
import { useChatTabsStore } from '@/data/chatTabsStore'
import { chatHeaderKey, isMainPageId } from '@/lib/headerTabs'

/** Last chat session that was visibly open — lets direct openChat() calls replace the focused
 *  chat tab instead of piling up a new header tab for every clicked chat. */
let lastVisibleChatId: string | null = null
const lastVisibleDoc: { fullscreen: string | null; left: string | null; right: string | null } = {
  fullscreen: null,
  left: null,
  right: null,
}

function swapHeaderKey(oldKey: string, newKey: string): void {
  if (!oldKey || !newKey || oldKey === newKey) return
  const order = useStore.getState().headerTabOrder
  const i = order.indexOf(oldKey)
  if (i < 0) return
  const next = [...order]
  if (next.includes(newKey)) next.splice(i, 1)
  else next[i] = newKey
  useStore.setState({ headerTabOrder: Array.from(new Set(next)) })
}

/**
 * Invariant: every page/chat surface visible in a workspace or chat column must have a focused,
 * visible header tab. Several entry points (command palette, activity island, health strip,
 * vault refs, branch-from-turn, chat history popup, internal links) can open a chat/document
 * without going through the sidebar tab workflow — this guard reconciles the header tabs after
 * any store change.
 */
export function ensureVisibleTabInvariant(opts: { reconcileChat?: boolean } = {}): void {
  const reconcileChat = opts.reconcileChat !== false
  const st = useStore.getState()
  const cs = useChatStore.getState()
  const cts = useChatTabsStore.getState()
  cts.hydrate()

  const chatVisible = st.splitViewActive
    ? st.splitViewLeftId === 'chat' || st.splitViewRightId === 'chat'
    : st.activeEntityId === 'chat'

  if (reconcileChat) {
    if (chatVisible && cs.mode === 'chat' && cs.activeChatId) {
      const cur = cs.activeChatId
      const liveCts = useChatTabsStore.getState()
      if (!liveCts.openIds.includes(cur)) {
        const prev = lastVisibleChatId
        if (prev === cur) {
          // Transient during a sidebar chat replacement: the old tab was already swapped for the
          // new chat id and activeChatId is about to update — do not resurrect the old tab.
        } else if (prev && liveCts.openIds.includes(prev)) {
          // A chat is already focused and this switch didn't create a new tab explicitly
          // (e.g. chat history popup / command palette) → replace it, keep tab count stable.
          liveCts.replaceTab(prev, cur)
          swapHeaderKey(chatHeaderKey(prev), chatHeaderKey(cur))
        } else {
          liveCts.add(cur)
        }
      }
      lastVisibleChatId = cur
    } else if (chatVisible && (cs.mode === 'new' || cs.mode === 'temp')) {
      lastVisibleChatId = cs.mode
    }
  }
  if (!chatVisible) lastVisibleChatId = null

  if (!st.splitViewActive && st.activeEntityId === 'chat' && st.activeTabId !== null) {
    useStore.setState({ activeTabId: null })
  }

  const ensureDoc = (id: string | null | undefined, col?: 'left' | 'right') => {
    const slot = col ?? 'fullscreen'
    if (!id || id === 'chat' || id === 'browser' || id === 'launcher' || isMainPageId(id)) {
      lastVisibleDoc[slot] = null
      return
    }
    const live = useStore.getState()
    const entity = live.entities.find((e) => e.id === id)
    if (!entity || (entity.type !== 'note' && entity.type !== 'canvas' && entity.type !== 'page')) {
      lastVisibleDoc[slot] = null
      return
    }
    if (!live.openTabIds.includes(id)) {
      if (lastVisibleDoc[slot] === id) {
        // Transient during a sidebar split replacement: the tab was just swapped for the new
        // note id and the column entity is about to update — don't resurrect the old note tab.
        return
      }
      useStore.setState({ openTabIds: [...live.openTabIds, id] })
    }
    lastVisibleDoc[slot] = id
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
        ensureVisibleTabInvariant({ reconcileChat: false })
      }
    })
    const unsubChat = useChatStore.subscribe((s, prev) => {
      if (s.activeChatId !== prev.activeChatId || s.mode !== prev.mode) {
        ensureVisibleTabInvariant()
      } else if (s.conversations !== prev.conversations) {
        ensureVisibleTabInvariant({ reconcileChat: false })
      }
    })
    return () => {
      unsubStore()
      unsubChat()
    }
  }, [])

  return null
}
