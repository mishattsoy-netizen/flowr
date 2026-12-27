import { describe, it, expect } from 'vitest';
import type { EditorBlock } from '@/data/store.types';
import {
  arrangeShapes,
  applyShapePatch,
  boundLabelOf,
  buildShapeEntry,
  connectShapes,
  deleteShapes,
  nextZ,
  type AgentPage,
  type ShapeInput,
} from './agentOps';

const page = (): AgentPage => ({ id: 'p1', name: 'Page 1', shapes: [], bindings: [] });
const add = (p: AgentPage, input: ShapeInput, id?: string) => {
  const res = buildShapeEntry(p, input, { id, zIndex: nextZ(p) });
  p.shapes.push(...res.blocks);
  return res.hit;
};

describe('agentOps.buildShapeEntry', () => {
  it('geo shape gets UI-like defaults (light fill, dark bound label, label bound to the shape)', () => {
    const p = page();
    const hit = add(p, { kind: 'rect', x: 100, y: 50, width: 300, height: 200, text: 'Headline' });
    const shape = p.shapes.find((s) => s.id === hit.id)!;
    expect(shape.type).toBe('shape');
    expect(shape.shapeKind).toBe('rect');
    expect(shape.canvasStyleExt?.fill).toBe('#e8e8e1');
    expect(shape.canvasStyleExt?.fillOpacity).toBe(1);
    const label = boundLabelOf(p, hit.id)!;
    expect(label.content).toBe('Headline');
    expect(label.containerId).toBe(hit.id);
    expect(label.textAlign).toBe('center');
    // dark text on the light default fill (white-on-white regression guard)
    expect(label.canvasStyleExt?.stroke).toBe('#1c1c1b');
    expect(hit.labelId).toBe(label.id);
  });

  it('transparent shape with light text keeps bone-100 label; sticky gets STICKY_STYLE', () => {
    const p = page();
    const ghost = add(p, { kind: 'ellipse', x: 0, y: 0, fill: 'transparent', stroke: '#eeeee8', text: 'Ghost' });
    expect(boundLabelOf(p, ghost.id)!.canvasStyleExt?.stroke).toBe('var(--bone-100)');
    const sticky = add(p, { kind: 'sticky', x: 10, y: 10, text: 'Note' });
    const sb = p.shapes.find((s) => s.id === sticky.id)!;
    expect(sb.shapeKind).toBe('sticky');
    expect(sb.canvasStyleExt?.fill).toBe('#D9A441');
    expect(sb.canvasStyleExt?.fillOpacity).toBe(0.3);
    expect(boundLabelOf(p, sticky.id)!.fontSize).toBe(18);
  });

  it('text block auto-sizes to its content; auto arrow gets 2 points + filled head', () => {
    const p = page();
    const t = add(p, { type: 'text', x: 0, y: 0, text: 'Hello world', fontSize: 28 });
    const tb = p.shapes.find((s) => s.id === t.id)!;
    expect(tb.width).toBeGreaterThan(80);
    expect(tb.height).toBe(35); // 28 * 1.25
    const a = add(p, { kind: 'arrow', x: 0, y: 0, width: 150, points: [[0, 0], [150, 60]] });
    const ab = p.shapes.find((s) => s.id === a.id)!;
    expect(ab.points).toEqual([[0, 0], [150, 60]]);
    expect(ab.endArrowhead?.type).toBe('filled-triangle');
    expect(ab.startArrowhead?.type).toBe('none');
  });

  it('unknown kind falls back to rect; groups via group key are separate ids passed by caller', () => {
    const p = page();
    const hit = add(p, { kind: 'nonsense', x: 0, y: 0, group: 'g' } as ShapeInput, 'gtest');
    expect(p.shapes.find((s) => s.id === hit.id)!.shapeKind).toBe('rect');
  });
});

