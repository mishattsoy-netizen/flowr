// src/lib/urls.ts

/**
 * Single source of truth for this app's own domain and its Supabase project.
 *
 * Domains come from the environment so a future move is a dashboard change,
 * not a code change and a release. Only the fallbacks below may contain a
 * literal domain — everywhere else imports from here.
 */

/** This app's public origin. Set NEXT_PUBLIC_APP_URL in Vercel. */
export const APP_URL = (
  process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
).replace(/\/$/, '')

/**
 * The Supabase project's real origin.
 *
 * Distinct from NEXT_PUBLIC_SUPABASE_URL, which in production points at this
 * app's own domain so requests route through the /auth/v1 and /rest/v1
 * rewrites in next.config.ts. Server-side clients, storage uploads, and the
 * realtime socket must reach Supabase directly and use this instead.
 */
export const SUPABASE_PROJECT_URL =
  process.env.NEXT_PUBLIC_SUPABASE_PROJECT_URL ||
  'https://qmufalwubepttjxehvit.supabase.co'

/** Realtime websocket endpoint, derived so it cannot drift from the project URL. */
export const SUPABASE_REALTIME_URL = SUPABASE_PROJECT_URL.replace(/^https:/, 'wss:')

/**
 * Origins permitted to call this app's API routes.
 *
 * Exact matches only. The previous implementation used substring matching,
 * which would accept `https://app.flowr.website.evil.com`.
 *
 * The marketing site is deliberately absent: it is static and has no chat.
 */
export function isAllowedOrigin(origin: string): boolean {
  if (origin === APP_URL || origin === 'https://app.flowr.website') return true
  if (origin.startsWith('app://')) return true

  try {
    const { hostname, protocol } = new URL(origin)
    if (protocol !== 'http:' && protocol !== 'https:') return false
    return hostname === 'localhost' || hostname === '127.0.0.1'
  } catch {
    return false
  }
}
