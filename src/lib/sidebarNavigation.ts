'use client'

import { useStore } from '@/data/store'
import { usePaneStore } from '@/data/paneStore'
import { useChatStore } from '@/data/chatStore'
import { useChatTabsStore } from '@/data/chatTabsStore'
import { useBrowserTabsStore } from '@/data/browserTabsStore'
import { useLauncherTabsStore } from '@/data/launcherTabsStore'
import { FOCUS_TAB_ID } from '@/lib/pane/tabs'
import { chatHeaderKey, docHeaderKey, isMainPageId } from '@/lib/headerTabs'

/**
 * Sidebar navigation tab workflow:
 * - Sidebar page/chat switches REPLACE the focused tab when it is a note/canvas/file-preview/
 *   chat/launcher tab.
 * - Browser (and future terminal) tabs are never replaced: the selection opens as a new tab.
 * - Main pages (tasks/dashboard/plugins/memory) never have tabs: they open in the workspace
 *   column in split mode (workspace tabs unfocus, chat stays), or fullscreen (all tabs unfocus).
 * - Fullscreen always keeps at least Dashboard; split columns fall back to the launcher surface.
 */

type Col = 'left' | 'right'

type FocusedTab =
  | { kind: 'doc'; id: string }
  | { kind: 'chat'; id: string; draft?: boolean }
  | { kind: 'preview'; id: string }
  | { kind: 'browser'; id: string }
  | { kind: 'launcher'; id: string }
  | null

function prependHeaderKey(key: string): void {
  if (!key) return
  const st = useStore.getState()
  useStore.setState({ headerTabOrder: [key, ...st.headerTabOrder.filter((k) => k !== key)] })
}

function removeHeaderKey(key: string): void {
  if (!key) return
  const st = useStore.getState()
  if (!st.headerTabOrder.includes(key)) return
  useStore.setState({ headerTabOrder: st.headerTabOrder.filter((k) => k !== key) })
}

function swapHeaderKey(oldKey: string, newKey: string): void {
  if (!oldKey || !newKey || oldKey === newKey) return
  const st = useStore.getState()
  const order = [...st.headerTabOrder]
  const i = order.indexOf(oldKey)
  if (i < 0) return
  const j = order.indexOf(newKey)
  if (j >= 0 && j !== i) order.splice(i, 1)
  else order[i] = newKey
  useStore.setState({ headerTabOrder: Array.from(new Set(order)) })
}

function workspaceColumn(st: ReturnType<typeof useStore.getState>): Col {
  if (st.splitViewLeftId === 'chat') return 'right'
  if (st.splitViewRightId === 'chat') return 'left'
  return st.splitActiveColumn ?? 'left'
}

function chatColumn(st: ReturnType<typeof useStore.getState>): Col | null {
  if (st.splitViewLeftId === 'chat') return 'left'
  if (st.splitViewRightId === 'chat') return 'right'
  return null
}

function activeChatTab(): { id: string; draft: boolean } | null {
  const cs = useChatStore.getState()
  const cts = useChatTabsStore.getState()
  cts.hydrate()
  const openIds = useChatTabsStore.getState().openIds
  if (cs.mode === 'new') return { id: 'new', draft: true }
  if (cs.mode === 'temp') return { id: 'temp', draft: true }
  if (cs.activeChatId && openIds.includes(cs.activeChatId)) return { id: cs.activeChatId, draft: false }
  return null
}

