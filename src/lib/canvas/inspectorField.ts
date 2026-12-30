/**
 * Inspector numeric field logic (S3) — pure, so scrubbing/typing rules are unit-tested without
 * React. The InspectorField component on top of this enforces:
 *   - drag the glyph to scrub (dx/2 per unit, Shift ×10), live updates, one commit at the end
 *   - ↑/↓ = ±step (Shift ×10)
 *   - typed math is allowed: `100+20`, `(640-40)/2`, `12.5*2` (safe parser, no eval)
 *   - Enter/blur commits, Esc reverts
 */

export const MIXED = Symbol('mixed');
export type MaybeMixed<T> = T | typeof MIXED;

export function isMixed<T>(v: MaybeMixed<T> | undefined): v is typeof MIXED {
  return v === MIXED;
}

/** The common value across blocks, or MIXED when they differ (undefined for an empty list). */
export function mixedOf<T>(items: readonly unknown[], get: (item: never) => T): MaybeMixed<T> | undefined {
  if (items.length === 0) return undefined;
  const first = get(items[0] as never);
  for (let i = 1; i < items.length; i++) {
    if (get(items[i] as never) !== first) return MIXED;
  }
  return first;
}

/** Safe arithmetic parser: numbers, + - * /, parentheses, unary plus/minus. Returns null when invalid. */
export function parseNumberExpression(raw: string): number | null {
  const s = raw.trim().replace(/,/g, '.').replace(/[×x]/g, '*').replace(/÷/g, '/');
  if (!s) return null;
  let i = 0;
  const ws = () => {
    while (i < s.length && /\s/.test(s[i])) i++;
  };
  const parseFactor = (): number | null => {
    ws();
    const c = s[i];
    if (c === '+') {
      i++;
      return parseFactor();
    }
    if (c === '-') {
      i++;
      const v = parseFactor();
      return v === null ? null : -v;
    }
    if (c === '(') {
      i++;
      const v = parseExpr();
      if (v === null) return null;
      ws();
      if (s[i] !== ')') return null;
      i++;
      return v;
    }
    const m = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(s.slice(i));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;
    for (;;) {
      ws();
      const c = s[i];
      if (c !== '*' && c !== '/') break;
      i++;
      const right = parseFactor();
      if (right === null) return null;
      if (c === '/' && right === 0) return null;
      left = c === '*' ? left * right : left / right;
    }
    return left;
  };
  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    for (;;) {
      ws();
      const c = s[i];
      if (c !== '+' && c !== '-') break;
      i++;
      const right = parseTerm();
      if (right === null) return null;
      left = c === '+' ? left + right : left - right;
    }
    return left;
  };
  const v = parseExpr();
  ws();
  if (i !== s.length || v === null || !Number.isFinite(v)) return null;
  return v;
}

export function clampNumber(v: number, min?: number, max?: number): number {
  let out = v;
  if (min !== undefined && out < min) out = min;
  if (max !== undefined && out > max) out = max;
  return out;
}

export function snapToStep(v: number, step = 1): number {
  const inv = 1 / step;
  return Math.round(v * inv) / inv;
}

/** ↑/↓ nudge: ±step, Shift = ±step×10. */
export function stepNumber(value: number, direction: 1 | -1, step = 1, coarse = false): number {
  const s = step * (coarse ? 10 : 1);
  return snapToStep(value + direction * s, step);
}

export function formatFieldNumber(v: number, precision = 0): string {
  if (!Number.isFinite(v)) return '';
  const p = Math.max(0, Math.min(4, precision));
  if (p === 0) return String(Math.round(v));
  return String(Math.round(v * 10 ** p) / 10 ** p);
}
