import { describe, it, expect } from 'vitest';
import { createCanvasEngine } from './store';
import { getCanvasEngine, remapCanvasEngine } from './registry';
import type { CanvasDocument } from './records';
import type { EditorBlock } from '@/data/store.types';

const doc: CanvasDocument = {
  id: 'e_temp', background: {},
  pages: [{ id: 'p1', name: 'Page 1', shapes: [{ id: 'S1', type: 'shape', shapeKind: 'rect', content: '', x: 0, y: 0, width: 100, height: 50, canvasId: 'e_temp', zIndex: 1 } as EditorBlock] }],
  activePageId: 'p1',
  camera: { x: 0, y: 0, scale: 1 },
};

describe('engine rekey (new canvas → vault c_… id)', () => {
  it('rekey re-stamps existing shapes and stamps later blocks with the NEW id', () => {
    const e = createCanvasEngine({ id: 'e_temp' });
    e.getState().hydrate(doc);
    e.getState().rekey('c_9f9f9f9f');
    expect(e.getState().id).toBe('c_9f9f9f9f');
    expect(e.getState().blocks.every((b) => b.canvasId === 'c_9f9f9f9f')).toBe(true);
    expect(e.getState().pages[0].shapes.every((b) => b.canvasId === 'c_9f9f9f9f')).toBe(true);

    // Block added AFTER the rekey (the regressing bug: was stamped with the dead temp id).
    e.getState().addCanvasBlock({ id: 'T1', type: 'text', content: 'hi', x: 10, y: 10, width: 20, height: 26, canvasId: 'whatever' } as EditorBlock);
    const added = e.getState().blocks.find((b) => b.id === 'T1')!;
    expect(added.canvasId).toBe('c_9f9f9f9f');
    // The filter CanvasPage / Layers use to render blocks.
    expect(e.getState().blocks.filter((b) => b.canvasId === 'c_9f9f9f9f').map((b) => b.id)).toEqual(['S1', 'T1']);
  });

  it('remapCanvasEngine re-keys the registry entry and the engine stamps future blocks with the new id', () => {
    const e = getCanvasEngine('e_tmp_remap');
    e.getState().hydrate(doc);
    remapCanvasEngine('e_tmp_remap', 'c_remapped');
    const same = getCanvasEngine('c_remapped');
    expect(same).toBe(e);
    same.getState().addCanvasBlock({ id: 'T2', type: 'text', content: 'x', x: 0, y: 0, width: 20, height: 26, canvasId: 'c_remapped' } as EditorBlock);
    expect(same.getState().blocks.every((b) => b.canvasId === 'c_remapped')).toBe(true);
    expect(same.getState().blocks.filter((b) => b.canvasId === 'c_remapped' && b.id === 'T2')).toHaveLength(1);
  });

  it('clone paths (duplicateBlocks) stamp the current id after rekey', () => {
    const e = createCanvasEngine({ id: 'e_temp2' });
    e.getState().hydrate({ ...doc, id: 'e_temp2' });
    e.getState().rekey('c_after');
    const ids = e.getState().duplicateBlocks(['S1']);
    const dup = e.getState().blocks.filter((b) => ids.includes(b.id));
    expect(dup.length).toBeGreaterThan(0);
    expect(dup.every((b) => b.canvasId === 'c_after')).toBe(true);
  });
});
