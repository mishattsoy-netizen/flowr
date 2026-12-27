import type { EditorBlock } from '@/data/store.types';

/**
 * Internal canvas clipboard (whiteboard S6). Module-level, so the copied set survives
 * switching between canvases/tabs in the app session (cross-canvas paste).
 */
let internal: EditorBlock[] | null = null;

/** Snapshot blocks into the internal clipboard (deep-cloned, canvasId stripped). */
export function setCanvasClipboard(blocks: EditorBlock[]): void {
  internal = blocks.map((b) => JSON.parse(JSON.stringify({ ...b, canvasId: undefined })) as EditorBlock);
}

export function getCanvasClipboard(): EditorBlock[] | null {
  // Hand out a fresh copy so callers can't mutate the stored snapshot (or the blocks they paste).
  return internal ? (JSON.parse(JSON.stringify(internal)) as EditorBlock[]) : null;
}

export function hasCanvasClipboard(): boolean {
  return !!internal && internal.length > 0;
}

export function clearCanvasClipboard(): void {
  internal = null;
}

/**
 * The blocks a copy/cut should take: the requested ids plus everything that depends on them —
 * bound labels (containerId in the set) and frame children (parentId in the set), transitively.
 */
export function collectBlocksForClipboard(ids: Set<string>, blocks: EditorBlock[]): EditorBlock[] {
  const take = new Set(ids);
  let changed = true;
  while (changed) {
    changed = false;
    for (const b of blocks) {
      if (take.has(b.id)) continue;
      if ((b.containerId && take.has(b.containerId)) || (b.parentId && take.has(b.parentId))) {
        take.add(b.id);
        changed = true;
      }
    }
  }
  return blocks.filter((b) => take.has(b.id));
}

/** Bounding box of a set of blocks (points-aware for linear shapes). */
export function clipboardBounds(blocks: EditorBlock[]): { x: number; y: number; w: number; h: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const b of blocks) {
    const linear = b.shapeKind === 'arrow' || b.shapeKind === 'line' || b.shapeKind === 'freedraw';
    if (linear) {
      for (const [px, py] of b.points ?? []) {
        minX = Math.min(minX, px); maxX = Math.max(maxX, px);
        minY = Math.min(minY, py); maxY = Math.max(maxY, py);
      }
      continue;
    }
    if (b.containerId) continue; // bound labels sit inside their container
    const x = b.x ?? 0, y = b.y ?? 0;
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + (b.width ?? 0)); maxY = Math.max(maxY, y + (b.height ?? 0));
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Offset that lands the clipboard's top-left corner at (targetX, targetY) — paste at cursor. */
export function pasteOffsetFor(clipboard: EditorBlock[], targetX: number, targetY: number): { dx: number; dy: number } {
  const { x, y } = clipboardBounds(clipboard);
  return { dx: targetX - x, dy: targetY - y };
}
