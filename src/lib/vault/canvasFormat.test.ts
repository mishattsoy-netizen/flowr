import { describe, it, expect } from 'vitest';
import { parseCanvas, serializeCanvas, legacyPageId, type CanvasFile } from './canvasFormat';
import { VaultParseError } from './frontmatter';

const PAGE = 'c_1a2b3c4d:page-1';

const full: CanvasFile = {
  formatVersion: 3,
  id: 'c_1a2b3c4d',
  title: 'System map',
  background: {
    color: '#141414',
    opacity: 1,
    pattern: 'dots',
    patternOpacity: 0.4,
    patternColor: '#ffffff',
  },
  scene: {
    pages: [
      {
        id: PAGE,
        name: 'Page 1',
        shapes: [
          { id: 'rect-1', type: 'shape', shapeKind: 'rect', x: 120, y: 80, width: 240, height: 120, custom: { a: 1, b: [true, 'x'] } },
          { id: 'arrow-1', type: 'shape', shapeKind: 'arrow', points: [[0, 0], [180, 60]] },
          { id: 'text-1', type: 'text', content: 'Note title', containerId: 'rect-1', resizeMode: 'auto-width' },
        ],
        bindings: [
          { id: 'b_arrow-1_end', shapeId: 'arrow-1', end: 'end', targetId: 'rect-1', focus: 0.5, gap: 4, side: 'right' },
        ],
      },
    ],
    activePageId: PAGE,
    camera: { x: -40, y: 12, scale: 1.25 },
  },
};

describe('serializeCanvas (format v2)', () => {
  it('writes pretty JSON and round-trips through parseCanvas', () => {
    const raw = serializeCanvas(full);
    expect(raw.startsWith('{\n  "formatVersion": 3,')).toBe(true);
    expect(raw).toContain('\n    "pages": [');
    expect(parseCanvas(raw)).toEqual(full);
    expect(serializeCanvas(parseCanvas(raw))).toBe(raw);
  });

  it('keeps shapes and bindings intact (unknown nested keys survive untouched)', () => {
    const parsed = parseCanvas(serializeCanvas(full));
    const rect = parsed.scene.pages[0].shapes[0] as Record<string, unknown>;
    expect(rect.custom).toEqual({ a: 1, b: [true, 'x'] });
    expect(rect.shapeKind).toBe('rect');
    expect(parsed.scene.pages[0].bindings).toEqual(full.scene.pages[0].bindings);
  });

  it('drops unknown top-level keys and background keys outside the whitelist', () => {
    const dirty = {
      ...full,
      extraTopLevel: 'gone',
      background: { ...full.background, noise: 0.5 },
    } as unknown as CanvasFile;
    const raw = serializeCanvas(dirty);
    expect(raw).not.toContain('extraTopLevel');
    expect(raw).not.toContain('noise');
    expect(parseCanvas(raw).background).toEqual(full.background);
  });

  it('canonicalizes a missing page / bad camera / stale activePageId', () => {
    const broken = {
      formatVersion: 2,
      id: 'c_1',
      title: 'Broken',
      scene: { pages: [], activePageId: 'nope', camera: { x: 1, y: 2, scale: 0 } },
    } as unknown as CanvasFile;
    const c = parseCanvas(serializeCanvas(broken));
    expect(c.scene.pages).toEqual([{ id: legacyPageId('c_1'), name: 'Page 1', shapes: [], bindings: [] }]);
    expect(c.scene.activePageId).toBe(legacyPageId('c_1'));
    expect(c.scene.camera).toEqual({ x: 1, y: 2, scale: 1 });
  });
});

