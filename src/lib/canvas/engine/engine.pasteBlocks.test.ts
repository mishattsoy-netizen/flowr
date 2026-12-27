import { describe, it, expect } from 'vitest';
import { createCanvasEngine, type CanvasEngineStore } from './store';
import type { CanvasDocument } from './records';
import type { EditorBlock } from '@/data/store.types';

const shape: EditorBlock = { id: 'S1', type: 'shape', shapeKind: 'rect', content: '', x: 100, y: 100, width: 100, height: 50, canvasId: 'c1' } as EditorBlock;
const label: EditorBlock = { id: 'L1', type: 'text', content: 'hi', canvasId: 'c1', containerId: 'S1' } as EditorBlock;
const arrow: EditorBlock = {
  id: 'A1', type: 'shape', shapeKind: 'arrow', content: '', canvasId: 'c1',
  x: 0, y: 0, width: 0, height: 0, points: [],
  startBinding: { blockId: 'S1', focus: 0.5, gap: 4 },
  endBinding: { blockId: 'S2', focus: 0.5, gap: 4 },
} as EditorBlock;
const shape2: EditorBlock = { id: 'S2', type: 'shape', shapeKind: 'ellipse', content: '', x: 300, y: 100, width: 80, height: 80, canvasId: 'c1' } as EditorBlock;

function engineWith(shapes: EditorBlock[], id = 'c2'): CanvasEngineStore {
  const engine = createCanvasEngine({ id });
  const doc: CanvasDocument = {
    id, background: {}, pages: [{ id: 'p1', name: 'Page 1', shapes }], activePageId: 'p1', camera: { x: 0, y: 0, scale: 1 },
  };
  engine.getState().hydrate(doc);
  engine.getState().clearHistory();
  return engine;
}

/** Snapshots as they would come out of the internal clipboard: canvasId stripped. */
function snapshots(...blocks: EditorBlock[]): EditorBlock[] {
  return blocks.map((b) => JSON.parse(JSON.stringify({ ...b, canvasId: undefined })) as EditorBlock);
}

describe('engine pasteBlocks (S6 cross-canvas paste)', () => {
  it('clones snapshots into the engine with fresh ids, remapped labels and internal bindings', () => {
    const engine = engineWith([]);
    const newIds = engine.getState().pasteBlocks(snapshots(shape, label, shape2, arrow), { dx: 50, dy: -25 });
    expect(newIds).toHaveLength(4);
    const blocks = engine.getState().blocks;

    // all ids are new and all 4 shapes exist
    const pasted = blocks.filter((b) => newIds.includes(b.id));
    expect(pasted).toHaveLength(4);
    expect(newIds).not.toContain('S1');

    const newShape = pasted.find((b) => b.shapeKind === 'rect')!;
    const newShape2 = pasted.find((b) => b.shapeKind === 'ellipse')!;
    const newLabel = pasted.find((b) => b.type === 'text')!;
    const newArrow = pasted.find((b) => b.shapeKind === 'arrow')!;

    // offset applied
    expect(newShape.x).toBe(150);
    expect(newShape.y).toBe(75);
    expect(newShape2.x).toBe(350);

    // label follows the pasted container, not the original
    expect(newLabel.containerId).toBe(newShape.id);

    // internal bindings remapped to the pasted copies
    expect(newArrow.startBinding?.blockId).toBe(newShape.id);
    expect(newArrow.endBinding?.blockId).toBe(newShape2.id);
  });

  it('drops bindings that pointed outside the copied set', () => {
    const engine = engineWith([]);
    const external = { ...arrow, id: 'A9', endBinding: { blockId: 'OUTSIDE', focus: 0.5, gap: 4 } } as EditorBlock;
    const newIds = engine.getState().pasteBlocks(snapshots(shape, external), { dx: 0, dy: 0 });
    const pasted = engine.getState().blocks.filter((b) => newIds.includes(b.id));
    const pa = pasted.find((b) => b.shapeKind === 'arrow')!;
    const ps = pasted.find((b) => b.shapeKind === 'rect')!;
    expect(pa.startBinding?.blockId).toBe(ps.id);
    expect(pa.endBinding).toBeUndefined();
  });

  it('stamps the target canvasId and stacks pasted blocks above existing ones', () => {
    const existing = { ...shape, id: 'EXIST', zIndex: 7 } as EditorBlock;
    const engine = engineWith([existing]);
    const newIds = engine.getState().pasteBlocks(snapshots(shape, shape2), { dx: 0, dy: 0 });
    const pasted = engine.getState().blocks.filter((b) => newIds.includes(b.id));
    for (const p of pasted) {
      expect(p.canvasId).toBe('c2');
      expect(p.zIndex ?? 0).toBeGreaterThan(7);
    }
  });

  it('is a no-op for an empty clipboard and bumps nothing else', () => {
    const engine = engineWith([shape]);
    const before = engine.getState().revision;
    expect(engine.getState().pasteBlocks([], { dx: 0, dy: 0 })).toEqual([]);
    expect(engine.getState().revision).toBe(before);
  });
});
