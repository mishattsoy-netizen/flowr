/**
 * Visual effects shared by the board and the SVG exporter (design-page polish):
 * shadow spec → CSS/SVG, gradient → CSS/vector coords. Pure, no DOM.
 */
import type { CanvasStyleExt } from '@/data/store.types';

export interface ShadowSpec {
  x: number;
  y: number;
  blur: number;
  color: string;
}

export const SHADOW_DEFAULT: ShadowSpec = { x: 0, y: 10, blur: 28, color: 'rgba(0,0,0,0.38)' };

/** Normalise `canvasStyleExt.shadow` (true | object) to a concrete spec, or null when off. */
export function shadowSpec(shadow: CanvasStyleExt['shadow']): ShadowSpec | null {
  if (!shadow) return null;
  if (shadow === true) return { ...SHADOW_DEFAULT };
  return {
    x: typeof shadow.x === 'number' ? shadow.x : SHADOW_DEFAULT.x,
    y: typeof shadow.y === 'number' ? shadow.y : SHADOW_DEFAULT.y,
    blur: typeof shadow.blur === 'number' ? shadow.blur : SHADOW_DEFAULT.blur,
    color: shadow.color || SHADOW_DEFAULT.color,
  };
}

/** CSS filter value for a block's shadow (board rendering with CSS drop-shadow). */
export function shadowCss(shadow: CanvasStyleExt['shadow']): string | undefined {
  const s = shadowSpec(shadow);
  if (!s) return undefined;
  return `drop-shadow(${s.x}px ${s.y}px ${Math.max(0, s.blur / 2)}px ${s.color})`;
}

/** CSS gradient string for a block's fill (board rendering of gradient shapes). */
export function gradientCss(g: CanvasStyleExt['gradient']): string | undefined {
  if (!g || !g.from || !g.to) return undefined;
  const angle = typeof g.angle === 'number' ? g.angle : 135;
  return `linear-gradient(${angle}deg, ${g.from}, ${g.to})`;
}

/**
 * SVG `linearGradient` coordinates (objectBoundingBox 0..1) for an angle in degrees,
 * same convention as CSS `linear-gradient(angle)`: 0deg = to top, 90deg = to right.
 */
export function gradientVector(angleDeg = 135): { x1: string; y1: string; x2: string; y2: string } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const x1 = 0.5 - dx / 2;
  const y1 = 0.5 - dy / 2;
  const x2 = 0.5 + dx / 2;
  const y2 = 0.5 + dy / 2;
  return { x1: x1.toFixed(3), y1: y1.toFixed(3), x2: x2.toFixed(3), y2: y2.toFixed(3) };
}
