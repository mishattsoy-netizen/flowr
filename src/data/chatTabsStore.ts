'use client'

import { create } from 'zustand'

/**
 * Open chat session tabs (Slice 5m.7b2). A small self-contained store next to the chat store:
 * which conversations are currently open as session tabs (persisted per machine), plus the
 * active one lives in the chat store (`activeChatId` / `mode`). Closing a tab never deletes a chat.
 */

const STORAGE_KEY = 'flowr.chatTabs.v1'

interface ChatTabsStore {
  openIds: string[]
  hydrated: boolean
  hydrate: () => void
  add: (id: string) => void
  /** Replace an open tab id in place (sidebar navigation replaces the focused tab). */
  replaceTab: (fromId: string, toId: string) => void
  remove: (id: string) => void
  /** Reorder open session tabs (drag in the header). */
  reorder: (fromId: string, toId: string) => void
  /** Replace the session tab order (kept in sync with the unified fullscreen order). */
  setOrder: (ids: string[]) => void
  prune: (existing: Set<string>) => void
}

function persist(openIds: string[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ openIds }))
  } catch {
    /* storage unavailable */
  }
}

export const useChatTabsStore = create<ChatTabsStore>()((set, get) => ({
  openIds: [],
  hydrated: false,

  hydrate: () => {
    if (get().hydrated) return
    let openIds: string[] = []
    if (typeof window !== 'undefined') {
      try {
        const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null') as { openIds?: unknown } | null
        if (raw && Array.isArray(raw.openIds)) {
          openIds = raw.openIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
          openIds = Array.from(new Set(openIds)).slice(-12)
        }
      } catch {
        /* corrupted storage — start clean */
      }
    }
    set({ openIds, hydrated: true })
  },

  add: (id) => {
    const cur = get().openIds
    if (!id || cur.includes(id)) return
    const openIds = [...cur, id].slice(-12)
    set({ openIds })
    persist(openIds)
  },

  replaceTab: (fromId, toId) => {
    if (!toId) return
    const cur = get().openIds
    if (fromId === toId) return
    if (!cur.includes(fromId)) {
      if (cur.includes(toId)) return
      const openIds = [...cur, toId].slice(-12)
      set({ openIds })
      persist(openIds)
      return
    }
    const openIds = cur.includes(toId)
      ? cur.filter((id) => id !== fromId)
      : cur.map((id) => (id === fromId ? toId : id))
    set({ openIds })
    persist(openIds)
  },

  reorder: (fromId, toId) => {
    const cur = get().openIds
    const a = cur.indexOf(fromId)
    const b = cur.indexOf(toId)
    if (a < 0 || b < 0 || a === b) return
    const next = [...cur]
    next.splice(a, 1)
    next.splice(b, 0, fromId)
    set({ openIds: next })
    persist(next)
  },

  setOrder: (ids) => {
    const cur = get().openIds
    const known = new Set(cur)
    const next = ids.filter((id) => known.has(id))
    for (const id of cur) if (!next.includes(id)) next.push(id)
    if (next.length === cur.length && next.every((id, i) => id === cur[i])) return
    set({ openIds: next })
    persist(next)
  },

  remove: (id) => {
    const cur = get().openIds
    if (!cur.includes(id)) return
    const openIds = cur.filter((x) => x !== id)
    set({ openIds })
    persist(openIds)
  },

  prune: (existing) => {
    const cur = get().openIds
    const openIds = cur.filter((id) => existing.has(id))
    if (openIds.length === cur.length) return
    set({ openIds })
    persist(openIds)
  },
}))
