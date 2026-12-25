'use client'

import { create } from 'zustand'

/**
 * Embedded browser preferences (split-mode BrowserPane): zoom, cookie policy and site permission
 * switches. Persisted per machine and pushed to the Electron main process so the webview
 * permission handler + cookie stripping actually honour the switches.
 */

export type BrowserCookieMode = 'allow' | 'block_third_party' | 'block_all'

export interface BrowserPermissions {
  location: boolean
  camera: boolean
  microphone: boolean
  notifications: boolean
  clipboard: boolean
}

const STORAGE_KEY = 'flowr.browser.settings.v1'

const DEFAULT_PERMISSIONS: BrowserPermissions = {
  location: false,
  camera: false,
  microphone: false,
  notifications: false,
  clipboard: false,
}

function clampZoom(n: number): number {
  if (!Number.isFinite(n)) return 100
  return Math.min(200, Math.max(50, Math.round(n / 10) * 10))
}

function persist(state: { zoom: number; cookieMode: BrowserCookieMode; permissions: BrowserPermissions }): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    /* storage unavailable */
  }
  const desktop = (window as unknown as {
    flowrDesktop?: {
      browserSetSettings?: (s: { cookies: BrowserCookieMode; permissions: BrowserPermissions }) => Promise<unknown> | void
    }
  }).flowrDesktop
  try {
    // Main-process handlers may be absent until Electron is restarted after an update; swallow
    // that rejection so it never surfaces as an unhandled runtime error in the UI.
    void Promise.resolve(
      desktop?.browserSetSettings?.({ cookies: state.cookieMode, permissions: state.permissions }),
    ).catch(() => {})
  } catch {
    /* older desktop build */
  }
}

interface BrowserSettingsStore {
  zoom: number
  cookieMode: BrowserCookieMode
  permissions: BrowserPermissions
  hydrated: boolean
  hydrate: () => void
  setZoom: (zoom: number) => void
  zoomBy: (delta: number) => void
  resetZoom: () => void
  setCookieMode: (mode: BrowserCookieMode) => void
  setPermission: (key: keyof BrowserPermissions, value: boolean) => void
  clearData: () => Promise<void>
}

export const useBrowserSettingsStore = create<BrowserSettingsStore>()((set, get) => ({
  zoom: 100,
  cookieMode: 'allow',
  permissions: DEFAULT_PERMISSIONS,
  hydrated: false,

  hydrate: () => {
    if (get().hydrated) return
    let zoom = 100
    let cookieMode: BrowserCookieMode = 'allow'
    let permissions: BrowserPermissions = { ...DEFAULT_PERMISSIONS }
    if (typeof window !== 'undefined') {
      try {
        const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null') as
          | { zoom?: unknown; cookieMode?: unknown; permissions?: unknown }
          | null
        if (raw && typeof raw === 'object') {
          if (typeof raw.zoom === 'number') zoom = clampZoom(raw.zoom)
          if (raw.cookieMode === 'allow' || raw.cookieMode === 'block_third_party' || raw.cookieMode === 'block_all') {
            cookieMode = raw.cookieMode
          }
          if (raw.permissions && typeof raw.permissions === 'object') {
            const p = raw.permissions as Record<string, unknown>
            permissions = {
              location: p.location === true,
              camera: p.camera === true,
              microphone: p.microphone === true,
              notifications: p.notifications === true,
              clipboard: p.clipboard === true,
            }
          }
        }
      } catch {
        /* corrupted storage — defaults */
      }
    }
    set({ zoom, cookieMode, permissions, hydrated: true })
    persist({ zoom, cookieMode, permissions })
  },

  setZoom: (zoom) => {
    const next = clampZoom(zoom)
    if (next === get().zoom) return
    set({ zoom: next })
    persist({ zoom: next, cookieMode: get().cookieMode, permissions: get().permissions })
  },

  zoomBy: (delta) => {
    get().setZoom(get().zoom + delta)
  },

  resetZoom: () => {
    get().setZoom(100)
  },

  setCookieMode: (cookieMode) => {
    if (cookieMode === get().cookieMode) return
    set({ cookieMode })
    persist({ zoom: get().zoom, cookieMode, permissions: get().permissions })
  },

  setPermission: (key, value) => {
    const next = { ...get().permissions, [key]: value }
    set({ permissions: next })
    persist({ zoom: get().zoom, cookieMode: get().cookieMode, permissions: next })
  },

  clearData: async () => {
    const desktop = (window as unknown as {
      flowrDesktop?: { browserClearData?: () => Promise<unknown> | void }
    }).flowrDesktop
    try {
      if (desktop?.browserClearData) {
        await desktop.browserClearData()
        return
      }
    } catch {
      /* handler missing in an older Electron main process — fall through to web fallback */
    }
    try {
      window.localStorage.removeItem('flowr.browser.url')
    } catch {
      /* storage unavailable */
    }
  },
}))
