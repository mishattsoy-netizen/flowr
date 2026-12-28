import type { WidgetSurface } from './surface'

/** Light/dark token fallbacks injected before the design-system tokens. */
export const LIGHT_VARS: Record<string, string> = {
  '--text-primary': '#242423',
  '--text-secondary': 'rgba(0, 0, 0, 0.70)',
  '--text-muted': 'rgba(0, 0, 0, 0.60)',
  '--surface': '#ebebeb',
  '--surface-2': '#e7e7e7',
  '--border': 'rgba(0, 0, 0, 0.12)',
  '--accent': '#2A78D6',
  '--danger': '#CC3925',
  '--success': '#22C55E',
  '--warning': '#D9A441',
  '--radius': '12px',
  '--font-display': '"Crimson Text", Georgia, "Times New Roman", serif',
  '--font-sans': '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  '--font-mono': '"DM Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
}

export const DARK_VARS: Record<string, string> = {
  '--text-primary': '#eeeee8',
  '--text-secondary': 'rgba(233, 233, 226, 0.70)',
  '--text-muted': 'rgba(233, 233, 226, 0.60)',
  '--surface': '#141413',
  '--surface-2': '#181817',
  '--border': 'rgba(233, 233, 226, 0.12)',
  '--accent': '#2A78D6',
  '--danger': '#CC3925',
  '--success': '#22C55E',
  '--warning': '#D9A441',
  '--radius': '12px',
  '--font-display': '"Crimson Text", Georgia, "Times New Roman", serif',
  '--font-sans': '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  '--font-mono': '"DM Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
}

/** Defaults injected for widgets: compact app typography and token-styled native controls (Flowr v7). */
export const WIDGET_CSS = `
html { background: transparent; }
body { overflow-x: hidden; font-size: 13px; line-height: 1.5; }
h1, h2, h3, h4 { margin: 0 0 6px; font-family: inherit; font-weight: 600; line-height: 1.3; letter-spacing: 0; }
h1 { font-size: 15px; } h2 { font-size: 14px; } h3 { font-size: 13px; } h4 { font-size: 12px; }
p { margin: 0 0 8px; } p:last-child { margin-bottom: 0; }
small, .muted { color: var(--text-muted); font-size: 11.5px; }
code, kbd, samp { font-family: var(--font-mono); font-size: 11.5px; background: color-mix(in srgb, var(--text-primary) 6%, transparent); border-radius: 4px; padding: 1px 4px; }
pre { font-family: var(--font-mono); font-size: 11.5px; line-height: 1.5; background: var(--surface-2); border: 1px solid var(--border); border-radius: 12px; padding: 8px 10px; overflow: auto; }
pre code { background: transparent; padding: 0; }
table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
th, td { padding: 5px 8px; border-bottom: 1px solid color-mix(in srgb, var(--text-primary) 10%, transparent); text-align: left; vertical-align: top; }
th { color: var(--text-primary); font-weight: 600; font-size: 11.5px; }
button, input, select, textarea { font: inherit; color: inherit; }
button { cursor: pointer; background: color-mix(in srgb, var(--text-primary) 10%, transparent); border: 0; border-radius: 8px; padding: 4px 9px; font-size: 12px; font-weight: 500; }
button:hover { background: color-mix(in srgb, var(--text-primary) 15%, transparent); }
input, select, textarea { background: transparent; border: 1px solid color-mix(in srgb, var(--text-primary) 15%, transparent); border-radius: 8px; padding: 4px 8px; font-size: 12px; }
input::placeholder, textarea::placeholder { color: color-mix(in srgb, var(--text-primary) 30%, transparent); }
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.chip, .pill { display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px; border-radius: 6px; background: color-mix(in srgb, var(--text-primary) 6%, transparent); color: var(--text-primary); font-size: 11.5px; font-weight: 500; }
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
