import { describe, it, expect } from 'vitest';
import { computeElbowWithStubs, computeRenderPoints, buildArrowPaths } from './arrowPath';

describe('arrowPath elbow with stubs and round corners', () => {
  const getBlockRect = (id: string) => {
    if (id === 'block1') return { x: 100, y: 100, width: 200, height: 100 };
    if (id === 'block2') return { x: 500, y: 300, width: 200, height: 100 };
    return null;
  };

  it('routes bound elbow arrows using stubs when both ends are bound with focus', () => {
    const block = {
      pathMode: 'elbow' as const,
      startBinding: { blockId: 'block1', focus: 0.25 }, // top side center
      endBinding: { blockId: 'block2', focus: 0.25 },   // top side center
    };

    const pts: [number, number][] = [[200, 100], [600, 300]];
    const renderPts = computeRenderPoints(block, pts, getBlockRect);

    expect(renderPts.length).toBeGreaterThan(2);
    expect(renderPts[0]).toEqual([200, 100]);
    expect(renderPts[renderPts.length - 1]).toEqual([600, 300]);
  });

  it('falls back to simple Z when either end is unbound or fixedPoint', () => {
    const block = {
      pathMode: 'elbow' as const,
      startBinding: { blockId: 'block1', fixedPoint: [10, 10] as [number, number] },
      endBinding: { blockId: 'block2', focus: 0.25 },
    };

    const pts: [number, number][] = [[110, 110], [600, 300]];
    const renderPts = computeRenderPoints(block, pts, getBlockRect);

    // Simple Z produces 4 points when not axis aligned
    expect(renderPts).toEqual([[110, 110], [355, 110], [355, 300], [600, 300]]);
  });

  it('renders Q-curves when roundCorners is true in elbow mode', () => {
    const block = {
      pathMode: 'elbow' as const,
      canvasStyleExt: { roundCorners: true },
      startBinding: { blockId: 'block1', focus: 0.25 },
      endBinding: { blockId: 'block2', focus: 0.25 },
    };

    const pts: [number, number][] = [[200, 100], [600, 300]];
    const paths = buildArrowPaths(block, pts, getBlockRect);

    // Quadratic bezier curves contain 'Q' commands for smooth rounded corners
    expect(paths.line).toContain('Q');
  });

  it('renders sharp corners when roundCorners is false in elbow mode', () => {
    const block = {
      pathMode: 'elbow' as const,
      canvasStyleExt: { roundCorners: false },
      startBinding: { blockId: 'block1', focus: 0.25 },
      endBinding: { blockId: 'block2', focus: 0.25 },
    };

    const pts: [number, number][] = [[200, 100], [600, 300]];
    const paths = buildArrowPaths(block, pts, getBlockRect);

    expect(paths.line).not.toContain('Q');
    expect(paths.line).toContain('L');
  });

  it('maintains a minimum 20px gap from all shape boundaries in elbow mode when passing adjacent offset shapes', () => {
    // Rect1: x: 100..300, y: 100..200 (bottom = 200)
    // Rect2: x: 320..420, y: 110..210 (bottom = 210) — extends 10px lower than Rect1
    const getOffsetBlockRect = (id: string) => {
      if (id === 'block1') return { x: 100, y: 100, width: 200, height: 100 };
      if (id === 'block2') return { x: 320, y: 110, width: 100, height: 100 };
      return null;
    };

    const block = {
      pathMode: 'elbow' as const,
      startBinding: { blockId: 'block1', side: 'bottom' as const },
      endBinding: { blockId: 'block2', side: 'right' as const },
    };

    const pts: [number, number][] = [[200, 200], [420, 160]];
    const renderPts = computeRenderPoints(block, pts, getOffsetBlockRect);

    // The horizontal segment passing under Rect2 must clear Rect2's bottom (210) by at least 20px (y >= 230)
    const horizSegmentY = renderPts[1][1];
    expect(horizSegmentY).toBeGreaterThanOrEqual(230);
  });
});

describe('arrowhead line trimming', () => {
  it('trims the line path so the stroke stops at the back notch of the outline arrowhead', () => {
    const block = {
      pathMode: 'straight' as const,
      endArrowhead: { type: 'triangle' as const },
      canvasStyleExt: { strokeWidth: 2 },
    };

    const pts: [number, number][] = [[0, 0], [100, 0]];
    const paths = buildArrowPaths(block, pts);

    expect(paths.endHead).not.toBeNull();
    expect(paths.endHead?.fill).toBe('none');
    // The line end should be trimmed back from x=100 so stroke stops at the back notch
    expect(paths.line).not.toContain('100.0');
    expect(paths.line).not.toContain('100 ');
  });

  it('runs the line into an open chevron instead of stopping short of it', () => {
    const block = {
      pathMode: 'straight' as const,
      endArrowhead: { type: 'arrow' as const },
      canvasStyleExt: { strokeWidth: 2 },
    };

    const pts: [number, number][] = [[0, 0], [100, 0]];
    const paths = buildArrowPaths(block, pts);

    expect(paths.endHead).not.toBeNull();
    expect(paths.endHead?.fill).toBe('none');
    // The chevron's rounded apex sits ~0.9 * strokeWidth back from the tip, so a trim of one
    // stroke width lets the shaft's cap meet it. Trimming by the head's length (the old
    // behaviour, ~6x stroke width) is what left the visible gap between head and tail.
    const nums = paths.line.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    expect(nums[nums.length - 2]).toBeGreaterThanOrEqual(100 - 2);
  });

  it('keeps an open chevron joined at bold widths too', () => {
    const block = {
      pathMode: 'straight' as const,
      endArrowhead: { type: 'arrow' as const },
      canvasStyleExt: { strokeWidth: 6 },
    };

    const paths = buildArrowPaths(block, [[0, 0], [100, 0]]);
    const nums = paths.line.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    // Old trim here was ~40 units; a bold chevron is 51 units long, so the shaft visibly
    // floated in mid-air.
    expect(nums[nums.length - 2]).toBeGreaterThanOrEqual(100 - 6);
  });

  it('trims the line path for curved and elbow modes so stroke stops before the head', () => {
    const curvedBlock = {
      pathMode: 'curved' as const,
      endArrowhead: { type: 'triangle' as const },
      canvasStyleExt: { strokeWidth: 2 },
    };

    const pts: [number, number][] = [[0, 0], [100, 100], [200, 200]];
    const curvedPaths = buildArrowPaths(curvedBlock, pts);
    expect(curvedPaths.line).not.toContain('200.0 200.0');

    const elbowBlock = {
      pathMode: 'elbow' as const,
      endArrowhead: { type: 'triangle' as const },
      canvasStyleExt: { strokeWidth: 2, roundCorners: true },
    };

    const elbowPaths = buildArrowPaths(elbowBlock, pts);
    expect(elbowPaths.line).not.toContain('200.0 200.0');
  });
});
