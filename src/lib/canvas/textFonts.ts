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

export const TEXT_FONT_CSS: Record<TextFontFamily, string> = {
  sans: 'inherit',
  serif: "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
};

/** CSS font-family for a stored family value (unknown/missing → inherit / app font). */
export function textFontCss(family: string | null | undefined): string {
  if (family === 'serif' || family === 'mono') return TEXT_FONT_CSS[family];
  return TEXT_FONT_CSS.sans;
}

export function isTextFontFamily(v: string | null | undefined): v is TextFontFamily {
  return v === 'sans' || v === 'serif' || v === 'mono';
}
