/**
 * Design-system → canvas theme bridge.
 *
 * The vault design system (`design/<slug>/tokens.json`, default `flowr` = the running Flowr app,
 * dark) drives PDFs, interactive pages AND design pages. This module reads the active system's
 * tokens and exposes them as `CanvasTheme` for the UI kit, the `design_tokens` tool and the
 * `design-pages` skill. No palette lives in canvas code.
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
    surfaceHover: string;
    panel: string;
    appDark: string;
    ink: string;
    ink90: string;
    ink70: string;
    ink60: string;
    ink30: string;
    rule15: string;
    rule12: string;
    rule10: string;
    rule06: string;
    rule05: string;
    headerFill: string;
    hoverFill: string;
    accent: string;
    onAccent: string;
    brand: string;
    blue: string;
    blueSoft: string;
    onBlue: string;
    success: string;
    warning: string;
    danger: string;
    /** Hairline/neutral used for device chrome dots. */
    chromeDot: string;
  };
  /** Canvas font-family role → which of the three canvas stacks to render. */
  fonts: { display: TextFontFamily; body: TextFontFamily; mono: TextFontFamily };
  /** Raw CSS stacks from tokens (informational; the canvas renders serif/sans/mono stacks). */
  fontStacks: { display: string; body: string; mono: string };
  weights: { body: number; medium: number; heading: number; strong: number; label: number };
  typeScale: number[];
  heading: { h1: number; h2: number; h3: number };
  lineHeight: { body: number; h1: number; h2: number; h3: number };
  spacing: number[];
  radii: { chip: number; control: number; strip: number; card: number; panel: number; sheet: number };
  /** Allowed shadow values from the system; cards/buttons stay flat, only popups float. */
  shadows: { none: string; menu: string; buttonBlue: string };
  rules: {
    maxAccentMomentsPerPage: number;
    kickerAboveTitle: boolean;
    headingWeight: number;
    bodyWeight: number;
    actions: string;
    bodies: string;
    cards: string;
    pills: string;
    smallHeaders: string;
  };
}

/** Built-in fallback mirroring the shipped flowr design system (app dark default). */
export const FLOWR_FALLBACK_TOKENS: Record<string, unknown> = {
  theme: 'dark', mode: 'mono',
  colors: {
    ground: '#141413', surface: '#181817', 'surface-strong': '#1F1F1E', 'surface-hover': '#282826',
    panel: '#2A2A28', 'app-dark': '#121212', card: '#363633', ink: '#eeeee8',
    'on-accent': '#242423', 'on-blue': '#ffffff',
    'bone-90': 'rgba(233,233,226,0.90)', 'bone-70': 'rgba(233,233,226,0.70)', 'bone-60': 'rgba(233,233,226,0.60)', 'bone-30': 'rgba(233,233,226,0.30)',
    'rule-15': 'rgba(233,233,226,0.15)', 'rule-12': 'rgba(233,233,226,0.12)', 'rule-10': 'rgba(233,233,226,0.10)', 'rule-06': 'rgba(233,233,226,0.06)', 'rule-05': 'rgba(233,233,226,0.05)',
    'header-fill': 'rgba(233,233,226,0.06)', 'hover-fill': 'rgba(233,233,226,0.09)',
    'brand-blue': '#2A78D6', 'blue-soft': 'rgba(42,120,214,0.22)', accent: '#e48921', brand: '#FA6A2B',
    success: '#22C55E', warning: '#D9A441', danger: '#CC3925',
  },
  fonts: {
    display: "'Libertinus Serif', 'Crimson Text', Georgia, serif",
    body: "'DM Sans', system-ui, sans-serif",
    mono: "'DM Mono', ui-monospace, monospace",
  },
  font_weights: { body: 400, medium: 500, strong: 600, heading: 400, label: 500 },
  type_scale: [11, 12, 13, 14, 16, 18, 20, 22, 24, 30],
  heading_scale: { h1: 24, h2: 20, h3: 16 },
  line_height: { body: 1.55, h1: 1.2, h2: 1.3, h3: 1.35 },
  spacing: [2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 32],
  radii: { tiny: 4, chip: 6, control: 8, strip: 10, card: 12, panel: 16, sheet: 24 },
  shadows: {
    none: 'none',
    menu: '0 4px 12px rgba(0,0,0,0.30)',
    button_blue: 'inset 0 1px 0 rgba(255,255,255,0.15), 0 1px 2px rgba(0,0,0,0.26)',
  },
  rules: {
    max_accent_moments_per_page: 1,
    heading_font_weight: 400,
    body_font_weight: 400,
    actions: 'Action buttons are brand-blue #2A78D6 with white text. Everything neutral is mono: bone-10 fill, no stroke.',
    bodies: 'Bodies are DM Sans — all of them. Libertinus Serif is for headings and titles only (plus a rare special accent).',
    cards: 'Cards are flat mono surfaces (surface + rule-10 hairline, radius 12), nested panels surface-strong; only popups/dialogs float.',
    pills: 'Buttons and pills are rounded squares (radius 6-8), never fully round except avatars.',
    small_headers: 'Sentence case, DM Sans 500 — never ALL CAPS.',
  },
  headers: { kicker_above_title: false },
};