describe('agentOps.applyShapePatch', () => {
  it('moves/resizes, changes fill and the default label follows the contrast flip', () => {
    const p = page();
    const hit = add(p, { kind: 'rect', x: 0, y: 0, width: 100, height: 50, text: 'X', fill: '#242423' });
    const shape = p.shapes.find((s) => s.id === hit.id)!;
    const label = boundLabelOf(p, hit.id)!;
    expect(label.canvasStyleExt?.stroke).toBe('#eeeee8'.replace('#', '#') === label.canvasStyleExt?.stroke ? label.canvasStyleExt?.stroke : 'var(--bone-100)');
    // dark fill → label is light default (bone-100)
    expect(label.canvasStyleExt?.stroke).toBe('var(--bone-100)');
    const res = applyShapePatch(p, hit.id, { x: 40, y: 20, fill: '#f4f1e8', text: 'New' });
    expect(res.changed).toEqual(expect.arrayContaining(['x', 'y', 'fill', 'text', 'label.color']));
    expect(shape.x).toBe(40);
    expect(shape.y).toBe(20);
    expect(label.content).toBe('New');
    expect(label.canvasStyleExt?.stroke).toBe('#1c1c1b');
  });

  it('text on a shape without a label creates one; textColor overrides it', () => {
    const p = page();
    const hit = add(p, { kind: 'ellipse', x: 0, y: 0 });
    expect(boundLabelOf(p, hit.id)).toBeUndefined();
    applyShapePatch(p, hit.id, { text: 'Added' });
    const label = boundLabelOf(p, hit.id)!;
    expect(label.content).toBe('Added');
    expect(label.textAlign).toBe('center');
    applyShapePatch(p, label.id, { textColor: '#ff0000' });
    expect(label.canvasStyleExt?.stroke).toBe('#ff0000');
  });

  it('rejects unknown ids, non-geo kinds and no-op patches', () => {
    const p = page();
    const hit = add(p, { kind: 'rect', x: 0, y: 0 });
    expect(() => applyShapePatch(p, 'nope', { x: 1 })).toThrow(/No shape "nope"/);
    expect(() => applyShapePatch(p, hit.id, { kind: 'banana' })).toThrow(/not a geo shape kind/);
    expect(() => applyShapePatch(p, hit.id, {})).toThrow(/Nothing to change/);
  });

  it('switches geo kind and edits connector fields', () => {
    const p = page();
    const hit = add(p, { kind: 'rect', x: 0, y: 0, width: 80, height: 80 });
    applyShapePatch(p, hit.id, { kind: 'diamond' });
    expect(p.shapes.find((s) => s.id === hit.id)!.shapeKind).toBe('diamond');
    const a = add(p, { kind: 'arrow', x: 0, y: 0, points: [[0, 0], [100, 0]] });
    applyShapePatch(p, a.id, { points: [[0, 0], [50, 50], [100, 0]], pathMode: 'elbow', endArrowhead: 'triangle' });
    const ab = p.shapes.find((s) => s.id === a.id)!;
    expect(ab.points).toHaveLength(3);
    expect(ab.pathMode).toBe('elbow');
    expect(ab.endArrowhead?.type).toBe('triangle');
  });
});

