/**
 * Browser pane address helpers (Slice 5l.6).
 * Pure functions so the address bar rules can be unit-tested without a DOM.
 */

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?([/?#]|$)/i;
const SEARCH = 'https://duckduckgo.com/?q=';

/** Turn whatever the user typed in the address bar into a navigable URL. */
export function normalizeAddress(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (SCHEME.test(s)) return s;
  if (/^(about|data):/i.test(s)) return s;
  if (LOCAL.test(s)) return `http://${s}`;
  const host = s.split(/[/?#]/)[0];
  if (!/\s/.test(s) && host.includes('.') && !host.startsWith('.') && !host.endsWith('.')) return `https://${s}`;
  return `${SEARCH}${encodeURIComponent(s)}`;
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
