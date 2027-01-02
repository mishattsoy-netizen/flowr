/**
 * Parse a `flowr://` deep link sent to the desktop app.
 * Supported: `flowr://import?url=<encoded https page url>` (the "Open in Flowr" button on
 * a shared web page). Only http(s) targets are accepted.
 */
export interface ImportDeepLink {
  kind: 'import';
  url: string;
}

export function parseDeepLink(raw: string): ImportDeepLink | null {
  let u: URL;
  try {
    u = new URL(String(raw ?? '').trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'flowr:') return null;
  // flowr://import?url=… → hostname "import"; tolerates flowr:/import and flowr:import forms too.
  const action = (u.hostname || u.pathname.replace(/^\/+/, '')).toLowerCase();
  if (action !== 'import') return null;
  const target = u.searchParams.get('url') ?? '';
  let t: URL;
  try {
    t = new URL(target);
  } catch {
    return null;
  }
  if (t.protocol !== 'https:' && t.protocol !== 'http:') return null;
  return { kind: 'import', url: t.toString() };
}
