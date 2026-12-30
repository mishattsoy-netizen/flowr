"use client";

import { EditorBlock, generateId } from '@/data/store';
import { useCanvasStore, useCanvasEngineApi } from './CanvasEngineContext';
import { useEscapeClose, usePopupLayer } from '@/components/ui/menu';
import { cn } from '@/lib/utils';
import { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import type { CanvasTool } from './CanvasToolbar';
import { ResizeHandle, HandlePosition } from './ResizeHandle';
import { useDrag } from '@/hooks/useDrag';
import { buildArrowPaths } from '@/lib/geometry/arrowPath';
import { getCornerRadius, getDiamondSvgPath } from '@/lib/geometry/outline';
import { blockOutlineKind } from '@/lib/geometry/binding';
import { activeDragOffsets } from '@/lib/canvasDragState';
import { CanvasTextElement } from './CanvasTextElement';
import { textFontCss } from '@/lib/canvas/textFonts';
import { getBoundText, layoutLabelInShape, layoutLabelOnPath } from '@/lib/canvas/boundText';
import { labelColorForFill, effectiveLabelColor } from '@/lib/canvas/labelColor';
import { shadowCss } from '@/lib/canvas/effects';
import { resolveBlockFontFamily, resolveCanvasStyle } from '@/lib/canvas/tokenBindings';
import { resolvePoints } from '@/lib/geometry/resolvePoints';
import { computeRenderPoints } from '@/lib/geometry/arrowPath';
import { canvasSvgGroupForBlock } from '@/lib/canvas/canvasDom';

interface CanvasBlockProps {
  block: EditorBlock;
  activeTool?: CanvasTool;
  viewport: { x: number; y: number; scale: number };
  isSelected?: boolean;
  selectedIds?: Set<string>;
  onSelect?: (id: string, addToSelection: boolean, opts?: { deep?: boolean }) => void;
  onCommit?: () => void;
  snapWithObjects?: (x: number, y: number, w: number, h: number, excludeId: string) => { x: number; y: number; guides: { type: 'h' | 'v'; coord: number; start: number; end: number }[] };
  snapForResize?: (x: number, y: number, w: number, h: number, handle: string, excludeId: string) => { x: number; y: number; width: number; height: number; guides: { type: 'h' | 'v'; coord: number; start: number; end: number }[] };
  onContextMenu?: (e: React.MouseEvent, blockId: string) => void;
  hoveredFrameId?: string | null;
  onDragMove?: (dx: number, dy: number, e: PointerEvent) => void;
  bindHighlight?: boolean;
  /** Which single side-center dot (if any) the cursor is currently close enough to. Each dot
   * only renders when it matches this, instead of all 4 appearing together on whole-shape hover. */
  bindHoverDotSide?: 'top' | 'right' | 'bottom' | 'left' | null;
  onSideDotDown?: (side: 'top' | 'right' | 'bottom' | 'left', x: number, y: number) => void;
  forceEditing?: boolean;
  onEditingEnded?: () => void;
  onRequestLabelEdit?: (textBlockId: string) => void;
  /** Eraser tool: this block is currently marked for deletion mid-gesture — render dimmed. */
  erasing?: boolean;
}

const CORNER_ROTATE_ZONES = [
  { id: 'nw', cls: '-top-[24px] -left-[24px]', cursor: 'nw' },
  { id: 'ne', cls: '-top-[24px] -right-[24px]', cursor: 'ne' },
  { id: 'se', cls: '-bottom-[24px] -right-[24px]', cursor: 'se' },
  { id: 'sw', cls: '-bottom-[24px] -left-[24px]', cursor: 'sw' },
] as const;

const ROTATE_CURSORS: Record<'nw' | 'ne' | 'se' | 'sw', string> = {
  nw: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='%233b82f6' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8'/%3E%3Cpath d='M3 3v5h5'/%3E%3C/svg%3E") 9 9, pointer`,
  ne: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='%233b82f6' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8'/%3E%3Cpath d='M21 3v5h-5'/%3E%3C/svg%3E") 9 9, pointer`,
  se: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='%233b82f6' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16'/%3E%3Cpath d='M3 21v-5h5'/%3E%3C/svg%3E") 9 9, pointer`,
  sw: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='%233b82f6' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16'/%3E%3Cpath d='M21 21v-5h-5'/%3E%3C/svg%3E") 9 9, pointer`,
};

export function CanvasBlock({ block, activeTool, viewport, isSelected, selectedIds, onSelect, onCommit, snapWithObjects, snapForResize, onContextMenu, hoveredFrameId, onDragMove, bindHighlight, bindHoverDotSide, onSideDotDown, forceEditing, onEditingEnded, onRequestLabelEdit, erasing }: CanvasBlockProps) {

  const updateCanvasBlock = useCanvasStore(s => s.updateCanvasBlock);
  const updateCanvasBlocks = useCanvasStore(s => s.updateCanvasBlocks);
  const deleteCanvasBlock = useCanvasStore(s => s.deleteCanvasBlock);
  const engine = useCanvasEngineApi();


  const [isDraggingLocal, setIsDraggingLocal] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [isRotating, setIsRotating] = useState(false);
  const [size, setSize] = useState(() => ({ width: block?.width || 280, height: block?.height || undefined as number | undefined }));
  const [showMenu, setShowMenu] = useState(false);
  usePopupLayer(showMenu, () => setShowMenu(false));
  useEscapeClose(showMenu, () => setShowMenu(false));
  const [isEditing, setIsEditing] = useState(false);
  const [editingLabel, setEditingLabel] = useState(false);
  const [labelDraft, setLabelDraft] = useState('');
  const labelInputRef = useRef<HTMLInputElement>(null);

  const isNoteBlock = block?.type !== 'frame' && block?.type !== 'shape' && block?.type !== 'text';

  const containerRef = useRef<HTMLDivElement>(null);
  const finalPosRef = useRef({ x: block?.x || 0, y: block?.y || 0 });
  const finalSizeRef = useRef({ w: block?.width || 280, h: block?.height || 150 });

  const viewportRef = useRef(viewport);
  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);

  useLayoutEffect(() => {
    if (!isSelected) {
      // Deselecting while editing a text block unmounts CanvasTextElement's textarea
      // directly (no blur event fires), so replicate its empty-text-deletes-on-exit
      // behavior here rather than relying on onBlur.
      if (isEditing && block?.type === 'text' && !(block.content ?? '').trim()) {
        deleteCanvasBlock(block.id);
      }
      setIsEditing(false);
      setShowMenu(false);
    }
  }, [isSelected]);

  useEffect(() => {
    if (forceEditing) setIsEditing(true);
  }, [forceEditing]);

  // Sync from store when not interacting
  useEffect(() => {
    if (!isDraggingLocal && !isResizing && block) {
      setSize({ width: block.width || 280, height: block.height || undefined });
    }
  }, [block?.width, block?.height, isDraggingLocal, isResizing]);

  // Report actual height for connections
  const heightRef = useRef(block?.height || 0);
  useEffect(() => {
    heightRef.current = block?.height || 0;
  }, [block?.height]);

  useEffect(() => {
    if (!containerRef.current || !isNoteBlock || !block) return;
    let timeoutId: NodeJS.Timeout;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        const height = entry.contentRect.height;
        // Only update store if it significantly differs, we are not dragging, resizing, or editing
        if (Math.abs(heightRef.current - height) > 4) {
          clearTimeout(timeoutId);
          timeoutId = setTimeout(() => {
            if (!isDraggingLocal && !isResizing && !isEditing) {
              updateCanvasBlock(block.id, { height });
            }
          }, 150);
        }
      }
    });
    observer.observe(containerRef.current);
    return () => {
      observer.disconnect();
      clearTimeout(timeoutId);
    };
  }, [block?.id, isDraggingLocal, isResizing, isEditing, updateCanvasBlock, isNoteBlock]);

  const { startDrag } = useDrag({
    canvasId: block.canvasId ?? '',
    viewportRef,
    blocks: [],
    selectedIds: selectedIds || new Set(),
    snapWithObjects,
    updateCanvasBlocks,
    onCommit: () => {
      setIsDraggingLocal(false);
      onCommit?.();
    },
    onDragMove,
    // Alt+drag duplicate: leave a stationary copy behind (offset 0), drag continues to move
    // the originals — see useDrag's onAltDuplicate doc comment for why. Selection intentionally
    // stays on the originals (matching CanvasPage's group-overlay drag path), so no onSelect call.
    onAltDuplicate: (ids) => {
      if (ids.length === 0) return;
      engine.getState().duplicateBlocks(ids, { dx: 0, dy: 0 });
    },
  });

  // --- BOUND LABEL LAYOUT ---
  // A bound label is a text block whose containerId points at a shape or arrow; its
  // position/size are derived from the container every render rather than stored on
  // itself, so moving/resizing the container automatically carries the label along.
  const allBlocksForLabel = useCanvasStore(s => s.blocks);
  const isBoundLabel = block?.type === 'text' && !!block?.containerId;
  const labelContainer = isBoundLabel ? allBlocksForLabel.find(b => b.id === block.containerId) : undefined;
  const isArrowContainer = !!labelContainer?.points && ['arrow', 'line'].includes(labelContainer?.shapeKind || '');

  let labelLayout: { x: number; y: number; width: number; height: number; wrapped: string; containerGrowsTo?: number } | null = null;
  if (isBoundLabel && labelContainer && block) {
    if (isArrowContainer) {
      // Must match what VectorPath strokes, not the raw endpoints: an elbow arrow's rendered
      // route has a different midpoint from the straight line between its ends, so using
      // resolvePoints here put the text somewhere the gap in the line wasn't.
      const resolved = resolvePoints(labelContainer, allBlocksForLabel);
      const rendered = computeRenderPoints(
        labelContainer,
        resolved,
        (id: string) => {
          const b = allBlocksForLabel.find(x => x.id === id);
          return b ? { x: b.x ?? 0, y: b.y ?? 0, width: b.width ?? 280, height: b.height ?? 100 } : null;
        },
      );
      labelLayout = layoutLabelOnPath(rendered, block.fontSize ?? 16, block.content ?? '', resolveBlockFontFamily(block));
    } else {
      labelLayout = layoutLabelInShape(labelContainer, block.fontSize ?? 20, block.content ?? '', { fontFamily: resolveBlockFontFamily(block), verticalAlign: block.verticalAlign, align: block.textAlign });
    }
  }

  // Grow the container vertically when the wrapped label no longer fits — one-directional
  // (never shrinks) so it converges: once height === containerGrowsTo, neededH > ch is false.
  useLayoutEffect(() => {
    if (labelLayout?.containerGrowsTo != null && labelContainer && Math.abs((labelContainer.height ?? 0) - labelLayout.containerGrowsTo) > 0.5) {
      updateCanvasBlock(labelContainer.id, { height: labelLayout.containerGrowsTo });
    }
  }, [labelLayout?.containerGrowsTo, labelContainer?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!block) return null;

  // --- DRAG ---
  const handlePointerDown = (e: React.PointerEvent) => {
    if (isEditing) return;
    if (isResizing) return;
    // Bound labels aren't independently draggable — pointer events pass through to the
    // container underneath (handled by not stopping propagation / bailing before drag start).
    if (isBoundLabel) return;

    const isInput = (e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'TEXTAREA' || (e.target as HTMLElement).isContentEditable;

    const canMove = activeTool === 'move' || activeTool === 'select';
    const isAlreadySelected = selectedIds?.has(block.id) ?? false;
    const isDeep = e.metaKey || e.ctrlKey;
    // Scale tool (S7): clicks only select the layer (no drag); scaling happens on the overlay handles.
    const scaleTool = activeTool === 'scale';
    const canSelect = canMove || scaleTool;
    if (!isInput && canSelect && (!isAlreadySelected || block.groupId || isDeep)) {
      onSelect?.(block.id, e.shiftKey, isDeep ? { deep: true } : undefined);
    }

    if (scaleTool) {
      if (!isInput) e.stopPropagation();
      return;
    }
    if (!canMove) return;
    if (e.button !== 0) return;

    e.stopPropagation();
    setIsDraggingLocal(true);
    setShowMenu(false);

    // If was selected and clicked without distinct drag movement, handlePointerUp inside useDrag checks it,
    // but we can also trigger select here.
    startDrag(e, block);
  };

  // --- RESIZE ---
  const handleResizeStart = useCallback((handle: HandlePosition, e: React.PointerEvent) => {
    setIsResizing(true);
    onSelect?.(block.id, false);

    let lastUpdate = 0;
    const startX = e.clientX;
    const startY = e.clientY;
    const startPos = { x: block.x || 0, y: block.y || 0 };
    const startSize = { w: block.width || 280, h: block.height || 150 };

    // Cache related connection paths once at resize start (highly optimized)
    const labelEl = containerRef.current?.querySelector('.dimension-label');
    const gEl = canvasSvgGroupForBlock(block.id);
    const rectEl = gEl?.querySelector('rect');
    const ellipseEl = gEl?.querySelector('ellipse');
    const polygonEl = gEl?.querySelector('polygon');
    const isDiamond = block.shapeKind === 'diamond';
    const isLine = block.shapeKind === 'line';
    const shapePathEl = (isDiamond || isLine) ? gEl?.querySelector('path') : null;

    // Arrows bound to THIS block: their endpoints slide along the outline as it resizes,
    // so re-resolve them against the live geometry every frame (same resolution + path
    // code as the React renderer, so mid-resize and post-commit visuals are identical).
    const resizeBlocks = engine.getState().blocks;
    const boundArrowBlocks = resizeBlocks.filter(b =>
      (b.shapeKind === 'arrow' || b.shapeKind === 'line') &&
      (b.startBinding?.blockId === block.id || b.endBinding?.blockId === block.id)
    );
    const cachedBoundArrowPaths = boundArrowBlocks.map(arrow => ({
      block: arrow,
      lineEls: Array.from(document.querySelectorAll<SVGPathElement>(`path[data-block-id="${arrow.id}"]`)),
      startHeadEl: document.querySelector<SVGPathElement>(`path[data-arrowhead-start="${arrow.id}"]`),
      endHeadEl: document.querySelector<SVGPathElement>(`path[data-arrowhead-end="${arrow.id}"]`),
    }));

    const handlePointerMove = (moveEvent: PointerEvent) => {
      let dx = (moveEvent.clientX - startX) / viewport.scale;
      let dy = (moveEvent.clientY - startY) / viewport.scale;

      const isCorner = handle.length === 2;
      const isShiftPressed = moveEvent.shiftKey;
      const isAltPressed = moveEvent.altKey;

      if (isAltPressed) {
        dx *= 2;
        dy *= 2;
      }

      let newX = startPos.x;
      let yNew = startPos.y; // using local temp to avoid duplicate name collision if necessary
      let newY = startPos.y;
      let newW = startSize.w;
      let newH = startSize.h;

      // Horizontal
      if (handle.includes('w')) { newX = startPos.x + dx; newW = startSize.w - dx; }
      if (handle.includes('e') || handle === 'e') { newW = startSize.w + dx; }

      // Vertical
      if (handle.includes('n') && handle !== 'ne' && handle !== 'nw') { newY = startPos.y + dy; newH = startSize.h - dy; }
      if (handle === 'nw' || handle === 'ne' || handle === 'n') { newY = startPos.y + dy; newH = startSize.h - dy; }
      if (handle.includes('s') || handle === 's') { newH = startSize.h + dy; }

      // Clamp minimums (text auto-sizes via fontSize, so it gets a much smaller floor)
      const isTextBlock = block.type === 'text';
      const minW = isTextBlock ? 10 : 60;
      const minH = isTextBlock ? 10 : 40;
      if (newW < minW) { newW = minW; newX = startPos.x + startSize.w - minW; }
      if (newH < minH) { newH = minH; newY = startPos.y + startSize.h - minH; }

      // Snapping during resize
      let snapResult = { x: newX, y: newY, width: newW, height: newH, guides: [] as any[] };
      if (snapForResize && !isAltPressed) {
        snapResult = snapForResize(newX, newY, newW, newH, handle, block.id);
        newX = snapResult.x;
        newY = snapResult.y;
        newW = snapResult.width;
        newH = snapResult.height;
      }

      // Enforce aspect ratio lock (Shift-key corner resize or persistent lock)
      const aspectRatioLocked = block.canvasStyleExt?.aspectRatioLocked ?? false;
      if ((isShiftPressed && isCorner) || aspectRatioLocked) {
        const ratio = startSize.w / startSize.h;
        const rawDw = newW - startSize.w;
        const rawDh = newH - startSize.h;

        let targetW = newW;
        let targetH = newH;

        if (Math.abs(rawDw) > Math.abs(rawDh * ratio)) {
          targetW = newW;
          targetH = targetW / ratio;
        } else {
          targetH = newH;
          targetW = targetH * ratio;
        }

        // Clamp minimum size and enforce aspect ratio
        if (targetW < minW) {
          targetW = minW;
          targetH = targetW / ratio;
        }
        if (targetH < minH) {
          targetH = minH;
          targetW = targetH * ratio;
        }

        if (handle === 'se' || handle === 'e' || handle === 's') {
          newW = targetW;
          newH = targetH;
        } else if (handle === 'sw' || handle === 'w') {
          newW = targetW;
          newH = targetH;
          newX = (startPos.x + startSize.w) - newW;
        } else if (handle === 'ne' || handle === 'n') {
          newW = targetW;
          newH = targetH;
          newY = (startPos.y + startSize.h) - newH;
        } else if (handle === 'nw') {
          newW = targetW;
          newH = targetH;
          newX = (startPos.x + startSize.w) - newW;
          newY = (startPos.y + startSize.h) - newH;
        }
      }

      if (isAltPressed) {
        newX = startPos.x + startSize.w / 2 - newW / 2;
        newY = startPos.y + startSize.h / 2 - newH / 2;
      }

      finalPosRef.current = { x: newX, y: newY };
      finalSizeRef.current = { w: newW, h: newH };

      // Update DOM directly for buttery smoothness (no react renders)
      const container = containerRef.current;
      if (container) {
        container.style.left = `${newX}px`;
        container.style.top = `${newY}px`;
        container.style.width = `${newW}px`;
        container.style.height = `${newH}px`;
      }

      // Update the dimension label text directly in DOM
      if (labelEl) {
        labelEl.textContent = `${Math.round(newW)} × ${Math.round(newH)}`;
      }

      // Update SVG shape element directly in DOM
      if (rectEl) {
        rectEl.setAttribute('x', String(newX));
        rectEl.setAttribute('y', String(newY));
        rectEl.setAttribute('width', String(newW));
        rectEl.setAttribute('height', String(newH));
        const r = getCornerRadius(block.canvasStyleExt?.roundCorners, newW, newH);
        rectEl.setAttribute('rx', String(r));
        rectEl.setAttribute('ry', String(r));
      }
      if (ellipseEl) {
        ellipseEl.setAttribute('cx', String(newX + newW / 2));
        ellipseEl.setAttribute('cy', String(newY + newH / 2));
        ellipseEl.setAttribute('rx', String(newW / 2));
        ellipseEl.setAttribute('ry', String(newH / 2));
      }
      if (polygonEl) {
        polygonEl.setAttribute('points', `${newX + newW / 2},${newY} ${newX + newW},${newY + newH / 2} ${newX + newW / 2},${newY + newH} ${newX},${newY + newH / 2}`);
      }
      if (shapePathEl) {
        if (isDiamond) {
          const r = getCornerRadius(block.canvasStyleExt?.roundCorners, newW, newH);
          shapePathEl.setAttribute('d', getDiamondSvgPath(newX, newY, newW, newH, r));
        } else if (isLine) {
          shapePathEl.setAttribute('d', `M ${newX} ${newY} L ${newX + newW} ${newY + newH}`);
        }
      }

      // Render guides
      const guidesContainer = document.getElementById('canvas-snap-guides');
      if (guidesContainer) {
        if (snapResult.guides && snapResult.guides.length > 0) {
          guidesContainer.innerHTML = snapResult.guides.map(g => {
            if (g.type === 'v') {
              return `<line x1="${g.coord}" y1="${g.start}" x2="${g.coord}" y2="${g.end}" class="snap-guide-line" stroke="#ec4899" stroke-width="1.5" opacity="0.8" />`;
            } else {
              return `<line x1="${g.start}" y1="${g.coord}" x2="${g.end}" y2="${g.coord}" class="snap-guide-line" stroke="#ec4899" stroke-width="1.5" opacity="0.8" />`;
            }
          }).join('');
        } else {
          guidesContainer.innerHTML = '';
        }
      }

      // Update active drag offsets for connection lines so they track resizing anchor points
      const currentDX = newX - startPos.x;
      const currentDY = newY - startPos.y;
      activeDragOffsets.set(block.id, {
        dx: currentDX,
        dy: currentDY,
        startX: startPos.x,
        startY: startPos.y,
        resizeX: newX,
        resizeY: newY,
        resizeW: newW,
        resizeH: newH,
      });

      // Live-update arrows bound to this block against the resized geometry.
      if (cachedBoundArrowPaths.length > 0) {
        const movedBlocks = resizeBlocks.map(b =>
          b.id === block.id ? { ...b, x: newX, y: newY, width: newW, height: newH } : b
        );
        cachedBoundArrowPaths.forEach(({ block: arrow, lineEls, startHeadEl, endHeadEl }) => {
          const pts = resolvePoints(arrow, movedBlocks);
          const getBlockRect = (blockId: string) => {
            const b = movedBlocks.find(b => b.id === blockId);
            if (!b) return null;
            return { x: b.x ?? 0, y: b.y ?? 0, width: b.width ?? 280, height: b.height ?? 100 };
          };
          const paths = buildArrowPaths(arrow, pts, getBlockRect);
          if (paths.line) lineEls.forEach(el => el.setAttribute('d', paths.line));
          if (startHeadEl && paths.startHead) startHeadEl.setAttribute('d', paths.startHead.d);
          if (endHeadEl && paths.endHead) endHeadEl.setAttribute('d', paths.endHead.d);
        });
      }
    };

    const handlePointerUp = () => {
      setIsResizing(false);
      activeDragOffsets.delete(block.id);

      const guidesContainer = document.getElementById('canvas-snap-guides');
      if (guidesContainer) {
        guidesContainer.innerHTML = '';
      }

      // Update local state size too to match
      setSize({ width: finalSizeRef.current.w, height: finalSizeRef.current.h });

      if (block.type === 'text' && (handle === 'w' || handle === 'e')) {
        // Side handles on a text block switch it to FIXED WIDTH at the dragged width (S5):
        // the text wraps at that width and only grows taller.
        updateCanvasBlock(block.id, {
          x: finalPosRef.current.x,
          y: finalPosRef.current.y,
          width: Math.max(40, finalSizeRef.current.w),
          fixedWidth: true,
        });
      } else if (block.type === 'text') {
        // Text auto-sizes from fontSize/content, so corner-resize scales the font instead
        // of committing raw width/height (which CanvasTextElement's measure effect would
        // immediately overwrite anyway).
        const oldW = startSize.w || 1;
        const scaleFactor = finalSizeRef.current.w / oldW;
        const newFontSize = Math.max(8, Math.round((block.fontSize ?? 20) * scaleFactor));
        updateCanvasBlock(block.id, {
          x: finalPosRef.current.x,
          y: finalPosRef.current.y,
          fontSize: newFontSize,
        });
      } else {
        // Commit to store using refs to avoid stale closure
        updateCanvasBlock(block.id, {
          x: finalPosRef.current.x,
          y: finalPosRef.current.y,
          width: finalSizeRef.current.w,
          height: finalSizeRef.current.h,
        });
      }
      onCommit?.();
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
    };

    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
  }, [block.id, block.x, block.y, block.width, block.height, viewport.scale, updateCanvasBlock, onSelect, onCommit]);

  const handleRotateStart = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    setIsRotating(true);
    let lastUpdate = 0;

    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const initialStyle = block.canvasStyleExt ?? {};
    const initialDeg = initialStyle.rotation ?? 0;
    let currentDeg = initialDeg;

    const startVx = e.clientX - centerX;
    const startVy = e.clientY - centerY;
    const startAngleRad = Math.atan2(startVy, startVx);

    requestAnimationFrame(() => {
      const labelEl = containerRef.current?.querySelector('.rotation-label');

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const vx = moveEvent.clientX - centerX;
        const vy = moveEvent.clientY - centerY;
        const currentAngleRad = Math.atan2(vy, vx);

        let deltaRad = currentAngleRad - startAngleRad;
        let deltaDeg = (deltaRad * 180) / Math.PI;

        let deg = initialDeg + deltaDeg;

        if (moveEvent.shiftKey) {
          deg = Math.round(deg / 22.5) * 22.5;
        }
        deg = (deg % 360 + 360) % 360;
        if (deg > 180) deg -= 360;
        const roundedDeg = Math.round(deg);
        currentDeg = roundedDeg;

        const nodes = document.querySelectorAll(`[id="${block.id}"]`);
        nodes.forEach(node => {
          if (node instanceof HTMLElement || node instanceof SVGElement) {
            node.style.transform = `rotate(${roundedDeg}deg)`;
          }
        });

        if (labelEl) {
          labelEl.textContent = `${roundedDeg}°`;
        }

        activeDragOffsets.set(block.id, {
          dx: 0,
          dy: 0,
          rotation: roundedDeg
        });

      };

      const handlePointerUp = () => {
        setIsRotating(false);
        activeDragOffsets.delete(block.id);
        document.removeEventListener('pointermove', handlePointerMove);
        document.removeEventListener('pointerup', handlePointerUp);

        updateCanvasBlock(block.id, {
          canvasStyleExt: {
            ...initialStyle,
            rotation: currentDeg,
          },
        });
        if (onCommit) onCommit();
      };

      document.addEventListener('pointermove', handlePointerMove);
      document.addEventListener('pointerup', handlePointerUp);
    });
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (onContextMenu) {
      onContextMenu(e, block.id);
    } else {
      setShowMenu(true);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    // When block is in a group and part of a multi-selection, double-click should
    // select individual (already handled by pointerdown) instead of entering text edit
    if (block.groupId && selectedIds && selectedIds.has(block.id) && selectedIds.size > 1) {
      e.stopPropagation();
      return;
    }
    if (block.type === 'text') {
      e.stopPropagation();
      setIsEditing(true);
      return;
    }
    if (block.type === 'shape' && !['line', 'arrow', 'freedraw'].includes(block.shapeKind || '')) {
      // Double-clicking a shape creates-or-edits its bound (centered, wrapping) label,
      // exactly like Excalidraw — replaces the old plain in-shape textarea.
      e.stopPropagation();
      const blocks = engine.getState().blocks;
      const existing = getBoundText(block.id, blocks);
      if (existing) { onRequestLabelEdit?.(existing.id); return; }
      const id = generateId();
      engine.getState().addCanvasBlock({
        id, type: 'text', content: '', canvasId: block.canvasId, containerId: block.id,
        x: (block.x ?? 0) + (block.width ?? 0) / 2, y: (block.y ?? 0) + (block.height ?? 0) / 2,
        width: 20, height: 26, fontSize: 20, textAlign: 'center',
        // Contrast: default light shape fill (#e8e8e1) needs dark text, not the light default.
        canvasStyleExt: { stroke: labelColorForFill(resolveCanvasStyle(block.canvasStyleExt).fill, block.canvasStyleExt?.fillOpacity) },
      });
      onRequestLabelEdit?.(id);
    }
  };

  const HANDLES: HandlePosition[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const [isHovered, setIsHovered] = useState(false);



  return (
    <div
      ref={containerRef}
      id={block.id}
      data-block-type={block.type}
      className={cn(
        "absolute group",
        isDraggingLocal && "z-[3000] opacity-90",
        isResizing && "z-[3000]",
        !isDraggingLocal && !isResizing && (block.type === 'frame' ? "z-0" : "z-10"),
        false && "", // reserved for hover indicator
        block.type === 'frame' && cn(
          "min-w-[120px] min-h-[80px]",
          "overflow-visible"
        ),
        false && "" // reserved for context menu ring
      )}
      style={{
        left: labelLayout ? labelLayout.x : (block.x || 0),
        top: labelLayout ? labelLayout.y : (block.y || 0),
        width: labelLayout ? labelLayout.width : size.width,
        height: labelLayout ? labelLayout.height : size.height,
        zIndex: (block.zIndex ?? 0) + ((isSelected || isDraggingLocal || isResizing) ? 1000 : (block.type === 'frame' ? 2 : 10)),
        // Shapes apply canvasStyleExt.opacity on their SVG layer; every other block type
        // (text, bound labels, frames, media) honours it here so Layers eye/hide works.
        opacity: erasing ? 0.3 : (block.type === 'shape' ? undefined : (block.canvasStyleExt?.opacity ?? 1)),
        // Bound labels pass pointer events through to the container underneath, except
        // while actively editing (so the caret/textarea remains interactive).
        // Frames do the same: the root div spans the whole section, and if it stayed
        // interactive it would eat every click on members inside — only the border strips,
        // label, and handles (each explicitly pointer-events-auto) form the click surface.
        pointerEvents: (isBoundLabel && !isEditing) || block.type === 'frame' || block.canvasStyleExt?.locked ? 'none' : undefined,
        transform: (() => {
          // During drag, return undefined so React leaves useDrag's translate3d intact.
          if (isDraggingLocal) return undefined;
          const rotation = block.canvasStyleExt?.rotation ?? 0;
          const flipH = block.canvasStyleExt?.flipH ? ' scaleX(-1)' : '';
          const flipV = block.canvasStyleExt?.flipV ? ' scaleY(-1)' : '';
          // Return '' (not undefined) so React explicitly clears any residual translate after drop
          return (rotation || flipH || flipV) ? `rotate(${rotation}deg)${flipH}${flipV}` : '';
        })(),
        transformOrigin: 'center',
      }}
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
      onPointerDown={handlePointerDown}
      onContextMenu={handleContextMenu}
      onDoubleClick={handleDoubleClick}
    >
      {/* Corner rotation trigger zones (Figma-style) — drag near outer corners to rotate */}
      {!isBoundLabel && !(block.type === 'shape' && ['line', 'arrow', 'freedraw'].includes(block.shapeKind || '')) && (() => {
        const showRotate = isSelected && (!selectedIds || selectedIds.size <= 1) && !bindHighlight;
        return (
          <div
            className={cn(
              "absolute inset-0 pointer-events-none z-[195]",
              isDraggingLocal || isResizing ? "transition-none" : "transition-opacity duration-150 ease-out"
            )}
            style={{
              opacity: showRotate ? 1 : 0,
            }}
          >
            {CORNER_ROTATE_ZONES.map(({ id, cls, cursor }) => (
              <div
                key={id}
                className={cn(
                  "absolute w-6 h-6 z-[195]",
                  cls
                )}
                style={{
                  cursor: ROTATE_CURSORS[cursor],
                  pointerEvents: showRotate ? 'auto' : 'none',
                }}
                onPointerDown={handleRotateStart}
              />
            ))}
          </div>
        );
      })()}

      {/* Sharp-corner selection outline sitting exactly 1px outside of the block/shape boundary.
          Hidden when arrow/line tool hovers to show bind dots instead of selection chrome. */}
      {!isBoundLabel && (() => {
        const showOutline = (!selectedIds || selectedIds.size <= 1) && (isSelected || isDraggingLocal || isResizing) && !bindHighlight;
        return (
          <div
            className={cn(
              "absolute -inset-[1px] border border-[var(--brand-blue)] pointer-events-none rounded-none z-[190]",
              isDraggingLocal || isResizing ? "transition-none" : "transition-opacity duration-150 ease-out"
            )}
            style={{ opacity: showOutline ? 1 : 0 }}
          />
        );
      })()}

      {/* Edge drag trigger — for frames this must NOT be a full-area overlay: sections select
          via their border/label only, so clicks over the interior reach members underneath.
          Render four thin edge strips instead of one full -inset-1 fill. */}
      {!isEditing && !isBoundLabel && block.type !== 'frame' && (
        <div className={`canvas-block-edge absolute -inset-1 ${activeTool === 'select' || activeTool === 'move' ? 'cursor-move' : activeTool === 'arrow' || activeTool === 'line' ? 'cursor-pointer' : 'cursor-crosshair'}`} />
      )}
      {!isEditing && !isBoundLabel && block.type === 'frame' && (() => {
        const stripCursor = activeTool === 'select' || activeTool === 'move' ? 'cursor-move' : activeTool === 'arrow' || activeTool === 'line' ? 'cursor-pointer' : 'cursor-crosshair';
        // pointer-events-auto: the frame root is pointer-events-none, so its click surface
        // must be re-enabled explicitly on the strips.
        const stripCls = `canvas-block-edge absolute pointer-events-auto ${stripCursor}`;
        return (
          <>
            <div className={`${stripCls} -top-1 left-0 right-0 h-2`} />
            <div className={`${stripCls} -bottom-1 left-0 right-0 h-2`} />
            <div className={`${stripCls} -left-1 top-0 bottom-0 w-2`} />
            <div className={`${stripCls} -right-1 top-0 bottom-0 w-2`} />
          </>
        );
      })()}

      {/* Resize handles (hidden during multi-selection, visible when single-selected/hovered/resizing).
          Text blocks auto-size, so only corner handles are shown (scaling fontSize on drag);
          edge handles (n/e/s/w) don't make sense for them and are hidden. Bound labels are
          never independently resizable — they size themselves from the container + content. */}
      {!isBoundLabel && !isEditing && (() => {
        const showHandles = ((isSelected && (!selectedIds || selectedIds.size <= 1)) || isResizing) && !bindHighlight && activeTool !== 'scale';
        return (
          <div
            className={cn(
              "absolute inset-0 pointer-events-none z-[200]",
              isDraggingLocal || isResizing ? "transition-none" : "transition-opacity duration-150 ease-out"
            )}
            style={{
              opacity: showHandles ? 1 : 0,
            }}
          >
            {HANDLES
              .filter(h => block.type !== 'text' || h.length === 2)
              .map(h => (
                <ResizeHandle key={h} position={h} onResizeStart={handleResizeStart} isSelected={isSelected} />
              ))}
          </div>
        );
      })()}

      {/* Regular hover outline: a dimmed blue trace of the shape silhouette when hovered */}
      {!isBoundLabel && !(block.type === 'shape' && ['line', 'arrow', 'freedraw'].includes(block.shapeKind || '')) && (() => {
        const w = size.width, h = size.height || containerRef.current?.offsetHeight || 100;
        const kind = blockOutlineKind(block);
        const cornerRadius = (kind === 'rect' || kind === 'diamond') ? getCornerRadius(block.canvasStyleExt?.roundCorners, w, h) : 0;
        const showRegularHover = isHovered && !isSelected && !bindHighlight;
        return (
          <div
            className="absolute inset-0 pointer-events-none z-[90]"
            style={{
              opacity: showRegularHover ? 1 : 0,
              transition: 'opacity 150ms ease-out',
            }}
          >
            <svg
              className="absolute -inset-0 pointer-events-none overflow-visible"
              width={w} height={h}
            >
              {kind === 'ellipse' && (
                <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} fill="none" stroke="var(--brand-blue)" strokeWidth={1} opacity={0.75} />
              )}
              {kind === 'diamond' && (
                <path d={getDiamondSvgPath(0, 0, w, h, cornerRadius)} fill="none" stroke="var(--brand-blue)" strokeWidth={1} opacity={0.75} />
              )}
              {kind === 'rect' && (
                <rect x={0} y={0} width={w} height={h} rx={cornerRadius} ry={cornerRadius} fill="none" stroke="var(--brand-blue)" strokeWidth={1} opacity={0.75} />
              )}
            </svg>
          </div>
        );
      })()}

      {/* Bind highlight: a SOLID BLUE trace of the shape's own outline (not a generic
          bounding box) while an arrow endpoint is being aimed at it — either drawing a new
          connection or dragging an existing endpoint onto it. Traced with the same outline
          geometry used for hit-testing (blockOutlineKind + getCornerRadius) so it always
          matches the real silhouette: rounded/sharp rect, ellipse, or diamond. Alongside it,
          the 4 side-center dots light up individually on cursor proximity for quick
          side-midpoint connections while the arrow/line tool is active. */}
      {(bindHighlight || activeTool === 'arrow' || activeTool === 'line') && (() => {
        const w = size.width, h = size.height || containerRef.current?.offsetHeight || 100;
        const kind = blockOutlineKind(block);
        const cornerRadius = (kind === 'rect' || kind === 'diamond') ? getCornerRadius(block.canvasStyleExt?.roundCorners, w, h) : 0;
        return (
          <div
            className="absolute inset-0 pointer-events-none z-[95]"
            style={{
              opacity: bindHighlight ? 1 : 0,
              transition: 'opacity 150ms ease-out',
            }}
          >
            <svg
              className="absolute -inset-0 pointer-events-none overflow-visible"
              width={w} height={h}
            >
              {kind === 'ellipse' && (
                <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} fill="none" stroke="var(--brand-blue)" strokeWidth={2} />
              )}
              {kind === 'diamond' && (
                <path d={getDiamondSvgPath(0, 0, w, h, cornerRadius)} fill="none" stroke="var(--brand-blue)" strokeWidth={2} />
              )}
              {kind === 'rect' && (
                <rect x={0} y={0} width={w} height={h} rx={cornerRadius} ry={cornerRadius} fill="none" stroke="var(--brand-blue)" strokeWidth={2} />
              )}
            </svg>
            {/* 4 side-center dots, all visible on hover (brain-style).
                bindHoverDotSide controls the scale highlight (1.35×) on the
                nearest dot; all 4 show whenever bindHighlight is true. */}
            {(['top', 'right', 'bottom', 'left'] as const).map(side => {
              const isHot = side === bindHoverDotSide;
              return (
                <div
                  key={side}
                  className={cn(
                    "absolute flex items-center justify-center cursor-pointer z-[100]",
                    side === 'top' && "top-0 left-1/2 -translate-x-1/2 -translate-y-1/2",
                    side === 'right' && "right-0 top-1/2 translate-x-1/2 -translate-y-1/2",
                    side === 'bottom' && "bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2",
                    side === 'left' && "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2",
                  )}
                  style={{
                    // Hit target: 36px square (larger than visible disc for easy targeting)
                    width: 36, height: 36,
                    pointerEvents: bindHighlight ? 'auto' : 'none',
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    const canvasRect = document.getElementById('canvas-bg')?.getBoundingClientRect();
                    if (canvasRect && onSideDotDown) {
                      onSideDotDown(
                        side,
                        (rect.left - canvasRect.left + rect.width / 2 - viewport.x) / viewport.scale,
                        (rect.top - canvasRect.top + rect.height / 2 - viewport.y) / viewport.scale,
                      );
                    }
                  }}
                >
                  {/* Visible disc: small, brand-blue, scales when nearest */}
                  <div
                    className="rounded-full pointer-events-none"
                    style={{
                      width: 8, height: 8,
                      backgroundColor: 'var(--brand-blue)',
                      transform: `scale(${isHot ? 1.35 : 1})`,
                      transition: 'transform 120ms ease-out',
                    }}
                  />
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* CONTENT */}
      {isBoundLabel ? (
        <BoundTextLabel
          block={block}
          isEditing={isEditing}
          isChip={isArrowContainer}
          containerFill={resolveCanvasStyle(labelContainer?.canvasStyleExt).fill}
          containerFillOpacity={labelContainer?.canvasStyleExt?.fillOpacity}
          onStartEdit={() => { setIsEditing(true); onSelect?.(block.id, false); }}
          onEndEdit={() => { setIsEditing(false); onEditingEnded?.(); }}
        />
      ) : block.type === 'text' ? (
        <CanvasTextElement
          block={block}
          isEditing={isEditing}
          onStartEdit={() => { setIsEditing(true); onSelect?.(block.id, false); }}
          onEndEdit={() => { setIsEditing(false); onEditingEnded?.(); }}
        />
      ) : block.type === 'image' ? (
        <div className="w-full h-full overflow-hidden rounded-xl bg-muted/20 border border-border/50">
          {block.mediaUrl ? (
            <img src={block.mediaUrl} className="w-full h-full object-cover pointer-events-none select-none" alt="" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground">Empty Image</div>
          )}
        </div>
      ) : block.type === 'video' ? (
        <div className="w-full h-full overflow-hidden rounded-xl bg-muted/20 border border-border/50">
          {block.mediaUrl ? (
            <video src={block.mediaUrl} className="w-full h-full object-cover" controls />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground">Empty Video</div>
          )}
        </div>
      ) : block.type === 'frame' ? (
        <>
          {/* Section label — rendered above the block, outside its bounds. Double-click to
              rename inline; the label (not the body) is part of the frame's clickable
              selection surface. */}
          <div
            className="absolute select-none flex items-center gap-1.5 pointer-events-auto"
            style={{ top: -22, left: 0 }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setLabelDraft(block.content ?? '');
              setEditingLabel(true);
            }}
          >
            {editingLabel ? (
              <input
                ref={labelInputRef}
                autoFocus
                className="text-[11px] font-medium bg-transparent outline-none border-b border-[var(--brand-blue)] max-w-[180px]"
                style={{ color: 'var(--bone-90)', lineHeight: '1' }}
                value={labelDraft}
                placeholder="Section"
                onChange={(e) => setLabelDraft(e.target.value)}
                onBlur={() => {
                  updateCanvasBlock(block.id, { content: labelDraft });
                  setEditingLabel(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
                  if (e.key === 'Escape') { e.stopPropagation(); setEditingLabel(false); }
                }}
                onPointerDown={(e) => e.stopPropagation()}
              />
            ) : (
              <span
                className="text-[11px] font-medium truncate max-w-[180px] block cursor-default"
                style={{ color: 'var(--bone-60)', lineHeight: '1' }}
                onPointerDown={(e) => {
                  // Clicking the label selects the frame itself (⌘/Ctrl-click keeps deep-select semantics).
                  e.stopPropagation();
                  onSelect?.(block.id, e.shiftKey, (e.metaKey || e.ctrlKey) ? { deep: true } : undefined);
                }}
              >
                {block.content || 'Section'}
              </span>
            )}
          </div>
          {/* Frame body — fill + border, always clipped (Excalidraw-style). Ignores pointer
              events so clicks over the interior pass through to members underneath; only the
              border strips + label (above) are part of the frame's click surface. */}
          {(() => {
            const frameStyle = resolveCanvasStyle(block.canvasStyleExt);
            const hasFill = !!frameStyle.fill && frameStyle.fill !== 'transparent';
            // Hex fills get an alpha suffix; rgba token fills already carry their own alpha.
            const fillColor = hasFill
              ? (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(frameStyle.fill!)
                ? `${frameStyle.fill}${Math.round((frameStyle.fillOpacity ?? 1) * 255).toString(16).padStart(2, '0')}`
                : frameStyle.fill!)
              : 'transparent';
            const isFrameHovered = hoveredFrameId === block.id;
            const strokeStyle = frameStyle.strokeStyle === 'dashed' ? 'dashed' : 'solid';
            let borderStyle: string;
            if (frameStyle.stroke) {
              borderStyle = `${frameStyle.strokeWidth ?? 1.5}px ${strokeStyle} ${frameStyle.stroke}`;
            } else if (isFrameHovered) {
              borderStyle = `2px solid rgba(255,255,255,0.5)`; // highlighted drag-over indicator
            } else {
              borderStyle = 'none';
            }
            return (
              <div
                className="w-full h-full overflow-hidden pointer-events-none"
                style={{
                  background: fillColor,
                  border: borderStyle,
                  borderRadius: `${getCornerRadius(block.canvasStyleExt?.roundCorners, block.width ?? 0, block.height ?? 0)}px`,
                  transition: isFrameHovered ? 'border-color 0.15s ease' : undefined,
                }}
              />
            );
          })()}
        </>
      ) : null}

      {showMenu && (
        <div data-popup-state="open" data-popup-motion="left" className="flowr-menu absolute top-0 right-full mr-2 z-[4000] w-48">
          <button
            onClick={() => deleteCanvasBlock(block.id)}
            className="flowr-menu-item-danger"
          >
            Delete Layer
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * A bound label (text with containerId) rendered inside a shape (centered, wrapping) or as a
 * chip at an arrow's midpoint. Unlike CanvasTextElement it never writes its own width/height —
 * the wrapper div's size/position always comes from CanvasBlock's layoutLabelInShape/pathMidpoint
 * computation, so this only owns the editable text content.
 */
function BoundTextLabel({ block, isEditing, isChip, containerFill, containerFillOpacity, onStartEdit, onEndEdit }: {
  block: EditorBlock;
  isEditing: boolean;
  isChip: boolean;
  containerFill?: string;
  containerFillOpacity?: number;
  onStartEdit: () => void;
  onEndEdit: () => void;
}) {
  const updateCanvasBlock = useCanvasStore(s => s.updateCanvasBlock);
  const deleteCanvasBlock = useCanvasStore(s => s.deleteCanvasBlock);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fontSize = block.fontSize ?? (isChip ? 16 : 20);
  // Default light label text flips to dark on a light container fill (white-on-white bug).
  const labelStyle = resolveCanvasStyle(block.canvasStyleExt, { text: true });
  const color = effectiveLabelColor(labelStyle.stroke, containerFill, containerFillOpacity);

  useLayoutEffect(() => {
    if (isEditing) {
      taRef.current?.focus();
      taRef.current?.setSelectionRange(taRef.current.value.length, taRef.current.value.length);
    }
  }, [isEditing]);

  const textStyle: React.CSSProperties = {
    fontSize, lineHeight: 1.25, color, textAlign: block.textAlign ?? 'center', fontFamily: textFontCss(resolveBlockFontFamily(block)),
    whiteSpace: 'pre-wrap', wordBreak: 'break-word', width: '100%', height: '100%',
    ...(block.fontWeight ? { fontWeight: block.fontWeight } : {}),
    ...(block.letterSpacing ? { letterSpacing: block.letterSpacing } : {}),
    ...(shadowCss(labelStyle.shadow) ? { filter: shadowCss(labelStyle.shadow) } : {}),
  };

  const content = isEditing ? (
    <textarea
      ref={taRef}
      className="bg-transparent outline-none resize-none overflow-hidden block caret-[var(--brand-blue)] p-0 m-0 border-0 box-border pointer-events-auto"
      style={textStyle}
      value={block.content}
      onChange={e => updateCanvasBlock(block.id, { content: e.target.value })}
      onBlur={() => {
        if (!(block.content ?? '').trim()) deleteCanvasBlock(block.id);
        onEndEdit();
      }}
      onKeyDown={e => {
        if (e.key === 'Escape') { e.stopPropagation(); (e.target as HTMLTextAreaElement).blur(); }
      }}
      onPointerDown={e => e.stopPropagation()}
    />
  ) : (
    // No onDoubleClick here: a non-editing chip sets pointerEvents:'none' below, so the
    // handler could never fire. Re-editing goes through the arrow's own double-click
    // (CanvasPage.handleDoubleClickBlock), which is the path that actually works.
    <div className="select-none" style={textStyle}>
      {block.content}
    </div>
  );

  if (!isChip) return content;

  // No background: the arrow path is masked out behind the label (see VectorPath's
  // labelMask), so a fill would just paint over an already-empty gap.
  return (
    <div style={{ pointerEvents: isEditing ? 'auto' : 'none' }}>
      {content}
    </div>
  );
}

