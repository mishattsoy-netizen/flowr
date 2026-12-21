import type { ArrowheadStyle, CanvasStyleExt } from '@/data/store.types';
import { DEFAULT_STROKE_WIDTH } from './strokePresets';

/**
 * Stroke colour for a new arrow when the active style has nothing usable.
 *
 * Needed because activeStyle.stroke initializes to 'transparent' (CanvasPage), so an arrow
 * built straight from it would be invisible. Shared by the in-progress preview and the
 * committed block so the arrow doesn't change colour the moment the stroke finishes.
 */
export const DEFAULT_ARROW_STROKE = '#D9A441';

export function resolveArrowStroke(activeStyle: Pick<CanvasStyleExt, 'stroke'>): string {
  const s = activeStyle.stroke;
  return s && s !== 'transparent' ? s : DEFAULT_ARROW_STROKE;
}

/**
 * The arrowhead + style fields for a newly drawn arrow or line. Arrowheads come from the
 * active style when the user has picked any (the style panel writes them there when nothing
 * is selected), otherwise from the per-tool default. Path mode is carried over for the same
 * reason: picking "curved" with nothing selected used to be silently dropped here, so the
 * panel said curved while the drawn arrow came out straight.
 */
export function buildArrowCreationFields(
  activeStyle: CanvasStyleExt,
  tool: 'arrow' | 'line',
): {
  startArrowhead: ArrowheadStyle;
  endArrowhead: ArrowheadStyle;
  pathMode?: 'curved' | 'elbow';
  canvasStyleExt: CanvasStyleExt;
} {
  const defaultEnd: ArrowheadStyle = tool === 'arrow' ? { type: 'filled-triangle' } : { type: 'none' };
  return {
    startArrowhead: activeStyle.startArrowhead ?? { type: 'none' },
    endArrowhead: activeStyle.endArrowhead ?? defaultEnd,
    pathMode: activeStyle.pathMode,
    canvasStyleExt: {
      stroke: resolveArrowStroke(activeStyle),
      // The panel's thin/medium/bold presets write strokeWidth; before one is picked this
      // resolves to thin, matching the option the panel highlights as selected.
      strokeWidth: activeStyle.strokeWidth || DEFAULT_STROKE_WIDTH,
      strokeStyle: activeStyle.strokeStyle ?? 'solid',
      // Arrows and lines are never filled — a stray active fill would paint the area
      // enclosed by a multi-point path.
      fill: 'transparent',
      fillOpacity: 0,
    },
  };
}

/** Dash pattern for a stroke style. Shared by the placed arrow and the in-progress preview
 *  so a dashed arrow doesn't start solid and become dashed on release. */
export function arrowDashArray(strokeStyle: CanvasStyleExt['strokeStyle']): string | undefined {
  return strokeStyle === 'dashed' ? '6 4' : strokeStyle === 'dotted' ? '2 3' : undefined;
}

/**
 * Snap `to` onto the nearest `stepDeg` ray from `from`, preserving distance — the
 * shift-to-constrain behaviour rect/ellipse drawing already has.
 */
export function constrainToAngle(
  from: [number, number],
  to: [number, number],
  stepDeg: number = 45,
): [number, number] {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return [from[0], from[1]];
  const step = (stepDeg * Math.PI) / 180;
  const snapped = Math.round(Math.atan2(dy, dx) / step) * step;
  return [from[0] + Math.cos(snapped) * dist, from[1] + Math.sin(snapped) * dist];
}
