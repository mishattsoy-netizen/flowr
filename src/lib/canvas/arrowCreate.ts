import type { ArrowBinding, CanvasStyleExt } from '@/data/store.types';
import { buildArrowCreationFields } from './arrowDraw';

export type ArrowTool = 'arrow' | 'line';

export interface ArrowStrokeInput {
  activeStyle: CanvasStyleExt;
  tool: ArrowTool;
  /** Every point of the stroke captured so far, including the live mouse position. */
  points: [number, number][];
  startBinding?: ArrowBinding | null;
  endBinding?: ArrowBinding | null;
}

/**
 * The fields a newly drawn arrow or line is created with — one definition shared by the
 * commit path (CanvasPage) and the in-progress preview (FlowPreview). Both call this, so the
 * preview shows exactly the block that a release will create: same points, same bindings,
 * same arrowheads, same stroke width, same path mode.
 *
 * A bound end's point is dropped instead of stored: resolvePoints re-derives it from the
 * binding, which is what keeps the arrow attached when its shape moves.
 */
export function buildArrowBlock({ activeStyle, tool, points, startBinding, endBinding }: ArrowStrokeInput) {
  return {
    shapeKind: tool,
    startBinding: startBinding ?? undefined,
    endBinding: endBinding ?? undefined,
    points: points.slice(startBinding ? 1 : 0, points.length - (endBinding ? 1 : 0)),
    editMode: 'simple' as const,
    ...buildArrowCreationFields(activeStyle, tool),
  };
}
