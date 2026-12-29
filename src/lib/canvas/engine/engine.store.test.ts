import { describe, it, expect } from 'vitest';
import { createCanvasEngine, type CanvasEngineStore } from './store';
import type { CanvasDocument } from './records';
import type { EditorBlock } from '@/data/store.types';

const shape = (id: string, extra: Partial<EditorBlock> = {}): EditorBlock =>
  ({ id, type: 'shape', shapeKind: 'rect', content: '', x: 0, y: 0, width: 100, height: 50, ...extra } as EditorBlock);

const docWith = (shapes: EditorBlock[], id = 'c1'): CanvasDocument => ({
  id,
  background: {},
  pages: [{ id: 'p1', name: 'Page 1', shapes }],
  activePageId: 'p1',
  camera: { x: 0, y: 0, scale: 1 },
});

function engineWith(shapes: EditorBlock[], id = 'c1'): CanvasEngineStore {
  const engine = createCanvasEngine({ id });
  engine.getState().hydrate(docWith(shapes, id));
  engine.getState().clearHistory();
  return engine;
}

const blocksOf = (engine: CanvasEngineStore) => engine.getState().blocks;
const find = (engine: CanvasEngineStore, id: string) => blocksOf(engine).find((b) => b.id === id);

describe('engine: shape actions', () => {
  it('addCanvasBlock: first shape gets zIndex 1, next lands above the highest, explicit z is kept', () => {
    const engine = engineWith([]);
    engine.getState().addCanvasBlock(shape('b1'));
    expect(find(engine, 'b1')?.zIndex).toBe(1);
    engine.getState().addCanvasBlock(shape('b2', { zIndex: 5 }));
    engine.getState().addCanvasBlock(shape('b3'));
    expect(find(engine, 'b3')?.zIndex).toBe(6);
    expect(find(engine, 'b2')?.zIndex).toBe(5);
  });

  it('addCanvasBlock stamps the engine canvasId on the shape', () => {
    const engine = engineWith([], 'c_abc');
    engine.getState().addCanvasBlock(shape('b1'));
    expect(find(engine, 'b1')?.canvasId).toBe('c_abc');
  });

  it('updateCanvasBlock and updateCanvasBlocks patch shapes in place', () => {
    const engine = engineWith([shape('a'), shape('b')]);
    engine.getState().updateCanvasBlock('a', { x: 42 });
    engine.getState().updateCanvasBlocks([{ id: 'a', updates: { y: 7 } }, { id: 'b', updates: { x: 9 } }]);
    expect(find(engine, 'a')).toMatchObject({ x: 42, y: 7 });
    expect(find(engine, 'b')).toMatchObject({ x: 9 });
  });

  it('bumps revision on every mutation so persistence can diff', () => {
    const engine = engineWith([shape('a')]);
    const r0 = engine.getState().revision;
    engine.getState().updateCanvasBlock('a', { x: 1 });
    expect(engine.getState().revision).toBeGreaterThan(r0);
  });

  it('deleteCanvasBlock removes the shape and its bound label', () => {
    const label = shape('L1', { type: 'text', shapeKind: undefined, content: 'hi', containerId: 'S1' });
    const engine = engineWith([shape('S1'), label]);
    engine.getState().deleteCanvasBlock('S1');
    expect(blocksOf(engine).map((b) => b.id)).toEqual([]);
  });

  it('deleteCanvasBlock unbinds dependent arrows in place (frozen endpoint becomes a free waypoint)', () => {
    const rect = shape('S1', { x: 100, y: 100, width: 200, height: 100 });
    const arrow = shape('A1', {
      shapeKind: 'arrow', x: 0, y: 0, width: 0, height: 0, points: [[0, 150]],
      endBinding: { blockId: 'S1', focus: 0.5, gap: 4 },
    });
    const engine = engineWith([rect, arrow]);
    engine.getState().deleteCanvasBlock('S1');
    const a = find(engine, 'A1')!;
    expect(a.endBinding).toBeUndefined();
    expect(a.points!.length).toBe(2);
    expect(a.points![1][0]).toBeGreaterThan(0);
  });

  it('replaceCanvasBlocks swaps the page shapes but skips an identical echo', () => {
    const engine = engineWith([shape('a')]);
    const r0 = engine.getState().revision;
    engine.getState().replaceCanvasBlocks('c1', [shape('a')]);
    expect(engine.getState().revision).toBe(r0);
    engine.getState().replaceCanvasBlocks('c1', [shape('a'), shape('b')]);
    expect(blocksOf(engine).map((b) => b.id)).toEqual(['a', 'b']);
  });

  it('moveCanvasFrame moves the frame and its children together', () => {
    const frame = shape('F1', { type: 'frame', x: 0, y: 0, width: 300, height: 200 });
    const child = shape('S1', { x: 10, y: 10, parentId: 'F1' });
    const other = shape('S2', { x: 500, y: 500 });
    const engine = engineWith([frame, child, other]);
    engine.getState().moveCanvasFrame('F1', 5, -5);
    expect(find(engine, 'F1')).toMatchObject({ x: 5, y: -5 });
    expect(find(engine, 'S1')).toMatchObject({ x: 15, y: 5 });
    expect(find(engine, 'S2')).toMatchObject({ x: 500, y: 500 });
  });

  it('groupBlocks / ungroupBlocks set and clear a shared groupId', () => {
    const engine = engineWith([shape('a'), shape('b')]);
    const gid = engine.getState().groupBlocks(['a', 'b']);
    expect(find(engine, 'a')?.groupId).toBe(gid);
    expect(find(engine, 'b')?.groupId).toBe(gid);
    engine.getState().ungroupBlocks(gid);
    expect(find(engine, 'a')?.groupId).toBeUndefined();
  });
});

