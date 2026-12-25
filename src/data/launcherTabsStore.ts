'use client'

import { create } from 'zustand'

/**
 * Split-mode Launcher tabs. A launcher tab is a workspace column showing the column launcher
 * placeholder; selecting Launcher in the + popup opens a new launcher tab (like browser tabs).
 * Split-only — never enters openTabIds / the fullscreen header.
 */

const STORAGE_KEY = 'flowr.launcherTabs.v1'

export interface LauncherTab {
  id: string
}

function makeId(): string {
  return 'lt' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

function persist(tabs: LauncherTab[], activeId: string | null): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ tabs, activeId }))
  } catch {
    /* storage unavailable */
  }
}

interface LauncherTabsStore {
  tabs: LauncherTab[]
  activeId: string | null
  hydrated: boolean
  hydrate: () => void
  openTab: () => string
  closeTab: (id: string) => void
  activate: (id: string) => void
  reorderTab: (fromId: string, toId: string) => void
}

export const useLauncherTabsStore = create<LauncherTabsStore>()((set, get) => ({
  tabs: [],
  activeId: null,
  hydrated: false,

  hydrate: () => {
    if (get().hydrated) return
    let tabs: LauncherTab[] = []
    let activeId: string | null = null
    if (typeof window !== 'undefined') {
      try {
        const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null') as
          | { tabs?: unknown; activeId?: unknown }
          | null
        if (raw && Array.isArray(raw.tabs)) {
          const seen = new Set<string>()
          for (const item of raw.tabs) {
            if (!item || typeof item !== 'object') continue
            const t = item as Record<string, unknown>
            const id = typeof t.id === 'string' && t.id ? t.id : makeId()
            if (seen.has(id)) continue
            seen.add(id)
            tabs.push({ id })
          }
          tabs = tabs.slice(-1)
          if (typeof raw.activeId === 'string' && tabs.some((t) => t.id === raw.activeId)) {
            activeId = raw.activeId
          }
        }
      } catch {
        /* corrupted storage — start clean */
      }
    }
    if (!activeId && tabs.length) activeId = tabs[tabs.length - 1].id
    set({ tabs, activeId, hydrated: true })
  },

  openTab: () => {
    get().hydrate()
    const cur = get().tabs
    // A workspace header only ever shows one Launcher tab.
    if (cur.length > 0) {
      const tab = cur[0]
      if (get().activeId !== tab.id || cur.length !== 1) {
        set({ tabs: [tab], activeId: tab.id })
        persist([tab], tab.id)
      }
      return tab.id
    }
    const tab: LauncherTab = { id: makeId() }
    set({ tabs: [tab], activeId: tab.id })
    persist([tab], tab.id)
    return tab.id
  },

  closeTab: (id) => {
    const cur = get().tabs
    const idx = cur.findIndex((t) => t.id === id)
    if (idx < 0) return
    const next = cur.filter((t) => t.id !== id)
    let activeId = get().activeId
    if (activeId === id) {
      const neighbor = next[Math.min(idx, next.length - 1)]
      activeId = neighbor ? neighbor.id : null
    } else if (activeId && !next.some((t) => t.id === activeId)) {
      activeId = next[next.length - 1]?.id ?? null
    }
    set({ tabs: next, activeId })
    persist(next, activeId)
  },

  activate: (id) => {
    if (!get().tabs.some((t) => t.id === id)) return
    if (get().activeId === id) return
    set({ activeId: id })
    persist(get().tabs, id)
  },

  reorderTab: (fromId, toId) => {
    if (fromId === toId) return
    const cur = get().tabs
    const a = cur.findIndex((t) => t.id === fromId)
    const b = cur.findIndex((t) => t.id === toId)
    if (a < 0 || b < 0 || a === b) return
    const next = [...cur]
    const [moved] = next.splice(a, 1)
    next.splice(b, 0, moved)
    set({ tabs: next })
    persist(next, get().activeId)
  },
}))
