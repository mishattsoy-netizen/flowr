// Shared arrow/line path construction used by both the React renderer (VectorPath) and
// the imperative live-drag updaters (useDrag, CanvasBlock resize). Keeping this in one
// place guarantees the path a user sees mid-drag is identical to the one rendered after
// commit.
import { calculateCatmullRomPath, calculateAdvancedPath, calculatePolylinePath } from './splines';
import type { EditorBlock } from '@/data/store.types';
import { buildArrowheadGeometry, startDirection, endDirection } from './arrowheads';
import { connectorPoint, offsetOutward, routeBetweenStubs, roundCorners, collapseColinear, type ConnectorSide } from './connectorGeometry';
import type { ArrowBinding } from '@/data/store.types';

/**
 * Shorten the final segment of an SVG path string so the stroke ends short of the
 * arrowhead marker instead of poking through it. Token-level edit of the last x/y pair —
 * works for both polyline (M/L) and Catmull-Rom (C) output. gap=0 is a safe no-op (used for
 * open/non-filled heads, which have nothing for the line to poke through).
 */
export function trimPathEndForArrowhead(d: string, gap: number): string {
  if (!d || gap <= 0) return d;
  const tokens = d.match(/[a-zA-Z]|-?\d+(?:\.\d+)?/g);
  if (!tokens) return d;
  const numIndices: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!isNaN(parseFloat(tokens[i])) && isFinite(Number(tokens[i]))) {
      numIndices.push(i);
    }
  }
  if (numIndices.length < 4) return d;
  const iy2 = numIndices[numIndices.length - 1];
  const ix2 = numIndices[numIndices.length - 2];
  const iy1 = numIndices[numIndices.length - 3];
  const ix1 = numIndices[numIndices.length - 4];

  const lx = parseFloat(tokens[ix2]), ly = parseFloat(tokens[iy2]);
  const px = parseFloat(tokens[ix1]), py = parseFloat(tokens[iy1]);

  const dx = lx - px, dy = ly - py, dist = Math.hypot(dx, dy);
  if (dist === 0) return d;
  const ratio = Math.max(0, (dist - gap) / dist);
  tokens[ix2] = (px + dx * ratio).toFixed(1);
  tokens[iy2] = (py + dy * ratio).toFixed(1);
  return tokens.join(' ');
}

/** Same idea as trimPathEndForArrowhead but for the START of the path (the first M coordinate pair). */
export function trimPathStartForArrowhead(d: string, gap: number): string {
  if (!d || gap <= 0) return d;
  const tokens = d.match(/[a-zA-Z]|-?\d+(?:\.\d+)?/g);
  if (!tokens) return d;
  const numIndices: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!isNaN(parseFloat(tokens[i])) && isFinite(Number(tokens[i]))) {
      numIndices.push(i);
    }
  }
  if (numIndices.length < 4) return d;
  const ix1 = numIndices[0], iy1 = numIndices[1];
  const ix2 = numIndices[2], iy2 = numIndices[3];

  const fx = parseFloat(tokens[ix1]), fy = parseFloat(tokens[iy1]);
  const nx = parseFloat(tokens[ix2]), ny = parseFloat(tokens[iy2]);

  const dx = nx - fx, dy = ny - fy, dist = Math.hypot(dx, dy);
  if (dist === 0) return d;
  const ratio = Math.max(0, (dist - gap) / dist);
  tokens[ix1] = (nx - dx * ratio).toFixed(1);
  tokens[iy1] = (ny - dy * ratio).toFixed(1);
  return tokens.join(' ');
}

/** Calculate unit direction pointing FROM the line INTO the tip for the end of SVG path d. */
export function pathEndDirection(d: string): [number, number] | null {
  if (!d) return null;
  const tokens = d.match(/[a-zA-Z]|-?\d+(?:\.\d+)?/g);
  if (!tokens) return null;
  const numIndices: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!isNaN(parseFloat(tokens[i])) && isFinite(Number(tokens[i]))) {
      numIndices.push(i);
    }
  }
  if (numIndices.length < 4) return null;
  const iy2 = numIndices[numIndices.length - 1];
  const ix2 = numIndices[numIndices.length - 2];
  const iy1 = numIndices[numIndices.length - 3];
  const ix1 = numIndices[numIndices.length - 4];

  const lx = parseFloat(tokens[ix2]), ly = parseFloat(tokens[iy2]);
  const px = parseFloat(tokens[ix1]), py = parseFloat(tokens[iy1]);

  const dx = lx - px, dy = ly - py;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return null;
  return [dx / dist, dy / dist];
}

