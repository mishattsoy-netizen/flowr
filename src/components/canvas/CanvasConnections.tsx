"use client";
import type { EditorBlock } from "@/data/store";
import { useCanvasStore } from './CanvasEngineContext';
import { useMemo } from "react";
import { VectorPath } from "./edges/VectorPath";
import { byZIndexAscending } from '@/lib/canvas/zOrder';

interface CanvasConnectionsProps {
  canvasId: string;
  selectedIds: Set<string>;
  onSelect: (id: string, addToSelection: boolean) => void;
  editingBlockId?: string | null;
  selectedPointIndex?: number | null;
  onDoubleClick?: (blockId: string, altKey?: boolean) => void;
  onPointSelect?: (index: number | null) => void;
  onBindingDragStart?: (blockId: string, end: 'start' | 'end', e: React.PointerEvent) => void;
  /** Body-drag of a bound arrow (detaches out-of-set bindings and moves it — see useDrag). */
  onDragStart?: (e: React.PointerEvent, block: EditorBlock) => void;
  activeTool?: string;
  viewportScale?: number;
  viewport?: { x: number; y: number; scale: number };
  /** Eraser tool: ids currently marked for deletion mid-gesture — rendered dimmed. */
  markedIds?: Set<string>;
  /** Drives the shape-outline glow highlight while a free (unbound) endpoint is being dragged
   * toward a bindable shape — same state useBindingDrag uses for rebinding an already-bound
   * endpoint, so both drag paths share one highlight. */
  setHoverBindTargetId?: (id: string | null, target?: EditorBlock | null, point?: [number, number]) => void;
}

export function CanvasConnections({ canvasId, selectedIds, onSelect, editingBlockId, selectedPointIndex, onDoubleClick, onPointSelect, onBindingDragStart, onDragStart, activeTool, viewportScale, viewport, markedIds, setHoverBindTargetId }: CanvasConnectionsProps) {
  const allBlocks = useCanvasStore(s => s.blocks);
  const blocks = useMemo(() => allBlocks.filter(b => b.canvasId === canvasId), [allBlocks, canvasId]);

  // ALL linear shapes render here, bound or not. A single render site matters: binding and
  // unbinding (endpoint rebind, drag-detach, freeze-on-delete) must never move an arrow to a
  // different DOM parent, or imperative drag code holding its cached <g> node goes stale
  // mid-gesture and the arrow visually freezes until the next commit.
  const linearShapes = useMemo(() =>
    blocks
      .filter(b =>
        b.type === 'shape' &&
        (b.shapeKind === 'arrow' || b.shapeKind === 'line' || b.shapeKind === 'freedraw')
      )
      .sort(byZIndexAscending),
    [blocks]
  );

  // A bound arrow's endpoint handles sit exactly on the shape's perimeter, underneath that
  // shape's own edge/resize strips: this layer is pinned at z-index 10 while a block's div is
  // (block.zIndex ?? 0) + 10, so any block with a non-zero z covers the handles — and at a tie,
  // blocks render later in the document and win anyway. Grabbing an endpoint moved the shape.
  //
  // Lifting the layer only while a linear shape is selected keeps the handles reachable exactly
  // when they're on screen, and reverts the moment nothing is selected. Deliberately NOT done by
  // splitting selected arrows into a second <svg>: that would move an arrow to a different DOM
  // parent when selection changes, which is the one thing the comment above forbids — useDrag
  // caches the <g> synchronously on pointerdown, before React re-renders, so a remount triggered
  // by that same click would leave it holding a stale node.
  const hasSelectedLinear = useMemo(
    () => linearShapes.some(b => selectedIds.has(b.id)),
    [linearShapes, selectedIds],
  );

  return (
    <svg
      className="absolute inset-0 pointer-events-none w-full h-full overflow-visible"
      // Below the floating panels (z-1500) and toolbar (z-2000), above every block.
      style={{ zIndex: hasSelectedLinear ? 1200 : 10 }}
    >
      {linearShapes.map(block => (
        <VectorPath key={block.id} block={block}
          selected={selectedIds.has(block.id)}
          showIndividualSelection={selectedIds.size <= 1}
          editing={editingBlockId === block.id}
          selectedPointIndex={editingBlockId === block.id ? selectedPointIndex : null}
          activeTool={activeTool}
          viewportScale={viewportScale}
          viewport={viewport}
          onSelect={onSelect}
          onDoubleClick={(altKey) => onDoubleClick?.(block.id, altKey)}
          onPointSelect={onPointSelect}
          onDragStart={onDragStart}
          onBindingDragStart={(end, e) => onBindingDragStart?.(block.id, end, e)}
          setHoverBindTargetId={setHoverBindTargetId}
          erasing={markedIds?.has(block.id)} />
      ))}
    </svg>
  );
}
