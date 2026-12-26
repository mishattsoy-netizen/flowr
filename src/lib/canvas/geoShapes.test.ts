import { describe, it, expect } from 'vitest';
import {
  GEO_SHAPES, GEO_DEFAULT_SIZE, STICKY_DEFAULT_SIZE, STICKY_STYLE, STICKY_FONT_SIZE,
  geoLabel, geoOverlayPaths, geoPathData, isGeoShapeKind,
} from './geoShapes';

const BOX = { x: 10, y: 20, w: 200, h: 120 };

/** Pull every "x,y" pair out of a path string. */
function coords(d: string): [number, number][] {
  const out: [number, number][] = [];
  const re = /(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d))) out.push([Number(m[1]), Number(m[2])]);
  return out;
}

describe('geo shape list', () => {
  it('exposes the full S3 geo set with unique ids and labels', () => {
    expect(GEO_SHAPES.length).toBe(19);
    expect(new Set(GEO_SHAPES.map((g) => g.id)).size).toBe(19);
    for (const g of GEO_SHAPES) {
      expect(g.label.length).toBeGreaterThan(2);
      expect(isGeoShapeKind(g.id)).toBe(true);
      expect(geoLabel(g.id)).toBe(g.label);
    }
    expect(GEO_SHAPES.map((g) => g.id)).toEqual(expect.arrayContaining([
      'rect', 'ellipse', 'diamond', 'pill', 'triangle', 'pentagon', 'hexagon', 'octagon', 'star',
      'parallelogram', 'trapezoid', 'cylinder', 'document', 'bubble', 'cloud', 'heart',
      'block-arrow', 'x-box', 'check-box',
    ]));
  });

  it('isGeoShapeKind rejects non-geo kinds; geoLabel names sticky/line/arrow', () => {
    expect(isGeoShapeKind('sticky')).toBe(false);
    expect(isGeoShapeKind('arrow')).toBe(false);
    expect(isGeoShapeKind(undefined)).toBe(false);
    expect(geoLabel('sticky')).toBe('Sticky note');
    expect(geoLabel('arrow')).toBe('Arrow');
    expect(geoLabel('mystery')).toBe('Shape');
  });

  it('every geo kind has a positive click-to-create default size and sticky defaults are valid', () => {
    for (const g of GEO_SHAPES) {
      expect(GEO_DEFAULT_SIZE[g.id].w).toBeGreaterThan(80);
      expect(GEO_DEFAULT_SIZE[g.id].h).toBeGreaterThan(60);
    }
    expect(STICKY_DEFAULT_SIZE).toEqual({ w: 180, h: 120 });
    expect(STICKY_STYLE.fill).toBeTruthy();
    expect(STICKY_STYLE.fillOpacity).toBeGreaterThan(0);
    expect(STICKY_FONT_SIZE).toBe(18);
  });
});

describe('geoPathData', () => {
  it('produces a finite, closed path inside the bounding box for every geo kind', () => {
    for (const { id } of GEO_SHAPES) {
      const d = geoPathData(id, BOX.x, BOX.y, BOX.w, BOX.h, 8);
      expect(d, id).toMatch(/^M[\s\d]/);
      expect(d.trim().endsWith('Z'), id).toBe(true);
      expect(d, id).not.toMatch(/NaN|undefined|Infinity/);
      // Diamond is drawn by the shared outline helper (space-separated coords) — covered by its own test.
      if (id === 'diamond') { expect(d).toContain('L'); continue; }
      const pts = coords(d);
      expect(pts.length, id).toBeGreaterThan(2);
      for (const [px, py] of pts) {
        expect(px, `${id} x`).toBeGreaterThanOrEqual(BOX.x - 1);
        expect(px, `${id} x`).toBeLessThanOrEqual(BOX.x + BOX.w + 1);
        expect(py, `${id} y`).toBeGreaterThanOrEqual(BOX.y - 1);
        expect(py, `${id} y`).toBeLessThanOrEqual(BOX.y + BOX.h + 1);
      }
    }
  });

  it('vertices sit on the right box edges: triangle/hexagon/octagon/star vertex counts', () => {
    const tri = geoPathData('triangle', 0, 0, 100, 100);
    expect(coords(tri)).toEqual([[50, 0], [100, 100], [0, 100]]);
    const hex = geoPathData('hexagon', 0, 0, 100, 100);
    expect(coords(hex).length).toBe(6);
    expect(coords(hex)[0]).toEqual([25, 0]);
    const oct = geoPathData('octagon', 0, 0, 100, 100);
    expect(coords(oct).length).toBe(8);
    const star = geoPathData('star', 0, 0, 100, 100);
    expect(coords(star).length).toBe(10);
  });

  it('pill and sticky draw as rounded cards; ellipse path is a closed ring', () => {
    const pill = geoPathData('pill', 0, 0, 160, 80);
    expect(pill).toContain('Q');
    const sticky = geoPathData('sticky', 0, 0, 180, 120);
    expect(sticky).toContain('Q');
    const ellipse = geoPathData('ellipse', 0, 0, 100, 50);
    expect(ellipse.match(/A /g)?.length).toBe(2);
  });

  it('unknown kinds fall back to a rounded rect path', () => {
    const d = geoPathData('nope', 0, 0, 100, 60, 6);
    expect(d).toBe(geoPathData('rect', 0, 0, 100, 60, 6));
  });
});

describe('geoOverlayPaths', () => {
  it('x-box draws two diagonals, check-box one check mark, cylinder the top lip', () => {
    expect(geoOverlayPaths('x-box', 0, 0, 100, 100)).toHaveLength(2);
    expect(geoOverlayPaths('check-box', 0, 0, 100, 100)).toHaveLength(1);
    expect(geoOverlayPaths('cylinder', 0, 0, 100, 100)).toHaveLength(1);
  });

  it('plain shapes have no overlays', () => {
    for (const kind of ['rect', 'ellipse', 'diamond', 'hexagon', 'star', 'cloud', 'sticky']) {
      expect(geoOverlayPaths(kind, 0, 0, 100, 100)).toEqual([]);
    }
  });

  it('overlay paths stay inside the bounding box', () => {
    for (const kind of ['x-box', 'check-box', 'cylinder']) {
      for (const d of geoOverlayPaths(kind, BOX.x, BOX.y, BOX.w, BOX.h)) {
        for (const [px, py] of coords(d)) {
          expect(px).toBeGreaterThanOrEqual(BOX.x - 1);
          expect(px).toBeLessThanOrEqual(BOX.x + BOX.w + 1);
          expect(py).toBeGreaterThanOrEqual(BOX.y - 1);
          expect(py).toBeLessThanOrEqual(BOX.y + BOX.h + 1);
        }
      }
    }
  });
});