/** Calculate unit direction pointing FROM the line INTO the tip for the start of SVG path d. */
export function pathStartDirection(d: string): [number, number] | null {
  if (!d) return null;
  const tokens = d.match(/[a-zA-Z]|-?\d+(?:\.\d+)?/g);
  if (!tokens) return null;
  const numIndices: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!isNaN(parseFloat(tokens[i])) && isFinite(Number(tokens[i]))) {
      numIndices.push(i);
    }
  }
  if (numIndices.length < 4) return null;
  const ix1 = numIndices[0], iy1 = numIndices[1];
  const ix2 = numIndices[2], iy2 = numIndices[3];

  const fx = parseFloat(tokens[ix1]), fy = parseFloat(tokens[iy1]);
  const nx = parseFloat(tokens[ix2]), ny = parseFloat(tokens[iy2]);

  const dx = fx - nx, dy = fy - ny;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return null;
  return [dx / dist, dy / dist];
}

/** Orthogonal Z between two points: axis-aligned, bending at the midpoint of the dominant axis. */
function elbowPair([sx, sy]: [number, number], [tx, ty]: [number, number]): [number, number][] {
  if (sx === tx || sy === ty) return [[sx, sy], [tx, ty]]; // already axis-aligned
  if (Math.abs(tx - sx) >= Math.abs(ty - sy)) {
    const mx = (sx + tx) / 2;
    return [[sx, sy], [mx, sy], [mx, ty], [tx, ty]];
  }
  const my = (sy + ty) / 2;
  return [[sx, sy], [sx, my], [tx, my], [tx, ty]];
}

/**
 * Orthogonal (elbow) route through the path's points.
 * Two points → the classic Z bend at the midpoint of the dominant axis. Interior points
 * (S4 mid-segment handles) are honoured: each leg is routed as its own Z, so dragging a
 * handle shifts the bend without losing the orthogonal look.
 */
export function computeElbowPoints(pts: [number, number][]): [number, number][] {
  if (pts.length < 2) return pts;
  if (pts.length === 2) return elbowPair(pts[0], pts[1]);
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = elbowPair(pts[i], pts[i + 1]);
    out.push(...(i === 0 ? seg : seg.slice(1)));
  }
  return out;
}

/** Map a perimeter focus value (0-1) to the shape side it falls on. */
function focusToSide(focus: number, w: number, h: number): ConnectorSide {
  const perim = 2 * (w + h);
  const f = ((focus % 1) + 1) % 1;
  const dist = f * perim;
  if (dist <= w) return 'top';
  if (dist <= w + h) return 'right';
  if (dist <= 2 * w + h) return 'bottom';
  return 'left';
}

/**
 * Brain-style elbow routing for bound arrow endpoints.
 * Uses exit stubs + routeBetweenStubs + roundCorners, matching the brain
 * canvas connector geometry. Falls back to simple Z when either end is
 * free, unbound, or uses a fixedPoint binding.
 */
export function computeElbowWithStubs(
  block: { startBinding?: ArrowBinding | null; endBinding?: ArrowBinding | null; canvasStyleExt?: { roundCorners?: boolean } },
  pts: [number, number][],
  getBlockRect: (blockId: string) => { x: number; y: number; width: number; height: number } | null,
): [number, number][] {
  if (pts.length < 2) return pts;

  // Manual interior waypoints (S4 elbow mid-segment handles) take precedence over the
  // automatic stub route: route orthogonally through them.
  if (pts.length > 2) return computeElbowPoints(pts);

  const startB = block.startBinding;
  const endB = block.endBinding;

  // Need both ends bound with focus (not fixedPoint) for brain-style routing.
  // Mixed or unbound ends fall back to simple Z.
  if (!startB || !endB || startB.fixedPoint || endB.fixedPoint) {
    return computeElbowPoints(pts);
  }

  const sRect = startB ? getBlockRect(startB.blockId) : null;
  const eRect = endB ? getBlockRect(endB.blockId) : null;
  if (!sRect || !eRect) return computeElbowPoints(pts);

  // Determine exit sides: use pinned side when available, compute from focus otherwise
  const sSide = startB.side ?? focusToSide(startB.focus ?? 0.5, sRect.width, sRect.height);
  const eSide = endB.side ?? focusToSide(endB.focus ?? 0.5, eRect.width, eRect.height);

  const EXIT_STUB = 20;
  const [sx, sy] = pts[0];
  const [ex, ey] = pts[pts.length - 1];

  // Offset outward perpendicular to exit side
  const exitA = offsetOutward({ x: sx, y: sy }, sSide, EXIT_STUB);
  const exitB = offsetOutward({ x: ex, y: ey }, eSide, EXIT_STUB);

  // Route between stubs using brain's L-route algorithm.
  // routeBetweenStubs returns points that already include exitA and exitB
  // as their first and last elements — don't duplicate them.
  const mid = routeBetweenStubs(exitA, sSide, exitB, eSide, sRect, eRect);

  // Full point set: start → mid (includes exitA...exitB) → end
  const result: [number, number][] = [
    pts[0],
    ...mid,
    pts[pts.length - 1],
  ];

  return collapseColinear(result);
}