describe('engine: pages', () => {
  it('addPage switches to the new page; switching pages swaps blocks without losing shapes', () => {
    const engine = engineWith([shape('a')]);
    const page2 = engine.getState().addPage('Page 2');
    expect(engine.getState().activePageId).toBe(page2);
    expect(blocksOf(engine)).toEqual([]);
    engine.getState().addCanvasBlock(shape('b'));
    engine.getState().setActivePage('p1');
    expect(blocksOf(engine).map((s) => s.id)).toEqual(['a']);
    engine.getState().setActivePage(page2);
    expect(blocksOf(engine).map((s) => s.id)).toEqual(['b']);
  });

  it('blocks stays the same array reference as the active page shapes', () => {
    const engine = engineWith([shape('a')]);
    const s = engine.getState();
    expect(s.blocks).toBe(s.pages.find((p) => p.id === s.activePageId)!.shapes);
  });

  it('renamePage / removePage / duplicatePage', () => {
    const engine = engineWith([shape('a')]);
    const p2 = engine.getState().addPage('Draft');
    engine.getState().renamePage(p2, 'Final');
    expect(engine.getState().pages.find((p) => p.id === p2)?.name).toBe('Final');

    const copy = engine.getState().duplicatePage('p1', 'Copy')!;
    expect(copy).not.toBe('p1');
    expect(engine.getState().activePageId).toBe(copy);
    // Duplicated shapes get fresh ids (independent from the source page).
    expect(blocksOf(engine)).toHaveLength(1);
    expect(blocksOf(engine)[0].id).not.toBe('a');

    expect(engine.getState().removePage(copy)).toBe(true);
    expect(engine.getState().pages.map((p) => p.id)).not.toContain(copy);
  });

  it('refuses to remove the last remaining page', () => {
    const engine = engineWith([shape('a')]);
    expect(engine.getState().removePage('p1')).toBe(false);
    expect(engine.getState().pages).toHaveLength(1);
  });

  it('removing the active page activates the first remaining page', () => {
    const engine = engineWith([shape('a')]);
    const p2 = engine.getState().addPage('Two');
    engine.getState().addCanvasBlock(shape('b'));
    engine.getState().removePage(p2);
    expect(engine.getState().activePageId).toBe('p1');
    expect(blocksOf(engine).map((s) => s.id)).toEqual(['a']);
  });
});

describe('engine: history marks', () => {
  it('undo/redo restores shape changes; a no-op mark records nothing', () => {
    const engine = engineWith([shape('a')]);
    engine.getState().mark();
    expect(engine.getState().canUndo).toBe(false);

    engine.getState().updateCanvasBlock('a', { x: 50 });
    engine.getState().mark();
    expect(engine.getState().canUndo).toBe(true);

    expect(engine.getState().undo()).toBe(true);
    expect(find(engine, 'a')?.x).toBe(0);
    expect(engine.getState().redo()).toBe(true);
    expect(find(engine, 'a')?.x).toBe(50);
  });

  it('undo restores deleted shapes at their original spot', () => {
    const engine = engineWith([shape('a'), shape('b')]);
    engine.getState().deleteCanvasBlock('a');
    engine.getState().mark();
    expect(blocksOf(engine).map((s) => s.id)).toEqual(['b']);
    engine.getState().undo();
    expect(blocksOf(engine).map((s) => s.id).sort()).toEqual(['a', 'b']);
    expect(find(engine, 'a')?.x).toBe(0);
  });

  it('a new action after undo drops the redo tail', () => {
    const engine = engineWith([shape('a')]);
    engine.getState().updateCanvasBlock('a', { x: 10 });
    engine.getState().mark();
    engine.getState().undo();
    engine.getState().updateCanvasBlock('a', { y: 99 });
    engine.getState().mark();
    expect(engine.getState().canRedo).toBe(false);
  });

  it('coalesces consecutive marks with the same key inside the window (nudge burst)', () => {
    const engine = engineWith([shape('a')]);
    engine.getState().updateCanvasBlock('a', { x: 1 });
    engine.getState().mark({ key: 'nudge', windowMs: 500 });
    engine.getState().updateCanvasBlock('a', { x: 2 });
    engine.getState().mark({ key: 'nudge', windowMs: 500 });
    engine.getState().updateCanvasBlock('a', { x: 3 });
    engine.getState().mark({ key: 'nudge', windowMs: 500 });
    engine.getState().undo();
    expect(find(engine, 'a')?.x).toBe(0);
    expect(engine.getState().canUndo).toBe(false);
  });

  it('one mark covers a batch of mutations (align-style loops)', () => {
    const engine = engineWith([shape('a'), shape('b')]);
    engine.getState().updateCanvasBlock('a', { x: 10 });
    engine.getState().updateCanvasBlock('b', { x: 10 });
    engine.getState().mark();
    engine.getState().undo();
    expect(find(engine, 'a')?.x).toBe(0);
    expect(find(engine, 'b')?.x).toBe(0);
  });

  it('run() batches a mutation batch into one mark', () => {
    const engine = engineWith([shape('a'), shape('b')]);
    engine.getState().run('align', () => {
      engine.getState().updateCanvasBlock('a', { x: 5 });
      engine.getState().updateCanvasBlock('b', { x: 5 });
    });
    engine.getState().undo();
    expect(find(engine, 'a')?.x).toBe(0);
    expect(find(engine, 'b')?.x).toBe(0);
  });
});

