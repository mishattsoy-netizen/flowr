// Outline intersection for canvas binding. Approach adapted from Excalidraw (MIT).

export type OutlineKind = 'rect' | 'ellipse' | 'diamond';
export interface OutlineRect { x: number; y: number; width: number; height: number }
type Pt = [number, number];

/** Proportional round-corner radius: small shapes get a small radius, larger shapes get a
 * bigger one (Excalidraw's roundness type 3 behavior), capped so very large shapes don't look
 * pill-shaped. Sharp corners (roundCorners falsy) always resolve to 0. */
export function getCornerRadius(roundCorners: boolean | undefined, width: number, height: number): number {
  if (!roundCorners) return 0;
  const base = Math.min(Math.abs(width), Math.abs(height));
  return Math.min(base * 0.15, 32);
}

export function getDiamondSvgPath(x: number, y: number, w: number, h: number, r: number): string {
  if (r <= 0) {
    return `M ${x + w / 2} ${y} L ${x + w} ${y + h / 2} L ${x + w / 2} ${y + h} L ${x} ${y + h / 2} Z`;
  }
  const len = Math.hypot(w / 2, h / 2);
  const rCut = Math.min(r, len / 2);
  const dx = (w / 2) / len * rCut;
  const dy = (h / 2) / len * rCut;

  return `M ${x + w / 2 + dx} ${y + dy} L ${x + w - dx} ${y + h / 2 - dy} Q ${x + w} ${y + h / 2} ${x + w - dx} ${y + h / 2 + dy} L ${x + w / 2 + dx} ${y + h - dy} Q ${x + w / 2} ${y + h} ${x + w / 2 - dx} ${y + h - dy} L ${x + dx} ${y + h / 2 + dy} Q ${x} ${y + h / 2} ${x + dx} ${y + h / 2 - dy} L ${x + w / 2 - dx} ${y + dy} Q ${x + w / 2} ${y} ${x + w / 2 + dx} ${y + dy} Z`;
}

function segSegIntersect(a1: Pt, a2: Pt, b1: Pt, b2: Pt): Pt | null {
  const d1x = a2[0] - a1[0], d1y = a2[1] - a1[1];
  const d2x = b2[0] - b1[0], d2y = b2[1] - b1[1];
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((b1[0] - a1[0]) * d2y - (b1[1] - a1[1]) * d2x) / denom;
  const u = ((b1[0] - a1[0]) * d1y - (b1[1] - a1[1]) * d1x) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [a1[0] + t * d1x, a1[1] + t * d1y];
}

function segCircleIntersections(a: Pt, b: Pt, c: Pt, r: number): Pt[] {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const fx = a[0] - c[0], fy = a[1] - c[1];
  const A = dx * dx + dy * dy;
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - r * r;
  const disc = B * B - 4 * A * C;
  if (disc < 0 || A < 1e-12) return [];
  const s = Math.sqrt(disc);
  const out: Pt[] = [];
  for (const t of [(-B - s) / (2 * A), (-B + s) / (2 * A)]) {
    if (t >= 0 && t <= 1) out.push([a[0] + t * dx, a[1] + t * dy]);
  }
  return out;
}

function diamondVertices(r: OutlineRect): Pt[] {
  const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
  return [[cx, r.y], [r.x + r.width, cy], [cx, r.y + r.height], [r.x, cy]];
}

function outlineSegments(kind: OutlineKind, r: OutlineRect): [Pt, Pt][] {
  if (kind === 'diamond') {
    const v = diamondVertices(r);
    return [[v[0], v[1]], [v[1], v[2]], [v[2], v[3]], [v[3], v[0]]];
  }
  // rect (ellipse handled analytically elsewhere)
  const tl: Pt = [r.x, r.y], tr: Pt = [r.x + r.width, r.y];
  const br: Pt = [r.x + r.width, r.y + r.height], bl: Pt = [r.x, r.y + r.height];
  return [[tl, tr], [tr, br], [br, bl], [bl, tl]];
}

