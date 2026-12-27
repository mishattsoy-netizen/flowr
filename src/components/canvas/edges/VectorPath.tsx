"use client";
import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { EditorBlock } from '@/data/store';
import { useCanvasStore } from '../CanvasEngineContext';
import { calculateSplineBounds } from '@/lib/geometry/splines';
import { buildArrowPaths, computeRenderPoints } from '@/lib/geometry/arrowPath';
import { resolvePoints } from '@/lib/geometry/resolvePoints';
import { cn } from '@/lib/utils';
import { ResizeHandle, HandlePosition } from '../ResizeHandle';
import { activeDragOffsets } from '@/lib/canvasDragState';
import { findBindableBlockAt, resolveBindingAt } from '@/lib/canvas/classifyBinding';
import { blockOutlineKind } from '@/lib/geometry/binding';
import { nearestPointOnOutline, getCornerRadius } from '@/lib/geometry/outline';
import { visibleWaypointIndices } from '@/lib/canvas/waypointEdit';
import { getBoundText, layoutLabelOnPath, labelMaskRect, labelMaskRegion, shouldGapPathForLabel } from '@/lib/canvas/boundText';
import { resolveArrowStroke, arrowDashArray } from '@/lib/canvas/arrowDraw';
import { syncArrowLabelDom } from '@/lib/canvas/labelDomSync';
import { ArrowGlyph } from './ArrowGlyph';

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

interface VectorPathProps {
  block: EditorBlock;
  selected: boolean;
  editing: boolean;
  activeTool?: string;
  viewportScale?: number;
  viewport?: { x: number; y: number; scale: number };
  selectedPointIndex?: number | null;
  onSelect: (id: string, addToSelection: boolean) => void;
  onBindingDragStart?: (end: 'start' | 'end', e: React.PointerEvent) => void;
  onDoubleClick?: (altKey?: boolean) => void;
  onDragStart?: (e: React.PointerEvent, block: EditorBlock) => void;
  onPointSelect?: (index: number | null) => void;
  showIndividualSelection?: boolean;
  /** Eraser tool: this arrow/line is currently marked for deletion mid-gesture — render dimmed. */
  erasing?: boolean;
  /** Drives the shape-outline glow highlight (CanvasBlock's bindHighlight) while a free
   * (unbound) endpoint is being dragged toward a bindable shape. */
  setHoverBindTargetId?: (id: string | null, target?: EditorBlock | null, point?: [number, number]) => void;
}

/** Sentinel draggingPt value meaning 'an endpoint binding drag is in progress'. */
const BINDING_DRAG = -1;

const POSITION_MAP: Record<HandlePosition, number> = {
  nw: 0,
  n: 1,
  ne: 2,
  e: 3,
  se: 4,
  s: 5,
  sw: 6,
  w: 7,
};

