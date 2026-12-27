import type { WidgetSurface } from './surface'

/** Light/dark token fallbacks injected before the design-system tokens. */
export const LIGHT_VARS: Record<string, string> = {
  '--text-primary': '#242423',
  '--text-secondary': '#5A5A58',
  '--text-muted': '#6D6D6A',
  '--surface': '#F2F2F0',
  '--surface-2': '#F7F7F5',
  '--border': 'rgba(36, 36, 35, 0.12)',
  '--accent': '#2A78D6',
  '--danger': '#C0392B',
  '--success': '#2E7D4F',
  '--warning': '#B26A00',
  '--radius': '12px',
  '--font-sans': '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  '--font-mono': '"DM Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
}

export const DARK_VARS: Record<string, string> = {
  '--text-primary': '#EEEEE8',
  '--text-secondary': '#C7C7C0',
  '--text-muted': '#9A9A94',
  '--surface': '#1E1E1C',
  '--surface-2': '#2A2A28',
  '--border': 'rgba(233, 233, 226, 0.12)',
  '--accent': '#2A78D6',
  '--danger': '#E5675B',
  '--success': '#59B986',
  '--warning': '#E0A93B',
  '--radius': '12px',
  '--font-sans': '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  '--font-mono': '"DM Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
}

/** Defaults injected for widgets: compact app typography and token-styled native controls. */
export const WIDGET_CSS = `
html { background: transparent; }
body { overflow-x: hidden; font-size: 13px; line-height: 1.45; }
h1, h2, h3, h4 { margin: 0 0 6px; font-weight: 500; line-height: 1.25; letter-spacing: -0.01em; }
h1 { font-size: 15px; } h2 { font-size: 14px; } h3 { font-size: 13px; } h4 { font-size: 12px; }
p { margin: 0 0 8px; } p:last-child { margin-bottom: 0; }
small, .muted { color: var(--text-muted); font-size: 11.5px; }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th, td { padding: 5px 8px; border-bottom: 1px solid var(--border); text-align: left; }
th { color: var(--text-muted); font-weight: 500; font-size: 11px; }
button, input, select, textarea { font: inherit; color: inherit; }
button { cursor: pointer; background: var(--surface-2); border: 1px solid var(--border); border-radius: calc(var(--radius) - 3px); padding: 4px 9px; font-size: 12px; }
button:hover { border-color: var(--text-muted); }
input, select, textarea { background: var(--surface-2); border: 1px solid var(--border); border-radius: calc(var(--radius) - 3px); padding: 4px 8px; font-size: 12px; }
svg { max-width: 100%; height: auto; display: block; margin: 0 auto; }
* { scrollbar-width: thin; scrollbar-color: var(--border) transparent; }
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-thumb { background: var(--border); border-radius: 8px; }
::-webkit-scrollbar-track { background: transparent; }
`.trim()

/** Framed widgets get the 12px app padding; bare/canvas widgets are edge-to-edge (the model owns layout). */
export const FRAMED_PADDING_CSS = `#flowr-root { padding: 12px 14px 14px; }`

function vars(record: Record<string, string>): string {
  return Object.entries(record)
    .map(([k, v]) => `${k}: ${v};`)
    .join(' ')
}

/**
 * Full document CSS: light tokens → design system tokens → dark overrides → widget defaults.
 * Dark overrides come after the tokens so a live theme switch (data-theme attribute) works without reloading.
 */
export function widgetDocumentCss(opts: { tokensCss: string; mode: 'widget' | 'page'; surface?: WidgetSurface }): string {
  const light = vars(LIGHT_VARS)
  const dark = vars(DARK_VARS)
  const widget = opts.mode === 'widget'
  return `
:root { ${light} color-scheme: light; }
${widget ? 'html, body { overflow: hidden !important; background: transparent !important; }' : ''}
html, body { margin: 0; padding: 0; background: transparent; }
body { font-family: var(--font-sans); color: var(--text-primary); font-size: 14px; line-height: 1.5; -webkit-font-smoothing: antialiased; }
*, *::before, *::after { box-sizing: border-box; }
svg { max-width: 100%; }
button, input, select, textarea { font: inherit; color: inherit; }
${opts.tokensCss}
:root[data-theme="dark"] { ${dark} color-scheme: dark; }
${widget ? WIDGET_CSS : ''}
${widget && (opts.surface ?? 'framed') === 'framed' ? FRAMED_PADDING_CSS : ''}
`.trim()
}