export function isPointInsideShape(kind: OutlineKind, r: OutlineRect, p: Pt): boolean {
  const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
  const hw = r.width / 2, hh = r.height / 2;
  if (hw <= 0 || hh <= 0) return false;
  const nx = (p[0] - cx) / hw, ny = (p[1] - cy) / hh;
  switch (kind) {
    case 'rect': return Math.abs(nx) <= 1 && Math.abs(ny) <= 1;
    case 'ellipse': return nx * nx + ny * ny <= 1;
    case 'diamond': return Math.abs(nx) + Math.abs(ny) <= 1;
  }
}

export function intersectSegmentWithOutline(
  kind: OutlineKind, r: OutlineRect, from: Pt, to: Pt, gap = 0, cornerRadius = 0,
): Pt | null {
  let hits: Pt[] = [];
  if (kind === 'ellipse') {
    // Normalize ellipse to unit circle, intersect, map back.
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const a = r.width / 2, b = r.height / 2;
    if (a <= 0 || b <= 0) return null;
    const na: Pt = [(from[0] - cx) / a, (from[1] - cy) / b];
    const nb: Pt = [(to[0] - cx) / a, (to[1] - cy) / b];
    hits = segCircleIntersections(na, nb, [0, 0], 1).map(p => [p[0] * a + cx, p[1] * b + cy] as Pt);
  } else if (kind === 'rect' && cornerRadius > 0) {
    const rad = Math.min(cornerRadius, r.width / 2, r.height / 2);
    const x2 = r.x + r.width, y2 = r.y + r.height;
    const straight: [Pt, Pt][] = [
      [[r.x + rad, r.y], [x2 - rad, r.y]], [[x2, r.y + rad], [x2, y2 - rad]],
      [[x2 - rad, y2], [r.x + rad, y2]], [[r.x, y2 - rad], [r.x, r.y + rad]],
    ];
    for (const [s1, s2] of straight) {
      const h = segSegIntersect(from, to, s1, s2);
      if (h) hits.push(h);
    }
    const centers: Pt[] = [[r.x + rad, r.y + rad], [x2 - rad, r.y + rad], [x2 - rad, y2 - rad], [r.x + rad, y2 - rad]];
    for (const c of centers) {
      for (const h of segCircleIntersections(from, to, c, rad)) {
        // keep only hits on the actual quarter-arc (outside the straight-edge zone)
        const inCornerX = h[0] < r.x + rad || h[0] > x2 - rad;
        const inCornerY = h[1] < r.y + rad || h[1] > y2 - rad;
        if (inCornerX && inCornerY) hits.push(h);
      }
    }
  } else {
    for (const [s1, s2] of outlineSegments(kind, r)) {
      const h = segSegIntersect(from, to, s1, s2);
      if (h) hits.push(h);
    }
  }
  if (hits.length === 0) return null;
  // Closest hit to `from` = the entry point.
  hits.sort((p, q) => Math.hypot(p[0] - from[0], p[1] - from[1]) - Math.hypot(q[0] - from[0], q[1] - from[1]));
  const hit = hits[0];
  if (gap > 0) {
    const d = Math.hypot(hit[0] - from[0], hit[1] - from[1]);
    if (d > 1e-9) {
      const ux = (hit[0] - from[0]) / d, uy = (hit[1] - from[1]) / d;
      return [hit[0] - ux * gap, hit[1] - uy * gap];
    }
  }
  return hit;
}

function nearestOnSegment(p: Pt, a: Pt, b: Pt): Pt {
  const abx = b[0] - a[0], aby = b[1] - a[1];
  const len2 = abx * abx + aby * aby;
  if (len2 < 1e-12) return a;
  let t = ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / len2;
  t = Math.max(0, Math.min(1, t));
  return [a[0] + t * abx, a[1] + t * aby];
}

