// Excalidraw-style arrowhead geometry: heads are drawn as their own filled/stroked SVG
// paths in the same coordinate space as the line, not as SVG <marker> elements. Markers
// rotate via `orient="auto"`, which reads the tangent of the last infinitesimal segment of
// the path — when a waypoint is dragged close to the tip, that segment shrinks toward zero
// length and the computed angle becomes unstable (the head visibly spins/detaches). Building
// the head directly as a small polygon from a stable direction vector avoids that entirely,
// and also lets outline styles omit the line's own stroke from poking through the head (no
// more "neck" visible inside an outlined triangle) and lets the head scale with stroke width.
import type { ArrowheadType } from '@/data/store.types';

/** How much bolder than the shaft a head stroke is drawn. Heads read as a separate piece at
 *  the tip; at equal width they visually taper into the line, and thinner than the shaft (the
 *  old 0.75x) made them look weak. */
export const ARROWHEAD_STROKE_MULTIPLIER = 1.15;

export function arrowheadStrokeWidth(strokeWidth: number): number {
  return Math.max(1, strokeWidth * ARROWHEAD_STROKE_MULTIPLIER);
}

/** How far back the line must stop so its stroke does not run past the head's back edge. */
/** How far back the line must stop so its stroke does not run past the head's back edge. */
export interface ArrowheadGeometry {
  /** Fill/stroke polygon or path data for the head shape, already positioned at the tip. */
  d: string;
  fill: 'stroke' | 'none';
  /** How far back along the line the head shape extends — the line itself must be trimmed
   * by (at least) this much so the stroke doesn't poke through a filled head. Open heads
   * return a much smaller value, because nothing hides the shaft's cut end. */
  length: number;
}

/** Turn a closed polygon's sharp vertices into smooth quadratic curves. */
export function roundClosedPolygon(pts: [number, number][], radius: number): string {
  const n = pts.length;
  if (n < 3) return 'M ' + pts.map(p => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' L ') + ' Z';
  const loop: [number, number][] = [pts[n - 1], ...pts, pts[0]];
  let d = '';
  for (let i = 1; i <= n; i++) {
    const [px, py] = loop[i - 1];
    const [cx, cy] = loop[i];
    const [nx, ny] = loop[i + 1];
    const distIn = Math.hypot(cx - px, cy - py);
    const distOut = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(radius, distIn / 2.2, distOut / 2.2);
    const inX = cx + (px - cx) * (r / (distIn || 1));
    const inY = cy + (py - cy) * (r / (distIn || 1));
    const outX = cx + (nx - cx) * (r / (distOut || 1));
    const outY = cy + (ny - cy) * (r / (distOut || 1));
    const cmd = `${inX.toFixed(1)} ${inY.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${outX.toFixed(1)} ${outY.toFixed(1)}`;
    d += (i === 1 ? `M ${cmd}` : ` L ${cmd}`);
  }
  return d + ' Z';
}

/** Walk backward from the tip through `pts` to find a direction vector unaffected by
 * near-zero-length final segments (e.g. a waypoint dragged to sit almost on top of the tip). */
function stableDirection(pts: [number, number][], tipIndex: number, step: 1 | -1): [number, number] {
  const tip = pts[tipIndex];
  const MIN_DIST = 4;
  let i = tipIndex + step;
  while (i >= 0 && i < pts.length) {
    const dx = pts[i][0] - tip[0];
    const dy = pts[i][1] - tip[1];
    const dist = Math.hypot(dx, dy);
    if (dist >= MIN_DIST) return [dx / dist, dy / dist];
    i += step;
  }
  // All segments degenerate (a fully collapsed line) — arbitrary stable fallback.
  return [1, 0];
}

/** Unit direction pointing FROM the line INTO the arrowhead tip, for the end of `pts`. */
export function endDirection(pts: [number, number][]): [number, number] {
  const [dx, dy] = stableDirection(pts, pts.length - 1, -1);
  return [-dx, -dy];
}

/** Unit direction pointing FROM the line INTO the arrowhead tip, for the start of `pts`. */
export function startDirection(pts: [number, number][]): [number, number] {
  const [dx, dy] = stableDirection(pts, 0, 1);
  return [-dx, -dy];
}

