/**
 * Design-token bindings for canvas blocks (S4, schema v3).
 *
 * A block can bind its paint to the canvas's design system instead of a raw value:
 *   fillToken / strokeToken / textToken / shadowToken → a key in the `flowr` design system
 *   fontRole → display (serif) | body (DM Sans) | mono (DM Mono)
 *
 * Tokens are resolved at the rendering boundary (`resolveCanvasStyle`), so the board, the SVG
 * export and the PNG/PDF raster all paint the same value. A bound token WINS over the raw
 * colour; an unknown token key falls back to the raw value. The token catalogue comes straight
 * from `src/lib/design/library/flowr/tokens.json` (dark theme = Flowr app default).
 */
import rawTokens from '@/lib/design/library/flowr/tokens.json';
import type { CanvasStyleExt } from '@/data/store.types';
import type { TextFontFamily } from './textFonts';
import type { ShadowSpec } from './effects';

const RAW = rawTokens as Record<string, unknown>;
// tokens.json nests a couple of maps inside `colors` (e.g. page-kinds) — only flat string
// values are bindable tokens.
const onlyStrings = (o: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries((o ?? {}) as Record<string, unknown>).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
const COLORS = onlyStrings(RAW.colors);
const SHADOWS = onlyStrings(RAW.shadows);

export type ColorTokenGroup = 'accent' | 'ink' | 'surface' | 'rule' | 'state';

export interface ColorToken {
  key: string;
  value: string;
  group: ColorTokenGroup;
}

const GROUP_RANK: Record<ColorTokenGroup, number> = { accent: 0, ink: 1, surface: 2, rule: 3, state: 4 };

export const COLOR_GROUP_LABEL: Record<ColorTokenGroup, string> = {
  accent: 'Accent',
  ink: 'Ink & lines',
  surface: 'Surfaces',
  rule: 'Rules',
  state: 'State',
};

function groupOf(key: string): ColorTokenGroup {
  if (/blue|brand|accent/.test(key)) return 'accent';
  if (/^rule/.test(key)) return 'rule';
  if (/bone|^ink$|^on-|header-fill|hover-fill/.test(key)) return 'ink';
  if (/ground|surface|panel|sys|card|app-dark/.test(key)) return 'surface';
  return 'state';
}

/** Every colour token of the design system, grouped (accent → ink → surface → rule → state). */
export const COLOR_TOKENS: ColorToken[] = Object.entries(COLORS)
  .map(([key, value]) => ({ key, value, group: groupOf(key) }))
  .sort((a, b) => GROUP_RANK[a.group] - GROUP_RANK[b.group] || a.key.localeCompare(b.key));

export const COLOR_TOKENS_BY_GROUP: Array<{ group: ColorTokenGroup; label: string; tokens: ColorToken[] }> = (
  ['accent', 'ink', 'surface', 'rule', 'state'] as ColorTokenGroup[]
)
  .map((group) => ({ group, label: COLOR_GROUP_LABEL[group], tokens: COLOR_TOKENS.filter((t) => t.group === group) }))
  .filter((g) => g.tokens.length > 0);

/** Resolve a colour token key to its value, or undefined when the key is unknown/empty. */
export function colorToken(key: string | undefined | null): string | undefined {
  if (!key) return undefined;
  return Object.prototype.hasOwnProperty.call(COLORS, key) ? COLORS[key] : undefined;
}

/** True when `key` is a colour token of the active catalogue. */
export function isColorToken(key: string): boolean {
  return colorToken(key) !== undefined;
}

// ─── Fonts ───────────────────────────────────────────────────────────────────

export type FontRole = 'display' | 'sans' | 'mono';

export const FONT_ROLE_OPTIONS: Array<{ role: FontRole; label: string; hint: string; family: TextFontFamily }> = [
  { role: 'display', label: 'Display', hint: 'Serif headings (Libertinus Serif)', family: 'serif' },
  { role: 'sans', label: 'Body', hint: 'DM Sans body text', family: 'sans' },
  { role: 'mono', label: 'Mono', hint: 'DM Mono technical text', family: 'mono' },
];

export function fontRoleFamily(role: string | undefined | null): TextFontFamily | undefined {
  if (role === 'display') return 'serif';
  if (role === 'sans') return 'sans';
  if (role === 'mono') return 'mono';
  return undefined;
}

/** Effective canvas font family for a block: a bound fontRole wins over the raw fontFamily. */
export function resolveBlockFontFamily(block: {
  fontFamily?: string | null;
  canvasStyleExt?: CanvasStyleExt;
}): TextFontFamily | string | undefined {
  return fontRoleFamily(block.canvasStyleExt?.fontRole) ?? block.fontFamily ?? undefined;
}

// ─── Shadows ─────────────────────────────────────────────────────────────────

/** Parse a CSS box-shadow value ("0 4px 12px rgba(0,0,0,0.30)") into the canvas ShadowSpec shape. */
export function parseCssShadow(css: string): ShadowSpec | null {
  const m = /^\s*(-?[\d.]+)(?:px)?\s+(-?[\d.]+)(?:px)?\s+(-?[\d.]+)(?:px)?(?:\s+-?[\d.]+(?:px)?)?\s+(.+)$/.exec(css);
  if (!m) return null;
  return { x: Number(m[1]), y: Number(m[2]), blur: Number(m[3]), color: m[4].trim() };
}

export interface ShadowToken {
  key: string;
  css: string;
  spec: ShadowSpec | null;
}

export const SHADOW_TOKENS: ShadowToken[] = Object.entries(SHADOWS).map(([key, css]) => ({
  key,
  css,
  spec: key === 'none' ? null : parseCssShadow(css),
}));

export function shadowTokenCss(key: string | undefined | null): string | undefined {
  if (!key) return undefined;
  return Object.prototype.hasOwnProperty.call(SHADOWS, key) ? SHADOWS[key] : undefined;
}

/**
 * Resolve the shadow for a bound token: a ShadowSpec for real shadows, `false` for the `none`
 * token (explicitly off), or `undefined` when the key is unknown (caller keeps the raw value).
 */
export function shadowTokenSpec(key: string | undefined | null): ShadowSpec | false | undefined {
  if (!key) return undefined;
  if (!Object.prototype.hasOwnProperty.call(SHADOWS, key)) return undefined;
  if (key === 'none') return false;
  const spec = parseCssShadow(SHADOWS[key]);
  return spec ?? undefined;
}

// ─── Style resolution ────────────────────────────────────────────────────────

/**
 * Return a style with token bindings resolved into raw values (token wins; unknown falls back).
 * Does not mutate the input. `text: true` resolves the text colour (textToken ?? strokeToken →
 * stroke, which is where the canvas keeps text ink); shapes resolve outline via strokeToken.
 */
export function resolveCanvasStyle(ext: CanvasStyleExt | undefined | null, opts: { text?: boolean } = {}): CanvasStyleExt {
  if (!ext) return {};
  let out: CanvasStyleExt = ext;

  const fill = colorToken(ext.fillToken);
  if (fill) {
    // Token colours carry their own alpha (rgba bones) — they replace the fill *and* its opacity.
    out = { ...out, fill, fillOpacity: 1 };
  }

  if (opts.text) {
    const ink = colorToken(ext.textToken) ?? colorToken(ext.strokeToken);
    if (ink) out = { ...out, stroke: ink };
  } else {
    const stroke = colorToken(ext.strokeToken);
    if (stroke) out = { ...out, stroke };
  }

  if (ext.shadowToken) {
    const spec = shadowTokenSpec(ext.shadowToken);
    if (spec !== undefined) out = { ...out, shadow: spec };
  }

  return out;
}
