import type { WidgetSurface } from './surface'

/** Light/dark token fallbacks injected before the design-system tokens. */
export const LIGHT_VARS: Record<string, string> = {
  '--text-primary': '#141414',
  '--text-secondary': '#4a4a4a',
  '--text-muted': '#7a7a7a',
  '--surface': '#ffffff',
  '--surface-2': '#f4f4f4',
  '--border': '#e4e4e4',
  '--accent': '#2563eb',
  '--danger': '#d93025',
  '--success': '#188038',
  '--warning': '#b06000',
  '--radius': '10px',
  '--font-sans': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  '--font-mono': 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
}

export const DARK_VARS: Record<string, string> = {
  '--text-primary': '#f2f2f2',
  '--text-secondary': '#c8c8c8',
  '--text-muted': '#9a9a9a',
  '--surface': '#1b1b1b',
  '--surface-2': '#252525',
  '--border': '#383838',
  '--accent': '#6aa4ff',
  '--danger': '#ff6b6b',
  '--success': '#4ade80',
  '--warning': '#fbbf24',
  '--radius': '10px',
  '--font-sans': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  '--font-mono': 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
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
