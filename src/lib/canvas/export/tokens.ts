/**
 * Colour resolution for the server-side board renderer (S8.1).
 *
 * Board styles store CSS custom properties (`var(--bone-100)`, `var(--bone-90)`,
 * `var(--brand-blue)` …) which the app resolves in the browser. Exports run in Node, so the
 * dark-theme values from `src/app/globals.css` are mirrored here (the board is used in the
 * dark UI; a poster on a light page simply carries hex colours in its styles).
 */
import type { CanvasStyleExt } from '@/data/store.types';

/** Dark-theme token values (src/app/globals.css `.dark`). */
export const CANVAS_DARK_TOKENS: Record<string, string> = {
  '--app-background': '#141413',
  '--app-panel': '#2A2A28',
  '--app-dark': '#121212',
  '--sys-color': '#232322',
  '--bone-100': '#eeeee8',
  '--bone-90': 'rgba(233,233,226,0.9)',
  '--bone-80': 'rgba(233,233,226,0.8)',
  '--bone-70': 'rgba(233,233,226,0.7)',
  '--bone-60': 'rgba(233,233,226,0.6)',
  '--bone-50': 'rgba(233,233,226,0.5)',
  '--bone-45': 'rgba(233,233,226,0.45)',
  '--bone-40': 'rgba(233,233,226,0.4)',
  '--bone-30': 'rgba(233,233,226,0.3)',
  '--bone-20': 'rgba(233,233,226,0.2)',
  '--bone-15': 'rgba(233,233,226,0.15)',
  '--bone-12': 'rgba(233,233,226,0.12)',
  '--bone-10': 'rgba(233,233,226,0.1)',
  '--bone-6': 'rgba(233,233,226,0.06)',
  '--bone-5': 'rgba(233,233,226,0.05)',
  '--brand-blue': '#2A78D6',
  '--tone-red': '#e5484d',
  '--tone-green': '#30a46c',
};

const FALLBACK_TEXT = '#eeeee8';
export const DEFAULT_FONT_STACK = "Inter, 'Segoe UI', system-ui, -apple-system, sans-serif";

/** Replace every `var(--token)`/`var(--token, fallback)` with a literal CSS colour. */
export function resolveCanvasColor(input?: string | null): string | undefined {
  if (!input) return undefined;
  const raw = input.trim();
  if (!raw) return undefined;
  if (raw === 'transparent' || raw === 'none') return raw;
  const m = /^var\((--[a-z0-9-]+)(?:\s*,\s*([^)]+))?\)$/i.exec(raw);
  if (m) {
    const token = m[1].toLowerCase();
    return CANVAS_DARK_TOKENS[token] ?? (m[2]?.trim() || FALLBACK_TEXT);
  }
  // var() nested inside another colour function (rare) — replace occurrences.
  if (raw.includes('var(')) {
    return raw.replace(/var\((--[a-z0-9-]+)(?:\s*,\s*([^)]+))?\)/gi, (_all, name: string, fb?: string) => {
      return CANVAS_DARK_TOKENS[name.toLowerCase()] ?? (fb?.trim() || FALLBACK_TEXT);
    });
  }
  return raw;
}

/** Page background fill from the canvas background record (same rule as CanvasPage). */
export function canvasBackgroundCss(bg?: { color?: string; opacity?: number } | null): string {
  const color = bg?.color && bg.color !== 'default' ? bg.color : 'var(--app-background)';
  const resolved = resolveCanvasColor(color) ?? CANVAS_DARK_TOKENS['--app-background'];
  if (/^#[0-9a-f]{6}$/i.test(resolved)) {
    const op = bg?.opacity ?? 1;
    if (op >= 1) return resolved;
    const r = parseInt(resolved.slice(1, 3), 16);
    const g = parseInt(resolved.slice(3, 5), 16);
    const b = parseInt(resolved.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${op})`;
  }
  return resolved;
}

/** Stroke colour for a linear shape (arrow/line): explicit stroke or the amber default. */
export function linearStroke(style: CanvasStyleExt, fallback: string): string {
  const raw = style.stroke && style.stroke !== 'transparent' ? style.stroke : fallback;
  return resolveCanvasColor(raw) ?? fallback;
}

export { FALLBACK_TEXT };
