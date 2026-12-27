import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearCanvasClipboard, clipboardBounds, collectBlocksForClipboard, getCanvasClipboard,
  hasCanvasClipboard, pasteOffsetFor, setCanvasClipboard,
} from './clipboard';
import type { EditorBlock } from '@/data/store.types';

const shape: EditorBlock = { id: 'S1', type: 'shape', shapeKind: 'rect', content: '', x: 100, y: 200, width: 100, height: 50, canvasId: 'c1' } as EditorBlock;
const label: EditorBlock = { id: 'L1', type: 'text', content: 'hi', canvasId: 'c1', containerId: 'S1' } as EditorBlock;
const frame: EditorBlock = { id: 'F1', type: 'frame', content: '', canvasId: 'c1', x: 0, y: 0, width: 400, height: 300 } as EditorBlock;
const child: EditorBlock = { id: 'C1', type: 'shape', shapeKind: 'rect', content: '', x: 10, y: 10, width: 40, height: 40, canvasId: 'c1', parentId: 'F1' } as EditorBlock;
const arrow: EditorBlock = { id: 'A1', type: 'shape', shapeKind: 'arrow', content: '', canvasId: 'c1', x: 0, y: 0, width: 0, height: 0, points: [[50, 60], [250, 300]] } as EditorBlock;
const other: EditorBlock = { id: 'O1', type: 'shape', shapeKind: 'rect', content: '', x: 900, y: 900, width: 10, height: 10, canvasId: 'c1' } as EditorBlock;

describe('internal canvas clipboard (S6)', () => {
  beforeEach(() => clearCanvasClipboard());

  it('stores a deep copy and strips canvasId; survives reads', () => {
    expect(hasCanvasClipboard()).toBe(false);
    setCanvasClipboard([shape]);
    expect(hasCanvasClipboard()).toBe(true);
    const got = getCanvasClipboard()!;
    expect(got[0].canvasId).toBeUndefined();
    expect(got[0].id).toBe('S1');
    // mutating the snapshot must not touch the caller's block
    (got[0] as { x: number }).x = 999;
    expect(shape.x).toBe(100);
    expect(getCanvasClipboard()![0].x).toBe(100);
  });

  it('collects bound labels and frame children transitively, nothing else', () => {
    const blocks = [shape, label, frame, child, other];
    const fromShape = collectBlocksForClipboard(new Set(['S1']), blocks).map((b) => b.id);
    expect(fromShape.sort()).toEqual(['L1', 'S1']);
    const fromFrame = collectBlocksForClipboard(new Set(['F1']), blocks).map((b) => b.id);
    expect(fromFrame.sort()).toEqual(['C1', 'F1']);
    const fromOther = collectBlocksForClipboard(new Set(['O1']), blocks).map((b) => b.id);
    expect(fromOther).toEqual(['O1']);
  });

  it('computes bounds for rect blocks, points of linear shapes, and skips labels', () => {
    expect(clipboardBounds([shape, label])).toEqual({ x: 100, y: 200, w: 100, h: 50 });
    expect(clipboardBounds([arrow])).toEqual({ x: 50, y: 60, w: 200, h: 240 });
    expect(clipboardBounds([shape, arrow])).toEqual({ x: 50, y: 60, w: 200, h: 240 });
    expect(clipboardBounds([label])).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it('pasteOffsetFor lands the clipboard top-left on the target point', () => {
    expect(pasteOffsetFor([shape, label], 500, 400)).toEqual({ dx: 400, dy: 200 });
    expect(pasteOffsetFor([arrow], 0, 0)).toEqual({ dx: -50, dy: -60 });
  });
});
