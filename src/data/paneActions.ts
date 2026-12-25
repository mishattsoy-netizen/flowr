'use client'

import { useStore } from '@/data/store'
import { usePaneStore } from '@/data/paneStore'
import type { UiAction } from '@/lib/agent/engine'

/**
 * Applies a `ui_action` frame sent by an agent tool (5m.7c: open_in_split / close_split / set_split).
 * Frame content is validated defensively — a malformed action must never break the chat stream.
 */

interface EntityLike {
  id: string
  title?: string
  path?: string
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

export function applyUiAction(raw: unknown): void {
  if (!raw || typeof raw !== 'object') return
  const action = raw as UiAction & Record<string, unknown>
  try {
    if (action.kind === 'open_in_split') {
      const target = action.target as Record<string, unknown> | undefined
      if (!target || typeof target !== 'object') return
      const pane = usePaneStore.getState()
      const keep = action.keep === true
      const tkind = str(target.kind)
      if (tkind === 'note' || tkind === 'canvas') {
        const path = str(target.path)
        const title = str(target.title)
        const st = useStore.getState()
        const ents = (st.entities ?? []) as unknown as EntityLike[]
        const ent =
          (path ? ents.find((e) => e.path === path) : undefined) ?? (title ? ents.find((e) => e.title === title) : undefined)
        if (!ent) return
        pane.openTarget({ kind: 'entity', entityId: ent.id }, { keep })
        return
      }
      if (tkind === 'skill') {
        const name = str(target.name)
        if (!name) return
        const title = str(target.title)
        pane.openTarget({ kind: 'skill', name, ...(title ? { title } : {}) }, { keep })
        return
      }
      if (tkind === 'file') {
        const path = str(target.path)
        if (!path) return
        const title = str(target.title)
        // File previews get their own persistent tab (like browser previews), not the transient
        // Focus slot.
        pane.openTarget({ kind: 'file', path, ...(title ? { title } : {}) }, { keep: true })
        return
      }
      if (tkind === 'preview') {
        const url = str(target.url)
        pane.openTarget({ kind: 'preview', ...(url ? { url } : {}) })
        return
      }
      return
    }
    if (action.kind === 'close_split') {
      if (useStore.getState().splitViewActive) useStore.getState().toggleSplitView()
      return
    }
    if (action.kind === 'set_split') {
      const wantSplit = action.mode === 'split'
      if (useStore.getState().splitViewActive !== wantSplit) useStore.getState().toggleSplitView()
      return
    }
  } catch {
    /* a UI action is best-effort — never break the stream */
  }
}
