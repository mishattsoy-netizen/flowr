import { describe, it, expect } from 'vitest';
import { parseCanvas, serializeCanvas, legacyPageId, type CanvasFile } from './canvasFormat';
import { VaultParseError } from './frontmatter';

const PAGE = 'c_1a2b3c4d:page-1';

const full: CanvasFile = {
  formatVersion: 2,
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
          { id: 'text-1', type: 'text', content: 'Note title', containerId: 'rect-1' },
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
    expect(raw.startsWith('{\n  "formatVersion": 2,')).toBe(true);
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
    expect(() => parseCanvas(JSON.stringify({ formatVersion: 3, id: 'c_1', title: 'T' }))).toThrow(VaultParseError);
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

  it('returns a v2 file with one page of Flowr shapes (no canvasId, no elements/appState)', () => {
    const c = parseCanvas(JSON.stringify(legacy));
    expect(c.formatVersion).toBe(2);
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
    expect(c.formatVersion).toBe(2);
    expect(c.scene.pages[0].shapes).toHaveLength(5);
  });

  it('an upgraded file serializes back as v2', () => {
    const c = parseCanvas(JSON.stringify(legacy));
    const raw = serializeCanvas(c);
    expect(raw).toContain('"formatVersion": 2');
    expect(raw).not.toContain('"elements"');
    expect(parseCanvas(raw)).toEqual(c);
  });
});
