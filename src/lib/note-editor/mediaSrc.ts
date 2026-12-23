/**
 * Resolve a media src stored in a note (e.g. `assets/showcase-figure.jpg`) to a URL the
 * editor can load through the vault attachments endpoint. Remote/data/api URLs pass through.
 * The canonical relative path stays unchanged in the document so Markdown round-trips.
 */
export function resolveMediaSrc(raw: unknown): string {
  const src = typeof raw === 'string' ? raw.trim() : '';
  if (!src) return '';
  if (/^(?:[a-z][a-z0-9+.-]*:|\/|#|\?)/i.test(src)) return src;
  const rel = src.replace(/^\.\//, '');
  return `/api/vault/attachments?path=${encodeURIComponent(rel)}`;
}
