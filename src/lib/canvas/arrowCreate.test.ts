import { describe, it, expect } from 'vitest';
import { buildArrowBlock } from './arrowCreate';
import { resolvePoints } from '@/lib/geometry/resolvePoints';
import { buildArrowPaths } from '@/lib/geometry/arrowPath';
import { DEFAULT_STROKE_WIDTH, STROKE_WIDTH_PRESETS } from './strokePresets';
import { DEFAULT_ARROW_STROKE } from './arrowDraw';
import type { EditorBlock } from '@/data/store.types';

/** The block a stroke would be committed as, then its rendered geometry — exactly the pair of
 *  steps FlowPreview performs for the in-progress arrow, so these assertions cover both. */
function renderStroke(input: Parameters<typeof buildArrowBlock>[0], canvasBlocks: EditorBlock[] = []) {
  const fields = buildArrowBlock(input);
  const block = {
    id: 'arrow-1', type: 'shape', content: '', canvasId: 'canvas-1',
    x: 0, y: 0, width: 0, height: 0,
    ...fields,
  } as EditorBlock;
  return { fields, paths: buildArrowPaths(block, resolvePoints(block, canvasBlocks)) };
}

const SHAPE: EditorBlock = {
  id: 'shape-1', type: 'shape', shapeKind: 'rect', content: '', x: 100, y: 0, width: 80, height: 60,
} as EditorBlock;

describe('buildArrowBlock', () => {
  it('draws a default arrow with the thin preset, not a private fourth width', () => {
    // Regression: creation used to fall back to 1 while the panel highlighted thin (2), so the
    // placed arrow disagreed with both the panel and the preview.
    const { fields } = renderStroke({ activeStyle: {}, tool: 'arrow', points: [[0, 0], [50, 50]] });
    expect(fields.canvasStyleExt.strokeWidth).toBe(DEFAULT_STROKE_WIDTH);
    expect(fields.canvasStyleExt.strokeWidth).toBe(STROKE_WIDTH_PRESETS[0].width);
    expect(fields.canvasStyleExt.stroke).toBe(DEFAULT_ARROW_STROKE);
  });

  it('carries the thin/medium/bold preset through to the arrow and its head size', () => {
    const widths = STROKE_WIDTH_PRESETS.map(p => p.width);
    const heads = STROKE_WIDTH_PRESETS.map(p => renderStroke({
      activeStyle: { strokeWidth: p.width }, tool: 'arrow', points: [[0, 0], [100, 0]],
    }));

    expect(heads.map(h => h.fields.canvasStyleExt.strokeWidth)).toEqual(widths);
    // Arrowheads scale with the stroke, so a bolder arrow must not keep a thin arrow's head.
    expect(new Set(heads.map(h => h.paths.endHead?.d)).size).toBe(widths.length);
  });

  it('copies the panel path mode, so "curved" is no longer silently ignored', () => {
    const points: [number, number][] = [[0, 0], [100, 40], [200, 0]];
    const straight = renderStroke({ activeStyle: {}, tool: 'arrow', points });
    const curved = renderStroke({ activeStyle: { pathMode: 'curved' }, tool: 'arrow', points });

    expect(straight.fields.pathMode).toBeUndefined();
    expect(curved.fields.pathMode).toBe('curved');
    // The bug the user saw: the preview curved while the placed arrow was straight.
    expect(straight.paths.line).not.toMatch(/[Cc]/);
    expect(curved.paths.line).toMatch(/[Cc]/);
  });

  it('honours the elbow path mode', () => {
    const { fields, paths } = renderStroke({
      activeStyle: { pathMode: 'elbow' }, tool: 'arrow', points: [[0, 0], [200, 120]],
    });
    expect(fields.pathMode).toBe('elbow');
    // Orthogonal routing bends at a midpoint rather than running diagonally.
    expect(paths.line).toContain('100');
  });

  it('drops a bound end point and stores the binding instead', () => {
    const points: [number, number][] = [[110, 30], [300, 30]];
    const { fields } = renderStroke({
      activeStyle: {},
      tool: 'arrow',
      points,
      startBinding: { blockId: 'shape-1', fixedPoint: [10, 30], gap: 4 },
    }, [SHAPE]);

    expect(fields.startBinding).toEqual({ blockId: 'shape-1', fixedPoint: [10, 30], gap: 4 });
    expect(fields.points).toEqual([[300, 30]]);
  });

  it('resolves a bound start back onto the shape it is attached to', () => {
    const points: [number, number][] = [[110, 30], [300, 30]];
    const { paths } = renderStroke({
      activeStyle: {},
      tool: 'arrow',
      points,
      startBinding: { blockId: 'shape-1', fixedPoint: [10, 30], gap: 4 },
    }, [SHAPE]);

    // Attachment survives: the shaft starts at the shape, not at the stored free point.
    expect(paths.line.startsWith('M 110 30')).toBe(true);
  });

  it('gives a line tool no arrowhead', () => {
    const { fields, paths } = renderStroke({ activeStyle: {}, tool: 'line', points: [[0, 0], [80, 80]] });
    expect(fields.endArrowhead).toEqual({ type: 'none' });
    expect(paths.endHead).toBeNull();
    expect(paths.startHead).toBeNull();
  });

  it('produces a head for a default arrow', () => {
    const { paths } = renderStroke({ activeStyle: {}, tool: 'arrow', points: [[0, 0], [80, 80]] });
    expect(paths.startHead).toBeNull();
    expect(paths.endHead).not.toBeNull();
    expect(paths.endHead?.fill).toBe('stroke');
  });
});