function focusedWorkspaceTab(st: ReturnType<typeof useStore.getState>, col: Col): FocusedTab {
  const id = col === 'left' ? st.splitViewLeftId : st.splitViewRightId
  if (id === 'browser') {
    const bt = useBrowserTabsStore.getState()
    bt.hydrate()
    return { kind: 'browser', id: useBrowserTabsStore.getState().activeId ?? '' }
  }
  if (id === 'launcher') {
    const lt = useLauncherTabsStore.getState()
    lt.hydrate()
    return { kind: 'launcher', id: useLauncherTabsStore.getState().activeId ?? '' }
  }
  if (id && isMainPageId(id)) return null
  if (id && st.openTabIds.includes(id)) return { kind: 'doc', id }
  if (id) return null
  // Pane preview/file content (workspace column entity is null when a pane tab is active).
  const pane = usePaneStore.getState()
  ;(pane as unknown as { hydrate?: () => void }).hydrate?.()
  if (pane.activeId) {
    if (pane.activeId === FOCUS_TAB_ID) {
      const t = pane.focus?.target
      if (t && (t.kind === 'preview' || t.kind === 'file')) return { kind: 'preview', id: FOCUS_TAB_ID }
    } else {
      const tab = pane.tabs.find((t) => t.id === pane.activeId)
      if (tab && (tab.target.kind === 'preview' || tab.target.kind === 'file')) {
        return { kind: 'preview', id: tab.id }
      }
    }
  }
  return null
}

function addDocTab(id: string): void {
  const st = useStore.getState()
  const nextTabs = st.openTabIds.includes(id) ? st.openTabIds : [...st.openTabIds, id]
  useStore.setState({ openTabIds: nextTabs, activeTabId: id, activeEntityId: id })
}

function replaceDocTab(oldId: string, newId: string): void {
  if (oldId === newId) {
    useStore.setState({ activeTabId: newId, activeEntityId: newId })
    return
  }
  const st = useStore.getState()
  const tabs = [...st.openTabIds]
  const oldIdx = tabs.indexOf(oldId)
  if (oldIdx < 0) {
    addDocTab(newId)
    return
  }
  if (tabs.includes(newId)) {
    // Switching to an already-open page focuses its tab; never close the other opened tab.
    useStore.setState({ activeTabId: newId, activeEntityId: newId })
    return
  }
  tabs[oldIdx] = newId
  useStore.setState({ openTabIds: tabs, activeTabId: newId, activeEntityId: newId })
  swapHeaderKey(docHeaderKey(oldId), docHeaderKey(newId))
}

function replaceDocWithChat(oldDocId: string, chatId: string): void {
  const cts = useChatTabsStore.getState()
  cts.hydrate()
  const openIds = useChatTabsStore.getState().openIds
  if (openIds.includes(chatId)) {
    // Chat tab is already open — focus it and close the focused document tab (replace it).
    const st = useStore.getState()
    useStore.setState({
      openTabIds: st.openTabIds.filter((id) => id !== oldDocId),
      activeTabId: null,
      activeEntityId: 'chat',
    })
    removeHeaderKey(docHeaderKey(oldDocId))
    return
  }
  useChatTabsStore.getState().add(chatId)
  const st = useStore.getState()
  useStore.setState({
    openTabIds: st.openTabIds.filter((id) => id !== oldDocId),
    activeTabId: null,
    activeEntityId: 'chat',
  })
  swapHeaderKey(docHeaderKey(oldDocId), chatHeaderKey(chatId))
}

function replaceChatWithDoc(chatKey: string, draft: boolean, newDocId: string): void {
  const cts = useChatTabsStore.getState()
  cts.hydrate()
  const st = useStore.getState()
  if (st.openTabIds.includes(newDocId)) {
    // Document tab is already open — focus it; don't close the chat tab.
    useStore.setState({ activeTabId: newDocId, activeEntityId: newDocId })
    if (draft) {
      swapHeaderKey(chatHeaderKey(chatKey), docHeaderKey(newDocId))
      try {
        useChatStore.setState({ mode: 'chat' } as never)
      } catch {
        /* ignore */
      }
    }
    return
  }
  if (!draft && useChatTabsStore.getState().openIds.includes(chatKey)) {
    useChatTabsStore.getState().remove(chatKey)
  }
  useStore.setState({ openTabIds: [...st.openTabIds, newDocId] })
  useStore.setState({ activeTabId: newDocId, activeEntityId: newDocId })
  swapHeaderKey(chatHeaderKey(chatKey), docHeaderKey(newDocId))
  if (draft) {
    // Drop the draft tab so it doesn't linger after being replaced by a page.
    try {
      useChatStore.setState({ mode: 'chat' } as never)
    } catch {
      /* ignore */
    }
  }
}

