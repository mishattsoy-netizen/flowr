'use client'

import { create } from 'zustand'

/**
 * Split-mode browser tabs. Each tab keeps its URL + last known page title; titles fall back to a
 * readable URL in the workspace header when a site/page has no title (localhost, in-flight search).
 * Browser tabs are intentionally split-only: they never enter openTabIds / the fullscreen header.
 */

const STORAGE_KEY = 'flowr.browserTabs.v1'
export const DEFAULT_BROWSER_URL = 'https://duckduckgo.com/'

export interface BrowserTab {
  id: string
  url: string
  title?: string
}

function makeId(): string {
  return 'bt' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

function persist(tabs: BrowserTab[], activeId: string | null): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ tabs, activeId }))
  } catch {
    /* storage unavailable */
  }
}

/** Header label: page title when known, otherwise a compact readable URL (host + path/query). */
export function browserTabLabel(tab: { url?: string; title?: string }): string {
  const title = tab.title?.trim()
  if (title) return title
  const raw = tab.url?.trim()
  if (!raw) return 'New Tab'
  try {
    const u = new URL(raw)
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      const path = u.pathname && u.pathname !== '/' ? u.pathname : ''
      const query = u.search ? u.search : ''
      const out = `${u.host}${path}${query}`
      return out.length > 64 ? out.slice(0, 63) + '…' : out
    }
    return raw.replace(/^about:/, '') || raw
  } catch {
    return raw
  }
}

interface BrowserTabsStore {
  tabs: BrowserTab[]
  activeId: string | null
  hydrated: boolean
  hydrate: () => void
  /** Create a new browser tab (default search home), make it active, persist. */
  openTab: (url?: string) => string
  closeTab: (id: string) => void
  activate: (id: string) => void
  updateTab: (id: string, patch: { url?: string; title?: string }) => void
  reorderTab: (fromId: string, toId: string) => void
}

export const useBrowserTabsStore = create<BrowserTabsStore>()((set, get) => ({
  tabs: [],
  activeId: null,
  hydrated: false,

  hydrate: () => {
    if (get().hydrated) return
    let tabs: BrowserTab[] = []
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
            const url = typeof t.url === 'string' && t.url ? t.url : DEFAULT_BROWSER_URL
            const title = typeof t.title === 'string' ? t.title : undefined
            if (seen.has(id)) continue
            seen.add(id)
            tabs.push({ id, url, ...(title ? { title } : {}) })
          }
          tabs = tabs.slice(-12)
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

  openTab: (url) => {
    get().hydrate()
    const cur = get().tabs
    const tab: BrowserTab = {
      id: makeId(),
      url: url && url.trim() ? url.trim() : DEFAULT_BROWSER_URL,
    }
    const next = [...cur, tab].slice(-12)
    set({ tabs: next, activeId: tab.id })
    persist(next, tab.id)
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

  updateTab: (id, patch) => {
    const cur = get().tabs
    let changed = false
    const next = cur.map((t) => {
      if (t.id !== id) return t
      const url = patch.url !== undefined ? patch.url : t.url
      const title = patch.title !== undefined ? patch.title : t.title
      if (url === t.url && title === t.title) return t
      changed = true
      return { ...t, url, ...(title ? { title } : { title: undefined }) }
    })
    if (!changed) return
    // Drop undefined title keys so persisted JSON stays tidy
    const clean = next.map((t) => ({
      id: t.id,
      url: t.url,
      ...(t.title ? { title: t.title } : {}),
    }))
    set({ tabs: clean })
    persist(clean, get().activeId)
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
