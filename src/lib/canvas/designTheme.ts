/**
 * Design-system → canvas theme bridge (design consistency pass).
 *
 * PDFs and interactive pages are built from the vault's design system (`design/<slug>/tokens.json`,
 * default `flowr`). Design pages must use the SAME system: this module reads the active system's
 * tokens and exposes them as a plain `CanvasTheme` for the UI-kit components, the `design_tokens`
 * agent tool and the `design-pages` skill. No palette lives in canvas code any more.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readDesignConfig, readDesignSystem } from '@/lib/design/store';
import { designLibraryRoot } from '@/lib/design/library';
import type { TextFontFamily } from '@/lib/canvas/textFonts';

export interface CanvasTheme {
  slug: string;
  name: string;
  theme: 'light' | 'dark';
  mode: string;
  colors: {
    ground: string;
    surface: string;
    surfaceStrong: string;
    ink: string;
    ink90: string;
    ink70: string;
    ink60: string;
    rule15: string;
    rule12: string;
    rule10: string;
    rule06: string;
    headerFill: string;
    accent: string;
    brand: string;
    blue: string;
    success: string;
    warning: string;
    danger: string;
    /** Readable text colour on an accent fill. */
    onAccent: string;
    /** Hairline/neutral used for device chrome dots. */
    chromeDot: string;
  };
  /** Canvas font-family role → which of the three canvas stacks to use. */
  fonts: { display: TextFontFamily; body: TextFontFamily; mono: TextFontFamily };
  /** Raw CSS stacks from tokens (informational; the canvas renders serif/sans/mono stacks). */
  fontStacks: { display: string; body: string; mono: string };
  weights: { body: number; heading: number; strong: number; label: number };
  typeScale: number[];
  heading: { h1: number; h2: number; h3: number };
  lineHeight: { body: number; h1: number; h2: number; h3: number };
  spacing: number[];
  radii: { chip: number; control: number; card: number; panel: number; sheet: number };
  /** Allowed shadow values from the system (usually only menu); cards/buttons stay flat. */
  shadows: { none: string; menu: string };
  rules: { maxAccentMomentsPerPage: number; kickerAboveTitle: boolean; headingWeight: number; bodyWeight: number };
}

export const FLOWR_FALLBACK_TOKENS: Record<string, unknown> = {
  theme: 'light', mode: 'mono',
  colors: {
    ground: '#F2F2F0', surface: '#F7F7F5', 'surface-strong': '#E9E9EC', ink: '#242423',
    'bone-90': '#3A3A38', 'bone-70': '#5A5A58', 'bone-60': '#6D6D6A',
    'rule-15': 'rgba(0,0,0,0.15)', 'rule-12': 'rgba(0,0,0,0.12)', 'rule-10': 'rgba(0,0,0,0.10)', 'rule-06': 'rgba(0,0,0,0.06)',
    accent: '#E85A1F', brand: '#FA6A2B', 'brand-blue': '#2A78D6', success: '#2E7D4F', warning: '#B26A00', danger: '#C0392B',
    'header-fill': 'rgba(36,36,35,0.06)',
  },
  fonts: { display: "'Crimson Text', Georgia, serif", body: "'DM Sans', system-ui, sans-serif", mono: "'DM Mono', ui-monospace, monospace" },
  font_weights: { body: 400, strong: 600, heading: 500, label: 500 },
  type_scale: [11, 12, 13, 14, 16, 17, 21, 30],
  heading_scale: { h1: 30, h2: 21, h3: 17 },
  line_height: { body: 1.5, h1: 1.18, h2: 1.26, h3: 1.34 },
  spacing: [4, 6, 8, 11, 12, 14, 16, 18, 22, 24, 28],
  radii: { chip: 5, control: 8, card: 12, panel: 16, sheet: 24 },
  shadows: { none: 'none', menu: '0 8px 24px rgba(0,0,0,0.12)' },
  rules: { max_accent_moments_per_page: 1, heading_font_weight: 500, body_font_weight: 400 },
  headers: { kicker_above_title: false },
};