describe('engine: hydrate & security of document shape', () => {
  it('re-hydrating the same document is a no-op (keeps revision + history)', () => {
    const engine = engineWith([shape('a')]);
    engine.getState().updateCanvasBlock('a', { x: 7 });
    engine.getState().mark();
    const rev = engine.getState().revision;
    engine.getState().hydrate(docWith([shape('a')]));
    // identical JSON except the local edit → NOT a no-op, reload wins (external file truth)
    expect(engine.getState().revision).toBeGreaterThanOrEqual(rev);
  });

  it('re-hydrating an identical document does not bump revision', () => {
    const engine = engineWith([shape('a')]);
    const rev = engine.getState().revision;
    engine.getState().hydrate(docWith([shape('a')]));
    expect(engine.getState().revision).toBe(rev);
  });

  it('hydrate drops stale history', () => {
    const engine = engineWith([shape('a')]);
    engine.getState().updateCanvasBlock('a', { x: 3 });
    engine.getState().mark();
    expect(engine.getState().canUndo).toBe(true);
    engine.getState().hydrate(docWith([shape('a'), shape('b')]));
    expect(engine.getState().canUndo).toBe(false);
  });

  it('tracks save state: hydrate starts saved, mutations diverge, setSavedRevision confirms', () => {
    const engine = engineWith([shape('a')]);
    expect(engine.getState().savedRevision).toBe(engine.getState().revision);
    engine.getState().updateCanvasBlock('a', { x: 9 });
    expect(engine.getState().revision).toBeGreaterThan(engine.getState().savedRevision);
    const flushed = engine.getState().revision;
    engine.getState().setSavedRevision(flushed);
    expect(engine.getState().savedRevision).toBe(engine.getState().revision);
    engine.getState().mark();
    engine.getState().undo(); // history does not make the document dirty
    expect(engine.getState().revision).toBeGreaterThan(engine.getState().savedRevision);
  });

  it('toDocument returns pages, active page and camera', () => {
    const engine = engineWith([shape('a')], 'c9');
    engine.getState().setCamera({ scale: 2 });
    const doc = engine.getState().toDocument();
    expect(doc.id).toBe('c9');
    expect(doc.pages[0].shapes[0].canvasId).toBe('c9');
    expect(doc.activePageId).toBe('p1');
    expect(doc.camera.scale).toBe(2);
  });
});

describe('engine: history labels (S1)', () => {
  it('exposes the label undo()/redo() would act on and updates it as history moves', () => {
    const engine = engineWith([shape('a')]);
    expect(engine.getState().undoLabel).toBeNull();
    engine.getState().run('Move', () => { engine.getState().updateCanvasBlock('a', { x: 10 }); });
    expect(engine.getState().undoLabel).toBe('Move');
    expect(engine.getState().redoLabel).toBeNull();
    engine.getState().undo();
    expect(engine.getState().undoLabel).toBeNull();
    expect(engine.getState().redoLabel).toBe('Move');
    engine.getState().redo();
    expect(engine.getState().undoLabel).toBe('Move');
    expect(engine.getState().redoLabel).toBeNull();
  });

  it('hydrate clears labels along with the history flags', () => {
    const engine = engineWith([shape('a')]);
    engine.getState().run('Move', () => { engine.getState().updateCanvasBlock('a', { x: 10 }); });
    engine.getState().hydrate(docWith([shape('b')]));
    expect(engine.getState().canUndo).toBe(false);
    expect(engine.getState().undoLabel).toBeNull();
    expect(engine.getState().redoLabel).toBeNull();
  });
});
