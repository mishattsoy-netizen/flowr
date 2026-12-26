import { describe, it, expect } from 'vitest';
import { createCanvasEngine, type CanvasEngineStore } from './store';
import type { CanvasDocument } from './records';
import type { EditorBlock } from '@/data/store.types';

const shapeA: EditorBlock = { id: 'S1', type: 'shape', shapeKind: 'rect', content: '', x: 0, y: 0, width: 100, height: 50, canvasId: 'c1', groupId: 'g1' } as EditorBlock;
const shapeB: EditorBlock = { id: 'S2', type: 'shape', shapeKind: 'rect', content: '', x: 200, y: 0, width: 100, height: 50, canvasId: 'c1', groupId: 'g1' } as EditorBlock;
const boundArrow: EditorBlock = {
  id: 'A1', type: 'shape', shapeKind: 'arrow', content: '', canvasId: 'c1',
  x: 0, y: 0, width: 0, height: 0, points: [[100, 25], [200, 25]],
  startBinding: { blockId: 'S1', focus: 0.5, gap: 4 },
  endBinding: { blockId: 'S2', focus: 0.5, gap: 4 },
} as EditorBlock;
const label: EditorBlock = { id: 'L1', type: 'text', content: 'hi', canvasId: 'c1', containerId: 'S1' } as EditorBlock;
const outsideShape: EditorBlock = { id: 'S3', type: 'shape', shapeKind: 'rect', content: '', x: 400, y: 0, width: 100, height: 50, canvasId: 'c1' } as EditorBlock;
const frame: EditorBlock = { id: 'F1', type: 'frame', content: '', canvasId: 'c1', x: -10, y: -10, width: 400, height: 200 } as EditorBlock;
const arrowToOutside: EditorBlock = {
  id: 'A2', type: 'shape', shapeKind: 'arrow', content: '', canvasId: 'c1',
  x: 0, y: 0, width: 0, height: 0, points: [[100, 25], [400, 25]],
  startBinding: { blockId: 'S1', focus: 0.5, gap: 4 },
  endBinding: { blockId: 'S3', focus: 0.5, gap: 4 },
} as EditorBlock;

function engineWith(shapes: EditorBlock[], id = 'c1'): CanvasEngineStore {
  const engine = createCanvasEngine({ id });
  const doc: CanvasDocument = {
    id, background: {}, pages: [{ id: 'p1', name: 'Page 1', shapes }], activePageId: 'p1', camera: { x: 0, y: 0, scale: 1 },
  };
  engine.getState().hydrate(doc);
  engine.getState().clearHistory();
  return engine;
}

const blocksOf = (e: CanvasEngineStore) => e.getState().blocks;

