/**
 * Scale tool maths (S7) — uniform / axis scaling of the selection around an anchor point.
 * Pure so the interaction in CanvasPage is a thin pointer wrapper. Frame descendants and
 * bound labels are handled here (children follow their frame, bound labels are laid out from
 * their container so their geometry is left alone).
 */

export interface ScaleBlock {
  id: string;
  parentId?: string | null;
  containerId?: string | null;
  type?: string;
  shapeKind?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fontSize?: number;
  points?: [number, number][];
  canvasStyleExt?: { strokeWidth?: number } | null;
}

export interface ScaleAnchor {
  x: number;
  y: number;
}

export interface ScalePatch {
  id: string;
  updates: Record<string, unknown>;
}

const round = (v: number, p = 2) => Math.round(v * 100) / 100;

/** Ids to transform: the selection plus every descendant (by parentId chain) of the selection. */
export function scaleTargetIds(blocks: readonly ScaleBlock[], selectedIds: ReadonlySet<string>): Set<string> {
  const targets = new Set(selectedIds);
  let grew = true;
  while (grew) {
    grew = false;
    for (const b of blocks) {
      if (!b.parentId || targets.has(b.id)) continue;
      if (targets.has(b.parentId)) {
        targets.add(b.id);
        grew = true;
      }
    }
  }
  return targets;
}

/**
 * Scale every selected block (and its frame descendants) around `anchor` by fx / fy.
 * `fx === fy` is the uniform corner scale; one of them can be 1 for an edge handle.
 * Font sizes and stroke widths scale with the average factor (clamped so text/strokes stay usable).
 */
export function scaleSelection(
  blocks: readonly ScaleBlock[],
  selectedIds: ReadonlySet<string>,
  anchor: ScaleAnchor,
  fx: number,
  fy: number,
): ScalePatch[] {
  if (!(fx > 0) || !(fy > 0)) return [];
  const targets = scaleTargetIds(blocks, selectedIds);
  const fAvg = (fx + fy) / 2;
  const patches: ScalePatch[] = [];

  for (const b of blocks) {
    if (!targets.has(b.id)) continue;
    // Bound labels are positioned by the text-layout engine from their container — geometry untouched.
    if (b.containerId) continue;

    const x = b.x ?? 0;
    const y = b.y ?? 0;
    const updates: Record<string, unknown> = {
      x: round(anchor.x + (x - anchor.x) * fx),
      y: round(anchor.y + (y - anchor.y) * fy),
    };
    if (typeof b.width === 'number') updates.width = round(Math.max(b.width * fx, 1));
    if (typeof b.height === 'number') updates.height = round(Math.max(b.height * fy, 1));
    if (Array.isArray(b.points)) {
      updates.points = b.points.map(([px, py]) => [
        round(anchor.x + (px - anchor.x) * fx),
        round(anchor.y + (py - anchor.y) * fy),
      ] as [number, number]);
    }
    if (typeof b.fontSize === 'number' && b.fontSize > 0) {
      updates.fontSize = round(Math.max(b.fontSize * fAvg, 4), 1);
    }
    const ext = b.canvasStyleExt;
    if (ext && typeof ext.strokeWidth === 'number' && ext.strokeWidth > 0) {
      const sw = round(Math.max(ext.strokeWidth * fAvg, 0.25));
      if (sw !== ext.strokeWidth) updates.canvasStyleExt = { ...ext, strokeWidth: sw };
    }
    patches.push({ id: b.id, updates });
  }
  return patches;
}