function replaceChatTab(oldChatId: string, draft: boolean, newChatId: string): void {
  const cts = useChatTabsStore.getState()
  cts.hydrate()
  const openIds = useChatTabsStore.getState().openIds
  if (!draft && oldChatId === newChatId) return
  if (draft) {
    if (!openIds.includes(newChatId)) useChatTabsStore.getState().add(newChatId)
    swapHeaderKey(chatHeaderKey(oldChatId), chatHeaderKey(newChatId))
    return
  }
  if (openIds.includes(newChatId)) {
    // Target chat is already open — focus it; keep the previous chat tab open.
    return
  }
  useChatTabsStore.getState().replaceTab(oldChatId, newChatId)
  swapHeaderKey(chatHeaderKey(oldChatId), chatHeaderKey(newChatId))
}

function addChatTab(chatId: string): void {
  const cts = useChatTabsStore.getState()
  cts.hydrate()
  if (!useChatTabsStore.getState().openIds.includes(chatId)) {
    useChatTabsStore.getState().add(chatId)
  }
}

function pushHistory(id: string): void {
  const st = useStore.getState()
  const h = st.navigationHistory.slice(0, st.historyIndex + 1)
  h.push(id)
  useStore.setState({ navigationHistory: h, historyIndex: h.length - 1 })
}

/** Sidebar page selection (note/canvas). */
export function selectSidebarEntity(entityId: string): void {
  if (!entityId) return
  const st = useStore.getState()

  // Switching to a page whose tab is already open focuses that tab and never closes another tab.
  if (st.openTabIds.includes(entityId)) {
    if (st.splitViewActive) {
      const wsCol = workspaceColumn(st)
      useStore.getState().setColumnEntity(wsCol, entityId)
      useStore.getState().setSplitActiveColumn(wsCol)
    }
    useStore.setState({ activeEntityId: entityId, activeTabId: entityId })
    pushHistory(entityId)
    return
  }

  if (st.splitViewActive) {
    const wsCol = workspaceColumn(st)
    const focused = focusedWorkspaceTab(st, wsCol)

    if (focused?.kind === 'doc') {
      replaceDocTab(focused.id, entityId)
      useStore.getState().setColumnEntity(wsCol, entityId)
      useStore.getState().setSplitActiveColumn(wsCol)
    } else if (focused?.kind === 'preview') {
      const pane = usePaneStore.getState()
      if (focused.id) pane.closeTab(focused.id)
      addDocTab(entityId)
      useStore.getState().setColumnEntity(wsCol, entityId)
      useStore.getState().setSplitActiveColumn(wsCol)
    } else if (focused?.kind === 'launcher') {
      const lt = useLauncherTabsStore.getState()
      lt.hydrate()
      if (lt.activeId) lt.closeTab(lt.activeId)
      addDocTab(entityId)
      useStore.getState().setColumnEntity(wsCol, entityId)
      useStore.getState().setSplitActiveColumn(wsCol)
    } else {
      // Browser/terminal tabs are protected → new tab; no focused tab (main page/empty) → new tab.
      addDocTab(entityId)
      useStore.getState().setColumnEntity(wsCol, entityId)
      useStore.getState().setSplitActiveColumn(wsCol)
    }
    useStore.setState({ activeEntityId: entityId, activeTabId: entityId })
    pushHistory(entityId)
    return
  }

  // Fullscreen: unified order, focused tab may be a document or chat tab.
  if (st.activeEntityId === 'chat') {
    const ctab = activeChatTab()
    if (ctab) {
      replaceChatWithDoc(ctab.id, ctab.draft, entityId)
      pushHistory(entityId)
      return
    }
    addDocTab(entityId)
    pushHistory(entityId)
    return
  }

  if (
    st.activeEntityId &&
    !isMainPageId(st.activeEntityId) &&
    st.openTabIds.includes(st.activeEntityId)
  ) {
    const oldId = st.activeEntityId
    replaceDocTab(oldId, entityId)
    pushHistory(entityId)
    return
  }

  // Browser/terminal protected or main page/no focused tab → open a new tab.
  addDocTab(entityId)
  pushHistory(entityId)
}

