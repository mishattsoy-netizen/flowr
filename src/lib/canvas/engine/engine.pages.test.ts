import { describe, it, expect } from 'vitest';
import { createCanvasEngine, type CanvasEngineStore } from './store';
import type { CanvasDocument } from './records';
import type { EditorBlock } from '@/data/store.types';

const shapeA: EditorBlock = { id: 'S1', type: 'shape', shapeKind: 'rect', content: '', x: 0, y: 0, width: 100, height: 50, canvasId: 'c1', zIndex: 1 } as EditorBlock;
const shapeB: EditorBlock = { id: 'S2', type: 'shape', shapeKind: 'ellipse', content: '', x: 200, y: 0, width: 100, height: 50, canvasId: 'c1', zIndex: 2 } as EditorBlock;

function engineWith(shapes: EditorBlock[]): CanvasEngineStore {
  const engine = createCanvasEngine({ id: 'c1' });
  const doc: CanvasDocument = {
    id: 'c1', background: {},
    pages: [{ id: 'p1', name: 'Page 1', shapes }],
    activePageId: 'p1',
    camera: { x: 0, y: 0, scale: 1 },
  };
  engine.getState().hydrate(doc);
  engine.getState().clearHistory();
  return engine;
}

describe('engine pages (S7): add/rename/remove/duplicate + history', () => {
  it('addPage appends a new active page and undo/redo restores around it', () => {
    const e = engineWith([shapeA]);
    const id = e.getState().addPage();
    expect(e.getState().pages).toHaveLength(2);
    expect(e.getState().activePageId).toBe(id);
    expect(e.getState().blocks).toEqual([]);
    expect(e.getState().canUndo).toBe(true);

    e.getState().undo();
    expect(e.getState().pages.map((p) => p.id)).toEqual(['p1']);
    expect(e.getState().activePageId).toBe('p1');
    expect(e.getState().blocks.map((b) => b.id)).toEqual(['S1']);

    e.getState().redo();
    expect(e.getState().pages).toHaveLength(2);
    expect(e.getState().activePageId).toBe(id);
  });

  it('renamePage is undoable and keeps the active page', () => {
    const e = engineWith([shapeA]);
    e.getState().renamePage('p1', 'Ideas');
    expect(e.getState().pages[0].name).toBe('Ideas');
    expect(e.getState().activePageId).toBe('p1');
    e.getState().undo();
    expect(e.getState().pages[0].name).toBe('Page 1');
    e.getState().redo();
    expect(e.getState().pages[0].name).toBe('Ideas');
  });

  it('removePage refuses the last page; undoing a delete brings the page + shapes back', () => {
    const e = engineWith([shapeA]);
    expect(e.getState().removePage('p1')).toBe(false); // last page stays
    const p2 = e.getState().addPage('Second');
    e.getState().setActivePage(p2);
    expect(e.getState().removePage(p2)).toBe(true);
    expect(e.getState().pages.map((p) => p.id)).toEqual(['p1']);
    expect(e.getState().activePageId).toBe('p1');

    e.getState().undo(); // undo delete → page back, active again
    expect(e.getState().pages.map((p) => p.id)).toEqual(['p1', p2]);
    expect(e.getState().activePageId).toBe(p2);
    e.getState().undo(); // undo add → only p1
    expect(e.getState().pages.map((p) => p.id)).toEqual(['p1']);
    expect(e.getState().activePageId).toBe('p1');
    expect(e.getState().blocks.map((b) => b.id)).toEqual(['S1']);
  });

  it('duplicatePage clones shapes with fresh ids and is undoable', () => {
    const e = engineWith([shapeA, shapeB]);
    const dupId = e.getState().duplicatePage('p1');
    expect(dupId).toBeTruthy();
    expect(e.getState().activePageId).toBe(dupId);
    const dup = e.getState().pages.find((p) => p.id === dupId)!;
    expect(dup.name).toBe('Page 1 copy');
    expect(dup.shapes).toHaveLength(2);
    expect(new Set(dup.shapes.map((s) => s.id)).size).toBe(2);
    expect(dup.shapes.some((s) => s.id === 'S1')).toBe(false);

    e.getState().undo();
    expect(e.getState().pages).toHaveLength(1);
    expect(e.getState().activePageId).toBe('p1');
  });

  it('a shape edit after addPage is undone on its own (baseline refreshed by page ops)', () => {
    const e = engineWith([]);
    e.getState().addPage();
    e.getState().addCanvasBlock({ id: 'T1', type: 'text', content: 'hi', x: 0, y: 0, width: 10, height: 10, canvasId: 'c1' } as EditorBlock);
    e.getState().mark({ label: 'add text' });
    expect(e.getState().blocks.map((b) => b.id)).toEqual(['T1']);
    e.getState().undo(); // only the text block goes; both pages remain
    expect(e.getState().blocks).toEqual([]);
    expect(e.getState().pages).toHaveLength(2);
    e.getState().redo();
    expect(e.getState().blocks.map((b) => b.id)).toEqual(['T1']);
  });

  it('setActivePage does not create a history entry', () => {
    const e = engineWith([shapeA]);
    const p2 = e.getState().addPage();
    const sizeAfterAdd = e.getState().canRedo; // noop read
    void sizeAfterAdd;
    e.getState().clearHistory();
    e.getState().setActivePage('p1');
    e.getState().setActivePage(p2);
    expect(e.getState().canUndo).toBe(false);
  });
});