export function nearestPointOnOutline(kind: OutlineKind, r: OutlineRect, p: Pt, cornerRadius = 0): Pt {
  if (kind === 'ellipse') {
    // Good-enough iterative projection: cast a ray from center through p.
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const a = r.width / 2, b = r.height / 2;
    const dx = p[0] - cx, dy = p[1] - cy;
    const len = Math.hypot(dx / a, dy / b);
    if (len < 1e-9) return [cx + a, cy];
    return [cx + dx / len, cy + dy / len];
  }

  const candidates: Pt[] = [];

  if (kind === 'rect' && cornerRadius > 0) {
    const rad = Math.min(cornerRadius, r.width / 2, r.height / 2);
    const x2 = r.x + r.width, y2 = r.y + r.height;
    // Straight segments
    const straight: [Pt, Pt][] = [
      [[r.x + rad, r.y], [x2 - rad, r.y]],
      [[x2, r.y + rad], [x2, y2 - rad]],
      [[x2 - rad, y2], [r.x + rad, y2]],
      [[r.x, y2 - rad], [r.x, r.y + rad]],
    ];
    for (const [s1, s2] of straight) {
      candidates.push(nearestOnSegment(p, s1, s2));
    }
    // Corner arcs
    const corners: { center: Pt; startAngle: number; endAngle: number }[] = [
      { center: [r.x + rad, r.y + rad], startAngle: Math.PI, endAngle: 1.5 * Math.PI },
      { center: [x2 - rad, r.y + rad], startAngle: 1.5 * Math.PI, endAngle: 2 * Math.PI },
      { center: [x2 - rad, y2 - rad], startAngle: 0, endAngle: 0.5 * Math.PI },
      { center: [r.x + rad, y2 - rad], startAngle: 0.5 * Math.PI, endAngle: Math.PI },
    ];
    for (const { center, startAngle, endAngle } of corners) {
      const dx = p[0] - center[0];
      const dy = p[1] - center[1];
      let angle = Math.atan2(dy, dx);
      if (angle < 0) angle += 2 * Math.PI;
      const clampedAngle = Math.max(startAngle, Math.min(endAngle, angle));
      candidates.push([
        center[0] + rad * Math.cos(clampedAngle),
        center[1] + rad * Math.sin(clampedAngle),
      ]);
    }
  } else if (kind === 'diamond' && cornerRadius > 0) {
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const len = Math.hypot(r.width / 2, r.height / 2);
    const rCut = Math.min(cornerRadius, len / 2);
    const dx = (r.width / 2) / len * rCut;
    const dy = (r.height / 2) / len * rCut;

    const straight: [Pt, Pt][] = [
      [[cx + dx, r.y + dy], [r.x + r.width - dx, cy - dy]],
      [[r.x + r.width - dx, cy + dy], [cx + dx, r.y + r.height - dy]],
      [[cx - dx, r.y + r.height - dy], [r.x + dx, cy + dy]],
      [[r.x + dx, cy - dy], [cx - dx, r.y + dy]],
    ];
    for (const [s1, s2] of straight) {
      candidates.push(nearestOnSegment(p, s1, s2));
    }

    const arcs: [Pt, Pt, Pt][] = [
      [[cx - dx, r.y + dy], [cx, r.y], [cx + dx, r.y + dy]],
      [[r.x + r.width - dx, cy - dy], [r.x + r.width, cy], [r.x + r.width - dx, cy + dy]],
      [[cx + dx, r.y + r.height - dy], [cx, r.y + r.height], [cx - dx, r.y + r.height - dy]],
      [[r.x + dx, cy + dy], [r.x, cy], [r.x + dx, cy - dy]],
    ];
    for (const [p0, p1, p2] of arcs) {
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const mt = 1 - t;
        const qx = mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0];
        const qy = mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1];
        candidates.push([qx, qy]);
      }
    }
  } else {
    for (const [a, b] of outlineSegments(kind, r)) {
      candidates.push(nearestOnSegment(p, a, b));
    }
  }

  let best: Pt = candidates[0] ?? [r.x, r.y];
  let bestD = Infinity;
  for (const q of candidates) {
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < bestD) { bestD = d; best = q; }
  }
  return best;
}

export function distanceToOutline(kind: OutlineKind, r: OutlineRect, p: Pt, cornerRadius = 0): number {
  const q = nearestPointOnOutline(kind, r, p, cornerRadius);
  return Math.hypot(q[0] - p[0], q[1] - p[1]);
}