/** Sidebar chat session selection. */
export function selectSidebarChat(chatId: string): void {
  if (!chatId) return
  const st = useStore.getState()
  const cs = useChatStore.getState()
  const cts = useChatTabsStore.getState()
  cts.hydrate()

  // Switching to an already-open chat tab focuses it without closing any other tab.
  if (useChatTabsStore.getState().openIds.includes(chatId)) {
    if (st.splitViewActive) {
      let col = chatColumn(st)
      if (!col) {
        col = st.splitChatSide === 'left' ? 'left' : 'right'
        useStore.getState().setColumnEntity(col, 'chat')
      }
      void cs.openChat(chatId)
      useStore.getState().setActiveEntityId('chat', { keepTabs: true })
      useStore.getState().setSplitActiveColumn(col)
    } else {
      // Fullscreen: if a document tab is focused, replace it with this chat tab.
      const focusedDoc =
        st.activeEntityId && !isMainPageId(st.activeEntityId) && st.openTabIds.includes(st.activeEntityId)
          ? st.activeEntityId
          : null
      if (focusedDoc) {
        useStore.setState({
          openTabIds: st.openTabIds.filter((id) => id !== focusedDoc),
          activeTabId: null,
          activeEntityId: 'chat',
        })
        removeHeaderKey(docHeaderKey(focusedDoc))
      }
      void cs.openChat(chatId)
      useStore.getState().setActiveEntityId('chat', { keepTabs: true })
      useStore.setState({ activeTabId: null })
    }
    return
  }

  if (st.splitViewActive) {
    let col = chatColumn(st)
    if (!col) {
      // Open a chat column (prefer the remembered chat side).
      col = st.splitChatSide === 'left' ? 'left' : 'right'
      useStore.getState().setColumnEntity(col, 'chat')
    }
    const focused = activeChatTab()
    if (focused) replaceChatTab(focused.id, focused.draft, chatId)
    else addChatTab(chatId)
    void cs.openChat(chatId)
    useStore.getState().setActiveEntityId('chat', { keepTabs: true })
    useStore.getState().setSplitActiveColumn(col)
    return
  }

  // Fullscreen
  if (st.activeEntityId === 'chat') {
    const focused = activeChatTab()
    if (focused) replaceChatTab(focused.id, focused.draft, chatId)
    else addChatTab(chatId)
  } else if (
    st.activeEntityId &&
    !isMainPageId(st.activeEntityId) &&
    st.openTabIds.includes(st.activeEntityId)
  ) {
    // Focused document tab → replace it with the selected chat tab.
    replaceDocWithChat(st.activeEntityId, chatId)
  } else {
    // Protected browser/terminal or main page/no tab → add a new chat tab.
    addChatTab(chatId)
  }
  void cs.openChat(chatId)
  useStore.getState().setActiveEntityId('chat', { keepTabs: true })
  useStore.setState({ activeTabId: null })
}

/** Explicit "Open in new tab" for a chat session (never replaces). */
export function openChatInNewTab(chatId: string): void {
  if (!chatId) return
  const st = useStore.getState()
  addChatTab(chatId)
  prependHeaderKey(chatHeaderKey(chatId))
  if (st.splitViewActive) {
    let col = chatColumn(st)
    if (!col) {
      col = st.splitChatSide === 'left' ? 'left' : 'right'
      useStore.getState().setColumnEntity(col, 'chat')
    }
    useStore.getState().setSplitActiveColumn(col)
  }
  void useChatStore.getState().openChat(chatId)
  useStore.getState().setActiveEntityId('chat', { keepTabs: true })
  useStore.setState({ activeTabId: null })
}

