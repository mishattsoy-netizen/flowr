'use client'

import { useStore } from '@/data/store'
import { usePaneStore } from '@/data/paneStore'
import { useBrowserTabsStore } from '@/data/browserTabsStore'

/**
 * Chat routing policy helpers:
 * - notes/canvases → workspace document tab (focused workspace column in split)
 * - files/PDFs/text → split file-preview tab
 * - http(s) URLs/sources → split-mode browser tab (enters split when needed)
 */

function workspaceColumn(st: ReturnType<typeof useStore.getState>): 'left' | 'right' {
  if (st.splitViewLeftId === 'chat') return 'right'
  if (st.splitViewRightId === 'chat') return 'left'
  return st.splitActiveColumn
}

export function openFileInPane(path: string, title?: string): void {
  if (!path) return
  const pane = usePaneStore.getState()
  try {
    pane.hydrate()
  } catch {
    /* already hydrated */
  }
  pane.openTarget({ kind: 'file', path, ...(title ? { title } : {}) }, { keep: true })
}

export function openDocInWorkspace(entityId: string): void {
  if (!entityId) return
  const st = useStore.getState()
  if (!st.openTabIds.includes(entityId)) {
    useStore.setState({ openTabIds: [...st.openTabIds, entityId] })
  }
  if (st.splitViewActive) {
    const col = workspaceColumn(st)
    useStore.getState().setColumnEntity(col, entityId)
    useStore.getState().setSplitActiveColumn(col)
  } else {
    useStore.getState().setActiveEntityId(entityId)
  }
}

export function openUrlInBrowserPane(rawUrl: string): boolean {
  const url = (rawUrl || '').trim()
  if (!/^https?:\/\//i.test(url)) return false
  const bt = useBrowserTabsStore.getState()
  bt.hydrate()
  bt.openTab(url)
  let st = useStore.getState()
  if (!st.splitViewActive) {
    st.toggleSplitView()
    st = useStore.getState()
  }
  const col = workspaceColumn(st)
  st.setColumnEntity(col, 'browser')
  st.setSplitActiveColumn(col)
  return true
}