export function VectorPath({ block, selected, editing, activeTool, viewportScale, viewport, selectedPointIndex, onSelect, onBindingDragStart, onDoubleClick, onDragStart, onPointSelect, showIndividualSelection = true, erasing, setHoverBindTargetId }: VectorPathProps) {
  const allBlocks = useCanvasStore(s => s.blocks);
  const updateCanvasBlock = useCanvasStore(s => s.updateCanvasBlock);
  const canvasBlocks = useMemo(() => allBlocks.filter(b => b.canvasId === block.canvasId), [allBlocks, block.canvasId]);

  const getBlockRect = useCallback((blockId: string) => {
    const b = canvasBlocks.find(b => b.id === blockId);
    if (!b) return null;
    return { x: b.x ?? 0, y: b.y ?? 0, width: b.width ?? 280, height: b.height ?? 100 };
  }, [canvasBlocks]);

  const [viewportContent, setViewportContent] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setViewportContent(document.getElementById('canvas-viewport-content'));
  }, []);

  const resolvedPts = useMemo(() => resolvePoints(block, canvasBlocks), [block, canvasBlocks]);
  const style = block.canvasStyleExt ?? {};
  const strokeWidth = style.strokeWidth || 2;
  const strokeStyle = style.strokeStyle || 'solid';
  const dasharray = arrowDashArray(strokeStyle);

  // Shared with the imperative live-drag updaters (useDrag / resize) so mid-gesture and
  // committed renders are pixel-identical. Elbow mode re-routes inside buildArrowPaths.
  const renderPts = useMemo(() => computeRenderPoints(block, resolvedPts, getBlockRect), [block, resolvedPts, getBlockRect]);
  const arrowPaths = useMemo(() => buildArrowPaths(block, resolvedPts, getBlockRect), [block, resolvedPts, getBlockRect]);
  const path = arrowPaths.line;

  const strokeColor = selected ? 'var(--brand-blue)' : resolveArrowStroke(style);

  const startPos = resolvedPts.length > 0 && block.startBinding ? resolvedPts[0] : null;
  const endPos = resolvedPts.length > 1 && block.endBinding ? resolvedPts[resolvedPts.length - 1] : null;

  const isDrawingTool = activeTool === 'arrow' || activeTool === 'line';

  const bounds = useMemo(() => {
    if (renderPts.length === 0) return null;
    const { minX, minY, maxX, maxY } = calculateSplineBounds(renderPts, block.editMode, block.pointRadiuses);
    const pad = 6;
    return { x: minX - pad, y: minY - pad, w: Math.max(maxX - minX + pad * 2, 1), h: Math.max(maxY - minY + pad * 2, 1) };
  }, [renderPts, block.editMode, block.pointRadiuses]);

  // Label gap: the bound label is rendered by CanvasBlock as its own DOM element, so the line
  // underneath it has to be knocked out here. A mask on the visible path only — never on the
  // hitbox path — keeps the arrow clickable at its midpoint, and works identically in curved
  // and elbow modes, which can't be split by interpolating along segments.
  const labelMask = useMemo(() => {
    const label = getBoundText(block.id, canvasBlocks);
    if (!label || !(label.content ?? '').trim() || !bounds) return null;
    const layout = layoutLabelOnPath(renderPts, label.fontSize ?? 16, label.content ?? '', label.fontFamily);
    const rect = labelMaskRect(layout);
    if (!shouldGapPathForLabel(rect, { x: bounds.x, y: bounds.y, width: bounds.w, height: bounds.h })) return null;
    return rect;
  }, [block.id, canvasBlocks, renderPts, bounds]);
  const labelMaskArea = useMemo(
    () => (bounds ? labelMaskRegion({ x: bounds.x, y: bounds.y, width: bounds.w, height: bounds.h }) : null),
    [bounds],
  );
  const labelMaskId = `arrow-label-mask-${block.id}`;

  const rawPoints = block.points ?? [];
  // Render index → true index into `rawPoints`. Elbow mode renders only the two end handles,
  // but every drag still commits against the full array, so the mapping stays explicit
  // instead of compacting the points themselves.
  const waypointIndices = useMemo(
    () => visibleWaypointIndices(rawPoints.length, block.pathMode),
    [rawPoints.length, block.pathMode],
  );
  const waypoints = useMemo(
    () => waypointIndices.map(i => rawPoints[i]),
    [waypointIndices, rawPoints],
  );

  // Waypoint drag. Also set (to BINDING_DRAG) for endpoint drags, which are owned by
  // useBindingDrag over in CanvasPage and so can't reach this state directly — without it the
  // selection frame stayed up throughout an endpoint drag, boxing the arrow while it moved.
  // A negative sentinel is safe: it's only ever compared against null or a real index, never
  // used to index into points.
  const [draggingPt, setDraggingPt] = useState<number | null>(null);
  const beginBindingDrag = (end: 'start' | 'end', e: React.PointerEvent) => {
    e.stopPropagation();
    onSelect?.(block.id, false);
    setDraggingPt(BINDING_DRAG);
    const clear = () => {
      setDraggingPt(null);
      document.removeEventListener('pointerup', clear);
    };
    document.addEventListener('pointerup', clear);
    onBindingDragStart?.(end, e);
  };
  const scale = viewportScale ?? 1;
  const lastClickRef = useRef(0);

  // `renderIndex` is the position of the handle the user grabbed; `index` below is its true
  // index into rawPoints. In non-elbow modes the two are identical.
  const handleWaypointDown = (renderIndex: number, e: React.PointerEvent) => {
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const index = waypointIndices[renderIndex];
    if (index === undefined) return;
    const orig = rawPoints[index];
    if (!orig) return;

    setDraggingPt(index);

    // Initialize rotation center if not set. Deliberately NOT written to the store here: an
    // update mid-gesture would re-render VectorPath with a fresh `block` prop, which swaps out
    // the very DOM nodes handleMove is patching mid-drag out from under it — visible as the
    // whole arrow suddenly jumping/re-clipping partway through the first drag on a fresh arrow
    // (the only time style.pivot is still unset). Commit it together with the final point
    // update on pointerup instead, same as the rest of this gesture's imperative-then-commit
    // pattern.
    const pivotToCommit = !style.pivot && bounds ? [bounds.x + bounds.w / 2, bounds.y + bounds.h / 2] as [number, number] : null;

    const gEl = document.querySelector<SVGGElement>(`g[data-arrow-root="${block.id}"]`);
    const currentDragPts = [...rawPoints];

    // This drag is a true arrow endpoint (not an interior waypoint) exactly when it's the
    // first or last entry of `points` AND that end isn't already bound (a bound end's dot
    // goes through onBindingDragStart/useBindingDrag instead, never through here). Endpoints
    // get Excalidraw-style bind-on-hover: snap the tip to the nearest bindable shape's outline
    // and highlight it, falling back to a free point when not over anything bindable.
    const isStartEndpoint = index === 0 && !block.startBinding;
    const isEndEndpoint = index === rawPoints.length - 1 && !block.endBinding;
    const isBindableEndpoint = isStartEndpoint || isEndEndpoint;
    const otherBlocks = canvasBlocks.filter(b => b.id !== block.id);

    const handleMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      const isAltPressed = ev.altKey;

      const angle = style.rotation ?? 0;
      const rad = -angle * Math.PI / 180;
      const localDX = dx * Math.cos(rad) - dy * Math.sin(rad);
      const localDY = dx * Math.sin(rad) + dy * Math.cos(rad);

      const rawPt = [orig[0] + localDX, orig[1] + localDY] as [number, number];

      let target: EditorBlock | null = null;
      let localPt = rawPt;
      if (isBindableEndpoint) {
        target = findBindableBlockAt(rawPt, otherBlocks);
        setHoverBindTargetId?.(target?.id ?? null, target, rawPt);
        if (target) {
          // Same resolver the bound-endpoint drag uses (useBindingDrag), so a FREE endpoint can
          // be pinned inside a shape too. Previously this path only ever clipped to the outline,
          // which is why an endpoint could only be pinned inside after it had first been
          // attached to an edge — being bound is what swaps the gesture over to useBindingDrag.
          localPt = resolveBindingAt(rawPt, target).previewPt;
        }
      }
      currentDragPts[index] = localPt;

      const oppIdx = isStartEndpoint ? rawPoints.length - 1 : 0;
      const oppIsFree = isStartEndpoint ? !block.endBinding : !block.startBinding;
      if (isAltPressed && isBindableEndpoint && oppIsFree) {
        const oppOrig = rawPoints[oppIdx];
        if (oppOrig) {
          currentDragPts[oppIdx] = [oppOrig[0] - localDX, oppOrig[1] - localDY] as [number, number];
        }
      }

      if (gEl) {
        // 1. Update waypoint circles (both the visible dot and its invisible drag hitbox
        // share the same coordinates, so both need to move in lockstep during the drag)
        const updateIndices = [index];
        if (isAltPressed && isBindableEndpoint && oppIsFree) updateIndices.push(oppIdx);

        updateIndices.forEach(idx => {
          const pt = currentDragPts[idx];
          if (!pt) return;
          // The circles are keyed by render index; idx is a true points index. In elbow mode
          // those differ, and an unmapped lookup would silently move nothing.
          const domIdx = waypointIndices.indexOf(idx);
          if (domIdx < 0) return;
          const dotEl = gEl.querySelector(`circle[data-waypoint-dot="${domIdx}"]`);
          if (dotEl) {
            dotEl.setAttribute('cx', String(pt[0]));
            dotEl.setAttribute('cy', String(pt[1]));
          }
          const hitboxEl = gEl.querySelector(`circle[data-waypoint-hitbox="${domIdx}"]`);
          if (hitboxEl) {
            hitboxEl.setAttribute('cx', String(pt[0]));
            hitboxEl.setAttribute('cy', String(pt[1]));
          }
        });

        // 2. Update path + arrowhead d attributes. Re-run the FULL resolve (not just patching
        // the dragged index into a pre-drag snapshot): a bound endpoint aims at its adjacent
        // waypoint, so dragging a waypoint legitimately re-clips the bound ends — resolving
        // live keeps the preview pixel-identical to what pointerup will commit, instead of
        // the endpoints visibly jumping at release.
        const resolvedPtsCopy = resolvePoints({ ...block, points: currentDragPts as [number, number][] }, canvasBlocks);

        const paths = buildArrowPaths(block, resolvedPtsCopy, getBlockRect);
        // The label and its mask are React-rendered from the store, which this gesture doesn't
        // touch until pointerup — without this they'd stay put and snap over on drop.
        syncArrowLabelDom(block.id, computeRenderPoints(block, resolvedPtsCopy, getBlockRect), canvasBlocks);
        const hitboxPath = gEl.querySelector(`path[data-connection-hitbox="${block.id}"]`);
        if (hitboxPath) hitboxPath.setAttribute('d', paths.line);
        const visiblePath = gEl.querySelector(`path[data-connection-path="${block.id}"]`);
        if (visiblePath) visiblePath.setAttribute('d', paths.line);
        const startHeadEl = gEl.querySelector(`path[data-arrowhead-start="${block.id}"]`);
        if (startHeadEl && paths.startHead) startHeadEl.setAttribute('d', paths.startHead.d);
        const endHeadEl = gEl.querySelector(`path[data-arrowhead-end="${block.id}"]`);
        if (endHeadEl && paths.endHead) endHeadEl.setAttribute('d', paths.endHead.d);

        // 3. Update ghost midpoint dot if present
        if (resolvedPtsCopy.length === 2) {
          const [sx, sy] = resolvedPtsCopy[0];
          const [ex, ey] = resolvedPtsCopy[1];
          const midX = (sx + ex) / 2;
          const midY = (sy + ey) / 2;

          const svgGhostHitbox = gEl.querySelector(`circle[data-ghost-midpoint-hitbox="${block.id}"]`);
          if (svgGhostHitbox) { svgGhostHitbox.setAttribute('cx', String(midX)); svgGhostHitbox.setAttribute('cy', String(midY)); }
          const svgGhostDot = gEl.querySelector(`circle[data-ghost-midpoint-dot="${block.id}"]`);
          if (svgGhostDot) { svgGhostDot.setAttribute('cx', String(midX)); svgGhostDot.setAttribute('cy', String(midY)); }

          const portalOverlay = document.getElementById(`arrow-overlay-${block.id}`);
          if (portalOverlay) {
            const boundsX = parseFloat(portalOverlay.style.left) || 0;
            const boundsY = parseFloat(portalOverlay.style.top) || 0;
            const relMidX = midX - boundsX;
            const relMidY = midY - boundsY;
            const pHit = portalOverlay.querySelector(`circle[data-portal-ghost-midpoint-hitbox]`);
            const pDot = portalOverlay.querySelector(`circle[data-portal-ghost-midpoint-dot]`);
            if (pHit) { pHit.setAttribute('cx', String(relMidX)); pHit.setAttribute('cy', String(relMidY)); }
            if (pDot) { pDot.setAttribute('cx', String(relMidX)); pDot.setAttribute('cy', String(relMidY)); }
          }
        }
      }
    };

    const handleUp = (ev: PointerEvent) => {
      setDraggingPt(null);
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
      setHoverBindTargetId?.(null);

      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;

      const isAltPressed = ev.altKey;

      const angle = style.rotation ?? 0;
      const rad = -angle * Math.PI / 180;
      const localDX = dx * Math.cos(rad) - dy * Math.sin(rad);
      const localDY = dx * Math.sin(rad) + dy * Math.cos(rad);

      const finalPt = [orig[0] + localDX, orig[1] + localDY] as [number, number];
      const finalPts = [...rawPoints];
      finalPts[index] = finalPt;

      const oppIdx = isStartEndpoint ? rawPoints.length - 1 : 0;
      const oppIsFree = isStartEndpoint ? !block.endBinding : !block.startBinding;
      if (isAltPressed && isBindableEndpoint && oppIsFree) {
        const oppOrig = rawPoints[oppIdx];
        if (oppOrig) {
          finalPts[oppIdx] = [oppOrig[0] - localDX, oppOrig[1] - localDY] as [number, number];
        }
      }

      let bindingUpdate: Partial<EditorBlock> = {};
      if (isBindableEndpoint) {
        const target = findBindableBlockAt(finalPt, otherBlocks);
        // Must match the preview above exactly, or the endpoint lands somewhere the drag
        // didn't show — including interior pins, which this path used to discard.
        const binding = target ? resolveBindingAt(finalPt, target).binding : null;
        if (binding) {
          // The bound end is dropped from `points` — resolvePoints re-derives it every render
          // from the binding + outline, same convention as a fresh drawn/bound arrow.
          if (isStartEndpoint) {
            bindingUpdate = { startBinding: binding, points: finalPts.slice(1) as [number, number][] };
          } else {
            bindingUpdate = { endBinding: binding, points: finalPts.slice(0, -1) as [number, number][] };
          }
        }
      }

      updateCanvasBlock(block.id, {
        ...(bindingUpdate.startBinding || bindingUpdate.endBinding
          ? bindingUpdate
          : { points: finalPts as [number, number][] }),
        ...(pivotToCommit ? { canvasStyleExt: { ...style, pivot: pivotToCommit } } : {}),
      });
    };

    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp);
  };

  /**
   * Inserts a real waypoint at `localPt` (the ghost-midpoint position) into block.points at
   * `insertAt`, then immediately hands off into the same drag loop as handleWaypointDown so
   * the new point can be dragged from the same gesture (Excalidraw-style). insertAt is a
   * `points` array index — the caller must already have subtracted the start-binding offset,
   * since resolvedPts includes bound endpoints that points does not.
   */
  const insertWaypointAndDrag = (insertAt: number, localPt: [number, number], e: React.PointerEvent) => {
    e.stopPropagation();
    // Deliberately NOT committed to the store yet: writing `points` here would re-render this
    // component mid-gesture with the newly-inserted point, and since `path`/`bounds` are memoed
    // off `block`, that commit-triggered re-render recomputes the path from the just-committed
    // point in one jump — visible as the arrow "snapping" the instant the drag starts. Instead,
    // mirror handleWaypointDown: only touch the DOM during the drag, commit once on pointerup.
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = localPt;
    setDraggingPt(insertAt);
    onPointSelect?.(insertAt);

    const gEl = document.querySelector<SVGGElement>(`g[data-arrow-root="${block.id}"]`);

    // The ghost handle itself doubles as the live-dragged point's visual — no new <circle>
    // needs to be created until commit, since the store (and thus the DOM) hasn't changed yet.
    // Two circles share this handle (invisible hitbox + visible dimmed dot), so both need to
    // move together rather than relying on e.currentTarget (which is only the hitbox, since
    // that's the one with pointerEvents enabled).
    const ghostHitboxEl = e.currentTarget as SVGCircleElement;
    const ghostDotEl = gEl?.querySelector(`circle[data-ghost-midpoint-dot="${block.id}"]`) ?? null;

    const handleMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      const angle = style.rotation ?? 0;
      const rad = -angle * Math.PI / 180;
      const localDX = dx * Math.cos(rad) - dy * Math.sin(rad);
      const localDY = dx * Math.sin(rad) + dy * Math.cos(rad);
      const pt = [orig[0] + localDX, orig[1] + localDY] as [number, number];

      if (ghostHitboxEl) {
        ghostHitboxEl.setAttribute('cx', String(pt[0]));
        ghostHitboxEl.setAttribute('cy', String(pt[1]));
      }
      if (ghostDotEl) {
        ghostDotEl.setAttribute('cx', String(pt[0]));
        ghostDotEl.setAttribute('cy', String(pt[1]));
      }
      if (gEl) {
        // Full re-resolve (same as handleWaypointDown): bound endpoints aim at the adjacent
        // waypoint, so the just-inserted point re-clips them — resolving live keeps the
        // preview identical to what pointerup commits.
        const previewPts = [...waypoints];
        previewPts.splice(insertAt, 0, pt);
        const resolvedPtsCopy = resolvePoints({ ...block, points: previewPts as [number, number][] }, canvasBlocks);
        const paths = buildArrowPaths(block, resolvedPtsCopy, getBlockRect);
        // The label and its mask are React-rendered from the store, which this gesture doesn't
        // touch until pointerup — without this they'd stay put and snap over on drop.
        syncArrowLabelDom(block.id, computeRenderPoints(block, resolvedPtsCopy, getBlockRect), canvasBlocks);
        const hitboxPath = gEl.querySelector(`path[data-connection-hitbox="${block.id}"]`);
        if (hitboxPath) hitboxPath.setAttribute('d', paths.line);
        const visiblePath = gEl.querySelector(`path[data-connection-path="${block.id}"]`);
        if (visiblePath) visiblePath.setAttribute('d', paths.line);
        const startHeadEl = gEl.querySelector(`path[data-arrowhead-start="${block.id}"]`);
        if (startHeadEl && paths.startHead) startHeadEl.setAttribute('d', paths.startHead.d);
        const endHeadEl = gEl.querySelector(`path[data-arrowhead-end="${block.id}"]`);
        if (endHeadEl && paths.endHead) endHeadEl.setAttribute('d', paths.endHead.d);
      }
    };

    const handleUp = (ev: PointerEvent) => {
      setDraggingPt(null);
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      const angle = style.rotation ?? 0;
      const rad = -angle * Math.PI / 180;
      const localDX = dx * Math.cos(rad) - dy * Math.sin(rad);
      const localDY = dx * Math.sin(rad) + dy * Math.cos(rad);
      const finalPt = [orig[0] + localDX, orig[1] + localDY] as [number, number];
      const finalPts = [...waypoints];
      finalPts.splice(insertAt, 0, finalPt);
      updateCanvasBlock(block.id, { points: finalPts as [number, number][] });
    };

    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp);
  };

  // Resize
  const resizeRef = useRef<{ handle: number; initBounds: { x: number; y: number; w: number; h: number }; initPts: [number, number][] } | null>(null);

  const handleResizeStart = (handle: number, e: React.PointerEvent, b: { x: number; y: number; w: number; h: number }) => {
    e.stopPropagation();
    const initPts = JSON.parse(JSON.stringify(waypoints)) as [number, number][];
    resizeRef.current = { handle, initBounds: { ...b }, initPts };
    const startX = e.clientX, startY = e.clientY;

    const handleMove = (ev: PointerEvent) => {
      const snap = resizeRef.current;
      if (!snap) return;
      let dx = (ev.clientX - startX) / scale;
      let dy = (ev.clientY - startY) / scale;
      const isAltPressed = ev.altKey;

      if (isAltPressed) {
        dx *= 2;
        dy *= 2;
      }

      let nw = snap.initBounds.w, nh = snap.initBounds.h;
      switch (snap.handle) {
        case 0: nw -= dx; nh -= dy; break;
        case 1: nh -= dy; break;
        case 2: nw += dx; nh -= dy; break;
        case 3: nw += dx; break;
        case 4: nw += dx; nh += dy; break;
        case 5: nh += dy; break;
        case 6: nw -= dx; nh += dy; break;
        case 7: nw -= dx; break;
      }
      nw = Math.max(10, nw);
      nh = Math.max(10, nh);

      let ax: number, ay: number;
      if (isAltPressed) {
        ax = snap.initBounds.x + snap.initBounds.w / 2;
        ay = snap.initBounds.y + snap.initBounds.h / 2;
      } else {
        const anchors: Record<number, { ax: number; ay: number }> = {
          0: { ax: snap.initBounds.x + snap.initBounds.w, ay: snap.initBounds.y + snap.initBounds.h },
          1: { ax: snap.initBounds.x, ay: snap.initBounds.y + snap.initBounds.h },
          2: { ax: snap.initBounds.x, ay: snap.initBounds.y + snap.initBounds.h },
          3: { ax: snap.initBounds.x, ay: snap.initBounds.y },
          4: { ax: snap.initBounds.x, ay: snap.initBounds.y },
          5: { ax: snap.initBounds.x, ay: snap.initBounds.y },
          6: { ax: snap.initBounds.x + snap.initBounds.w, ay: snap.initBounds.y },
          7: { ax: snap.initBounds.x + snap.initBounds.w, ay: snap.initBounds.y },
        };
        ax = anchors[snap.handle].ax;
        ay = anchors[snap.handle].ay;
      }

      const sx = nw / snap.initBounds.w, sy = nh / snap.initBounds.h;
      const useSx = snap.handle !== 1 && snap.handle !== 5;
      const useSy = snap.handle !== 3 && snap.handle !== 7;
      const newPts = snap.initPts.map(p => [
        ax + (p[0] - ax) * (useSx ? sx : 1),
        ay + (p[1] - ay) * (useSy ? sy : 1),
      ] as [number, number]);
      updateCanvasBlock(block.id, { points: newPts });
    };

    const handleUp = () => {
      resizeRef.current = null;
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
    };

    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp);
  };

  const CURSORS: Record<number, string> = { 0: 'nw-resize', 1: 'n-resize', 2: 'ne-resize', 3: 'e-resize', 4: 'se-resize', 5: 's-resize', 6: 'sw-resize', 7: 'w-resize' };

  // Helper: convert screen coords to canvas coords
  const screenToCanvas = useCallback((clientX: number, clientY: number) => {
    const rect = document.getElementById('canvas-bg')?.getBoundingClientRect();
    if (!rect || !viewport) return { x: clientX / scale, y: clientY / scale };
    return {
      x: (clientX - rect.left - viewport.x) / viewport.scale,
      y: (clientY - rect.top - viewport.y) / viewport.scale,
    };
  }, [viewport, scale]);

  // Rotation
  const rotateRef = useRef<{ cx: number; cy: number; initAngle: number } | null>(null);

  const handleRotateStart = (e: React.PointerEvent, b: { x: number; y: number; w: number; h: number }) => {
    e.stopPropagation();
    const cx = style.pivot ? style.pivot[0] : (b.x + b.w / 2);
    const cy = style.pivot ? style.pivot[1] : (b.y + b.h / 2);
    const existingRotation = style.rotation ?? 0;
    const initPos = screenToCanvas(e.clientX, e.clientY);
    const initAngle = Math.atan2(initPos.y - cy, initPos.x - cx);
    const gEl = document.querySelector<SVGGElement>(`g[data-arrow-root="${block.id}"]`);
    const overlayEl = document.getElementById(`arrow-overlay-${block.id}`);
    // Match CanvasBlock: query existing rotation-label inside the overlay
    const labelEl = overlayEl?.querySelector<HTMLElement>('.rotation-label');

    rotateRef.current = { cx, cy, initAngle };

    const handleMove = (ev: PointerEvent) => {
      if (!rotateRef.current) return;
      const { cx, cy, initAngle } = rotateRef.current;
      const curPos = screenToCanvas(ev.clientX, ev.clientY);
      const angle = Math.atan2(curPos.y - cy, curPos.x - cx);
      let deg = (angle - initAngle) * 180 / Math.PI;

      // Shift-45° snap
      if (ev.shiftKey) deg = Math.round(deg / 22.5) * 22.5;

      const totalDeg = existingRotation + deg;
      const transform = `rotate(${totalDeg}deg)`;
      const overlayOrigin = `${cx - b.x}px ${cy - b.y}px`;

      if (gEl) {
        gEl.setAttribute('transform', `rotate(${totalDeg}, ${cx}, ${cy})`);
      }
      if (overlayEl) {
        overlayEl.style.transform = transform;
        overlayEl.style.transformOrigin = overlayOrigin;
      }

      // Match CanvasBlock: update existing rotation-label textContent live
      if (labelEl) {
        labelEl.textContent = `${Math.round(totalDeg)}°`;
      }
    };

    const handleUp = () => {
      if (rotateRef.current && gEl) {
        const transformAttr = gEl.getAttribute('transform');
        const match = transformAttr ? transformAttr.match(/rotate\(([-\d.]+)/) : null;
        if (match) {
          const totalDeg = parseFloat(match[1]);
          // Normalize to [-180, 180]
          let d = ((totalDeg % 360) + 360) % 360;
          if (d > 180) d -= 360;

          // Burn the rotation into the point coordinates directly.
          // Instead of keeping a rotation transform (which causes mismatch between
          // the SVG <g> transform and the HTML overlay on settle), we rotate every
          // resolved point around the pivot and save with rotation: 0.
          const rad = d * Math.PI / 180;
          const cosA = Math.cos(rad);
          const sinA = Math.sin(rad);
          const rotatePoint = (pt: [number, number]): [number, number] => {
            const dx = pt[0] - cx;
            const dy = pt[1] - cy;
            return [cx + dx * cosA - dy * sinA, cy + dx * sinA + dy * cosA];
          };

          // Resolve current points (includes bound endpoints in world space)
          const currentPts = resolvePoints(block, canvasBlocks) as [number, number][];
          const rotatedPts = currentPts.map(rotatePoint) as [number, number][];

          updateCanvasBlock(block.id, {
            points: rotatedPts,
            startBinding: undefined,
            endBinding: undefined,
            canvasStyleExt: { ...style, rotation: 0, pivot: undefined },
          });
        }
        gEl.removeAttribute('transform');
        if (overlayEl) {
          overlayEl.style.transform = '';
          overlayEl.style.transformOrigin = '';
        }
      }
      rotateRef.current = null;
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
    };

    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp);
  };

  const handleResizeStartStr = (pos: HandlePosition, e: React.PointerEvent) => {
    if (!bounds) return;
    handleResizeStart(POSITION_MAP[pos], e, bounds);
  };

  const renderRotation = style.rotation ?? 0;
  const pivotX = style.pivot ? style.pivot[0] : (bounds ? bounds.x + bounds.w / 2 : 0);
  const pivotY = style.pivot ? style.pivot[1] : (bounds ? bounds.y + bounds.h / 2 : 0);
  const gTransform = renderRotation && bounds ? `rotate(${renderRotation}, ${pivotX}, ${pivotY})` : undefined;

  return (
    // data-arrow-root is how the imperative drag code finds this group. It can't use
    // getElementById(block.id): an arrow that's a frame member also renders as a CanvasBlock
    // div carrying the same id (CanvasPage renders frame members without the linear-shape
    // filter the top-level list applies), and getElementById returns whichever comes first in
    // the document — so the path lookups silently missed and the arrow froze mid-drag.
    <g id={block.id} data-arrow-root={block.id} transform={gTransform} style={{ opacity: erasing ? 0.3 : (block.canvasStyleExt?.opacity ?? 1) }}>
      {/* HTML Selection frame via portal */}
      {selected && showIndividualSelection && !editing && draggingPt === null && bounds && viewportContent && createPortal(
        <div
          id={`arrow-overlay-${block.id}`}
          className="absolute select-none z-[190] cursor-move"
          style={{
            left: bounds.x,
            top: bounds.y,
            width: bounds.w,
            height: bounds.h,
            // pointer-events-none on the container itself: an arrow's bounding box has mostly
            // empty space (unlike a shape), and this box would otherwise sit above the SVG
            // waypoint/ghost-handle circles and steal every click meant for them. Whole-arrow
            // drag/select is instead handled by the transparent stroke-hitbox path below, which
            // only covers the actual line. Resize/rotate handles re-enable pointer-events on
            // themselves individually.
            pointerEvents: 'none',
            transform: activeDragOffsets.has(block.id)
              ? undefined
              : (renderRotation ? `rotate(${renderRotation}deg)` : undefined),
            transformOrigin: renderRotation ? `${pivotX - bounds.x}px ${pivotY - bounds.y}px` : undefined,
          }}
        >
          {/* Sharp-corner selection outline (hidden for elbow arrows) */}
          {block.pathMode !== 'elbow' && (
            <div className="absolute -inset-[1px] border border-[var(--brand-blue)] pointer-events-none rounded-none z-[190] transition-opacity duration-150 ease-out" />
          )}

          {/* Corner rotation trigger zones (Figma-style - hidden for elbow arrows) */}
          {!isDrawingTool && !editing && block.pathMode !== 'elbow' && (
            <div className="absolute inset-0 pointer-events-none transition-opacity duration-150 ease-out z-[195]">
              {CORNER_ROTATE_ZONES.map(({ id, cls, cursor }) => (
                <div
                  key={id}
                  className={cn("absolute w-6 h-6 z-[195]", cls)}
                  style={{
                    cursor: ROTATE_CURSORS[cursor],
                    pointerEvents: 'auto',
                  }}
                  onPointerDown={e => {
                    e.stopPropagation();
                    handleRotateStart(e, bounds);
                  }}
                />
              ))}
            </div>
          )}

          {/* 8 resize handles (hidden for elbow arrows) */}
          {!editing && block.pathMode !== 'elbow' && (
            <div className="absolute inset-0 pointer-events-none transition-opacity duration-150 ease-out z-[200]">
              {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as HandlePosition[]).map(h => (
                <ResizeHandle
                  key={h}
                  position={h}
                  isSelected={true}
                  gap={4}
                  onResizeStart={(pos, ev) => handleResizeStartStr(pos, ev)}
                />
              ))}
            </div>
          )}


        </div>,
        viewportContent
      )}

      <path
        d={path}
        fill="none" stroke="transparent" strokeWidth={22 / (viewportScale ?? 1)}
        className="cursor-pointer" style={{ pointerEvents: activeTool === 'eraser' ? 'none' : 'stroke' }}
        onPointerDown={e => {
          if (activeTool === 'eraser') return;
          e.stopPropagation();
          onSelect?.(block.id, e.shiftKey);
          if (!isDrawingTool) onDragStart?.(e, block);
          const now = Date.now();
          if (now - lastClickRef.current < 300) {
            lastClickRef.current = 0;
            onDoubleClick?.(e.altKey);
          } else {
            lastClickRef.current = now;
          }
        }}
        data-connection-hitbox={block.id}
        data-block-id={block.id}
        data-start-binding={block.startBinding ? JSON.stringify(block.startBinding) : undefined}
        data-end-binding={block.endBinding ? JSON.stringify(block.endBinding) : undefined}
        data-points={block.points ? JSON.stringify(block.points) : undefined}
      />
      {labelMask && labelMaskArea && (
        <defs>
          {/* The region is set explicitly: it defaults to 120% of the SVG VIEWPORT, and this
              canvas has no viewBox and draws well outside its viewport (overflow-visible), so
              the default clipped the arrow instead of only knocking out the label. */}
          <mask
            id={labelMaskId}
            maskUnits="userSpaceOnUse"
            x={labelMaskArea.x}
            y={labelMaskArea.y}
            width={labelMaskArea.width}
            height={labelMaskArea.height}
          >
            {/* White shows the line; the black rect knocks a hole where the label sits. The
                white rect matches the region exactly, so the two can't drift apart. */}
            <rect
              x={labelMaskArea.x}
              y={labelMaskArea.y}
              width={labelMaskArea.width}
              height={labelMaskArea.height}
              fill="white"
            />
            <rect
              x={labelMask.x}
              y={labelMask.y}
              width={labelMask.width}
              height={labelMask.height}
              fill="black"
              data-label-mask={block.id}
            />
          </mask>
        </defs>
      )}
      <ArrowGlyph
        paths={arrowPaths}
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        dasharray={dasharray}
        strokeOpacity={selected ? 1 : (style.strokeOpacity ?? 1)}
        opacity={style.opacity ?? 1}
        startHeadId={block.id}
        endHeadId={block.id}
        lineProps={{
          mask: labelMask ? `url(#${labelMaskId})` : undefined,
          'data-connection-path': block.id,
          'data-block-id': block.id,
          'data-start-binding': block.startBinding ? JSON.stringify(block.startBinding) : undefined,
          'data-end-binding': block.endBinding ? JSON.stringify(block.endBinding) : undefined,
          'data-points': block.points ? JSON.stringify(block.points) : undefined,
        }}
      />

      {/* Draggable waypoint dots: interactive as soon as the arrow is selected, not only in
          Alt+double-click "editing" mode — plain selection is the common case and users expect
          to be able to grab a waypoint right away. */}
      {(editing || selected) && (
        <>
          {waypoints.map((pt, i) => {
            const isSelected = selectedPointIndex === i;
            const handlePointerDown = (e: React.PointerEvent<SVGCircleElement>) => {
              if (draggingPt !== null) return;
              // Collapse any multi-selection down to just this arrow — leftover selection
              // boxes on other shapes are pure noise while manipulating an arrow's points.
              onSelect?.(block.id, false);
              if (isSelected) {
                onPointSelect?.(null);
              } else {
                onPointSelect?.(i);
              }
              handleWaypointDown(i, e);
            };
            return (
              <g className="group" key={`wp-${i}`}>
                {/* Invisible, much larger hitbox — the visible dot stays small so it doesn't
                    visually clutter the path, but a 5-8px radius is hard to land a pointer on
                    precisely, especially at lower zoom. Same pattern as the line's own
                    transparent-stroke hitbox above. */}
                <circle cx={pt[0]} cy={pt[1]} r={14 / scale}
                  fill="transparent"
                  style={{ cursor: 'pointer', pointerEvents: 'auto' }}
                  onPointerDown={handlePointerDown}
                  data-waypoint-hitbox={i} />
                <circle cx={pt[0]} cy={pt[1]} r={9} fill="var(--brand-blue)" className={`opacity-0 pointer-events-none ${draggingPt === null ? "group-hover:opacity-20" : ""}`} />
                <circle cx={pt[0]} cy={pt[1]} r={isSelected ? 6 : 4}
                  fill="white" stroke={isSelected ? 'var(--brand-blue)' : strokeColor} strokeWidth={isSelected ? 2 : 1.5}
                  style={{ pointerEvents: 'none' }}
                  data-waypoint-dot={i} />
              </g>
            );
          })}
        </>
      )}

      {/* Ghost midpoint handle: a 2-point arrow (whether free, one end bound, or both ends
          bound — resolvedPts is always the full path including bound endpoints) shows one
          dimmed handle between its two points when selected. Clicking/dragging it inserts a
          real 3rd waypoint there (Excalidraw-style). In elbow mode (S4) this is the
          mid-segment bend handle: the inserted waypoint makes the route bend through it.
          Insert index depends on whether the start is bound: a
          bound start means `points` excludes it, so the new point is the first entry (index 0);
          a free/unbound start means `points[0]` IS the start point, so the new point goes after
          it (index 1). */}
      {selected && !editing && resolvedPts.length === 2 && (() => {
        const [sx, sy] = resolvedPts[0];
        const [ex, ey] = resolvedPts[1];
        const mid: [number, number] = [(sx + ex) / 2, (sy + ey) / 2];
        const insertAt = block.startBinding ? 0 : 1;
        return (
          <g className="group">
            <circle cx={mid[0]} cy={mid[1]} r={14 / scale}
              fill="transparent"
              style={{ cursor: 'pointer', pointerEvents: 'auto' }}
              onPointerDown={e => { onSelect?.(block.id, false); insertWaypointAndDrag(insertAt, mid, e); }} />
            <circle cx={mid[0]} cy={mid[1]} r={9} fill="var(--brand-blue)" className={`opacity-0 pointer-events-none ${draggingPt === null ? "group-hover:opacity-20" : ""}`} />
            <circle cx={mid[0]} cy={mid[1]} r={4}
              fill="var(--brand-blue)" opacity={0.6}
              style={{ pointerEvents: 'none' }}
              data-ghost-midpoint-dot={block.id} />
          </g>
        );
      })()}

      {/* Draggable binding endpoints: shown whenever editing or selected, so a selected arrow's
          endpoints can be re-bound/detached without entering waypoint-edit mode. */}
      {(editing || selected) && activeTool !== 'eraser' && (
        <>
          {startPos && (
            <g className="group">
              <circle cx={startPos[0]} cy={startPos[1]} r={14 / scale} fill="transparent" style={{ cursor: 'pointer', pointerEvents: 'auto' }} onPointerDown={e => beginBindingDrag('start', e)} />
              <circle cx={startPos[0]} cy={startPos[1]} r={9} fill="var(--brand-blue)" className={`opacity-0 pointer-events-none ${draggingPt === null ? "group-hover:opacity-20" : ""}`} />
              <circle cx={startPos[0]} cy={startPos[1]} r={5.5}
                fill="white" stroke={strokeColor} strokeWidth={1.5}
                data-binding-endpoint="start"
                style={{ pointerEvents: 'none' }} />
            </g>
          )}
          {endPos && (
            <g className="group">
              <circle cx={endPos[0]} cy={endPos[1]} r={14 / scale} fill="transparent" style={{ cursor: 'pointer', pointerEvents: 'auto' }} onPointerDown={e => beginBindingDrag('end', e)} />
              <circle cx={endPos[0]} cy={endPos[1]} r={9} fill="var(--brand-blue)" className={`opacity-0 pointer-events-none ${draggingPt === null ? "group-hover:opacity-20" : ""}`} />
              <circle cx={endPos[0]} cy={endPos[1]} r={5.5}
                fill="white" stroke={strokeColor} strokeWidth={1.5}
                data-binding-endpoint="end"
                style={{ pointerEvents: 'none' }} />
            </g>
          )}
        </>
      )}

    </g>
  );
}
