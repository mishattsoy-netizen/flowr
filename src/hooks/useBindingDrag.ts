import { useCallback } from 'react';
import { EditorBlock } from '@/data/store';
import { getCanvasEngine } from '@/lib/canvas/engine/registry';
import { findBindableBlockAt, resolveBindingAt } from '@/lib/canvas/classifyBinding';
import { blockOutlineKind } from '@/lib/geometry/binding';
import { nearestPointOnOutline, getCornerRadius } from '@/lib/geometry/outline';
import { buildArrowPaths, computeRenderPoints } from '@/lib/geometry/arrowPath';
import { syncArrowLabelDom } from '@/lib/canvas/labelDomSync';
import { resolvePoints } from '@/lib/geometry/resolvePoints';
import { dropEndpointForBinding } from '@/lib/canvas/waypointEdit';

export interface UseBindingDragArgs {
  entityId: string;
  canvasContainerRef: React.RefObject<HTMLDivElement | null>;
  viewportRef: React.RefObject<{ x: number; y: number; scale: number }>;
  history: { push: (blocks: EditorBlock[]) => void };
  setHoverBindTargetId: (id: string | null, target?: EditorBlock | null, point?: [number, number]) => void;
}

export function useBindingDrag({
  entityId,
  canvasContainerRef,
  viewportRef,
  history,
  setHoverBindTargetId,
}: UseBindingDragArgs) {
  const handleBindingDrag = useCallback((blockId: string, end: 'start' | 'end', e: React.PointerEvent) => {
    e.stopPropagation();
    const rect = canvasContainerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const toCanvas = (ev: PointerEvent | React.PointerEvent): [number, number] => {
      const vp = viewportRef.current;
      return [(ev.clientX - rect.left - vp.x) / vp.scale, (ev.clientY - rect.top - vp.y) / vp.scale];
    };

    const move = (ev: PointerEvent) => {
      const p = toCanvas(ev);
      const live = getCanvasEngine(entityId).getState().blocks.filter(b => b.canvasId === entityId && b.id !== blockId);
      const target = findBindableBlockAt(p, live);
      setHoverBindTargetId(target?.id ?? null, target, p);

      // One resolver for both the preview and the commit below, so the endpoint lands exactly
      // where the drag showed it — previously the preview always clipped to the outline even
      // when the binding being committed was an interior fixedPoint.
      const resolved = target ? resolveBindingAt(p, target) : null;
      const hoverBinding = resolved?.binding ?? undefined;
      const previewPt = resolved?.previewPt ?? p;

      const block = getCanvasEngine(entityId).getState().blocks.find(b => b.id === blockId);
      if (!block) return;

      // Imperatively update the SVG path DOM and handle dots for 120fps smooth drag without store stutter
      const gEl = document.querySelector<SVGGElement>(`g[data-arrow-root="${blockId}"]`);
      if (gEl) {
        let currentDragPts: [number, number][];
        if (end === 'start') {
          currentDragPts = [previewPt, ...(block.startBinding ? (block.points ?? []) : (block.points ?? []).slice(1))];
        } else {
          const pts = block.endBinding ? (block.points ?? []) : (block.points ?? []).slice(0, -1);
          currentDragPts = [...pts, previewPt];
        }

        // Preserve non-dragged binding so elbow geometry stays intact for the opposite end
        const blockCopy: EditorBlock = {
          ...block,
          startBinding: end === 'start' ? hoverBinding : block.startBinding,
          endBinding: end === 'end' ? hoverBinding : block.endBinding,
          points: currentDragPts,
        };

        const resolvedPtsCopy = resolvePoints(blockCopy, live);

        const getBlockRect = (id: string) => {
          const b = live.find(x => x.id === id);
          return b ? { x: b.x ?? 0, y: b.y ?? 0, width: b.width ?? 280, height: b.height ?? 100 } : null;
        };

        const paths = buildArrowPaths(blockCopy, resolvedPtsCopy, getBlockRect);
        // The label and its mask are React-rendered from the store, which this gesture doesn't
        // touch until pointerup — without this they'd stay put and snap over on drop.
        syncArrowLabelDom(blockId, computeRenderPoints(blockCopy, resolvedPtsCopy, getBlockRect), getCanvasEngine(entityId).getState().blocks);

        const hitboxPath = gEl.querySelector(`path[data-connection-hitbox="${blockId}"]`);
        if (hitboxPath) hitboxPath.setAttribute('d', paths.line);
        const visiblePath = gEl.querySelector(`path[data-connection-path="${blockId}"]`);
        if (visiblePath) visiblePath.setAttribute('d', paths.line);
        const startHeadEl = gEl.querySelector(`path[data-arrowhead-start="${blockId}"]`);
        if (startHeadEl && paths.startHead) startHeadEl.setAttribute('d', paths.startHead.d);
        const endHeadEl = gEl.querySelector(`path[data-arrowhead-end="${blockId}"]`);
        if (endHeadEl && paths.endHead) endHeadEl.setAttribute('d', paths.endHead.d);

        // Update real-time handle dot positions for the dragged endpoint
        const draggedPt = end === 'start' ? resolvedPtsCopy[0] : resolvedPtsCopy[resolvedPtsCopy.length - 1];

        // Update SVG circle handle
        const svgCircle = gEl.querySelector(`circle[data-binding-endpoint="${end}"]`);
        if (svgCircle) {
          svgCircle.setAttribute('cx', String(draggedPt[0]));
          svgCircle.setAttribute('cy', String(draggedPt[1]));
        }

        // Ghost midpoint (the dimmed blue placeholder waypoint) lives in the SVG group, so it
        // must be updated independently of the portal overlay below — the overlay unmounts for
        // the duration of an endpoint drag, and nesting this inside it left the ghost frozen
        // until drop.
        if (resolvedPtsCopy.length === 2 && blockCopy.pathMode !== 'elbow') {
          const [gsx, gsy] = resolvedPtsCopy[0];
          const [gex, gey] = resolvedPtsCopy[1];
          const gMidX = (gsx + gex) / 2;
          const gMidY = (gsy + gey) / 2;
          const svgGhostHitbox = gEl.querySelector(`circle[data-ghost-midpoint-hitbox="${blockId}"]`);
          if (svgGhostHitbox) { svgGhostHitbox.setAttribute('cx', String(gMidX)); svgGhostHitbox.setAttribute('cy', String(gMidY)); }
          const svgGhostDot = gEl.querySelector(`circle[data-ghost-midpoint-dot="${blockId}"]`);
          if (svgGhostDot) { svgGhostDot.setAttribute('cx', String(gMidX)); svgGhostDot.setAttribute('cy', String(gMidY)); }
        }

        // Update Portal Overlay circles
        const portalOverlay = document.getElementById(`arrow-overlay-${blockId}`);
        if (portalOverlay) {
          const hitDot = portalOverlay.querySelector(`circle[data-portal-endpoint-hitbox="${end}"]`);
          const visDot = portalOverlay.querySelector(`circle[data-portal-endpoint-dot="${end}"]`);
          const boundsX = parseFloat(portalOverlay.style.left) || 0;
          const boundsY = parseFloat(portalOverlay.style.top) || 0;

          if (hitDot && visDot) {
            const relX = draggedPt[0] - boundsX;
            const relY = draggedPt[1] - boundsY;
            hitDot.setAttribute('cx', String(relX));
            hitDot.setAttribute('cy', String(relY));
            visDot.setAttribute('cx', String(relX));
            visDot.setAttribute('cy', String(relY));
          }

          // Update ghost midpoint dot if present
          if (resolvedPtsCopy.length === 2 && blockCopy.pathMode !== 'elbow') {
            const [sx, sy] = resolvedPtsCopy[0];
            const [ex, ey] = resolvedPtsCopy[1];
            const midX = (sx + ex) / 2;
            const midY = (sy + ey) / 2;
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

    const up = (ev: PointerEvent) => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      setHoverBindTargetId(null);

      const p = toCanvas(ev);
      const live = getCanvasEngine(entityId).getState().blocks.filter(b => b.canvasId === entityId && b.id !== blockId);
      const target = findBindableBlockAt(p, live);
      const block = getCanvasEngine(entityId).getState().blocks.find(b => b.id === blockId);

      if (block) {
        if (target) {
          const binding = resolveBindingAt(p, target).binding ?? undefined;
          if (binding) {
            const wasAlreadyBound = end === 'start' ? !!block.startBinding : !!block.endBinding;
            const pts = dropEndpointForBinding(block.points ?? [], end, wasAlreadyBound);
            getCanvasEngine(entityId).getState().updateCanvasBlock(blockId, end === 'start' ? { startBinding: binding, points: pts } : { endBinding: binding, points: pts });
          }
        } else {
          // Free endpoint release: commit free point
          const previewPt = p;
          if (end === 'start') {
            const pts = [previewPt, ...(block.startBinding ? (block.points ?? []) : (block.points ?? []).slice(1))];
            getCanvasEngine(entityId).getState().updateCanvasBlock(blockId, { startBinding: undefined, points: pts });
          } else {
            const pts = block.endBinding ? (block.points ?? []) : (block.points ?? []).slice(0, -1);
            getCanvasEngine(entityId).getState().updateCanvasBlock(blockId, { endBinding: undefined, points: [...pts, previewPt] });
          }
        }
      }
      history.push(getCanvasEngine(entityId).getState().blocks.filter(b => b.canvasId === entityId));
    };

    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  }, [entityId, canvasContainerRef, viewportRef, history, setHoverBindTargetId]);

  return { handleBindingDrag };
}
