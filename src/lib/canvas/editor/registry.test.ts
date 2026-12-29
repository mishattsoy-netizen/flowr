import { describe, it, expect, afterEach } from 'vitest';
import { getCanvasEditorStore, peekCanvasEditorStore, removeCanvasEditorStore, resetCanvasEditorStores } from './registry';
import { getCanvasEngine, resetCanvasEngines } from '../engine/registry';

afterEach(() => {
  resetCanvasEditorStores();
  resetCanvasEngines();
});

describe('canvas editor store registry (S2)', () => {
  it('returns one store per canvas id, bound to that canvas engine', () => {
    const a = getCanvasEditorStore('c_a');
    const b = getCanvasEditorStore('c_a');
    const c = getCanvasEditorStore('c_b');
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    expect(peekCanvasEditorStore('c_a')).toBe(a);

    const engine = getCanvasEngine('c_a');
    engine.getState().addCanvasBlock({ id: 's1', type: 'shape', shapeKind: 'rect', content: '', x: 0, y: 0, width: 10, height: 10 } as never);
    a.getState().select('s1');
    expect(a.getState().selection).toEqual(['s1']);
    expect(c.getState().selection).toEqual([]);
  });

  it('remove / reset dispose the stores and drop the cache', () => {
    const a = getCanvasEditorStore('c_a');
    expect(a.getState().selection).toEqual([]);
    removeCanvasEditorStore('c_a');
    expect(peekCanvasEditorStore('c_a')).toBeUndefined();
    const b = getCanvasEditorStore('c_a');
    expect(b).not.toBe(a);

    resetCanvasEditorStores();
    expect(peekCanvasEditorStore('c_a')).toBeUndefined();
  });
});
