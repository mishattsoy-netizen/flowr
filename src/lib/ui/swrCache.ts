/**
 * Stale-while-revalidate cache for page data.
 * Values live in a module-level Map for instant synchronous reads and are
 * mirrored to localStorage (prefixed) so they survive reloads. Every storage
 * access is guarded — a broken or unavailable localStorage never throws.
 */

const CACHE_PREFIX = 'flowr.uiCache.';

const memoryCache = new Map<string, unknown>();

function getStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Synchronously read a cached value, or null when absent/unreadable. */
export function readUiCache<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  if (memoryCache.has(key)) return memoryCache.get(key) as T;
  const store = getStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(CACHE_PREFIX + key);
    if (raw === null) return null;
    const value = JSON.parse(raw) as T;
    memoryCache.set(key, value);
    return value;
  } catch {
    return null;
  }
}

/** Store a value in memory and (best effort) in localStorage. */
export function writeUiCache<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  memoryCache.set(key, value);
  const store = getStorage();
  if (!store) return;
  try {
    store.setItem(CACHE_PREFIX + key, JSON.stringify(value));
  } catch {
    // Quota exceeded or privacy mode — the in-memory copy still works.
  }
}

/** Remove one key, or every cached value when called without a key. */
export function clearUiCache(key?: string): void {
  if (typeof window === 'undefined') return;
  if (key !== undefined) {
    memoryCache.delete(key);
    try {
      getStorage()?.removeItem(CACHE_PREFIX + key);
    } catch {
      // Ignore unreadable storage.
    }
    return;
  }
  memoryCache.clear();
  const store = getStorage();
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
    }
    for (const k of keys) store.removeItem(k);
  } catch {
    // Ignore unreadable storage.
  }
}
