import { SHORTCUT_GROUPS } from '@/components/settings/catalog'
import {
  currentPlatform,
  formatShortcut,
  orderTokens,
  shortcutFromEvent,
  type NormalizedKeyEvent,
  type Platform,
} from '@/lib/platform'

/** Persistent per-device shortcut overrides: `{ [actionId]: ["Mod", "F"] }` (platform-neutral tokens). */
export const SHORTCUTS_STORAGE_KEY = 'flowr.shortcuts'
export const SHORTCUTS_CHANGED_EVENT = 'flowr:shortcuts-changed'

export type ShortcutOverrides = Record<string, string[]>

const DEFAULTS: Record<string, string[]> = (() => {
  const map: Record<string, string[]> = {}
  for (const group of SHORTCUT_GROUPS) for (const item of group.items) map[item.id] = item.tokens
  return map
})()

function sanitize(raw: unknown): ShortcutOverrides {
  if (!raw || typeof raw !== 'object') return {}
  const out: ShortcutOverrides = {}
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(v) && v.length > 0 && v.every((t) => typeof t === 'string' && t.length > 0)) out[id] = v as string[]
  }
  return out
}

export function loadShortcutOverrides(): ShortcutOverrides {
  if (typeof window === 'undefined') return {}
  try {
    return sanitize(JSON.parse(window.localStorage.getItem(SHORTCUTS_STORAGE_KEY) ?? '{}'))
  } catch {
    return {}
  }
}

export function saveShortcutOverrides(overrides: ShortcutOverrides): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SHORTCUTS_STORAGE_KEY, JSON.stringify(sanitize(overrides)))
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(SHORTCUTS_CHANGED_EVENT))
}

export function defaultBinding(id: string): string[] {
  return DEFAULTS[id] ?? []
}

export function bindingFor(id: string, overrides: ShortcutOverrides = loadShortcutOverrides()): string[] {
  return overrides[id] ?? DEFAULTS[id] ?? []
}

export function bindingLabel(
  id: string,
  overrides: ShortcutOverrides = loadShortcutOverrides(),
  platform: Platform = currentPlatform(),
): string {
  return formatShortcut(bindingFor(id, overrides), platform)
}

/** True when the keydown matches the action's current binding (default or override). */
export function matchesShortcut(
  e: NormalizedKeyEvent,
  id: string,
  overrides: ShortcutOverrides = loadShortcutOverrides(),
  platform: Platform = currentPlatform(),
): boolean {
  const want = bindingFor(id, overrides)
  if (want.length === 0) return false
  const got = shortcutFromEvent(e, platform)
  if (!got) return false
  return orderTokens(got, platform).join('+') === orderTokens(want, platform).join('+')
}
