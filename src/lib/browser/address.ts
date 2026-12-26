/**
 * Browser pane address helpers (Slice 5l.6).
 * Pure functions so the address bar rules can be unit-tested without a DOM.
 */

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?([/?#]|$)/i;
/** Search engines offered in Settings → General (the address bar fallback for plain phrases). */
export const SEARCH_ENGINES = {
  duckduckgo: { label: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=', home: 'https://duckduckgo.com/' },
  google: { label: 'Google', url: 'https://www.google.com/search?q=', home: 'https://www.google.com/' },
  brave: { label: 'Brave Search', url: 'https://search.brave.com/search?q=', home: 'https://search.brave.com/' },
  bing: { label: 'Bing', url: 'https://www.bing.com/search?q=', home: 'https://www.bing.com/' },
  startpage: { label: 'Startpage', url: 'https://www.startpage.com/sp/search?query=', home: 'https://www.startpage.com/' },
} as const;

/** Home page for a new browser tab — follows the search engine chosen in Settings → General. */
export function engineHome(engine: SearchEngineId): string {
  return (SEARCH_ENGINES[engine] ?? SEARCH_ENGINES.duckduckgo).home;
}

export type SearchEngineId = keyof typeof SEARCH_ENGINES;

export function isSearchEngine(value: unknown): value is SearchEngineId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SEARCH_ENGINES, value);
}

/** Turn whatever the user typed in the address bar into a navigable URL. */
export function normalizeAddress(raw: string, engine: SearchEngineId = 'duckduckgo'): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (SCHEME.test(s)) return s;
  if (/^(about|data):/i.test(s)) return s;
  if (LOCAL.test(s)) return `http://${s}`;
  const host = s.split(/[/?#]/)[0];
  if (!/\s/.test(s) && host.includes('.') && !host.startsWith('.') && !host.endsWith('.')) return `https://${s}`;
  const base = (SEARCH_ENGINES[engine] ?? SEARCH_ENGINES.duckduckgo).url;
  return `${base}${encodeURIComponent(s)}`;
}

/** Only http(s) pages are allowed inside the pane. */
export function isWebUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Short display form for the address bar (no scheme, no trailing slash). */
export function prettyUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname === '/' ? '' : u.pathname;
    return `${u.host}${path}${u.search}${u.hash}`;
  } catch {
    return url;
  }
}
