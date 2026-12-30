import { describe, it, expect } from 'vitest';
import { scaleSelection, scaleTargetIds, type ScaleBlock } from './scale';

const S = (...ids: string[]) => new Set(ids);

const blocks: ScaleBlock[] = [
  { id: 'r', type: 'shape', shapeKind: 'rect', x: 100, y: 100, width: 200, height: 100, canvasStyleExt: { strokeWidth: 2 } },
  { id: 't', type: 'text', x: 10, y: 20, width: 80, height: 20, fontSize: 16 },
  { id: 'lbl', type: 'text', x: 0, y: 0, width: 20, height: 26, fontSize: 12, containerId: 'r', parentId: null },
  { id: 'f', type: 'frame', x: 500, y: 500, width: 400, height: 300 },
  { id: 'kid', type: 'shape', shapeKind: 'rect', x: 520, y: 540, width: 100, height: 50, parentId: 'f', canvasStyleExt: { strokeWidth: 1 } },
  { id: 'grandkid', type: 'text', x: 530, y: 550, width: 40, height: 20, parentId: 'kid', fontSize: 10 },
  { id: 'line', type: 'shape', shapeKind: 'arrow', x: 0, y: 0, width: 100, height: 100, points: [[0, 0], [100, 100]] },
];

const byId = (patches: { id: string; updates: Record<string, unknown> }[]) =>
  Object.fromEntries(patches.map((p) => [p.id, p.updates]));

describe('scaleSelection', () => {
  it('scales one rect around the anchor by fx/fy', () => {
    const u = byId(scaleSelection(blocks, S('r'), { x: 100, y: 100 }, 2, 2));
    expect(u.r).toMatchObject({ x: 100, y: 100, width: 400, height: 200 });
    // stroke width scales with the uniform factor; bound label geometry is left alone
    expect(u.r.canvasStyleExt).toEqual({ strokeWidth: 4 });
    expect(u.lbl).toBeUndefined();
  });

  it('moves blocks across the anchor proportionally (anchor at the opposite corner)', () => {
    // scaling 2x around the SE corner of r (300,200): the NW corner moves away from the anchor
    const u = byId(scaleSelection(blocks, S('r'), { x: 300, y: 200 }, 2, 2));
    expect(u.r).toMatchObject({ x: -100, y: 0, width: 400, height: 200 });
  });

  it('moves a block that is not at the anchor', () => {
    const u = byId(scaleSelection(blocks, S('t'), { x: 0, y: 0 }, 2, 2));
    expect(u.t).toMatchObject({ x: 20, y: 40, width: 160, height: 40, fontSize: 32 });
  });

  it('scales frame descendants recursively and scales their strokes/fonts', () => {
    expect([...scaleTargetIds(blocks, S('f'))].sort()).toEqual(['f', 'grandkid', 'kid']);
    const u = byId(scaleSelection(blocks, S('f'), { x: 500, y: 500 }, 2, 2));
    expect(u.f).toMatchObject({ x: 500, y: 500, width: 800, height: 600 });
    expect(u.kid).toMatchObject({ x: 540, y: 580, width: 200, height: 100 });
    expect(u.kid.canvasStyleExt).toEqual({ strokeWidth: 2 });
    expect(u.grandkid).toMatchObject({ x: 560, y: 600, width: 80, height: 40, fontSize: 20 });
  });

  it('supports an edge handle (one axis unchanged)', () => {
    const u = byId(scaleSelection(blocks, S('r'), { x: 100, y: 100 }, 3, 1));
    expect(u.r).toMatchObject({ x: 100, y: 100, width: 600, height: 100 });
    // stroke width follows the average factor (2 * (3 + 1) / 2)
    expect(u.r.canvasStyleExt).toEqual({ strokeWidth: 4 });
  });

  it('scales linear shape points', () => {
    const u = byId(scaleSelection(blocks, S('line'), { x: 0, y: 0 }, 2, 3));
    expect(u.line.points).toEqual([[0, 0], [200, 300]]);
    expect(u.line).toMatchObject({ width: 200, height: 300 });
  });

  it('rejects non-positive factors and ignores unrelated blocks', () => {
    expect(scaleSelection(blocks, S('r'), { x: 0, y: 0 }, 0, 1)).toEqual([]);
    expect(scaleSelection(blocks, S('r'), { x: 0, y: 0 }, -1, 1)).toEqual([]);
    const u = byId(scaleSelection(blocks, S('r'), { x: 0, y: 0 }, 2, 2));
    expect(Object.keys(u)).toEqual(['r']);
  });
});