import { computeElbowPoints } from '@/lib/geometry/arrowPath';

export type ConnectorSide = 'top' | 'right' | 'bottom' | 'left';

export interface NodeBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Default card border width (Tailwind `border` = 1px). Highlighted cards use 2px.
 * Attachment dots sit on the stroke midline so the border bisects each disc.
 */
export const NODE_BORDER_WIDTH = 1;

/** Radius of connector endpoint dots. */
export const CONNECTOR_DOT_R = 4;

/**
 * Point on the given side, centered on a border stroke of `borderWidth`.
 * With border-box sizing the outer edge is fixed; the stroke fills inward,
 * so midline is `borderWidth / 2` from the outer edge.
 */
export function connectorPoint(
  box: NodeBox,
  side: ConnectorSide,
  borderWidth: number = NODE_BORDER_WIDTH,
): { x: number; y: number } {
  const inset = borderWidth / 2;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  switch (side) {
    case 'top':    return { x: cx, y: box.y + inset };
    case 'right':  return { x: box.x + box.width - inset, y: cy };
    case 'bottom': return { x: cx, y: box.y + box.height - inset };
    case 'left':   return { x: box.x + inset, y: cy };
  }
}

const CORNER_RADIUS = 12;
/** Perpendicular run out of the node before any elbow may turn. */
export const EXIT_STUB = 20;

function outwardUnit(side: ConnectorSide): { x: number; y: number } {
  switch (side) {
    case 'top':    return { x: 0, y: -1 };
    case 'bottom': return { x: 0, y: 1 };
    case 'left':   return { x: -1, y: 0 };
    case 'right':  return { x: 1, y: 0 };
  }
}

/** Offset a canvas point outward along a connector side (for over-card stubs). */
export function offsetOutward(
  p: { x: number; y: number },
  side: ConnectorSide,
  stub: number = EXIT_STUB,
): { x: number; y: number } {
  switch (side) {
    case 'top':    return { x: p.x, y: p.y - stub };
    case 'bottom': return { x: p.x, y: p.y + stub };
    case 'left':   return { x: p.x - stub, y: p.y };
    case 'right':  return { x: p.x + stub, y: p.y };
  }
}

/**
 * Point stub-length outward from the connector, normal to `side`, so the
 * path never turns parallel to the card edge at the attachment point.
 */
function exitPoint(box: NodeBox, side: ConnectorSide, stub: number): { x: number; y: number } {
  return offsetOutward(connectorPoint(box, side), side, stub);
}

