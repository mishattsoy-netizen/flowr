import { describe, it, expect } from 'vitest';
import { createCanvasEngine } from './store';
import type { CanvasDocument } from './records';
import type { EditorBlock } from '@/data/store.types';

const b = (over: Partial<EditorBlock>): EditorBlock => ({ id: 'x', type: 'shape', shapeKind: 'rect', content: '', x: 0, y: 0, width: 100, height: 50, canvasId: 'c_g', groupId: undefined as unknown as string, zIndex: 1, ...over } as EditorBlock) as EditorBlock;

function makeEngine() {
  const doc: CanvasDocument = {
    id: 'c_g', background: {},
    pages: [{ id: 'p1', name: 'Page 1', shapes: [
      b({ id: 'A', x: 0, y: 0, groupId: 'g1' }),
      b({ id: 'B', type: 'text', x: 10, y: 10, width: 60, height: 25, groupId: 'g1' } as Partial<EditorBlock>),
      b({ id: 'L', type: 'text', content: 'Label', containerId: 'A', x: 20, y: 20, width: 40, height: 20 } as Partial<EditorBlock>),
      b({ id: 'C', x: 400, y: 0 }),
    ] }],
    activePageId: 'p1', camera: { x: 0, y: 0, scale: 1 },
  };
  const e = createCanvasEngine({ id: 'c_g' });
  e.getState().hydrate(doc);
  return e;
}

describe('duplicateBlocks — group members', () => {
  it('Ctrl+D on one member duplicates the WHOLE group; clones share a fresh groupId; labels ride along; others untouched', () => {
    const e = makeEngine();
    const before = e.getState().blocks.length; // 4
    const ids = e.getState().duplicateBlocks(['A']);
    expect(ids).toHaveLength(1); // returns the requested id's clone
    const blocks = e.getState().blocks;
    expect(blocks.length).toBe(before + 3); // A + B + L cloned; C not
    const cloneA = blocks.find((x) => x.id === ids[0])!;
    expect(cloneA.groupId).toBeTruthy();
    expect(cloneA.groupId).not.toBe('g1');
    const groupClones = blocks.filter((x) => x.groupId === cloneA.groupId && x.id !== 'A' && x.id !== 'B');
    expect(groupClones.map((x) => x.type).sort()).toEqual(['shape', 'text']);
    // label clone points at cloned shape, not at the original
    const labelClone = blocks.filter((x) => x.type === 'text' && x.containerId === cloneA.id);
    expect(labelClone).toHaveLength(1);
    // original group intact and C not duplicated
    expect(blocks.filter((x) => x.groupId === 'g1').map((x) => x.id).sort()).toEqual(['A', 'B']);
    expect(blocks.filter((x) => x.id === 'C')).toHaveLength(1);
  });

  it('a non-grouped shape still duplicates alone', () => {
    const e = makeEngine();
    const ids = e.getState().duplicateBlocks(['C']);
    expect(ids).toHaveLength(1);
    expect(e.getState().blocks.length).toBe(5);
    expect(e.getState().blocks.find((x) => x.id === ids[0])!.groupId).toBeFalsy();
  });
});
