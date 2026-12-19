import { describe, it, expect } from 'vitest';
import { resolveArrowStroke, buildArrowCreationFields, DEFAULT_ARROW_STROKE, constrainToAngle, arrowDashArray } from './arrowDraw';
import { DEFAULT_STROKE_WIDTH } from './strokePresets';
import type { CanvasStyleExt } from '@/data/store.types';

describe('resolveArrowStroke', () => {
  it('uses a real user-chosen colour', () => {
    expect(resolveArrowStroke({ stroke: '#3b82f6' })).toBe('#3b82f6');
  });

  it('falls back to the shared default when the stroke is transparent or unset', () => {
    // activeStyle initializes to 'transparent' (CanvasPage.tsx:151); using it directly
    // would create invisible arrows, which is why a hardcoded default existed at all.
    expect(resolveArrowStroke({ stroke: 'transparent' })).toBe(DEFAULT_ARROW_STROKE);
    expect(resolveArrowStroke({})).toBe(DEFAULT_ARROW_STROKE);
  });
});

describe('buildArrowCreationFields', () => {
  it('carries the style panel arrowheads onto the new arrow (the C1 bug)', () => {
    const active: CanvasStyleExt = {
      startArrowhead: { type: 'circle' },
      endArrowhead: { type: 'triangle' },
    };
    const fields = buildArrowCreationFields(active, 'arrow');
    expect(fields.startArrowhead).toEqual({ type: 'circle' });
    expect(fields.endArrowhead).toEqual({ type: 'triangle' });
  });

  it('defaults an arrow to a filled-triangle head and a line to none', () => {
    expect(buildArrowCreationFields({}, 'arrow').endArrowhead).toEqual({ type: 'filled-triangle' });
    expect(buildArrowCreationFields({}, 'arrow').startArrowhead).toEqual({ type: 'none' });
    expect(buildArrowCreationFields({}, 'line').endArrowhead).toEqual({ type: 'none' });
    expect(buildArrowCreationFields({}, 'line').startArrowhead).toEqual({ type: 'none' });
  });

  it('lets a user-set stroke survive creation (the C2 bug)', () => {
    const fields = buildArrowCreationFields({ stroke: '#3b82f6', strokeWidth: 3 }, 'arrow');
    expect(fields.canvasStyleExt.stroke).toBe('#3b82f6');
    expect(fields.canvasStyleExt.strokeWidth).toBe(3);
  });

  it('keeps arrows unfilled regardless of the active fill', () => {
    const fields = buildArrowCreationFields({ fill: '#ff0000', fillOpacity: 1 }, 'arrow');
    expect(fields.canvasStyleExt.fill).toBe('transparent');
    expect(fields.canvasStyleExt.fillOpacity).toBe(0);
  });

  it('defaults the stroke width to the thin preset the panel shows as selected', () => {
    expect(buildArrowCreationFields({}, 'arrow').canvasStyleExt.strokeWidth).toBe(DEFAULT_STROKE_WIDTH);
    expect(buildArrowCreationFields({ strokeWidth: 0 }, 'arrow').canvasStyleExt.strokeWidth).toBe(DEFAULT_STROKE_WIDTH);
  });

  it('carries the panel path mode onto the new arrow', () => {
    expect(buildArrowCreationFields({ pathMode: 'curved' }, 'arrow').pathMode).toBe('curved');
    expect(buildArrowCreationFields({ pathMode: 'elbow' }, 'arrow').pathMode).toBe('elbow');
    expect(buildArrowCreationFields({}, 'arrow').pathMode).toBeUndefined();
  });
});

describe('arrowDashArray', () => {
  it('matches the dash pattern the renderer draws for each stroke style', () => {
    expect(arrowDashArray('dashed')).toBe('6 4');
    expect(arrowDashArray('dotted')).toBe('2 3');
    expect(arrowDashArray('solid')).toBeUndefined();
    expect(arrowDashArray(undefined)).toBeUndefined();
  });
});

describe('constrainToAngle', () => {
  it('snaps a near-horizontal drag flat', () => {
    const [x, y] = constrainToAngle([0, 0], [100, 12]);
    expect(x).toBeCloseTo(100.7, 0);
    expect(y).toBeCloseTo(0, 5);
  });

  it('snaps a near-vertical drag upright', () => {
    const [x, y] = constrainToAngle([0, 0], [8, -100]);
    expect(x).toBeCloseTo(0, 5);
    expect(y).toBeCloseTo(-100.3, 0);
  });

  it('snaps to the 45 degree diagonal', () => {
    const [x, y] = constrainToAngle([0, 0], [100, 90]);
    expect(x).toBeCloseTo(y, 5);
    expect(x).toBeGreaterThan(0);
  });

  it('preserves the drag distance', () => {
    const from: [number, number] = [10, 10];
    const to: [number, number] = [110, 22];
    const [x, y] = constrainToAngle(from, to);
    const origDist = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const newDist = Math.hypot(x - from[0], y - from[1]);
    expect(newDist).toBeCloseTo(origDist, 5);
  });

  it('returns the origin unchanged for a zero-length drag', () => {
    expect(constrainToAngle([5, 5], [5, 5])).toEqual([5, 5]);
  });
});