// Corner-rounding constant for smooth arrow bends
const ELBOW_CORNER_RADIUS = 24;

type ArrowPathBlock = Pick<EditorBlock, 'editMode' | 'pointRadiuses' | 'pathMode' | 'startArrowhead' | 'endArrowhead' | 'canvasStyleExt' | 'startBinding' | 'endBinding'>;

/**
 * The points that actually get stroked for a block — identical input for path building,
 * bounds computation, and label midpoint placement. Elbow mode re-routes; other modes
 * pass the resolved points through.
 */
export function computeRenderPoints(
  block: Pick<ArrowPathBlock, 'pathMode'> & { startBinding?: ArrowBinding | null; endBinding?: ArrowBinding | null; canvasStyleExt?: { roundCorners?: boolean } },
  pts: [number, number][],
  getBlockRect?: (blockId: string) => { x: number; y: number; width: number; height: number } | null,
): [number, number][] {
  if (block.pathMode !== 'elbow') return pts;
  return getBlockRect ? computeElbowWithStubs(block, pts, getBlockRect) : computeElbowPoints(pts);
}

export interface ArrowPaths {
  /** The line itself, trimmed at each end so a filled head has no stroke poking through it. */
  line: string;
  startHead: { d: string; fill: 'stroke' | 'none' } | null;
  endHead: { d: string; fill: 'stroke' | 'none' } | null;
}

/**
 * Builds the line path plus each arrowhead's own path, all from the same resolved points —
 * used identically by the React renderer and every imperative live-drag updater so mid-gesture
 * and committed visuals are pixel-identical. Heads are separate geometry (not SVG <marker>s):
 * their angle is computed from a stable direction vector (see arrowheads.ts) so a waypoint
 * dragged near the tip can't make the head spin, and a filled head never shows the line's own
 * stroke inside it.
 */
export function buildArrowPaths(block: ArrowPathBlock, pts: [number, number][], getBlockRect?: (blockId: string) => { x: number; y: number; width: number; height: number } | null): ArrowPaths {
  const renderPts = computeRenderPoints(block, pts, getBlockRect);
  if (renderPts.length < 2) return { line: '', startHead: null, endHead: null };
  const radiuses = block.pointRadiuses ?? [];
  let edge = (block.editMode === 'advanced' && radiuses.length > 0)
    ? calculateAdvancedPath(renderPts, radiuses)
    : block.pathMode === 'curved' ? calculateCatmullRomPath(renderPts) : calculatePolylinePath(renderPts);

  // 1. Apply corner-rounding for elbow or straight mode BEFORE arrowhead trimming,
  // so roundCorners doesn't overwrite the trimmed edge!
  if (renderPts.length >= 3) {
    const isElbow = block.pathMode === 'elbow';
    const isStraight = block.pathMode !== 'elbow' && block.pathMode !== 'curved';
    
    if ((isElbow && block.canvasStyleExt?.roundCorners !== false) || 
        (isStraight && block.canvasStyleExt?.roundCorners === true)) {
      edge = roundCorners(renderPts, ELBOW_CORNER_RADIUS);
    }
  }

  const strokeWidth = block.canvasStyleExt?.strokeWidth ?? 2;
  const startType = block.startArrowhead?.type ?? 'none';
  const endType = block.endArrowhead?.type ?? 'none';

  // 2. Extract exact path tangent directions for head alignment (works for curved, elbow, and polyline)
  const sDir = pathStartDirection(edge) ?? startDirection(renderPts);
  const eDir = pathEndDirection(edge) ?? endDirection(renderPts);

  const startGeo = buildArrowheadGeometry(startType, renderPts[0], sDir, strokeWidth);
  const endGeo = buildArrowheadGeometry(endType, renderPts[renderPts.length - 1], eDir, strokeWidth);

  // 3. Trim the final path edge so stroke stops cleanly at the arrowhead back notch
  if (startGeo && startGeo.length > 0) edge = trimPathStartForArrowhead(edge, startGeo.length);
  if (endGeo && endGeo.length > 0) edge = trimPathEndForArrowhead(edge, endGeo.length);

  return {
    line: edge,
    startHead: startGeo ? { d: startGeo.d, fill: startGeo.fill } : null,
    endHead: endGeo ? { d: endGeo.d, fill: endGeo.fill } : null,
  };
}

/** Line-only convenience wrapper for call sites that only need the stroked path (bounds,
 * hit-test computations) and don't render heads themselves. */
export function buildArrowPathD(block: ArrowPathBlock, pts: [number, number][], getBlockRect?: (blockId: string) => { x: number; y: number; width: number; height: number } | null): string {
  return buildArrowPaths(block, pts, getBlockRect).line;
}
