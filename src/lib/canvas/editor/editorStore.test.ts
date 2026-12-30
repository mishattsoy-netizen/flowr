import { describe, it, expect } from 'vitest';
import { createCanvasEngine, type CanvasEngineStore } from '../engine/store';
import type { CanvasDocument } from '../engine/records';
import type { EditorBlock } from '@/data/store.types';
import { createCanvasEditorStore, RAILS, type CanvasEditorStore } from './editorStore';

const shape = (id: string, extra: Partial<EditorBlock> = {}): EditorBlock =>
  ({ id, type: 'shape', shapeKind: 'rect', content: '', x: 0, y: 0, width: 100, height: 50, ...extra } as EditorBlock);

const docWith = (shapes: EditorBlock[], id = 'c1'): CanvasDocument => ({
  id,
  background: {},
  pages: [{ id: 'p1', name: 'Page 1', shapes }],
  activePageId: 'p1',
  camera: { x: 0, y: 0, scale: 1 },
});

function setup(shapes: EditorBlock[]): { engine: CanvasEngineStore; editor: CanvasEditorStore } {
  const engine = createCanvasEngine({ id: 'c1' });
  engine.getState().hydrate(docWith(shapes));
  engine.getState().clearHistory();
  return { engine, editor: createCanvasEditorStore(engine) };
}

describe('canvas editor store (S1b)', () => {
  it('select / additive toggle / clear keep a deduped, order-preserving id list', () => {
    const { editor } = setup([shape('a'), shape('b'), shape('c')]);
    editor.getState().select('a');
    expect(editor.getState().selection).toEqual(['a']);
    editor.getState().select('b', true);
    expect(editor.getState().selection).toEqual(['a', 'b']);
    editor.getState().select('b', true);
    expect(editor.getState().selection).toEqual(['a']);
    editor.getState().setSelection(['c', 'a', 'c', 'ghost']);
    expect(editor.getState().selection).toEqual(['c', 'a']);
    editor.getState().clearSelection();
    expect(editor.getState().selection).toEqual([]);
  });

  it('beginEditing selects the block, refuses unknown ids, and setSelection keeps it only while selected', () => {
    const { editor } = setup([shape('a'), shape('b')]);
    expect(editor.getState().beginEditing('ghost')).toBe(false);
    expect(editor.getState().editingId).toBeNull();
    expect(editor.getState().beginEditing('a')).toBe(true);
    expect(editor.getState().selection).toEqual(['a']);
    expect(editor.getState().editingId).toBe('a');
    editor.getState().select('b');
    expect(editor.getState().editingId).toBeNull();
    editor.getState().beginEditing('b');
    editor.getState().endEditing();
    expect(editor.getState().editingId).toBeNull();
  });

  it('reconciles the selection when undo removes the block, and drops hover/editing with it', () => {
    const { engine, editor } = setup([shape('a')]);
    engine.getState().mark();
    engine.getState().run('Add b', () => { engine.getState().addCanvasBlock(shape('b')); });
    editor.getState().select('b');
    editor.getState().beginEditing('b');
    editor.getState().setHover('b');
    engine.getState().run('Add c', () => { engine.getState().addCanvasBlock(shape('c')); });
    expect(editor.getState().selection).toEqual(['b']);
    // undo "Add c" keeps b; undo "Add b" removes it and the editor drops every pointer to it
    engine.getState().undo();
    expect(editor.getState().selection).toEqual(['b']);
    engine.getState().undo();
    expect(engine.getState().blocks.some((b) => b.id === 'b')).toBe(false);
    expect(editor.getState().selection).toEqual([]);
    expect(editor.getState().editingId).toBeNull();
    expect(editor.getState().hoverId).toBeNull();
    // redo brings it back but selection stays cleared (no zombie selection)
    engine.getState().redo();
    expect(editor.getState().selection).toEqual([]);
  });

  it('clears selection and editing when the active page changes', () => {
    const { engine, editor } = setup([shape('a')]);
    editor.getState().select('a');
    editor.getState().beginEditing('a');
    engine.getState().addPage('Page 2');
    const page2 = engine.getState().pages[1].id;
    engine.getState().setActivePage(page2);
    expect(editor.getState().selection).toEqual([]);
    expect(editor.getState().editingId).toBeNull();
  });

  it('runLabeled is one labelled undo step and exposes the undo label', () => {
    const { engine, editor } = setup([shape('a')]);
    editor.getState().runLabeled('Move', () => {
      engine.getState().updateCanvasBlock('a', { x: 10 });
      engine.getState().updateCanvasBlock('a', { y: 20 });
    });
    expect(engine.getState().undoLabel).toBe('Move');
    expect(engine.getState().blocks.find((b) => b.id === 'a')).toMatchObject({ x: 10, y: 20 });
    expect(engine.getState().undo()).toBe(true);
    expect(engine.getState().blocks.find((b) => b.id === 'a')).toMatchObject({ x: 0, y: 0 });
    expect(engine.getState().redoLabel).toBe('Move');
  });

  it('rail widths clamp to their ranges and collapse toggles independently; focus mode is separate', () => {
    const { editor } = setup([]);
    editor.getState().setLayersWidth(999);
    expect(editor.getState().layersWidth).toBe(RAILS.layers.max);
    editor.getState().setLayersWidth(10);
    expect(editor.getState().layersWidth).toBe(RAILS.layers.min);
    editor.getState().setInspectorWidth(Number.NaN);
    expect(editor.getState().inspectorWidth).toBe(RAILS.inspector.default);
    editor.getState().setInspectorWidth(300.4);
    expect(editor.getState().inspectorWidth).toBe(300);
    editor.getState().toggleLayersCollapsed();
    expect(editor.getState().layersCollapsed).toBe(true);
    expect(editor.getState().inspectorCollapsed).toBe(false);
    editor.getState().toggleFocusMode();
    expect(editor.getState().focusMode).toBe(true);
    editor.getState().reset();
    expect(editor.getState()).toMatchObject({ focusMode: false, layersCollapsed: false, inspectorCollapsed: false, selection: [] });
  });

  it('layers tree collapse state is per document, toggles one key and re-expands keys (S5)', () => {
    const { editor } = setup([shape('a')]);
    expect(editor.getState().treeCollapsed).toEqual([]);
    editor.getState().toggleTreeCollapsed('frame1');
    editor.getState().toggleTreeCollapsed('group1');
    expect(editor.getState().treeCollapsed).toEqual(['frame1', 'group1']);
    editor.getState().expandTreeKeys(['frame1']);
    expect(editor.getState().treeCollapsed).toEqual(['group1']);
    editor.getState().expandTreeKeys(['group1', 'not-collapsed']);
    expect(editor.getState().treeCollapsed).toEqual([]);
    editor.getState().toggleTreeCollapsed('frame1');
    editor.getState().toggleTreeCollapsed('frame1');
    expect(editor.getState().treeCollapsed).toEqual([]);
    editor.getState().toggleTreeCollapsed('frame1');
    editor.getState().reset();
    expect(editor.getState().treeCollapsed).toEqual([]);
  });

  it('dispose stops reconciliation (no store updates after the canvas closes)', () => {
    const { engine, editor } = setup([shape('a')]);
    editor.getState().select('a');
    editor.getState().dispose();
    engine.getState().run('Delete', () => { engine.getState().deleteCanvasBlock('a'); });
    expect(editor.getState().selection).toEqual(['a']);
  });
});
