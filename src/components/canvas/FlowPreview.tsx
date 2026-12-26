"use client";
import React, { useMemo } from 'react';
import { useFlowState } from '@/hooks/useFlowState';
import type { EditorBlock } from '@/data/store';
import { useCanvasStore } from './CanvasEngineContext';
import type { ArrowBinding, CanvasStyleExt } from '@/data/store.types';
import { resolvePoints } from '@/lib/geometry/resolvePoints';
import { buildArrowPaths } from '@/lib/geometry/arrowPath';
import { resolveBindingAt } from '@/lib/canvas/classifyBinding';
import { buildArrowBlock } from '@/lib/canvas/arrowCreate';
import { resolveArrowStroke, arrowDashArray } from '@/lib/canvas/arrowDraw';
import { DEFAULT_STROKE_WIDTH } from '@/lib/canvas/strokePresets';
import { ArrowGlyph } from './edges/ArrowGlyph';

interface FlowPreviewProps {
  canvasId: string;
  activeStyle: CanvasStyleExt;
  activeTool?: string;
  /** Binding captured when the stroke started on a shape (or one of its side dots). Passed as
   *  a ref because the stroke can start and the pointer can move without CanvasPage
   *  re-rendering; this component re-renders on every pointer move and reads the current value. */
  startBindingRef: { current: ArrowBinding | null };
  /** Shape the pointer is over right now — the end will bind to it if the next click lands there. */
  hoverBindTargetId?: string | null;
}

/**
 * The arrow under the cursor while it is being drawn.
 *
 * Deliberately not a hand-drawn approximation: it builds the block that a release would
 * create (buildArrowBlock) and renders it through the same geometry (resolvePoints +
 * buildArrowPaths) and the same glyph (ArrowGlyph) as a placed arrow. Anything the style
 * panel can set — width, colour, dashes, arrowheads, curved/elbow path — therefore previews
 * exactly as it will land.
 */
export const FlowPreview = ({ canvasId, activeStyle, activeTool, startBindingRef, hoverBindTargetId }: FlowPreviewProps) => {
  const isDrawing = useFlowState(s => s.isDrawing);
  const currentPath = useFlowState(s => s.currentPath);
  const mouse = useFlowState(s => s.mousePosition);
  const allBlocks = useCanvasStore(s => s.blocks);

  const canvasBlocks = useMemo(
    () => allBlocks.filter(b => b.canvasId === canvasId),
    [allBlocks, canvasId],
  );

  const preview = useMemo(() => {
    if (!isDrawing || currentPath.length === 0) return null;

    const tool = activeTool === 'line' ? 'line' : 'arrow';
    const hoverTarget = hoverBindTargetId ? canvasBlocks.find(b => b.id === hoverBindTargetId) : undefined;
    // Same classification the commit runs on release, so the preview snaps to the exact
    // point the arrow will attach to rather than a free-floating cursor position.
    const endBinding = hoverTarget ? resolveBindingAt([mouse.x, mouse.y], hoverTarget).binding : null;

    const fields = buildArrowBlock({
      activeStyle,
      tool,
      points: [...currentPath, [mouse.x, mouse.y]],
      startBinding: startBindingRef.current,
      endBinding,
    });

    const block = {
      id: '__arrow-preview__',
      type: 'shape',
      content: '',
      canvasId,
      x: 0, y: 0, width: 0, height: 0,
      ...fields,
    } as EditorBlock;

    const getBlockRect = (id: string) => {
      const b = canvasBlocks.find(x => x.id === id);
      return b ? { x: b.x ?? 0, y: b.y ?? 0, width: b.width ?? 280, height: b.height ?? 100 } : null;
    };

    return {
      paths: buildArrowPaths(block, resolvePoints(block, canvasBlocks), getBlockRect),
      stroke: resolveArrowStroke(activeStyle),
      strokeWidth: fields.canvasStyleExt.strokeWidth ?? DEFAULT_STROKE_WIDTH,
      dasharray: arrowDashArray(fields.canvasStyleExt.strokeStyle),
    };
  }, [isDrawing, currentPath, mouse, activeStyle, activeTool, canvasBlocks, canvasId, startBindingRef, hoverBindTargetId]);

  if (!preview) return null;

  return (
    <svg
      className="absolute inset-0 pointer-events-none w-full h-full overflow-visible"
      // Same layer as the rect/ellipse drawing preview. The old 100 lost to any canvas with
      // roughly nine blocks, because blocks sit at (zIndex + 10).
      style={{ zIndex: 4998 }}
    >
      <ArrowGlyph
        paths={preview.paths}
        stroke={preview.stroke}
        strokeWidth={preview.strokeWidth}
        dasharray={preview.dasharray}
      />
    </svg>
  );
};
