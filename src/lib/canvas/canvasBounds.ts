import { resolvePoints } from '@/lib/geometry/resolvePoints';
import { calculateSplineBounds } from '@/lib/geometry/splines';
import type { EditorBlock } from '@/data/store.types';

export function computeBlocksBoundingBox(blocks: EditorBlock[], allBlocks: EditorBlock[]) {
  if (!blocks || blocks.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  blocks.forEach(b => {
    const isArrow = b.shapeKind === 'arrow' || b.shapeKind === 'line' || b.shapeKind === 'freedraw';
    if (isArrow && b.points?.length) {
      const resolved = resolvePoints(b, allBlocks);
      const { minX: sMinX, minY: sMinY, maxX: sMaxX, maxY: sMaxY } = calculateSplineBounds(resolved, b.editMode, b.pointRadiuses);
      const pad = 6;
      if (sMinX - pad < minX) minX = sMinX - pad;
      if (sMinY - pad < minY) minY = sMinY - pad;
      if (sMaxX + pad > maxX) maxX = sMaxX + pad;
      if (sMaxY + pad > maxY) maxY = sMaxY + pad;
    } else {
      const bx = b.x ?? 0, by = b.y ?? 0, bw = b.width ?? 0, bh = b.height ?? 0;
      const style = b.canvasStyleExt ?? {};
      const rotation = style.rotation ?? 0;

      let left = bx;
      let top = by;
      let right = bx + bw;
      let bottom = by + bh;

      if (rotation !== 0) {
        const cx = (left + right) / 2;
        const cy = (top + bottom) / 2;
        const hw = (right - left) / 2;
        const hh = (bottom - top) / 2;
        const rad = (rotation * Math.PI) / 180;
        const cos = Math.abs(Math.cos(rad));
        const sin = Math.abs(Math.sin(rad));
        const vhw = hw * cos + hh * sin;
        const vhh = hw * sin + hh * cos;
        left = cx - vhw;
        right = cx + vhw;
        top = cy - vhh;
        bottom = cy + vhh;
      }

      if (left < minX) minX = left;
      if (top < minY) minY = top;
      if (right > maxX) maxX = right;
      if (bottom > maxY) maxY = bottom;
    }
  });

  if (minX === Infinity || minY === Infinity) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function computeCenteredViewport(
  blocks: EditorBlock[],
  allBlocks: EditorBlock[],
  containerWidth: number,
  containerHeight: number,
  scale: number = 1.0
): { x: number; y: number; scale: number } | null {
  const box = computeBlocksBoundingBox(blocks, allBlocks);
  if (!box) return null;
  const centerX = box.x + box.w / 2;
  const centerY = box.y + box.h / 2;
  const x = containerWidth / 2 - centerX * scale;
  const y = containerHeight / 2 - centerY * scale;
  return { x, y, scale };
}
