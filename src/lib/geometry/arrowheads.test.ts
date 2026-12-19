import { describe, it, expect } from 'vitest';
import { buildArrowheadGeometry, arrowheadStrokeWidth, ARROWHEAD_STROKE_MULTIPLIER } from './arrowheads';

describe('arrowhead stroke weight', () => {
  it('draws heads bolder than the shaft at every preset width', () => {
    for (const width of [2, 3.5, 6]) {
      expect(arrowheadStrokeWidth(width)).toBeGreaterThan(width);
      expect(arrowheadStrokeWidth(width)).toBeCloseTo(width * ARROWHEAD_STROKE_MULTIPLIER, 5);
    }
  });

  it('never drops below a hairline', () => {
    expect(arrowheadStrokeWidth(0)).toBe(1);
  });
});

describe('open chevron geometry', () => {
  it('is a sharp two-segment polyline through the tip, not a rounded fillet', () => {
    const geo = buildArrowheadGeometry('arrow', [100, 0], [1, 0], 2);
    expect(geo).not.toBeNull();
    expect(geo!.d).toBe('M 83.0,6.4 L 100.0,0.0 L 83.0,-6.4');
    // A quadratic apex was what made the tip look blunt; the renderer's round line join gives
    // the crisp Excalidraw-style point instead.
    expect(geo!.d).not.toMatch(/[QC]/);
    expect(geo!.fill).toBe('none');
  });

  it('asks the shaft to stop only one stroke width short, so it joins the tip', () => {
    expect(buildArrowheadGeometry('arrow', [0, 0], [1, 0], 6)!.length).toBe(6);
    expect(buildArrowheadGeometry('arrow', [0, 0], [1, 0], 2)!.length).toBe(2);
  });
});

describe('triangle head geometry', () => {
  const tip: [number, number] = [100, 0];
  const dir: [number, number] = [1, 0];

  it('is a sharp three-point polygon, not a filleted blob', () => {
    for (const type of ['triangle', 'filled-triangle'] as const) {
      const geo = buildArrowheadGeometry(type, tip, dir, 6);
      expect(geo).not.toBeNull();
      // Rounding comes from the renderer's round line join (half a stroke width), so the
      // path itself must contain no quadratic/cubic fillets.
      expect(geo!.d).not.toMatch(/[QC]/);
      expect(geo!.d).toMatch(/Z$/);
      // Tip + two back corners — Excalidraw's triangle head, with a flat back.
      expect(geo!.d.match(/L/g)?.length).toBe(3);
    }
  });

  it('keeps the outline hollow and the filled head solid', () => {
    expect(buildArrowheadGeometry('triangle', tip, dir, 2)!.fill).toBe('none');
    expect(buildArrowheadGeometry('filled-triangle', tip, dir, 2)!.fill).toBe('stroke');
  });
});