function pickStackFamily(stack: string | undefined, fallback: TextFontFamily): TextFontFamily {
  const s = (stack || '').toLowerCase();
  if (!s) return fallback;
  if (/mono|menlo|consolas|courier/.test(s)) return 'mono';
  if (/serif|georgia|crimson|playfair|times|garamond|source serif|iowan/.test(s) && !/sans-serif/.test(s)) return 'serif';
  if (/sans/.test(s) || /inter|dm sans|system-ui|segoe|helvetica|arial/.test(s)) return 'sans';
  return fallback;
}

function str(v: unknown, fb: string): string {
  return typeof v === 'string' && v.trim() ? v.trim() : fb;
}
function num(v: unknown, fb: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fb;
}

function luminance(color: string): number {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return 0;
  let hex = m[1];
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Build a CanvasTheme from a parsed tokens.json object (missing keys fall back to flowr). */
export function themeFromTokens(tokens: Record<string, unknown>, slug: string, name?: string): CanvasTheme {
  const fb = FLOWR_FALLBACK_TOKENS as Record<string, Record<string, unknown>>;
  const c = (tokens.colors && typeof tokens.colors === 'object' ? tokens.colors : {}) as Record<string, unknown>;
  const f = (tokens.fonts && typeof tokens.fonts === 'object' ? tokens.fonts : {}) as Record<string, unknown>;
  const fw = (tokens.font_weights && typeof tokens.font_weights === 'object' ? tokens.font_weights : {}) as Record<string, unknown>;
  const hs = (tokens.heading_scale && typeof tokens.heading_scale === 'object' ? tokens.heading_scale : {}) as Record<string, unknown>;
  const lh = (tokens.line_height && typeof tokens.line_height === 'object' ? tokens.line_height : {}) as Record<string, unknown>;
  const rd = (tokens.radii && typeof tokens.radii === 'object' ? tokens.radii : {}) as Record<string, unknown>;
  const sh = (tokens.shadows && typeof tokens.shadows === 'object' ? tokens.shadows : {}) as Record<string, unknown>;
  const ru = (tokens.rules && typeof tokens.rules === 'object' ? tokens.rules : {}) as Record<string, unknown>;
  const hd = (tokens.headers && typeof tokens.headers === 'object' ? tokens.headers : {}) as Record<string, unknown>;
  const fc = fb.colors;
  const dark = str(tokens.theme, 'light') === 'dark';
  const ground = str(c.ground, str(fc.ground, '#F2F2F0'));
  const surface = str(c.surface, str(fc.surface, '#F7F7F5'));
  const accent = str(c.accent, str(fc.accent, '#E85A1F'));
  const lightText = dark ? surface : '#F7F7F5';
  const ink = str(c.ink, dark ? '#EEEEE8' : '#242423');
  const onAccent = luminance(accent) > 0.62 ? ink : lightText;
  const displayStack = str(f.display, String(fb.fonts.display));
  const bodyStack = str(f.body, String(fb.fonts.body));
  const monoStack = str(f.mono, String(fb.fonts.mono));
  const scale = Array.isArray(tokens.type_scale) ? (tokens.type_scale as number[]).filter((n) => typeof n === 'number') : (fb.type_scale as unknown as number[]);
  const spacing = Array.isArray(tokens.spacing) ? (tokens.spacing as number[]).filter((n) => typeof n === 'number') : (fb.spacing as unknown as number[]);
  return {
    slug,
    name: name || slug,
    theme: dark ? 'dark' : 'light',
    mode: str(tokens.mode, 'mono'),
    colors: {
      ground,
      surface,
      surfaceStrong: str(c['surface-strong'], str(fb.colors['surface-strong'], '#E9E9EC')),
      ink,
      ink90: str(c['bone-90'], dark ? '#D9D9D3' : '#3A3A38'),
      ink70: str(c['bone-70'], dark ? '#A8A8A2' : '#5A5A58'),
      ink60: str(c['bone-60'], dark ? '#8A8A85' : '#6D6D6A'),
      rule15: str(c['rule-15'], dark ? 'rgba(233,233,226,0.15)' : 'rgba(0,0,0,0.15)'),
      rule12: str(c['rule-12'], dark ? 'rgba(233,233,226,0.12)' : 'rgba(0,0,0,0.12)'),
      rule10: str(c['rule-10'], dark ? 'rgba(233,233,226,0.10)' : 'rgba(0,0,0,0.10)'),
      rule06: str(c['rule-06'], dark ? 'rgba(233,233,226,0.06)' : 'rgba(0,0,0,0.06)'),
      headerFill: str(c['header-fill'], dark ? 'rgba(233,233,226,0.06)' : 'rgba(36,36,35,0.06)'),
      accent,
      brand: str(c.brand, accent),
      blue: str(c['brand-blue'], '#2A78D6'),
      success: str(c.success, '#2E7D4F'),
      warning: str(c.warning, '#B26A00'),
      danger: str(c.danger, '#C0392B'),
      onAccent,
      chromeDot: str(c['rule-15'], dark ? 'rgba(233,233,226,0.15)' : 'rgba(0,0,0,0.15)'),
    },
    fonts: {
      display: pickStackFamily(displayStack, 'serif'),
      body: pickStackFamily(bodyStack, 'sans'),
      mono: pickStackFamily(monoStack, 'mono'),
    },
    fontStacks: { display: displayStack, body: bodyStack, mono: monoStack },
    weights: {
      body: num(fw.body, 400),
      heading: num(fw.heading, 500),
      strong: num(fw.strong, 600),
      label: num(fw.label, 500),
    },
    typeScale: scale.length ? scale : [11, 12, 13, 14, 16, 17, 21, 30],
    heading: { h1: num(hs.h1, 30), h2: num(hs.h2, 21), h3: num(hs.h3, 17) },
    lineHeight: { body: num(lh.body, 1.5), h1: num(lh.h1, 1.18), h2: num(lh.h2, 1.26), h3: num(lh.h3, 1.34) },
    spacing: spacing.length ? spacing : [4, 6, 8, 11, 12, 14, 16, 18, 22, 24, 28],
    radii: {
      chip: num(rd.chip, 5),
      control: num(rd.control, 8),
      card: num(rd.card, 12),
      panel: num(rd.panel, 16),
      sheet: num(rd.sheet, 24),
    },
    shadows: { none: str(sh.none, 'none'), menu: str(sh.menu, '0 8px 24px rgba(0,0,0,0.12)') },
    rules: {
      maxAccentMomentsPerPage: num(ru.max_accent_moments_per_page, 1),
      kickerAboveTitle: hd.kicker_above_title === true,
      headingWeight: num(ru.heading_font_weight, num(fw.heading, 500)),
      bodyWeight: num(ru.body_font_weight, num(fw.body, 400)),
    },
  };
}

/**
 * Resolve the canvas theme for the vault: explicit slug → vault design/<slug> → bundled library
 * copy → the active default (flowr unless `design.default` says otherwise).
 */
export function resolveDesignTheme(vaultDir: string, wanted?: string): CanvasTheme {
  const cfg = readDesignConfig(vaultDir);
  const slug = (wanted ?? '').trim() || cfg.default || 'flowr';
  const loadFrom = (s: string): { tokens: Record<string, unknown>; name?: string } | null => {
    const res = readDesignSystem(vaultDir, s);
    if (res.ok && res.tokensJson) {
      try {
        return { tokens: JSON.parse(res.tokensJson) as Record<string, unknown>, name: res.system.name };
      } catch {
        /* fall through to library */
      }
    }
    try {
      const raw = fs.readFileSync(path.join(designLibraryRoot(), s, 'tokens.json'), 'utf8');
      return { tokens: JSON.parse(raw) as Record<string, unknown> };
    } catch {
      return null;
    }
  };
  const hit = loadFrom(slug);
  if (hit) return themeFromTokens(hit.tokens, slug, hit.name);
  const fallback = loadFrom('flowr');
  if (fallback) return themeFromTokens(fallback.tokens, 'flowr', fallback.name || 'Flowr');
  return themeFromTokens(FLOWR_FALLBACK_TOKENS, 'flowr', 'Flowr');
}

/** Compact token sheet for agents (design_tokens tool + add_components result). */
export function designTokensSheet(t: CanvasTheme): string {
  return [
    `# Design system: ${t.name} (${t.slug}) · ${t.theme} / ${t.mode}`,
    'Use these exact values for every colour/font/radius on the design page — the same tokens drive PDFs and interactive pages.',
    '',
    '## Colours (roles)',
    `ground ${t.colors.ground} (page background; never #fff) · surface ${t.colors.surface} (cards, panels) · surface-strong ${t.colors.surfaceStrong}`,
    `ink ${t.colors.ink} (primary text) · ink-90 ${t.colors.ink90} (table headers, strong labels) · ink-70 ${t.colors.ink70} (secondary text) · ink-60 ${t.colors.ink60} (captions/meta — lightest text tone allowed)`,
    `rule-15 ${t.colors.rule15} · rule-12 ${t.colors.rule12} · rule-10 ${t.colors.rule10} · rule-06 ${t.colors.rule06} (hairlines/borders/fills, never text) · header-fill ${t.colors.headerFill}`,
    `accent ${t.colors.accent} (ONE accent moment per page: a bar, a key numeral, or one shape — not every box) · on-accent text ${t.colors.onAccent}`,
    `brand ${t.colors.brand} · brand-blue ${t.colors.blue} (links/actions/focus only, never decoration) · success ${t.colors.success} · warning ${t.colors.warning} · danger ${t.colors.danger} (danger only)`,
    '',
    '## Type',
    `display → canvas fontFamily "${t.fonts.display}" (${t.fontStacks.display}) · heading weight ${t.weights.heading} (never bolder)`,
    `body → canvas fontFamily "${t.fonts.body}" (${t.fontStacks.body}) · weight ${t.weights.body} · strong ${t.weights.strong} · line-height ${t.lineHeight.body}`,
    `mono → canvas fontFamily "${t.fonts.mono}" (${t.fontStacks.mono})`,
    `type scale: ${t.typeScale.join(', ')} · headings h1 ${t.heading.h1} / h2 ${t.heading.h2} / h3 ${t.heading.h3}`,
    'Posters/mockups scale the same families up (display serif can go 2–5× h1; body stays ≥ 14); never invent a new family or heavier weight.',
    '',
    '## Shape',
    `radii: chip ${t.radii.chip} · control/button/input ${t.radii.control} · card/callout ${t.radii.card} · panel/browser ${t.radii.panel} · sheet ${t.radii.sheet}`,
    `shadows: ${t.shadows.none} (cards/buttons flat — only menus float: ${t.shadows.menu})`,
    `spacing steps: ${t.spacing.join(', ')}`,
    '',
    '## Rules that carry over from the system',
    `- max ${t.rules.maxAccentMomentsPerPage} accent moment per page; accent is punctuation, not paint`,
    `- ${t.rules.kickerAboveTitle ? 'kickers above the title are allowed' : 'NO decorative kicker/eyebrow row above the title'} — start with the title (+ optional muted deck line)`,
    '- no pure #ffffff / #000000; no blue for non-interactive things; hairline rules never carry text',
    '- labels (mono/small) only when they carry information (table headers, form labels, meta) — sentence case, not all-caps hype',
  ].join('\n');
}
