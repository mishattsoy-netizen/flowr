/**
 * Per-corner rounded rectangles (S1 / schema v3 `cornerRadii`).
 *
 * Corner order is [top-left, top-right, bottom-right, bottom-left] — CSS order, clockwise from
 * top-left. Shared by the board renderer (CanvasShapeLayer) and the SVG exporter so the two agree.
 */

export type CornerRadii = [number, number, number, number];

/** Clamp every corner to [0, min(w, h) / 2]; non-finite values become 0. */
export function normalizeCornerRadii(radii: CornerRadii, w: number, h: number): CornerRadii {
  const max = Math.max(0, Math.min(Math.abs(w), Math.abs(h)) / 2);
  const clamp = (n: number) => Math.max(0, Math.min(Number.isFinite(n) ? n : 0, max));
  return [clamp(radii[0]), clamp(radii[1]), clamp(radii[2]), clamp(radii[3])];
}

/** SVG path data for an axis-aligned rect with independent corner radii. */
export function roundedRectPath(x: number, y: number, w: number, h: number, radii: CornerRadii): string {
  const [tl, tr, br, bl] = normalizeCornerRadii(radii, w, h);
  const f = (n: number) => Math.round(n * 100) / 100;
  const p: string[] = [];
  p.push(`M ${f(x + tl)} ${f(y)}`);
  p.push(`H ${f(x + w - tr)}`);
  if (tr > 0) p.push(`A ${f(tr)} ${f(tr)} 0 0 1 ${f(x + w)} ${f(y + tr)}`);
  p.push(`V ${f(y + h - br)}`);
  if (br > 0) p.push(`A ${f(br)} ${f(br)} 0 0 1 ${f(x + w - br)} ${f(y + h)}`);
  p.push(`H ${f(x + bl)}`);
  if (bl > 0) p.push(`A ${f(bl)} ${f(bl)} 0 0 1 ${f(x)} ${f(y + h - bl)}`);
  p.push(`V ${f(y + tl)}`);
  if (tl > 0) p.push(`A ${f(tl)} ${f(tl)} 0 0 1 ${f(x + tl)} ${f(y)}`);
  p.push('Z');
  return p.join(' ');
}
