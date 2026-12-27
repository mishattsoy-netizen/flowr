import { describe, it, expect } from 'vitest';
import { classifyBindingAt, findBindableBlockAt, resolveBindingAt } from './classifyBinding';
import type { EditorBlock } from '@/data/store.types';

const rect: EditorBlock = { id: 'S1', type: 'shape', shapeKind: 'rect', content: '', x: 100, y: 100, width: 200, height: 100, canvasId: 'c1' };
const arrow: EditorBlock = { id: 'A1', type: 'shape', shapeKind: 'arrow', content: '', x: 0, y: 0, width: 0, height: 0, points: [[0,0],[10,10]], canvasId: 'c1' };

describe('classifyBindingAt', () => {
  it('inside the shape → fixedPoint binding (mode 2)', () => {
    const b = classifyBindingAt([150, 130], rect)!;
    expect(b.blockId).toBe('S1');
    expect(b.fixedPoint).toEqual([50, 30]);
    expect(b.focus).toBeUndefined();
  });
  it('within 12px of the outline → focus binding at nearest perimeter point (mode 3)', () => {
    const b = classifyBindingAt([250, 92], rect)!; // 8px above top edge at x=250
    expect(b.fixedPoint).toBeUndefined();
    // top edge, x=250 → perimeter dist 150 of 600 → focus 0.25
    expect(b.focus).toBeCloseTo(0.25, 3);
  });
  it('farther than 12px → no binding', () => {
    expect(classifyBindingAt([250, 80], rect)).toBeNull();
  });
});

describe('findBindableBlockAt', () => {
  it('finds shapes but never arrows/lines/freedraw', () => {
    expect(findBindableBlockAt([150, 130], [arrow, rect])?.id).toBe('S1');
    expect(findBindableBlockAt([5, 5], [arrow])).toBeNull();
  });
  it('prefers the topmost (last in array) when overlapping', () => {
    const top: EditorBlock = { ...rect, id: 'S2' };
    expect(findBindableBlockAt([150, 130], [rect, top])?.id).toBe('S2');
  });
});

describe('resolveBindingAt', () => {
  const rect: EditorBlock = { id: 'S1', type: 'shape', shapeKind: 'rect', content: '', canvasId: 'c1', x: 0, y: 0, width: 400, height: 300 };

  it('pins deep inside the shape and previews at the cursor, not the outline', () => {
    const r = resolveBindingAt([200, 150], rect);
    expect(r.binding?.fixedPoint).toEqual([200, 150]);
    expect(r.binding?.side).toBeUndefined();
    // The whole point: the preview must show where it will actually land.
    expect(r.previewPt).toEqual([200, 150]);
  });

  it('does not let a nearby side dot clobber an interior pin', () => {
    // 10px inside the left edge, level with the left side-centre dot — within
    // DOT_HOVER_THRESHOLD of it, which previously forced a side binding.
    const r = resolveBindingAt([10, 150], rect);
    expect(r.binding?.fixedPoint).toEqual([10, 150]);
    expect(r.binding?.side).toBeUndefined();
  });

  it('still snaps to a side dot when approached from outside', () => {
    const r = resolveBindingAt([-6, 150], rect);
    expect(r.binding?.side).toBe('left');
    expect(r.previewPt).toEqual([0, 150]);
  });

  it('falls back to an edge focus binding near the outline but away from any dot', () => {
    const r = resolveBindingAt([-5, 40], rect);
    expect(r.binding?.side).toBeUndefined();
    expect(r.binding?.fixedPoint).toBeUndefined();
    expect(r.binding?.focus).toBeTypeOf('number');
  });

  it('returns no binding when far outside', () => {
    expect(resolveBindingAt([-500, -500], rect).binding).toBeNull();
  });
});

describe('findBindableBlockAt — bound labels', () => {
  it('a bound label is never a bind target; the container shape wins even when the label is on top', () => {
    const label: EditorBlock = { id: 'L1', type: 'text', content: 'Box A', containerId: 'S1', x: 150, y: 130, width: 100, height: 40, canvasId: 'c1' };
    // label sits later in the array (= painted on top) and covers the drop point
    const found = findBindableBlockAt([165, 145], [rect, label])!;
    expect(found.id).toBe('S1');
  });
});
