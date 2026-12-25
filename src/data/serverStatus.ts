'use client'

import { create } from 'zustand'

/**
 * Local-server status for browser tabs (2026-12-25): a light client store that polls
 * `/api/servers/info` per origin (every ~3.5s) plus load events reported by BrowserPane, and
 * exposes stop / start / reload actions used by the tab's status chip.
 */

export type ServerPhase = 'unknown' | 'connecting' | 'live' | 'error' | 'off'

export interface ServerInfo {
  origin: string
  host: string
  port: number
  reachable: boolean
  httpStatus?: number
  latencyMs: number
  error?: string
  checkedAt: number
  job: { id: string; command: string; workdir: string; pid: number; startedAt: string; running: boolean; exitCode: number | null } | null
  lastJob: { status: string; exitCode: number | null; endedAt: string | null } | null
  lastCommand: string | null
  lastWorkdir: string | null
  canStart: boolean
  pid: { pid: number; name?: string } | null
  logTail: string
}

export interface OriginState {
  info: ServerInfo | null
  /** Browser pane is loading/navigating right now. */
  loading: boolean
  /** A start-server request is in flight and the server has not answered yet. */
  starting: boolean
  checking: boolean
  lastError: string | null
}

interface ServerStatusStore {
  byOrigin: Record<string, OriginState>
  ensure: (url: string) => void
  release: (url: string) => void
  refresh: (url: string) => Promise<ServerInfo | null>
  reportLoading: (url: string) => void
  reportLoaded: (url: string) => void
  reportLoadError: (url: string) => void
  stopServer: (url: string, pid?: number) => Promise<{ ok: boolean; error?: string }>
  startServer: (url: string) => Promise<{ ok: boolean; error?: string }>
}

const POLL_MS = 3500
const START_POLL_MS = 900
const START_TIMEOUT_MS = 25_000

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|::1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|(\.local$|^localhost\.localdomain$)/i

/** True when the URL points at a local / LAN server (these tabs get the server status dot). */
export function isLocalServerUrl(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    return LOCAL_HOST.test(u.hostname)
  } catch {
    return false
  }
}

export function originOf(url: string): string {
  try {
    return new URL(url).origin
  } catch {
    return url
  }
}

const empty: OriginState = { info: null, loading: false, starting: false, checking: false, lastError: null }

// Module-level watchers: refcount per origin + poll timer.
const watchers = new Map<string, number>()
const timers = new Map<string, ReturnType<typeof setInterval>>()

function setOrigin(origin: string, patch: Partial<OriginState>): void {
  useServerStatus.setState((s) => ({
    byOrigin: { ...s.byOrigin, [origin]: { ...(s.byOrigin[origin] ?? empty), ...patch } },
  }))
}

/** Phase shown by the tab dot. */
export function derivePhase(st: OriginState | undefined): ServerPhase {
  if (!st) return 'unknown'
  if (st.loading || st.starting) return 'connecting'
  const info = st.info
  if (!info) return 'unknown'
  if (info.reachable) {
    if (typeof info.httpStatus === 'number' && info.httpStatus >= 500) return 'error'
    return 'live'
  }
  // Not answering: a job that claims to be running but doesn't answer is an error, otherwise it's off.
  return info.job?.running ? 'error' : 'off'
}

export function phaseLabel(phase: ServerPhase): string {
  switch (phase) {
    case 'live':
      return 'Live'
    case 'connecting':
      return 'Connecting…'
    case 'error':
      return 'Error'
    case 'off':
      return 'Server off'
    default:
      return 'Checking…'
  }
}

