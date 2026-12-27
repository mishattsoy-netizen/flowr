/**
 * Text font families (whiteboard S5). 'sans' is the app font (inherit) — the only one that
 * existed before; 'serif' and 'mono' are CSS stacks that need no web-font download, which
 * keeps the local-first app offline-safe.
 */
export type TextFontFamily = 'sans' | 'serif' | 'mono';

export const TEXT_FONTS: { id: TextFontFamily; label: string }[] = [
  { id: 'sans', label: 'Sans' },
  { id: 'serif', label: 'Serif' },
  { id: 'mono', label: 'Mono' },
];

/** In-app stacks: the board lives in the Flowr page, so the app's own next/font families resolve
 * (Libertinus Serif = --font-display, DM Mono = --font-mono; DM Sans is the inherited body font). */
export const TEXT_FONT_CSS: Record<TextFontFamily, string> = {
  sans: 'inherit',
  serif: "var(--font-display, 'Libertinus Serif'), 'Libertinus Serif', Georgia, 'Iowan Old Style', 'Times New Roman', serif",
  mono: "var(--font-mono, 'DM Mono'), 'DM Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
};

/** Literal stacks for standalone exports (SVG/HTML/PDF) where CSS vars don't exist. */
export const EXPORT_FONT_CSS: Record<TextFontFamily, string> = {
  sans: "'DM Sans', 'Helvetica Neue', Arial, sans-serif",
  serif: "'Libertinus Serif', 'Crimson Text', Georgia, 'Times New Roman', serif",
  mono: "'DM Mono', ui-monospace, Menlo, Consolas, monospace",
};

export function exportFontCss(family: string | null | undefined): string {
  if (family === 'serif' || family === 'mono') return EXPORT_FONT_CSS[family];
  return EXPORT_FONT_CSS.sans;
}

/** CSS font-family for a stored family value (unknown/missing → inherit / app font). */
export function textFontCss(family: string | null | undefined): string {
  if (family === 'serif' || family === 'mono') return TEXT_FONT_CSS[family];
  return TEXT_FONT_CSS.sans;
}

export function isTextFontFamily(v: string | null | undefined): v is TextFontFamily {
  return v === 'sans' || v === 'serif' || v === 'mono';
}
