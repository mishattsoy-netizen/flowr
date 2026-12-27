import type { ArrowBinding, EditorBlock } from '@/data/store.types';
import { blockOutlineKind, pointToFocus, BINDING_GAP } from '@/lib/geometry/binding';
import { isPointInsideShape, distanceToOutline, nearestPointOnOutline, getCornerRadius } from '@/lib/geometry/outline';

export const EDGE_BIND_THRESHOLD = 12;

const NON_BINDABLE_SHAPEKINDS = new Set(['arrow', 'line', 'freedraw']);

export function isBindable(block: EditorBlock): boolean {
  // Bound labels are text children of their container shape — an arrow dropped on a shape's
  // centred text must bind the SHAPE, never the label block.
  if (block.type === 'text' && block.containerId) return false;
  if (block.type === 'shape') return !NON_BINDABLE_SHAPEKINDS.has(block.shapeKind ?? '');
  return block.type === 'text' || block.type === 'image' || block.type === 'video' || block.type === 'frame';
}

export function rectOf(b: EditorBlock) {
  return { x: b.x ?? 0, y: b.y ?? 0, width: b.width ?? 280, height: b.height ?? 100 };
}

/** Mode 2 (inside → fixedPoint) or mode 3 (near edge → focus); null if too far. */
export function classifyBindingAt(point: [number, number], block: EditorBlock): ArrowBinding | null {
  const rect = rectOf(block);
  const kind = blockOutlineKind(block);
  const cornerRadius = getCornerRadius(block.canvasStyleExt?.roundCorners, rect.width, rect.height);
  if (isPointInsideShape(kind, rect, point)) {
    return { blockId: block.id, fixedPoint: [point[0] - rect.x, point[1] - rect.y], gap: BINDING_GAP };
  }
  if (distanceToOutline(kind, rect, point, cornerRadius) <= EDGE_BIND_THRESHOLD) {
    const onOutline = nearestPointOnOutline(kind, rect, point, cornerRadius);
    return { blockId: block.id, focus: pointToFocus(onOutline[0], onOutline[1], rect), gap: BINDING_GAP };
  }
  return null;
}

/** Mode 1: side-center dot → focus at that side's midpoint. */
export function sideCenterBinding(block: EditorBlock, side: 'top' | 'right' | 'bottom' | 'left'): ArrowBinding {
  const rect = rectOf(block);
  const mid: Record<string, [number, number]> = {
    top: [rect.x + rect.width / 2, rect.y],
    right: [rect.x + rect.width, rect.y + rect.height / 2],
    bottom: [rect.x + rect.width / 2, rect.y + rect.height],
    left: [rect.x, rect.y + rect.height / 2],
  };
  const [mx, my] = mid[side];
  return { blockId: block.id, focus: pointToFocus(mx, my, rect), gap: BINDING_GAP, side };
}

/** Cursor proximity radius (canvas units) within which an individual side-center bind dot
 * lights up. Smaller than EDGE_BIND_THRESHOLD's outline-hugging test — this is a point-to-point
 * distance check against the dot's own screen position, not the whole shape's outline. */
export const DOT_HOVER_THRESHOLD = 18;

/** Which single side-center dot (if any) the cursor is close enough to, for per-dot proximity
 * highlighting — independent of whether the point is within the whole-shape bind zone. */
export function nearestBindDotSide(point: [number, number], block: EditorBlock): 'top' | 'right' | 'bottom' | 'left' | null {
  const rect = rectOf(block);
  const mids: Record<'top' | 'right' | 'bottom' | 'left', [number, number]> = {
    top: [rect.x + rect.width / 2, rect.y],
    right: [rect.x + rect.width, rect.y + rect.height / 2],
    bottom: [rect.x + rect.width / 2, rect.y + rect.height],
    left: [rect.x, rect.y + rect.height / 2],
  };
  let best: 'top' | 'right' | 'bottom' | 'left' | null = null;
  let bestDist = DOT_HOVER_THRESHOLD;
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const [mx, my] = mids[side];
    const d = Math.hypot(point[0] - mx, point[1] - my);
    if (d <= bestDist) { bestDist = d; best = side; }
  }
  return best;
}

/**
 * The binding a pointer position should produce over a candidate target, together with the point
 * the in-progress arrow should preview at — so what the user sees during the drag is what gets
 * committed on release.
 *
 * Precedence, highest first:
 *   1. Inside the shape  → fixedPoint, previewed at the cursor. An interior pin is an explicit
 *      choice (Excalidraw-style), so a side-centre dot must NOT override it — the dot's 18px
 *      radius otherwise swallows the entire interior of any small shape, which made it look like
 *      arrows could only ever attach to edges.
 *   2. Near a side-centre dot from outside → that side, previewed at the side's midpoint.
 *   3. Near the outline  → focus binding, previewed on the outline.
 *   4. Otherwise         → no binding; the endpoint stays free at the cursor.
 */
export function resolveBindingAt(
  point: [number, number],
  block: EditorBlock,
): { binding: ArrowBinding | null; previewPt: [number, number] } {
  const rect = rectOf(block);
  const kind = blockOutlineKind(block);
  const cornerRadius = getCornerRadius(block.canvasStyleExt?.roundCorners, rect.width, rect.height);

  if (isPointInsideShape(kind, rect, point)) {
    return { binding: classifyBindingAt(point, block), previewPt: point };
  }

  const dotSide = nearestBindDotSide(point, block);
  if (dotSide) {
    const mid: Record<'top' | 'right' | 'bottom' | 'left', [number, number]> = {
      top: [rect.x + rect.width / 2, rect.y],
      right: [rect.x + rect.width, rect.y + rect.height / 2],
      bottom: [rect.x + rect.width / 2, rect.y + rect.height],
      left: [rect.x, rect.y + rect.height / 2],
    };
    return { binding: sideCenterBinding(block, dotSide), previewPt: mid[dotSide] };
  }

  return {
    binding: classifyBindingAt(point, block),
    previewPt: nearestPointOnOutline(kind, rect, point, cornerRadius),
  };
}

/** Topmost bindable block whose bind zone (inside or ≤ threshold from outline) contains the point. */
export function findBindableBlockAt(point: [number, number], blocks: EditorBlock[]): EditorBlock | null {
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    if (!isBindable(b)) continue;
    const rect = rectOf(b);
    const kind = blockOutlineKind(b);
    if (isPointInsideShape(kind, rect, point) || distanceToOutline(kind, rect, point) <= EDGE_BIND_THRESHOLD) return b;
  }
  return null;
}