function pickStackFamily(stack: string | undefined, fallback: TextFontFamily): TextFontFamily {
  const s = (stack || '').toLowerCase();
  if (!s) return fallback;
  if (/mono|menlo|consolas|courier/.test(s)) return 'mono';
  if (/serif|georgia|crimson|playfair|times|garamond|libertinus|iowan/.test(s) && !/sans-serif/.test(s)) return 'serif';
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

/** Build a CanvasTheme from a parsed tokens.json object (missing keys fall back to the flowr defaults). */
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
  const dark = str(tokens.theme, 'dark') === 'dark';
  const ground = str(c.ground, str(fc.ground, '#141413'));
  const surface = str(c.surface, str(fc.surface, '#181817'));
  const accent = str(c.accent, str(fc.accent, '#e48921'));
  const ink = str(c.ink, str(fc.ink, '#eeeee8'));
  const lightText = dark ? '#F7F7F5' : '#ffffff';
  const onAccent = str(c['on-accent'], luminance(accent) > 0.62 ? ink : lightText);
  const blue = str(c['brand-blue'], '#2A78D6');
  const onBlue = str(c['on-blue'], luminance(blue) > 0.62 ? ink : '#ffffff');
  const displayStack = str(f.display, String(fb.fonts.display));
  const bodyStack = str(f.body, String(fb.fonts.body));
  const monoStack = str(f.mono, String(fb.fonts.mono));
  const scale = Array.isArray(tokens.type_scale) ? (tokens.type_scale as number[]).filter((n) => typeof n === 'number') : (fb.type_scale as unknown as number[]);
  const spacing = Array.isArray(tokens.spacing) ? (tokens.spacing as number[]).filter((n) => typeof n === 'number') : (fb.spacing as unknown as number[]);
  const rules = {
    maxAccentMomentsPerPage: num(ru.max_accent_moments_per_page, 1),
    kickerAboveTitle: hd.kicker_above_title === true,
    headingWeight: num(ru.heading_font_weight, num(fw.heading, 400)),
    bodyWeight: num(ru.body_font_weight, num(fw.body, 400)),
    actions: str(ru.actions, String(fb.rules.actions)),
    bodies: str(ru.bodies, String(fb.rules.bodies)),
    cards: str(ru.cards, String(fb.rules.cards)),
    pills: str(ru.pills, String(fb.rules.pills)),
    smallHeaders: str(ru.small_headers, String(fb.rules.small_headers)),
  };
  return {
    slug,
    name: name || slug,
    theme: dark ? 'dark' : 'light',
    mode: str(tokens.mode, 'mono'),
    colors: {
      ground,
      surface,
      surfaceStrong: str(c['surface-strong'], '#1F1F1E'),
      surfaceHover: str(c['surface-hover'], '#282826'),
      panel: str(c.panel, '#2A2A28'),
      appDark: str(c['app-dark'], '#121212'),
      ink,
      ink90: str(c['bone-90'], 'rgba(233,233,226,0.90)'),
      ink70: str(c['bone-70'], 'rgba(233,233,226,0.70)'),
      ink60: str(c['bone-60'], 'rgba(233,233,226,0.60)'),
      ink30: str(c['bone-30'], 'rgba(233,233,226,0.30)'),
      rule15: str(c['rule-15'], 'rgba(233,233,226,0.15)'),
      rule12: str(c['rule-12'], 'rgba(233,233,226,0.12)'),
      rule10: str(c['rule-10'], 'rgba(233,233,226,0.10)'),
      rule06: str(c['rule-06'], 'rgba(233,233,226,0.06)'),
      rule05: str(c['rule-05'], 'rgba(233,233,226,0.05)'),
      headerFill: str(c['header-fill'], 'rgba(233,233,226,0.06)'),
      hoverFill: str(c['hover-fill'], 'rgba(233,233,226,0.09)'),
      accent,
      onAccent,
      brand: str(c.brand, accent),
      blue,
      blueSoft: str(c['blue-soft'], 'rgba(42,120,214,0.22)'),
      onBlue,
      success: str(c.success, '#22C55E'),
      warning: str(c.warning, '#D9A441'),
      danger: str(c.danger, '#CC3925'),
      chromeDot: str(c['bone-30'], 'rgba(233,233,226,0.30)'),
    },
    fonts: {
      display: pickStackFamily(displayStack, 'serif'),
      body: pickStackFamily(bodyStack, 'sans'),
      mono: pickStackFamily(monoStack, 'mono'),
    },
    fontStacks: { display: displayStack, body: bodyStack, mono: monoStack },
    weights: {
      body: num(fw.body, 400),
      medium: num(fw.medium, 500),
      heading: rules.headingWeight,
      strong: num(fw.strong, 600),
      label: num(fw.label, 500),
    },
    typeScale: scale.length ? scale : [11, 12, 13, 14, 16, 18, 20, 22, 24, 30],
    heading: { h1: num(hs.h1, 24), h2: num(hs.h2, 20), h3: num(hs.h3, 16) },
    lineHeight: { body: num(lh.body, 1.55), h1: num(lh.h1, 1.2), h2: num(lh.h2, 1.3), h3: num(lh.h3, 1.35) },
    spacing: spacing.length ? spacing : [2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 32],
    radii: {
      chip: num(rd.chip, 6),
      control: num(rd.control, 8),
      strip: num(rd.strip, 10),
      card: num(rd.card, 12),
      panel: num(rd.panel, 16),
      sheet: num(rd.sheet, 24),
    },
    shadows: {
      none: str(sh.none, 'none'),
      menu: str(sh.menu, '0 4px 12px rgba(0,0,0,0.30)'),
      buttonBlue: str(sh.button_blue, 'inset 0 1px 0 rgba(255,255,255,0.15), 0 1px 2px rgba(0,0,0,0.26)'),
    },
    rules,
  };
}