/** Main pages: dashboard / tasks / plugins / memory — no tabs ever. */
export function selectSidebarMainPage(pageId: string): void {
  if (!pageId || !isMainPageId(pageId) || pageId === 'chat' || pageId === 'browser') return
  const st = useStore.getState()
  const cleanedTabs = st.openTabIds.filter((id) => !isMainPageId(id))

  if (st.splitViewActive) {
    const wsCol = workspaceColumn(st)
    const otherCol: Col = wsCol === 'left' ? 'right' : 'left'
    const otherId = otherCol === 'left' ? st.splitViewLeftId : st.splitViewRightId
    const targetCol: Col = otherId === pageId ? otherCol : wsCol
    useStore.setState({ openTabIds: cleanedTabs })
    useStore.getState().setColumnEntity(targetCol, pageId)
    // Main page has no tab: workspace header tabs stay unfocused; chat column tabs stay as-is.
    // Do not change splitActiveColumn — opening a page via a sidebar shortcut must not flip the
    // sidebar's Chat/Home tab.
    useStore.setState({ activeEntityId: pageId, activeTabId: null })
    pushHistory(pageId)
    return;
  }

  useStore.setState({
    openTabIds: cleanedTabs,
    activeEntityId: pageId,
    activeTabId: null,
  })
  pushHistory(pageId)
}

/** Sidebar New chat / Temporary chat: replace the focused replaceable tab with a draft. */
export function selectSidebarNewChat(kind: 'new' | 'temp' | 'code'): void {
  const st = useStore.getState()
  const cs = useChatStore.getState()
  const draftKey = kind === 'temp' ? 'temp' : 'new'
  const focused = activeChatTab()

  if (st.splitViewActive) {
    let col = chatColumn(st)
    if (!col) {
      col = st.splitChatSide === 'left' ? 'left' : 'right'
      useStore.getState().setColumnEntity(col, 'chat')
    }
    if (focused && !focused.draft) {
      useChatTabsStore.getState().remove(focused.id)
      swapHeaderKey(chatHeaderKey(focused.id), chatHeaderKey(draftKey))
    } else if (focused && focused.draft && focused.id !== draftKey) {
      swapHeaderKey(chatHeaderKey(focused.id), chatHeaderKey(draftKey))
    }
    if (kind === 'temp') cs.startTempChat()
    else cs.newChat(kind === 'code' ? 'code' : 'chat')
    useStore.getState().setActiveEntityId('chat', { keepTabs: true })
    useStore.getState().setSplitActiveColumn(col)
    return;
  }

  if (st.activeEntityId === 'chat') {
    if (focused && !focused.draft) {
      useChatTabsStore.getState().remove(focused.id)
      swapHeaderKey(chatHeaderKey(focused.id), chatHeaderKey(draftKey))
    } else if (focused && focused.draft && focused.id !== draftKey) {
      swapHeaderKey(chatHeaderKey(focused.id), chatHeaderKey(draftKey))
    }
  } else if (
    st.activeEntityId &&
    !isMainPageId(st.activeEntityId) &&
    st.openTabIds.includes(st.activeEntityId)
  ) {
    // Focused document tab → replace it with the new chat draft tab.
    useStore.setState({ openTabIds: st.openTabIds.filter((id) => id !== st.activeEntityId) })
    swapHeaderKey(docHeaderKey(st.activeEntityId), chatHeaderKey(draftKey))
  }
  if (kind === 'temp') cs.startTempChat()
  else cs.newChat(kind === 'code' ? 'code' : 'chat')
  useStore.getState().setActiveEntityId('chat', { keepTabs: true })
  useStore.setState({ activeTabId: null })
}

/** Explicit manual "open page in new tab" (used by middle-click etc.). */
export function openEntityInNewTab(entityId: string): void {
  if (!entityId) return
  if (isMainPageId(entityId)) {
    selectSidebarMainPage(entityId)
    return
  }
  useStore.getState().addTab(entityId)
  // New tab goes to the very front of the unified header order (focus existing if already open).
  prependHeaderKey(docHeaderKey(entityId))
}
