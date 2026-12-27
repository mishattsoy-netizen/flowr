import { describe, it, expect } from 'vitest';
import { layoutLabelInShape, pathMidpoint, getBoundText, LABEL_PADDING, layoutLabelOnPath, ARROW_LABEL_MAX_WIDTH, labelMaskRect, labelMaskRegion, shouldGapPathForLabel, ARROW_LABEL_MASK_PADDING } from './boundText';
import type { EditorBlock } from '@/data/store.types';

const container: EditorBlock = { id: 'S1', type: 'shape', shapeKind: 'rect', content: '', x: 100, y: 100, width: 200, height: 100, canvasId: 'c1' };

describe('layoutLabelInShape', () => {
  it('centers a short label', () => {
    const l = layoutLabelInShape(container, 20, 'Hi');
    expect(l.width).toBeLessThanOrEqual(200 - 2 * LABEL_PADDING);
    expect(l.x).toBeGreaterThan(100);
    expect(l.y).toBeGreaterThan(100);
    expect(l.containerGrowsTo).toBeUndefined();
  });
  it('grows the container when the text is too tall', () => {
    const long = Array(20).fill('line').join('\n');
    const l = layoutLabelInShape(container, 20, long);
    expect(l.containerGrowsTo).toBeGreaterThan(100);
  });
  it('vertical align: middle centers, top pins to the padding, bottom pins to the bottom edge (S5)', () => {
    const mid = layoutLabelInShape(container, 20, 'Hi');
    const top = layoutLabelInShape(container, 20, 'Hi', { verticalAlign: 'top' });
    const bottom = layoutLabelInShape(container, 20, 'Hi', { verticalAlign: 'bottom' });
    expect(top.y).toBe(100 + LABEL_PADDING);
    expect(mid.y).toBeGreaterThan(top.y);
    expect(bottom.y + bottom.height + LABEL_PADDING).toBeCloseTo(200, 3);
    expect(bottom.y).toBeGreaterThan(mid.y);
    // unknown value falls back to the historical middle behaviour
    expect(layoutLabelInShape(container, 20, 'Hi', { verticalAlign: undefined as never }).y).toBeCloseTo(mid.y, 3);
  });
});

describe('pathMidpoint', () => {
  it('finds the halfway point along the polyline', () => {
    expect(pathMidpoint([[0, 0], [100, 0]])).toEqual([50, 0]);
    expect(pathMidpoint([[0, 0], [100, 0], [100, 100]])).toEqual([100, 0]);
  });
});

describe('getBoundText', () => {
  it('finds the label by containerId', () => {
    const label: EditorBlock = { id: 'T1', type: 'text', content: 'x', containerId: 'S1', canvasId: 'c1', x: 0, y: 0 };
    expect(getBoundText('S1', [container, label])?.id).toBe('T1');
    expect(getBoundText('S1', [container])).toBeUndefined();
  });
});

describe('layoutLabelOnPath', () => {
  // vitest runs with environment: 'node', so measureTextSize uses its deterministic
  // no-DOM fallback: width = longestLineLength * fontSize * 0.6, height = lines * fontSize * 1.25
  it('sizes to the text instead of a fixed 20x26', () => {
    const l = layoutLabelOnPath([[0, 0], [400, 0]], 16, 'sends request to');
    expect(l.width).toBeCloseTo('sends request to'.length * 16 * 0.6, 5);
    expect(l.height).toBeCloseTo(16 * 1.25, 5);
    expect(l.width).toBeGreaterThan(20);
  });

  it('centers the label on the path midpoint', () => {
    const l = layoutLabelOnPath([[0, 0], [400, 0]], 16, 'ab');
    expect(l.x + l.width / 2).toBeCloseTo(200, 5);
    expect(l.y + l.height / 2).toBeCloseTo(0, 5);
  });

  it('grows in height and never exceeds the max width when wrapping', () => {
    const long = 'this label is definitely long enough that it has to wrap onto several lines';
    const l = layoutLabelOnPath([[0, 0], [400, 0]], 16, long);
    expect(l.width).toBeLessThanOrEqual(ARROW_LABEL_MAX_WIDTH);
    expect(l.wrapped).toContain('\n');
    expect(l.height).toBeGreaterThan(16 * 1.25);
  });

  it('is safe on a degenerate path', () => {
    const l = layoutLabelOnPath([], 16, 'x');
    expect(Number.isFinite(l.x)).toBe(true);
    expect(Number.isFinite(l.y)).toBe(true);
  });
});

describe('labelMaskRect', () => {
  it('inflates the label box by the mask padding on every side', () => {
    const r = labelMaskRect({ x: 100, y: 50, width: 80, height: 20 });
    expect(r.x).toBe(100 - ARROW_LABEL_MASK_PADDING);
    expect(r.y).toBe(50 - ARROW_LABEL_MASK_PADDING);
    expect(r.width).toBe(80 + 2 * ARROW_LABEL_MASK_PADDING);
    expect(r.height).toBe(20 + 2 * ARROW_LABEL_MASK_PADDING);
  });
});

describe('labelMaskRegion', () => {
  // The <mask> element's region defaults to -10%/-10%/120%/120% of the SVG VIEWPORT when
  // maskUnits="userSpaceOnUse". The canvas SVG has no viewBox and draws far outside its
  // viewport via overflow-visible, so that default clipped the arrow wherever it ran past
  // the viewport — masking away whole stretches of line, not just the label's footprint.
  it('fully contains the path bounds with margin on every side', () => {
    const bounds = { x: 1200, y: -800, width: 400, height: 900 };
    const r = labelMaskRegion(bounds);
    expect(r.x).toBeLessThan(bounds.x);
    expect(r.y).toBeLessThan(bounds.y);
    expect(r.x + r.width).toBeGreaterThan(bounds.x + bounds.width);
    expect(r.y + r.height).toBeGreaterThan(bounds.y + bounds.height);
  });

  it('contains bounds sitting at large negative canvas coordinates', () => {
    const bounds = { x: -5000, y: -4000, width: 100, height: 100 };
    const r = labelMaskRegion(bounds);
    expect(r.x).toBeLessThan(-5000);
    expect(r.y).toBeLessThan(-4000);
    expect(r.x + r.width).toBeGreaterThan(-4900);
    expect(r.y + r.height).toBeGreaterThan(-3900);
  });
});

describe('shouldGapPathForLabel', () => {
  it('gaps the path when the label is smaller than the arrow', () => {
    const mask = { x: 180, y: -10, width: 40, height: 20 };
    const bounds = { x: 0, y: -10, width: 400, height: 20 };
    expect(shouldGapPathForLabel(mask, bounds)).toBe(true);
  });

  it('skips the gap when the label covers the whole path, so the line never vanishes', () => {
    const mask = { x: -10, y: -20, width: 200, height: 60 };
    const bounds = { x: 0, y: 0, width: 40, height: 10 };
    expect(shouldGapPathForLabel(mask, bounds)).toBe(false);
  });
});
