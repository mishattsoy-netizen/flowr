import { describe, it, expect } from 'vitest';
import { normalizeCornerRadii, roundedRectPath } from './roundedRect';

describe('roundedRect (per-corner radii, schema v3)', () => {
  it('clamps every corner to half the shorter side and rejects non-finite input', () => {
    expect(normalizeCornerRadii([200, -5, 10, Number.NaN], 100, 60)).toEqual([30, 0, 10, 0]);
  });

  it('emits an arc only for corners with a radius and closes the path', () => {
    const d = roundedRectPath(0, 0, 100, 50, [10, 10, 0, 0]);
    expect(d.startsWith('M 10 0 H 90')).toBe(true);
    expect((d.match(/ A /g) ?? []).length).toBe(2);
    expect(d.endsWith('Z')).toBe(true);
    // zero-radius corners meet at the sharp corner point
    expect(d).toContain('H 0 V 10');
  });

  it('all-zero radii degenerates to a sharp rectangle path', () => {
    expect(roundedRectPath(5, 6, 40, 20, [0, 0, 0, 0])).toBe('M 5 6 H 45 V 26 H 5 V 6 Z');
  });
});