/**
 * Builds the SVG path `d` for one arrowhead, positioned with its tip at `tip` and pointing
 * along unit vector `dir` (pointing away from the line, into the head). `size` is the raw
 * stroke width the head should visually scale with (not the old size-multiplier field).
 */
export function buildArrowheadGeometry(type: ArrowheadType, tip: [number, number], dir: [number, number], strokeWidth: number): ArrowheadGeometry | null {
  if (type === 'none') return null;
  const [ux, uy] = dir;
  // Perpendicular unit vector.
  const px = -uy, py = ux;
  const scale = Math.max(1, strokeWidth);
  const [tx, ty] = tip;

  if (type === 'circle') {
    const r = 2 * scale;
    const cx = tx - ux * r, cy = ty - uy * r;
    return {
      d: `M ${cx - r},${cy} A ${r},${r} 0 1 0 ${cx + r},${cy} A ${r},${r} 0 1 0 ${cx - r},${cy} Z`,
      fill: 'stroke',
      length: 2 * r,
    };
  }

  if (type === 'diamond') {
    const len = 5 * scale, half = 2.5 * scale;
    const back: [number, number] = [tx - ux * len, ty - uy * len];
    const mid: [number, number] = [tx - ux * (len / 2), ty - uy * (len / 2)];
    const p1: [number, number] = [mid[0] + px * half, mid[1] + py * half];
    const p2: [number, number] = [mid[0] - px * half, mid[1] - py * half];
    return {
      d: roundClosedPolygon([[tx, ty], p1, back, p2], 1.0 * scale),
      fill: 'stroke',
      length: len,
    };
  }

  // Triangle family and the default open chevron share this wingspan; only fill/stroke and
  // direction differ. 3.2 / 8.5 is a ~20.6 degree half-angle, matching Excalidraw's chevron
  // proportions (the old 4.2 / 8.5 was 26.3 degrees and read as a wide, blunt head).
  const len = 8.5 * scale, half = 3.2 * scale;
  const back: [number, number] = [tx - ux * len, ty - uy * len];
  const p1: [number, number] = [back[0] + px * half, back[1] + py * half];
  const p2: [number, number] = [back[0] - px * half, back[1] - py * half];

  if (type === 'arrow') {
    // Open chevron: a plain polyline through the tip, with the renderer's round line join
    // forming the apex. The previous version flattened the tip with a quadratic fillet of
    // radius 2 * strokeWidth, which read as a blunt cap rather than a point.
    return {
      d: `M ${p1[0].toFixed(1)},${p1[1].toFixed(1)} L ${tx.toFixed(1)},${ty.toFixed(1)} L ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`,
      fill: 'none',
      // An open chevron has no body for the shaft to hide behind, so it must not be trimmed
      // by the head's length the way a closed head is — that left the stroke floating ~80%
      // of a head-length short of the tip (the visible "gap between head and tail").
      // Trimming by one stroke width keeps the shaft's round cap inside the converging arms
      // while still joining them, without the cap poking past the apex.
      length: scale,
    };
  }

  if (type === 'reverse-triangle') {
    // Filled triangle pointing backward along the line (wide end at the tip).
    const tipBack: [number, number] = [tx - ux * len, ty - uy * len];
    const wideP1: [number, number] = [tx + px * half, ty + py * half];
    const wideP2: [number, number] = [tx - px * half, ty - py * half];
    return {
      d: roundClosedPolygon([tipBack, wideP1, wideP2], 1.5 * scale),
      fill: 'stroke',
      length: len,
    };
  }

  // Triangle family: dart with a swept-back notch and a shaft entering the notch, matched to
  // the attached design. Corners are sharp; the only rounding is the renderer's round join.
  return {
    d: `M ${tx.toFixed(1)},${ty.toFixed(1)} L ${p1[0].toFixed(1)},${p1[1].toFixed(1)} L ${(tx - ux * (len - 1.5 * scale)).toFixed(1)},${(ty - uy * (len - 1.5 * scale)).toFixed(1)} L ${p2[0].toFixed(1)},${p2[1].toFixed(1)} Z`,
    fill: type === 'triangle' ? 'none' : 'stroke',
    // Stop the shaft half a stroke width behind the flat back edge: its round cap then ends
    // exactly on that edge, hidden under the head's own stroke instead of leaving a gap.
    length: len - 1.5 * scale,
  };
}
