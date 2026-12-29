import { describe, it, expect } from 'vitest';
import { canvasFileFromDocument, documentFromCanvasFile, scenePatchFromDocument } from './adapter';
import { splitBindings, attachBindings, type CanvasDocument } from './records';
import type { EditorBlock } from '@/data/store.types';
import { serializeCanvas, parseCanvas } from '@/lib/vault/canvasFormat';

const shape = (id: string, extra: Partial<EditorBlock> = {}): EditorBlock =>
  ({ id, type: 'shape', shapeKind: 'rect', content: '', x: 0, y: 0, width: 100, height: 50, ...extra } as EditorBlock);

describe('splitBindings / attachBindings', () => {
  it('lifts arrow bindings into records and back losslessly', () => {
    const arrow = shape('A1', {
      shapeKind: 'arrow', points: [[0, 0], [10, 10]],
      startBinding: { blockId: 'S1', side: 'left', gap: 4 },
      endBinding: { blockId: 'S2', focus: 0.5, fixedPoint: [0.2, 0.8] },
    });
    const { shapes, bindings } = splitBindings([shape('S1'), shape('S2'), arrow]);
    expect(shapes.find((s) => s.id === 'A1')!.startBinding).toBeUndefined();
    expect(shapes.find((s) => s.id === 'A1')!.endBinding).toBeUndefined();
    expect(bindings).toEqual([
      { id: 'b_A1_start', shapeId: 'A1', end: 'start', targetId: 'S1', gap: 4, side: 'left' },
      { id: 'b_A1_end', shapeId: 'A1', end: 'end', targetId: 'S2', focus: 0.5, fixedPoint: [0.2, 0.8] },
    ]);
    const back = attachBindings(shapes, bindings).find((s) => s.id === 'A1')!;
    expect(back.startBinding).toEqual({ blockId: 'S1', gap: 4, side: 'left' });
    expect(back.endBinding).toEqual({ blockId: 'S2', focus: 0.5, fixedPoint: [0.2, 0.8] });
  });

  it('attaching with no bindings returns the same array', () => {
    const shapes = [shape('S1')];
    expect(attachBindings(shapes, [])).toBe(shapes);
  });

  it('strips canvasId from stored shapes', () => {
    const { shapes } = splitBindings([shape('S1', { canvasId: 'c1' })]);
    expect('canvasId' in (shapes[0] as unknown as Record<string, unknown>)).toBe(false);
  });
});

describe('document ⇄ canvas file', () => {
  const doc: CanvasDocument = {
    id: 'c_1',
    background: { pattern: 'dots', color: '#141414' },
    camera: { x: 5, y: -3, scale: 1.5 },
    activePageId: 'pg2',
    pages: [
      { id: 'pg1', name: 'Page 1', shapes: [shape('S1', { canvasId: 'c_1', x: 10 })] },
      {
        id: 'pg2',
        name: 'Page 2',
        shapes: [
          shape('S2', { canvasId: 'c_1' }),
          shape('A1', {
            canvasId: 'c_1', shapeKind: 'arrow', points: [[0, 0], [50, 50]],
            startBinding: { blockId: 'S2', side: 'right' },
          }),
        ],
      },
    ],
  };

  it('canvasFileFromDocument writes v2 with pages, bindings as records and no canvasId', () => {
    const file = canvasFileFromDocument(doc, { title: 'Board' });
    expect(file).toMatchObject({ formatVersion: 3, id: 'c_1', title: 'Board', background: { pattern: 'dots' } });
    expect(file.scene.activePageId).toBe('pg2');
    expect(file.scene.camera).toEqual({ x: 5, y: -3, scale: 1.5 });
    expect(file.scene.pages.map((p) => p.name)).toEqual(['Page 1', 'Page 2']);
    const p2 = file.scene.pages[1];
    expect(p2.bindings).toEqual([{ id: 'b_A1_start', shapeId: 'A1', end: 'start', targetId: 'S2', side: 'right' }]);
    for (const p of file.scene.pages) for (const s of p.shapes) expect('canvasId' in s).toBe(false);
  });

  it('documentFromCanvasFile restores canvasId, bindings and active page/camera', () => {
    const file = canvasFileFromDocument(doc, { title: 'Board' });
    const back = documentFromCanvasFile(file);
    expect(back.activePageId).toBe('pg2');
    expect(back.camera).toEqual(doc.camera);
    expect(back.pages[1].shapes.find((s) => s.id === 'A1')!.startBinding).toEqual({ blockId: 'S2', side: 'right' });
    expect(back.pages[1].shapes.every((s) => s.canvasId === 'c_1')).toBe(true);
    expect(back.pages[0].shapes[0]).toMatchObject({ id: 'S1', x: 10 });
  });

  it('round-trips through the vault parser/serializer unchanged', () => {
    const file = canvasFileFromDocument(doc, { title: 'Board' });
    const raw = serializeCanvas(file);
    const parsed = parseCanvas(raw);
    expect(parsed).toEqual(file);
    expect(serializeCanvas(parsed)).toBe(raw);
  });

  it('scenePatchFromDocument returns just the scene content fields', () => {
    const patch = scenePatchFromDocument(doc);
    expect(Object.keys(patch).sort()).toEqual(['activePageId', 'camera', 'pages']);
    expect(patch.pages[0].shapes).toHaveLength(1);
  });

  it('documentFromCanvasFile falls back to the first page when activePageId is stale', () => {
    const file = canvasFileFromDocument(doc, { title: 'Board' });
    const back = documentFromCanvasFile({ ...file, scene: { ...file.scene, activePageId: 'ghost' } });
    expect(back.activePageId).toBe('pg1');
  });
});