export const useServerStatus = create<ServerStatusStore>()((set, get) => ({
  byOrigin: {},

  ensure: (url) => {
    const origin = originOf(url)
    watchers.set(origin, (watchers.get(origin) ?? 0) + 1)
    if (timers.has(origin)) return
    void get().refresh(url)
    timers.set(
      origin,
      setInterval(() => {
        void get().refresh(url)
      }, POLL_MS),
    )
  },

  release: (url) => {
    const origin = originOf(url)
    const left = (watchers.get(origin) ?? 1) - 1
    if (left > 0) {
      watchers.set(origin, left)
      return
    }
    watchers.delete(origin)
    const t = timers.get(origin)
    if (t) clearInterval(t)
    timers.delete(origin)
  },

  refresh: async (url) => {
    const origin = originOf(url)
    const cur = get().byOrigin[origin] ?? empty
    if (cur.checking) return cur.info
    setOrigin(origin, { checking: true })
    try {
      const r = await fetch(`/api/servers/info?url=${encodeURIComponent(url)}`)
      const j = (await r.json().catch(() => null)) as (ServerInfo & { error?: string }) | null
      if (r.ok && j && typeof j === 'object' && !Array.isArray(j) && 'origin' in j) {
        const wasStarting = get().byOrigin[origin]?.starting === true
        setOrigin(origin, {
          info: j as ServerInfo,
          checking: false,
          lastError: null,
          starting: wasStarting && !j.reachable,
        })
        return j as ServerInfo
      }
      setOrigin(origin, { checking: false, lastError: (j && 'error' in j && j.error) || 'Status unavailable' })
      return null
    } catch {
      setOrigin(origin, { checking: false, lastError: 'Status unavailable' })
      return null
    }
  },

  reportLoading: (url) => setOrigin(originOf(url), { loading: true }),
  reportLoaded: (url) => {
    const origin = originOf(url)
    setOrigin(origin, { loading: false })
    void get().refresh(url)
  },
  reportLoadError: (url) => {
    const origin = originOf(url)
    setOrigin(origin, { loading: false })
    void get().refresh(url)
  },

  stopServer: async (url, pid) => {
    const origin = originOf(url)
    try {
      const r = await fetch('/api/servers/stop', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url, ...(typeof pid === 'number' ? { pid } : {}) }),
      })
      const j = (await r.json().catch(() => null)) as { error?: string } | null
      if (!r.ok) return { ok: false, error: j?.error || 'Could not stop the server.' }
      setOrigin(origin, { starting: false })
      // Give the OS a moment to release the port, then re-probe.
      setTimeout(() => void get().refresh(url), 500)
      return { ok: true }
    } catch {
      return { ok: false, error: 'Could not stop the server.' }
    }
  },

  startServer: async (url) => {
    const origin = originOf(url)
    try {
      const r = await fetch('/api/servers/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url }),
      })
      const j = (await r.json().catch(() => null)) as { error?: string } | null
      if (!r.ok) return { ok: false, error: j?.error || 'Could not start the server.' }
      setOrigin(origin, { starting: true, lastError: null })
      // Poll fast until the server answers, then tell the tab to reload once.
      const started = Date.now()
      let reloaded = false
      const tick = async () => {
        const info = await get().refresh(url)
        if (info?.reachable) {
          setOrigin(origin, { starting: false })
          if (!reloaded) {
            reloaded = true
            window.dispatchEvent(new CustomEvent('flowr:browser-reload', { detail: { origin, hard: false } }))
          }
          return
        }
        if (Date.now() - started > START_TIMEOUT_MS) {
          setOrigin(origin, { starting: false, lastError: 'The server did not answer in time — check its log.' })
          return
        }
        setTimeout(() => void tick(), START_POLL_MS)
      }
      setTimeout(() => void tick(), START_POLL_MS)
      return { ok: true }
    } catch {
      return { ok: false, error: 'Could not start the server.' }
    }
  },
}))

/** Ask the browser pane showing `url` to reload (hard = ignore cache). */
export function reloadBrowserTab(url: string, hard: boolean): void {
  window.dispatchEvent(new CustomEvent('flowr:browser-reload', { detail: { origin: originOf(url), hard } }))
}