describe('engine duplicateBlocks', () => {
  it('remaps bindings between two copied bound shapes + arrow to point at the NEW ids', () => {
    const engine = engineWith([shapeA, shapeB, boundArrow, label, outsideShape, frame, arrowToOutside]);
    const newIds = engine.getState().duplicateBlocks(['S1', 'S2', 'A1']);
    expect(newIds.length).toBe(3);

    const all = blocksOf(engine);
    const cloneArrow = all.find((b) => newIds.includes(b.id) && b.shapeKind === 'arrow')!;
    const cloneS1 = newIds.find((id) => id !== cloneArrow.id && all.find((b) => b.id === id)!.x === 0)!;
    const cloneS2 = newIds.find((id) => id !== cloneArrow.id && id !== cloneS1)!;

    expect(cloneArrow.startBinding?.blockId).toBe(cloneS1);
    expect(cloneArrow.endBinding?.blockId).toBe(cloneS2);
    expect(cloneArrow.startBinding?.blockId).not.toBe('S1');
    expect(cloneArrow.endBinding?.blockId).not.toBe('S2');

    const origArrow = all.find((b) => b.id === 'A1')!;
    expect(origArrow.startBinding?.blockId).toBe('S1');
    expect(origArrow.endBinding?.blockId).toBe('S2');
  });

  it('clones the bound label and remaps its containerId to the new shape id', () => {
    const engine = engineWith([shapeA, shapeB, boundArrow, label, outsideShape, frame, arrowToOutside]);
    const newIds = engine.getState().duplicateBlocks(['S1']);
    const cloneId = newIds[0];
    const cloneLabel = blocksOf(engine).find((b) => b.type === 'text' && b.containerId === cloneId);
    expect(cloneLabel).toBeDefined();
    expect(cloneLabel!.id).not.toBe('L1');
  });

  it('drops bindings whose target is outside the copied set', () => {
    const engine = engineWith([shapeA, shapeB, boundArrow, label, outsideShape, frame, arrowToOutside]);
    const newIds = engine.getState().duplicateBlocks(['S1', 'A2']);
    const all = blocksOf(engine);
    const cloneArrow = all.find((b) => newIds.includes(b.id) && b.shapeKind === 'arrow')!;
    const cloneS1 = newIds.find((id) => id !== cloneArrow.id)!;
    expect(cloneArrow.startBinding?.blockId).toBe(cloneS1);
    expect(cloneArrow.endBinding).toBeUndefined();
  });

  it('assigns copied group members a shared NEW groupId, distinct from the original', () => {
    const engine = engineWith([shapeA, shapeB, boundArrow, label, outsideShape, frame, arrowToOutside]);
    const newIds = engine.getState().duplicateBlocks(['S1', 'S2']);
    const clones = blocksOf(engine).filter((b) => newIds.includes(b.id));
    expect(clones[0].groupId).toBeDefined();
    expect(clones[0].groupId).not.toBe('g1');
    expect(clones[0].groupId).toBe(clones[1].groupId);
  });

  it('remaps parentId (frame membership) only when the parent frame is also copied', () => {
    const engine = engineWith([frame, { ...shapeA, parentId: 'F1' }]);
    const newIds = engine.getState().duplicateBlocks(['F1', 'S1']);
    const all = blocksOf(engine);
    const cloneFrameId = newIds.find((id) => all.find((b) => b.id === id)!.type === 'frame')!;
    const cloneShapeId = newIds.find((id) => id !== cloneFrameId)!;
    expect(all.find((b) => b.id === cloneShapeId)!.parentId).toBe(cloneFrameId);
  });

  it('applies the given offset to x/y and points', () => {
    const engine = engineWith([shapeA, boundArrow]);
    const newIds = engine.getState().duplicateBlocks(['S1', 'A1'], { dx: 20, dy: 30 });
    const cloneS1 = blocksOf(engine).find((b) => b.id === newIds[0])!;
    expect(cloneS1.x).toBe(20);
    expect(cloneS1.y).toBe(30);
    const cloneArrow = blocksOf(engine).find((b) => b.id === newIds[1])!;
    expect(cloneArrow.points?.[0]).toEqual([120, 55]);
  });

  it('defaults to zero offset (used by Alt+drag duplicate-in-place)', () => {
    const engine = engineWith([shapeA]);
    const newIds = engine.getState().duplicateBlocks(['S1']);
    const clone = blocksOf(engine).find((b) => b.id === newIds[0])!;
    expect(clone.x).toBe(0);
    expect(clone.y).toBe(0);
  });

  describe('zIndex', () => {
    const withZ = () => [
      { ...shapeA, groupId: undefined, zIndex: 3 },
      { ...shapeB, groupId: undefined, zIndex: 7 },
      { ...outsideShape, zIndex: 5 },
    ];

    it('gives a single clone a zIndex strictly above the original (lands on top)', () => {
      const engine = engineWith(withZ());
      const [cloneId] = engine.getState().duplicateBlocks(['S1']);
      const clone = blocksOf(engine).find((b) => b.id === cloneId)!;
      expect(clone.zIndex).toBeGreaterThan(3);
      expect(clone.zIndex).toBeGreaterThan(7);
    });

    it('gives clones distinct zIndexes ordered by the SOURCES z-order, not input order', () => {
      const engine = engineWith(withZ());
      const [cloneOfS1, cloneOfS2, cloneOfS3] = engine.getState().duplicateBlocks(['S1', 'S2', 'S3']);
      const all = blocksOf(engine);
      const z = (id: string) => all.find((b) => b.id === id)!.zIndex!;
      expect(new Set([z(cloneOfS1), z(cloneOfS2), z(cloneOfS3)]).size).toBe(3);
      expect(z(cloneOfS1)).toBeLessThan(z(cloneOfS3));
      expect(z(cloneOfS3)).toBeLessThan(z(cloneOfS2));
      for (const id of [cloneOfS1, cloneOfS2, cloneOfS3]) expect(z(id)).toBeGreaterThan(7);
    });
  });

  it('returns [] for unknown ids and does not mutate the page', () => {
    const engine = engineWith([shapeA]);
    const before = blocksOf(engine);
    expect(engine.getState().duplicateBlocks(['nope'])).toEqual([]);
    expect(blocksOf(engine)).toBe(before);
  });

  it('keeps the duplicated shapes on the active page record (pages stay in sync with blocks)', () => {
    const engine = engineWith([shapeA]);
    engine.getState().duplicateBlocks(['S1']);
    const s = engine.getState();
    expect(s.pages.find((p) => p.id === s.activePageId)!.shapes).toBe(s.blocks);
    expect(s.blocks).toHaveLength(2);
  });
});