describe('agentOps.connectShapes', () => {
  it('binds both ends with auto sides (horizontal → right/left) and adds a labelled chip', () => {
    const p = page();
    const a = add(p, { kind: 'rect', x: 0, y: 0, width: 100, height: 60 });
    const b = add(p, { kind: 'rect', x: 400, y: 0, width: 100, height: 60 });
    const res = connectShapes(p, { from: a.id, to: b.id, pathMode: 'elbow', label: 'yes' });
    const arrow = p.shapes.find((s) => s.id === res.shapeId)!;
    expect(arrow.shapeKind).toBe('arrow');
    expect(arrow.points).toEqual([]); // bound both ends → no waypoints
    expect(p.bindings).toHaveLength(2);
    expect(p.bindings.find((x) => x.end === 'start')).toMatchObject({ targetId: a.id, side: 'right' });
    expect(p.bindings.find((x) => x.end === 'end')).toMatchObject({ targetId: b.id, side: 'left' });
    const label = p.shapes.find((s) => s.id === res.labelId)!;
    expect(label.containerId).toBe(res.shapeId);
    expect(label.content).toBe('yes');
  });

  it('auto sides choose vertical when the target is below; free point end adds a mid point', () => {
    const p = page();
    const a = add(p, { kind: 'rect', x: 0, y: 0, width: 100, height: 60 });
    const b = add(p, { kind: 'rect', x: 0, y: 300, width: 100, height: 60 });
    const res = connectShapes(p, { from: a.id, to: b.id });
    expect(p.bindings.find((x) => x.end === 'start')?.side).toBe('bottom');
    expect(p.bindings.find((x) => x.end === 'end')?.side).toBe('top');
    const free = connectShapes(p, { from: a.id, to: { x: 300, y: 100 } });
    const arrow = p.shapes.find((s) => s.id === free.shapeId)!;
    expect(arrow.points).toEqual([[300, 100]]);
    expect(p.bindings.filter((x) => x.shapeId === free.shapeId)).toHaveLength(1);
  });

  it('throws on unknown ids and self-loops', () => {
    const p = page();
    const a = add(p, { kind: 'rect', x: 0, y: 0 });
    expect(() => connectShapes(p, { from: a.id, to: 'zzz' })).toThrow(/not found/);
    expect(() => connectShapes(p, { from: a.id, to: a.id })).toThrow(/two different shapes/);
  });
});

describe('agentOps.deleteShapes', () => {
  it('removes bound labels of deleted shapes and bindings touching them', () => {
    const p = page();
    const a = add(p, { kind: 'rect', x: 0, y: 0, text: 'A' });
    const b = add(p, { kind: 'rect', x: 200, y: 0 });
    const conn = connectShapes(p, { from: a.id, to: b.id });
    const res = deleteShapes(p, [a.id]);
    expect(res.removed).toEqual(expect.arrayContaining([a.id, a.labelId]));
    expect(p.shapes.some((s) => s.containerId === a.id)).toBe(false);
    expect(p.bindings.some((x) => x.targetId === a.id)).toBe(false);
    // the arrow itself stays, only its start binding went
    expect(p.shapes.some((s) => s.id === conn.shapeId)).toBe(true);
    expect(p.bindings.some((x) => x.shapeId === conn.shapeId)).toBe(true);
  });
});

describe('agentOps.arrangeShapes', () => {
  const seed = () => {
    const p = page();
    const a = add(p, { kind: 'rect', x: 0, y: 0, width: 100, height: 50 });
    const b = add(p, { kind: 'rect', x: 120, y: 80, width: 60, height: 100 });
    const c = add(p, { kind: 'rect', x: 300, y: 40, width: 40, height: 40 });
    return { p, ids: [a.id, b.id, c.id] };
  };
  it('align + distribute + row/grid', () => {
    const { p, ids } = seed();
    arrangeShapes(p, ids, 'align-top');
    expect(p.shapes.map((s) => s.y)).toEqual([0, 0, 0]);
    const g = seed();
    arrangeShapes(g.p, g.ids, 'row', { gap: 20 });
    const xs = g.p.shapes.map((s) => s.x);
    expect(xs).toEqual([0, 120, 200]);
    const gr = seed();
    arrangeShapes(gr.p, gr.ids, 'grid', { cols: 2, gap: 10 });
    const pos = gr.p.shapes.map((s) => [s.x, s.y]);
    expect(pos[0]).toEqual([0, 0]);
    expect(pos[1]).toEqual([110, 0]);
    expect(pos[2]).toEqual([0, 110]);
  });
  it('needs at least two ids', () => {
    const { p, ids } = seed();
    expect(() => arrangeShapes(p, [ids[0]], 'row')).toThrow(/at least two/);
  });
});
