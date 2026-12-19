import { describe, it, expect } from 'vitest';
import { parseCanvas, serializeCanvas, type CanvasFile } from './canvasFormat';
import { VaultParseError } from './frontmatter';

const full: CanvasFile = {
  formatVersion: 1,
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
    elements: [
      { id: 'rect-1', type: 'rectangle', x: 120, y: 80, width: 240, height: 120, seed: 42, custom: { a: 1, b: [true, 'x'] } },
      { id: 'arrow-1', type: 'arrow', points: [[0, 0], [180, 60]], startBinding: { elementId: 'rect-1', focus: 0, gap: 4 } },
      { id: 'text-1', type: 'text', text: 'Note title', containerId: 'rect-1' },
    ],
    appState: { viewBackgroundColor: '#141414', gridSize: 20, currentItemStrokeColor: '#e5e5e5' },
    files: {
      'file-1': { mimeType: 'image/png', assetPath: 'assets/canvas/0a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3.png' },
    },
  },
};

describe('serializeCanvas', () => {
  it('writes pretty JSON and round-trips through parseCanvas', () => {
    const raw = serializeCanvas(full);
    expect(raw.startsWith('{\n  "formatVersion": 1,')).toBe(true);
    expect(raw).toContain('\n    "elements": [');
    expect(parseCanvas(raw)).toEqual(full);
    expect(serializeCanvas(parseCanvas(raw))).toBe(raw);
  });

  it('keeps elements opaque (unknown nested keys survive untouched)', () => {
    const parsed = parseCanvas(serializeCanvas(full));
    const rect = parsed.scene.elements[0] as Record<string, unknown>;
    expect(rect.custom).toEqual({ a: 1, b: [true, 'x'] });
    expect(rect.seed).toBe(42);
    expect(parsed.scene.elements[1].points).toEqual([[0, 0], [180, 60]]);
  });

  it('writes only the appState whitelist and drops unknown top-level keys', () => {
    const dirty = {
      ...full,
      scene: {
        ...full.scene,
        appState: { viewBackgroundColor: '#000', gridSize: 10, currentItemStrokeColor: '#fff', zoom: 2, scrollX: 99 },
      },
      extraTopLevel: 'gone',
    } as unknown as CanvasFile;
    const raw = serializeCanvas(dirty);
    expect(raw).not.toContain('zoom');
    expect(raw).not.toContain('extraTopLevel');
    expect(parseCanvas(raw).scene.appState).toEqual({
      viewBackgroundColor: '#000',
      currentItemStrokeColor: '#fff',
      gridSize: 10,
    });
  });
});

describe('parseCanvas', () => {
  const minimal = { formatVersion: 1, id: 'c_1', title: 'Empty' };

  it('fills defaults: background {}, scene.elements [], appState {}, files {}', () => {
    const c = parseCanvas(JSON.stringify(minimal));
    expect(c.background).toEqual({});
    expect(c.scene).toEqual({ elements: [], appState: {}, files: {} });
  });

  it('files missing → {} even when the rest of the scene is present', () => {
    const c = parseCanvas(
      JSON.stringify({ ...minimal, scene: { elements: [{ id: 'e1', type: 'ellipse' }], appState: {} } }),
    );
    expect(c.scene.files).toEqual({});
    expect(c.scene.elements).toEqual([{ id: 'e1', type: 'ellipse' }]);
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

  it('throws VaultParseError on a wrong or missing formatVersion', () => {
    expect(() => parseCanvas(JSON.stringify({ ...minimal, formatVersion: 2 }))).toThrow(VaultParseError);
    expect(() => parseCanvas(JSON.stringify({ ...minimal, formatVersion: 2 }))).toThrow(/formatVersion/);
    expect(() => parseCanvas(JSON.stringify({ id: 'c_1', title: 'Old' }))).toThrow(VaultParseError);
  });

  it('throws VaultParseError when id or title is missing and names the field', () => {
    expect(() => parseCanvas(JSON.stringify({ formatVersion: 1, title: 'T' }), 'x.flowr.json')).toThrow(/id/);
    expect(() => parseCanvas(JSON.stringify({ formatVersion: 1, id: 'c_1' }))).toThrow(/title/);
  });

  it('rejects a non-array elements list, a bad pattern and a non-string assetPath', () => {
    expect(() =>
      parseCanvas(JSON.stringify({ ...minimal, scene: { elements: { a: 1 } } })),
    ).toThrow(VaultParseError);
    expect(() => parseCanvas(JSON.stringify({ ...minimal, background: { pattern: 'stripes' } }))).toThrow(
      VaultParseError,
    );
    expect(() =>
      parseCanvas(JSON.stringify({ ...minimal, scene: { files: { f1: { mimeType: 'image/png', assetPath: 1 } } } })),
    ).toThrow(VaultParseError);
  });

  it('rejects a non-object document', () => {
    expect(() => parseCanvas('[]')).toThrow(VaultParseError);
    expect(() => parseCanvas('null')).toThrow(VaultParseError);
    expect(() => parseCanvas('"text"')).toThrow(VaultParseError);
  });
});
