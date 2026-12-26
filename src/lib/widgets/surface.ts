/**
 * Widget surface/layout rules shared by the render tool, the chat renderer and the PNG capture.
 * A widget is an inserted block, not a box: `framed` (default app container), `bare` (transparent,
 * floating diagram/chart/mockup) or `canvas` (fixed-height stage for games/simulations).
 */
export type WidgetSurface = 'framed' | 'bare' | 'canvas'
export type WidgetWidth = 'compact' | 'wide' | 'full'

export interface WidgetDisplay {
  surface: WidgetSurface
  width: WidgetWidth
  /** Fixed height (px) for `canvas` surfaces only. */
  height?: number
}

export const WIDGET_WIDTH_PX: Record<WidgetWidth, number> = { compact: 380, wide: 680, full: 680 }
export const CANVAS_MIN_HEIGHT = 240
export const CANVAS_MAX_HEIGHT = 560
export const CANVAS_DEFAULT_HEIGHT = 360

/** Infer the best surface for a widget when the model left `surface` on auto. */
export function inferSurface(code: string): WidgetSurface {
  const c = (code ?? '').trim()
  if (!c) return 'framed'
  const controls = (c.match(/<button[\s>]|<input[\s>]|<select[\s>]/gi) ?? []).length
  const hasCanvas = /<canvas[\s>]/i.test(c) || /requestAnimationFrame|keydown|pointermove|mousedown|touchstart/i.test(c)
  if (hasCanvas) return 'canvas'
  // Pure SVG (or a wrapper whose visible content is SVG) with no controls is a floating visual.
  if (/^<svg[\s>]/i.test(c)) return 'bare'
  if (/^<(?:div|figure|section)[^>]*>\s*<svg[\s>]/i.test(c) && controls === 0) return 'bare'
  if (/<svg[\s>]/i.test(c) && controls === 0 && !/<table[\s>]/i.test(c)) return 'bare'
  return 'framed'
}

export function normalizeWidgetDisplay(args: { surface?: unknown; width?: unknown; height?: unknown; code?: string }): WidgetDisplay {
  const code = typeof args.code === 'string' ? args.code : ''
  const rawSurface = String(args.surface ?? 'auto').toLowerCase()
  const surface: WidgetSurface =
    rawSurface === 'framed' || rawSurface === 'bare' || rawSurface === 'canvas' ? rawSurface : inferSurface(code)
  const rawWidth = String(args.width ?? 'wide').toLowerCase()
  const width: WidgetWidth = rawWidth === 'compact' || rawWidth === 'full' ? rawWidth : 'wide'
  if (surface !== 'canvas') return { surface, width }
  const n = Number(args.height)
  const height = Number.isFinite(n)
    ? Math.min(CANVAS_MAX_HEIGHT, Math.max(CANVAS_MIN_HEIGHT, Math.round(n)))
    : CANVAS_DEFAULT_HEIGHT
  return { surface, width, height }
}