describe('parseCanvas (format v2)', () => {
  it('fills defaults: background {}, one empty page, default camera', () => {
    const c = parseCanvas(JSON.stringify({ formatVersion: 2, id: 'c_1', title: 'Empty' }));
    expect(c.background).toEqual({});
    expect(c.scene.pages).toHaveLength(1);
    expect(c.scene.pages[0].shapes).toEqual([]);
    expect(c.scene.pages[0].bindings).toEqual([]);
    expect(c.scene.activePageId).toBe(c.scene.pages[0].id);
    expect(c.scene.camera).toEqual({ x: 0, y: 0, scale: 1 });
  });

  it('throws VaultParseError on bad JSON, naming the file', () => {
    let err: unknown;
    try {
      parseCanvas('{ not json', 'notes/Flowr/broken.flowr.json');
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(VaultParseError);
    expect((err as VaultParseError).file).toBe('notes/Flowr/broken.flowr.json');
    expect((err as VaultParseError).message).toMatch(/invalid JSON/i);
  });

  it('throws VaultParseError on an unknown formatVersion', () => {
    expect(() => parseCanvas(JSON.stringify({ formatVersion: 4, id: 'c_1', title: 'T' }))).toThrow(VaultParseError);
  });

  it('reads a v2 file and writes it back as v3 with text resizeMode derived from fixedWidth', () => {
    const v2 = {
      formatVersion: 2,
      id: 'c_old',
      title: 'Old board',
      scene: {
        pages: [{
          id: 'p1',
          name: 'Page 1',
          shapes: [
            { id: 't-free', type: 'text', content: 'free', x: 0, y: 0 },
            { id: 't-fixed', type: 'text', content: 'wrapped', x: 0, y: 40, fixedWidth: true, width: 240 },
            { id: 'r1', type: 'shape', shapeKind: 'rect', x: 0, y: 80, width: 100, height: 50 },
            { id: 't-new', type: 'text', content: 'already', resizeMode: 'auto-height' },
          ],
          bindings: [],
        }],
        activePageId: 'p1',
        camera: { x: 0, y: 0, scale: 1 },
      },
    };
    const parsed = parseCanvas(JSON.stringify(v2));
    expect(parsed.formatVersion).toBe(3);
    const shapes = parsed.scene.pages[0].shapes as Record<string, unknown>[];
    expect(shapes[0].resizeMode).toBe('auto-width');
    expect(shapes[1].resizeMode).toBe('fixed-width');
    expect(shapes[1].fixedWidth).toBe(true);
    expect(shapes[2].resizeMode).toBeUndefined();
    expect(shapes[3].resizeMode).toBe('auto-height');
    // every other v2 field survives untouched
    expect(shapes[1]).toMatchObject({ width: 240, content: 'wrapped' });
  });

  it('round-trips v3 design fields: token bindings, per-corner radii, stroke alignment', () => {
    const v3 = {
      formatVersion: 3,
      id: 'c_v3',
      title: 'Tokens',
      scene: {
        pages: [{
          id: 'p1',
          name: 'Page 1',
          shapes: [{
            id: 'card',
            type: 'shape',
            shapeKind: 'rect',
            x: 0, y: 0, width: 400, height: 170,
            canvasStyleExt: {
              fill: '#181817',
              fillToken: 'surface',
              stroke: 'rgba(233,233,226,0.10)',
              strokeToken: 'rule-10',
              strokeAlign: 'inside',
              cornerRadii: [12, 12, 0, 0],
              textToken: 'ink',
              fontRole: 'sans',
              shadowToken: 'shadow-menu',
            },
          }],
          bindings: [],
        }],
        activePageId: 'p1',
        camera: { x: 0, y: 0, scale: 1 },
      },
    };
    const parsed = parseCanvas(serializeCanvas(parseCanvas(JSON.stringify(v3))));
    const ext = (parsed.scene.pages[0].shapes[0] as { canvasStyleExt: Record<string, unknown> }).canvasStyleExt;
    expect(ext.fillToken).toBe('surface');
    expect(ext.strokeToken).toBe('rule-10');
    expect(ext.strokeAlign).toBe('inside');
    expect(ext.cornerRadii).toEqual([12, 12, 0, 0]);
    expect(ext.fontRole).toBe('sans');
    expect(parsed.formatVersion).toBe(3);
  });

  it('throws VaultParseError when id or title is missing and names the field', () => {
    expect(() => parseCanvas(JSON.stringify({ formatVersion: 2, title: 'T' }), 'x.flowr.json')).toThrow(/id/);
    expect(() => parseCanvas(JSON.stringify({ formatVersion: 2, id: 'c_1' }))).toThrow(/title/);
  });

  it('rejects a non-array pages list and a bad pattern', () => {
    expect(() =>
      parseCanvas(JSON.stringify({ formatVersion: 2, id: 'c_1', title: 'T', scene: { pages: { a: 1 } } })),
    ).toThrow(VaultParseError);
    expect(() =>
      parseCanvas(JSON.stringify({ formatVersion: 2, id: 'c_1', title: 'T', background: { pattern: 'stripes' } })),
    ).toThrow(VaultParseError);
  });

  it('rejects a non-object document', () => {
    expect(() => parseCanvas('[]')).toThrow(VaultParseError);
    expect(() => parseCanvas('null')).toThrow(VaultParseError);
    expect(() => parseCanvas('"text"')).toThrow(VaultParseError);
  });
});

describe('legacy v1 files (Excalidraw-shaped scene) are upgraded on read', () => {
  const legacy = {
    formatVersion: 1,
    id: 'c_legacy1',
    title: 'Old board',
    background: { pattern: 'grid' },
    scene: {
      elements: [
        { id: 'rect-1', type: 'rectangle', x: 120, y: 80, width: 240, height: 120 },
        {
          id: 'arrow-1', type: 'arrow', x: 10, y: 20, points: [[0, 0], [100, 40]],
          startBinding: { elementId: 'rect-1', focus: 0, gap: 4 },
          elbowed: true,
          customData: { flowr: { endArrowhead: { type: 'circle', size: 1 } } },
        },
        { id: 'text-1', type: 'text', text: 'Note title', fontSize: 28, containerId: 'rect-1' },
        { id: 'frame-1', type: 'frame', name: 'Section A', x: 0, y: 0, width: 400, height: 300 },
        { id: 'img-1', type: 'image', x: 0, y: 0, width: 80, height: 80, customData: { flowr: { kind: 'video', src: 'flowr:file/assets/a.mp4' } } },
      ],
      appState: { viewBackgroundColor: '#141413' },
      files: {},
    },
  };

  it('returns a v3 file with one page of Flowr shapes (no canvasId, no elements/appState)', () => {
    const c = parseCanvas(JSON.stringify(legacy));
    expect(c.formatVersion).toBe(3);
    expect(c.id).toBe('c_legacy1');
    expect(c.background).toEqual({ pattern: 'grid' });
    expect(c.scene.pages).toHaveLength(1);
    const page = c.scene.pages[0];
    expect(page.id).toBe(legacyPageId('c_legacy1'));
    expect(page.name).toBe('Page 1');
    expect(page.bindings).toEqual([]);
    expect(page.shapes).toHaveLength(5);
    expect((c.scene as unknown as Record<string, unknown>).elements).toBeUndefined();
    for (const s of page.shapes) expect('canvasId' in s).toBe(false);
  });

  it('maps rect / arrow binding + routing + arrowheads / text / frame / video', () => {
    const page = parseCanvas(JSON.stringify(legacy)).scene.pages[0];
    const byId = Object.fromEntries(page.shapes.map((s) => [s.id as string, s])) as Record<string, any>;
    expect(byId['rect-1']).toMatchObject({ type: 'shape', shapeKind: 'rect', x: 120, y: 80, width: 240, height: 120 });
    expect(byId['arrow-1']).toMatchObject({ shapeKind: 'arrow', pathMode: 'elbow' });
    expect(byId['arrow-1'].startBinding).toMatchObject({ blockId: 'rect-1', focus: 0, gap: 4 });
    expect(byId['arrow-1'].endArrowhead).toEqual({ type: 'circle', size: 1 });
    expect(byId['arrow-1'].points).toEqual([[10, 20], [110, 60]]);
    expect(byId['text-1']).toMatchObject({ type: 'text', content: 'Note title', fontSize: 28, containerId: 'rect-1' });
    expect(byId['frame-1']).toMatchObject({ type: 'frame', content: 'Section A' });
    expect(byId['img-1']).toMatchObject({ type: 'video', mediaUrl: 'flowr:file/assets/a.mp4' });
  });

  it('a legacy file without formatVersion but with scene.elements is upgraded too', () => {
    const { formatVersion: _fv, ...noVersion } = legacy;
    const c = parseCanvas(JSON.stringify(noVersion));
    expect(c.formatVersion).toBe(3);
    expect(c.scene.pages[0].shapes).toHaveLength(5);
  });

  it('an upgraded file serializes back as v3', () => {
    const c = parseCanvas(JSON.stringify(legacy));
    const raw = serializeCanvas(c);
    expect(raw).toContain('"formatVersion": 3');
    expect(raw).not.toContain('"elements"');
    expect(parseCanvas(raw)).toEqual(c);
  });
});
