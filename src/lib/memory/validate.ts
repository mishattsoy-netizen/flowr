/** Lightweight validation for memory content (no secrets, sane size). */

export function looksLikeSecret(text: string): boolean {
  if (!text) return false;
  const patterns = [
    /\bsk-(?:or-v1-|proj-|live-|test-)?[A-Za-z0-9_-]{16,}\b/,
    /\bAIza[0-9A-Za-z_-]{20,}\b/,
    /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
    /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /\b(?:api[_-]?key|secret|password|passwd|token)\s*[:=]\s*["']?[A-Za-z0-9_\-./+]{12,}/i,
  ];
  return patterns.some((re) => re.test(text));
}

export function sanitizeMemoryTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 120);
}

export function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const t = item.trim().toLowerCase().replace(/[^a-z0-9 _-]+/g, '').slice(0, 30);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= 12) break;
  }
  return out;
}

/** Trim an over-budget body to a word boundary. Returns the (possibly shortened) body. */
export function fitMemoryBody(body: string, perMemoryTokens: number): string {
  const maxChars = Math.max(80, perMemoryTokens * 4);
  const clean = body.replace(/\r\n/g, '\n').trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, Math.max(0, maxChars - 1));
  const space = cut.lastIndexOf(' ');
  return `${(space > maxChars * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function memoryTokens(title: string, body: string): number {
  return Math.ceil((title.length + 2 + body.length) / 4);
}