/** Drop intermediate points that sit on a straight axis-aligned run. */
export function collapseColinear(pts: [number, number][]): [number, number][] {
  if (pts.length <= 2) return pts;
  const out: [number, number][] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = out[out.length - 1];
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const sameX = Math.abs(x0 - x1) < 1e-6 && Math.abs(x1 - x2) < 1e-6;
    const sameY = Math.abs(y0 - y1) < 1e-6 && Math.abs(y1 - y2) < 1e-6;
    if (sameX || sameY) continue;
    // Degenerate zero-length hop
    if (Math.abs(x0 - x1) < 1e-6 && Math.abs(y0 - y1) < 1e-6) continue;
    out.push(pts[i]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Check if an axis-aligned segment intersects a rectangle (with padding). */
function segmentHitsBox(
  p1: [number, number], p2: [number, number],
  box: NodeBox, pad: number = EXIT_STUB,
): boolean {
  // Exit stubs originate from the border midline (inset by up to
  // NODE_BORDER_WIDTH / 2), so their tip falls that much short of `pad`.
  // Shrink the padded zone by the same amount, or a stub that legitimately
  // reaches the pad boundary still reads as "inside" it.
  const clearance = pad - NODE_BORDER_WIDTH;
  const left = box.x - clearance;
  const right = box.x + box.width + clearance;
  const top = box.y - clearance;
  const bottom = box.y + box.height + clearance;

  if (Math.abs(p1[0] - p2[0]) < 1e-6) {
    // Vertical segment
    const x = p1[0];
    if (x <= left || x >= right) return false;
    const minY = Math.min(p1[1], p2[1]);
    const maxY = Math.max(p1[1], p2[1]);
    return maxY > top && minY < bottom;
  }
  if (Math.abs(p1[1] - p2[1]) < 1e-6) {
    // Horizontal segment
    const y = p1[1];
    if (y <= top || y >= bottom) return false;
    const minX = Math.min(p1[0], p2[0]);
    const maxX = Math.max(p1[0], p2[0]);
    return maxX > left && minX < right;
  }
  return false;
}

function routeHitsBoxes(pts: [number, number][], boxes: NodeBox[]): boolean {
  for (let i = 0; i < pts.length - 1; i++) {
    for (const box of boxes) {
      if (segmentHitsBox(pts[i], pts[i + 1], box)) return true;
    }
  }
  return false;
}

/**
 * When both L-routes intersect connected shapes, route around the combined
 * bounding box. Produces a 3-bend path that stays completely outside both shapes.
 */
function computeAvoidanceRoute(
  a: { x: number; y: number },
  fromSide: ConnectorSide,
  b: { x: number; y: number },
  toSide: ConnectorSide,
  boxes: NodeBox[],
): [number, number][] {
  const PAD = EXIT_STUB;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const box of boxes) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  const safeLeft = minX - PAD;
  const safeRight = maxX + PAD;
  const safeTop = minY - PAD;
  const safeBottom = maxY + PAD;

  const isVertExit = fromSide === 'top' || fromSide === 'bottom';
  const isVertEntry = toSide === 'top' || toSide === 'bottom';

  if (isVertExit && !isVertEntry) {
    // Exit vertically, enter horizontally → 3 bends
    const clearY = fromSide === 'bottom' ? safeBottom : safeTop;
    const clearX = toSide === 'right' ? safeRight : safeLeft;
    return [[a.x, a.y], [a.x, clearY], [clearX, clearY], [clearX, b.y], [b.x, b.y]];
  }
  if (!isVertExit && isVertEntry) {
    // Exit horizontally, enter vertically → 3 bends
    const clearX = fromSide === 'right' ? safeRight : safeLeft;
    const clearY = toSide === 'bottom' ? safeBottom : safeTop;
    return [[a.x, a.y], [clearX, a.y], [clearX, clearY], [b.x, clearY], [b.x, b.y]];
  }
  if (isVertExit && isVertEntry) {
    // Both vertical (top↔bottom) → route via one side
    const clearY1 = fromSide === 'bottom' ? safeBottom : safeTop;
    const clearY2 = toSide === 'bottom' ? safeBottom : safeTop;
    const clearX = a.x > (minX + maxX) / 2 ? safeRight : safeLeft;
    return [[a.x, a.y], [a.x, clearY1], [clearX, clearY1], [clearX, clearY2], [b.x, clearY2], [b.x, b.y]];
  }
  // Both horizontal (left↔right) → route via top or bottom
  const clearX1 = fromSide === 'right' ? safeRight : safeLeft;
  const clearX2 = toSide === 'right' ? safeRight : safeLeft;
  const clearY = a.y > (minY + maxY) / 2 ? safeBottom : safeTop;
  return [[a.x, a.y], [clearX1, a.y], [clearX1, clearY], [clearX2, clearY], [clearX2, b.y], [b.x, b.y]];
}

/**
 * Route between exit stubs. Prefers a single L-bend when it doesn't intersect
 * either connected shape. Falls back to a full avoidance route (wrapping around
 * the combined bounding box) when both L-routes would cut through a shape.
 */
export function routeBetweenStubs(
  a: { x: number; y: number },
  fromSide: ConnectorSide,
  b: { x: number; y: number },
  toSide: ConnectorSide,
  sRect?: NodeBox | null,
  eRect?: NodeBox | null,
): [number, number][] {
  if (Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6) {
    return [[a.x, a.y], [b.x, b.y]];
  }

  // Same-side routing -> C-shape around the furthest bounding box
  if (fromSide === toSide) {
    const pad = EXIT_STUB;
    if (fromSide === 'top') {
      const minY = Math.min(a.y, b.y, (sRect?.y ?? a.y) - pad, (eRect?.y ?? b.y) - pad);
      return [[a.x, a.y], [a.x, minY], [b.x, minY], [b.x, b.y]];
    }
    if (fromSide === 'bottom') {
      const maxY = Math.max(a.y, b.y, (sRect ? sRect.y + sRect.height : a.y) + pad, (eRect ? eRect.y + eRect.height : b.y) + pad);
      return [[a.x, a.y], [a.x, maxY], [b.x, maxY], [b.x, b.y]];
    }
    if (fromSide === 'left') {
      const minX = Math.min(a.x, b.x, (sRect?.x ?? a.x) - pad, (eRect?.x ?? b.x) - pad);
      return [[a.x, a.y], [minX, a.y], [minX, b.y], [b.x, b.y]];
    }
    if (fromSide === 'right') {
      const maxX = Math.max(a.x, b.x, (sRect ? sRect.x + sRect.width : a.x) + pad, (eRect ? eRect.x + eRect.width : b.x) + pad);
      return [[a.x, a.y], [maxX, a.y], [maxX, b.y], [b.x, b.y]];
    }
  }

  // HV: horizontal then vertical — last leg is vertical (good for top/bottom entry)
  const hv: [number, number][] = [[a.x, a.y], [b.x, a.y], [b.x, b.y]];
  // VH: vertical then horizontal — last leg is horizontal (good for left/right entry)
  const vh: [number, number][] = [[a.x, a.y], [a.x, b.y], [b.x, b.y]];

  // Check both L-routes against shape bounding boxes
  const boxes = [sRect, eRect].filter((r): r is NodeBox => !!r);
  if (boxes.length > 0) {
    const hvHit = routeHitsBoxes(hv, boxes);
    const vhHit = routeHitsBoxes(vh, boxes);
    if (hvHit && vhHit) {
      // Both L-routes intersect shapes → route around them
      return computeAvoidanceRoute(a, fromSide, b, toSide, boxes);
    }
    // If only one intersects, pick the clean one
    if (hvHit) return vh;
    if (vhHit) return hv;
  }

  // Neither route intersects — use directional scoring to pick the better one
  const out = outwardUnit(fromSide);
  const inn = outwardUnit(toSide);

  function score(pts: [number, number][]): number {
    const first = { x: pts[1][0] - pts[0][0], y: pts[1][1] - pts[0][1] };
    const last = { x: pts[2][0] - pts[1][0], y: pts[2][1] - pts[1][1] };
    const fLen = Math.hypot(first.x, first.y) || 1;
    const lLen = Math.hypot(last.x, last.y) || 1;
    const fDot = (first.x / fLen) * out.x + (first.y / fLen) * out.y;
    const lDot = (last.x / lLen) * inn.x + (last.y / lLen) * inn.y;
    const entryAxis =
      (toSide === 'left' || toSide === 'right')
        ? Math.abs(last.x) > Math.abs(last.y) ? 0.1 : 0
        : Math.abs(last.y) > Math.abs(last.x) ? 0.1 : 0;
    return fDot - lDot + entryAxis;
  }

  const hvScore = score(hv);
  const vhScore = score(vh);
  const best = hvScore >= vhScore ? hv : vh;
  const bestScore = Math.max(hvScore, vhScore);

  // Both L-routes reverse out of the exit → use classic Z (two elbows)
  if (bestScore < -0.5) {
    return computeElbowPoints([[a.x, a.y], [b.x, b.y]]);
  }
  return best;
}

/**
 * Turn a polyline's interior corners into quadratic-curve rounds (constant
 * radius, clamped to half the shorter of the two adjacent segments so short
 * segments don't produce an overshooting curve). Endpoints are left as-is.
 */
export function roundCorners(pts: [number, number][], radius: number): string {
  if (pts.length < 3) return 'M ' + pts.map(p => `${p[0]} ${p[1]}`).join(' L ');
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1];
    const [cx, cy] = pts[i];
    const [nx, ny] = pts[i + 1];
    const distIn = Math.hypot(cx - px, cy - py);
    const distOut = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(radius, distIn / 2, distOut / 2);
    const inX = cx + (px - cx) * (r / (distIn || 1));
    const inY = cy + (py - cy) * (r / (distIn || 1));
    const outX = cx + (nx - cx) * (r / (distOut || 1));
    const outY = cy + (ny - cy) * (r / (distOut || 1));
    d += ` L ${inX} ${inY} Q ${cx} ${cy} ${outX} ${outY}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}

/**
 * Build a rounded-elbow SVG path between two connector points on two node
 * boxes. Each end first runs outward perpendicular to its side (exit stub),
 * then L-routes between the stubs (one elbow when possible), then enters
 * the target with a matching stub.
 */
export function buildEdgePath(
  fromBox: NodeBox, fromSide: ConnectorSide,
  toBox: NodeBox, toSide: ConnectorSide,
): string {
  const a = connectorPoint(fromBox, fromSide);
  const b = connectorPoint(toBox, toSide);
  // Shrink stubs if nodes are very close so exits don't cross / overlap.
  const aOutFull = exitPoint(fromBox, fromSide, EXIT_STUB);
  const bOutFull = exitPoint(toBox, toSide, EXIT_STUB);
  const gap = Math.hypot(bOutFull.x - aOutFull.x, bOutFull.y - aOutFull.y);
  const stub = gap < EXIT_STUB * 2 ? Math.max(4, gap / 3) : EXIT_STUB;
  const aOut = exitPoint(fromBox, fromSide, stub);
  const bOut = exitPoint(toBox, toSide, stub);
  const mid = routeBetweenStubs(aOut, fromSide, bOut, toSide, fromBox, toBox);
  const pts = collapseColinear([[a.x, a.y], ...mid, [b.x, b.y]]);
  return roundCorners(pts, CORNER_RADIUS);
}

/** Pick the pair of sides on two boxes that face each other most directly. */
export function closestSides(a: NodeBox, b: NodeBox): [ConnectorSide, ConnectorSide] {
  const dx = (b.x + b.width / 2) - (a.x + a.width / 2);
  const dy = (b.y + b.height / 2) - (a.y + a.height / 2);
  const aSide: ConnectorSide = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'bottom' : 'top');
  const bSide: ConnectorSide = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'left' : 'right') : (dy >= 0 ? 'top' : 'bottom');
  return [aSide, bSide];
}

/**
 * Prefer pinned sides when present; fill missing ends with closestSides.
 * Null/undefined on either end = auto for that end only.
 */
export function resolveEdgeSides(
  fromBox: NodeBox,
  toBox: NodeBox,
  fromSide?: ConnectorSide | null,
  toSide?: ConnectorSide | null,
): [ConnectorSide, ConnectorSide] {
  const [autoFrom, autoTo] = closestSides(fromBox, toBox);
  return [fromSide ?? autoFrom, toSide ?? autoTo];
}

const VALID_SIDES: readonly ConnectorSide[] = ['top', 'right', 'bottom', 'left'];

export function isConnectorSide(v: unknown): v is ConnectorSide {
  return typeof v === 'string' && (VALID_SIDES as readonly string[]).includes(v);
}
