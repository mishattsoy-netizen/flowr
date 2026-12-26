import { describe, it, expect } from 'vitest'
import { inferSurface, normalizeWidgetDisplay } from './surface'

describe('widget surfaces', () => {
  it('infers bare for pure SVG / diagram-like widgets', () => {
    expect(inferSurface('<svg viewBox="0 0 100 60"><rect width="50" height="20"/></svg>')).toBe('bare')
    expect(inferSurface('<div class="d"><svg viewBox="0 0 10 10"><circle r="3"/></svg></div>')).toBe('bare')
  })

  it('infers canvas for canvas/RAF/game-like widgets and framed for tools', () => {
    expect(inferSurface('<canvas id="c" width="300" height="200"></canvas>')).toBe('canvas')
    expect(inferSurface('<div><canvas id="c"></canvas><script>function loop(){requestAnimationFrame(loop);}</script></div>')).toBe('canvas')
    expect(inferSurface('<div><button onclick="count()">+</button><span id="n">0</span></div>')).toBe('framed')
  })

  it('normalizes display rules: explicit surface wins, widths clamp, canvas height clamps 240–560', () => {
    expect(normalizeWidgetDisplay({ surface: 'auto', code: '<svg></svg>' })).toEqual({ surface: 'bare', width: 'wide' })
    expect(normalizeWidgetDisplay({ surface: 'framed', width: 'compact', code: '<svg></svg>' })).toEqual({ surface: 'framed', width: 'compact' })
    expect(normalizeWidgetDisplay({ surface: 'canvas', height: 9999, code: '<canvas></canvas>' })).toEqual({ surface: 'canvas', width: 'wide', height: 560 })
    expect(normalizeWidgetDisplay({ surface: 'canvas', height: 10, code: '<canvas></canvas>' })).toEqual({ surface: 'canvas', width: 'wide', height: 240 })
    expect(normalizeWidgetDisplay({ surface: 'canvas', code: '<canvas></canvas>' })).toEqual({ surface: 'canvas', width: 'wide', height: 360 })
    expect(normalizeWidgetDisplay({ surface: 'weird', width: 'huge', code: '<div></div>' })).toEqual({ surface: 'framed', width: 'wide' })
    expect(normalizeWidgetDisplay({ surface: 'framed', width: 'full', height: 400, code: '<div></div>' })).toEqual({ surface: 'framed', width: 'full' })
  })
})