/**
 * Resolve the canvas theme: explicit slug → vault design/<slug> → bundled library copy → default
 * (`design.default`, flowr) → built-in flowr fallback.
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

/** Compact token sheet for agents (design_tokens tool). */
export function designTokensSheet(t: CanvasTheme): string {
  return [
    `# Design system: ${t.name} (${t.slug}) · ${t.theme} / ${t.mode}`,
    'EXACT values for every colour/font/radius on the design page — the same system drives the Flowr app UI, PDFs and interactive pages.',
    '',
    '## Colours (roles)',
    `ground ${t.colors.ground} (page background rect) · surface ${t.colors.surface} (cards) · surface-strong ${t.colors.surfaceStrong} (nested blocks, table header bands) · surface-hover ${t.colors.surfaceHover} · panel ${t.colors.panel} (menus/popups/dialog chrome) · app-dark ${t.colors.appDark} (phone bezel)`,
    `ink ${t.colors.ink} (primary text) · bone-90 ${t.colors.ink90} (strong labels, table headers) · bone-70 ${t.colors.ink70} (secondary text, nav links) · bone-60 ${t.colors.ink60} (captions/meta — lightest for text) · bone-30 ${t.colors.ink30} (placeholders, checkbox borders only — never text)`,
    `rule-15 ${t.colors.rule15} · rule-12 ${t.colors.rule12} · rule-10 ${t.colors.rule10} · rule-06 ${t.colors.rule06} · rule-05 ${t.colors.rule05} (hairlines, card borders, fills — never text) · header-fill ${t.colors.headerFill} · hover-fill ${t.colors.hoverFill}`,
    `brand-blue ${t.colors.blue} — ACTION colour: primary buttons, links, selected pills, toggles, focus; text on it ${t.colors.onBlue}; blue-soft ${t.colors.blueSoft} for selected pill fill`,
    `accent ${t.colors.accent} — RARE special accent (one moment per page: a highlight, a tiny label, an active sparkle), on-accent text ${t.colors.onAccent}; never a paint colour`,
    `brand ${t.colors.brand} · success ${t.colors.success} · warning ${t.colors.warning} · danger ${t.colors.danger} (danger only)`,
    '',
    '## Type',
    `headings/titles ONLY → canvas fontFamily "${t.fonts.display}" (${t.fontStacks.display}) · weight ${t.weights.heading} (600 for emphasis only)`,
    `ALL bodies, buttons, labels, tables → canvas fontFamily "${t.fonts.body}" (${t.fontStacks.body}) · body weight ${t.weights.body} · medium ${t.weights.medium} (buttons, labels, table heads) · strong ${t.weights.strong} · line-height ${t.lineHeight.body}`,
    `code/meta → canvas fontFamily "${t.fonts.mono}" (${t.fontStacks.mono})`,
    `type scale: ${t.typeScale.join(', ')} · headings h1 ${t.heading.h1} / h2 ${t.heading.h2} / h3 ${t.heading.h3}`,
    'Posters/mockups scale the same families up (serif headings may go 2–4× h1; body stays ≥ 14 on posters / ≥ 12 in UI); serif never appears in body text, buttons, labels or table cells.',
    '',
    '## Shape & components',
    `radii: chip/pill ${t.radii.chip} · button/input ${t.radii.control} · tab strip ${t.radii.strip} · card ${t.radii.card} · panel/popup/browser ${t.radii.panel} · dialog/phone ${t.radii.sheet}`,
    `shadows: cards ${t.shadows.none} · popups ${t.shadows.menu} · blue button highlight ${t.shadows.buttonBlue} (inset only, optional)`,
    `spacing steps: ${t.spacing.join(', ')}`,
    `primary button = brand-blue fill + ${t.colors.onBlue} text, radius ${t.radii.control}, 14px medium · secondary = rule-10 fill + ink text, NO stroke · ghost = transparent + bone-70 · accent button (rare) = ${t.colors.accent} fill + ${t.colors.onAccent} text · danger = ${t.colors.danger}`,
    `card = surface fill + 1px rule-10 hairline + radius ${t.radii.card}, flat · pill/chip = rounded square radius ${t.radii.chip} (never fully round) · input = transparent + rule-15 stroke radius ${t.radii.control} · toggle = blue when on`,
    '',
    '## Rules',
    `- ${t.rules.actions}`,
    `- ${t.rules.bodies}`,
    `- ${t.rules.cards}`,
    `- ${t.rules.pills}`,
    `- ${t.rules.smallHeaders}`,
    `- max ${t.rules.maxAccentMomentsPerPage} accent moment per page; blue only for actions/links/selected/focus`,
    `- ${t.rules.kickerAboveTitle ? 'kickers above the title are allowed' : 'NO decorative kicker/eyebrow row above the title'} — start with the title (+ optional muted deck line)`,
    '- tables: DM Sans, header cells sentence case semibold (600) bone-90 — no header band, no ALL CAPS; chat tables bottom hairline rule-10 only, notes tables sit in a 1px rule-12 frame with bone-3 header and rule-06 cell hairlines; checklists (notes style): 18px square radius 5, rule-30 border, checked = blue fill + white tick (checked text bone-60 struck); headings in chat replies are DM Sans semibold — Libertinus Serif headings belong to documents, posters and page titles',
  ].join('\n');
}
