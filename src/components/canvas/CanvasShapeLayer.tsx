"use client";

import { EditorBlock, CanvasStyleExt } from '@/data/store';
import { useCanvasStore, useCanvasEngineApi } from './CanvasEngineContext';
import { useMemo, useRef, useEffect } from 'react';
import { useDrag } from '@/hooks/useDrag';
import { activeDragOffsets } from '@/lib/canvasDragState';
import { getCornerRadius } from '@/lib/geometry/outline';
import { roundedRectPath, type CornerRadii } from '@/lib/canvas/roundedRect';
import { geoOverlayPaths, geoPathData, isGeoShapeKind } from '@/lib/canvas/geoShapes';
import { iconPaths } from '@/lib/canvas/icons';
import { gradientVector, shadowCss } from '@/lib/canvas/effects';
import { resolveCanvasStyle } from '@/lib/canvas/tokenBindings';
import { byZIndexAscending } from '@/lib/canvas/zOrder';
import type { CanvasTool } from './CanvasToolbar';


interface Props {
  blocks: EditorBlock[];
  selectedIds: Set<string>;
  viewport: { x: number; y: number; scale: number };
  activeTool?: CanvasTool;
  updateCanvasBlocks: (updates: { id: string; updates: Partial<EditorBlock> }[]) => void;
  onSelect: (id: string, addToSelection: boolean) => void;
  onCommit?: () => void;
  snapWithObjects?: (x: number, y: number, w: number, h: number, excludeId: string) => { x: number; y: number; guides: { type: 'h' | 'v'; coord: number; start: number; end: number }[] };
  onContextMenu?: (e: React.MouseEvent, blockId: string) => void;
  onDoubleClick?: (blockId: string) => void;
  /** Eraser tool: ids currently marked for deletion mid-gesture — rendered dimmed. */
  markedIds?: Set<string>;
}

function shapeStroke(style: CanvasStyleExt): string {
  return style.stroke && style.stroke !== 'transparent' ? style.stroke : 'rgba(233,233,226,0.35)';
}
function shapeFill(style: CanvasStyleExt): string {
  const fill = style.fill ?? 'transparent';
  if (fill === 'transparent' || fill === 'none') return 'transparent';
  // Token colours (rgba bones) and CSS colour functions carry their own alpha — pass them through.
  if (!fill.startsWith('#')) return fill;
  const op = style.fillOpacity ?? 0.15;
  // Convert hex to rgba
  const r = parseInt(fill.slice(1,3), 16);
  const g = parseInt(fill.slice(3,5), 16);
  const b = parseInt(fill.slice(5,7), 16);
  return `rgba(${r},${g},${b},${op})`;
}
function strokeDasharray(style: CanvasStyleExt): string {
  if (style.strokeStyle === 'dashed') return '8 4';
  if (style.strokeStyle === 'dotted') return '2 4';
  return 'none';
}

function ShapeEl({ block, isSelected, activeTool, gradientId, onPointerDown, onContextMenu }: {
  block: EditorBlock; isSelected: boolean; activeTool?: CanvasTool; gradientId?: string; onPointerDown: (e: React.PointerEvent) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}) {
  const style = resolveCanvasStyle(block.canvasStyleExt);
  const x = block.x ?? 0, y = block.y ?? 0;
  const w = block.width ?? 100, h = block.height ?? 60;
  const sw = style.strokeWidth ?? 1.5;
  const r = style.cornerRadius != null ? Math.max(0, Math.min(style.cornerRadius, Math.min(w, h) / 2)) : getCornerRadius(style.roundCorners, w, h);
  const stroke = shapeStroke(style);
  const fill = gradientId ? `url(#${gradientId})` : shapeFill(style);
  const fillOpacity = gradientId ? 1 : undefined;
  const da = strokeDasharray(style);
  const opacity = style.opacity ?? 1;
  const filter = shadowCss(style.shadow);

  const sharedProps = {
    stroke: stroke,
    strokeWidth: sw,
    strokeDasharray: da,
    strokeOpacity: style.strokeOpacity ?? 1,
    strokeLinejoin: 'round' as const,
    strokeLinecap: 'round' as const,
    fill,
    ...(fillOpacity !== undefined ? { fillOpacity } : {}),
    opacity,
    style: {
      cursor: activeTool === 'select' || activeTool === 'move' ? 'move' : activeTool === 'arrow' || activeTool === 'line' ? 'pointer' : 'crosshair',
      ...(filter ? { filter } : {}),
    },
    onPointerDown,
    onContextMenu,
  };

  const kind = block.shapeKind ?? 'rect';
  if (kind === 'icon') {
    const size = Math.min(w, h);
    const ox = x + (w - size) / 2;
    const oy = y + (h - size) / 2;
    const scale = size / 24;
    const strokeColor = style.stroke && style.stroke !== 'transparent' ? style.stroke : 'var(--bone-100)';
    return (
      <g opacity={opacity} onPointerDown={onPointerDown} onContextMenu={onContextMenu}
        style={{ cursor: activeTool === 'select' || activeTool === 'move' ? 'move' : 'crosshair', ...(filter ? { filter } : {}) }}>
        <g transform={`translate(${ox} ${oy}) scale(${scale})`} fill="none" stroke={strokeColor} strokeWidth={style.strokeWidth ?? 2} strokeLinecap="round" strokeLinejoin="round">
          {iconPaths(style.icon).map((d, i) => <path key={i} d={d} />)}
        </g>
      </g>
    );
  }
  if (kind === 'rect') {
    // S1 / schema v3: per-corner radii and inside strokes (same geometry rules as the SVG export).
    const insideStroke = style.strokeAlign === 'inside' && sw > 0;
    if (!style.cornerRadii && !insideStroke) {
      return <rect x={x} y={y} width={w} height={h} rx={r} ry={r} {...sharedProps} />;
    }
    const radii: CornerRadii = style.cornerRadii ?? [r, r, r, r];
    const d = roundedRectPath(x, y, w, h, radii);
    if (!insideStroke) return <path d={d} {...sharedProps} />;
    const inset: CornerRadii = [
      Math.max(0, radii[0] - sw / 2),
      Math.max(0, radii[1] - sw / 2),
      Math.max(0, radii[2] - sw / 2),
      Math.max(0, radii[3] - sw / 2),
    ];
    const dIn = roundedRectPath(x + sw / 2, y + sw / 2, Math.max(0, w - sw), Math.max(0, h - sw), inset);
    return (
      <g opacity={opacity} style={sharedProps.style} onPointerDown={onPointerDown} onContextMenu={onContextMenu}>
        <path d={d} fill={fill} {...(fillOpacity !== undefined ? { fillOpacity } : {})} />
        <path d={dIn} fill="none" stroke={stroke} strokeWidth={sw} strokeDasharray={da} strokeOpacity={style.strokeOpacity ?? 1} strokeLinejoin="round" strokeLinecap="round" style={{ pointerEvents: 'none' }} />
      </g>
    );
  }
  if (kind === 'ellipse') {
    return <ellipse cx={x + w/2} cy={y + h/2} rx={w/2} ry={h/2} {...sharedProps} />;
  }
  if (kind === 'pill') {
    const pr = Math.min(w, h) / 2;
    return <rect x={x} y={y} width={w} height={h} rx={pr} ry={pr} {...sharedProps} />;
  }
  if (kind === 'sticky') {
    const sr = Math.min(12, w * 0.12);
    return <rect x={x} y={y} width={w} height={h} rx={sr} ry={sr} {...sharedProps} />;
  }
  // Every other geo kind: one filled path + optional stroke-only detail lines (x-box, check, cylinder lip).
  if (block.shapeKind === 'diamond' || isGeoShapeKind(block.shapeKind)) {
    const overlays = geoOverlayPaths(kind, x, y, w, h);
    if (overlays.length === 0) return <path d={geoPathData(kind, x, y, w, h, r)} {...sharedProps} />;
    return (
      <g>
        <path d={geoPathData(kind, x, y, w, h, r)} {...sharedProps} />
        {overlays.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke={stroke}
            strokeWidth={sw}
            strokeOpacity={style.strokeOpacity ?? 1}
            strokeDasharray={da}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={opacity}
            style={{ pointerEvents: 'none' }}
          />
        ))}
      </g>
    );
  }

  return null;
}

export function CanvasShapeLayer({ blocks: initialBlocks, selectedIds, viewport, activeTool, updateCanvasBlocks, onSelect, onCommit, snapWithObjects, onContextMenu, onDoubleClick, markedIds }: Props) {
  const liveBlocks = useCanvasStore(s => s.blocks);
  const shapes = useMemo(() => {
    const initialIds = new Set(initialBlocks.map(b => b.id));
    return liveBlocks
      .filter(b => b.type === 'shape' && initialIds.has(b.id))
      .sort(byZIndexAscending);
  }, [liveBlocks, initialBlocks]);

  const viewportRef = useRef(viewport);
  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);

  const engineApi = useCanvasEngineApi();
  const { startDrag } = useDrag({
    canvasId: engineApi.getState().id,
    viewportRef,
    blocks: initialBlocks,
    selectedIds,
    snapWithObjects,
    updateCanvasBlocks,
    onCommit,
  });

  const handleShapePointerDown = (e: React.PointerEvent, clickedBlock: EditorBlock) => {
    const canDrag = activeTool === 'select' || activeTool === 'move';
    const link = clickedBlock.canvasStyleExt?.link;
    if (link && (e.ctrlKey || e.metaKey)) {
      e.stopPropagation();
      window.open(link, '_blank', 'noopener,noreferrer');
      return;
    }

    // For selection tools: stop propagation and handle drag
    if (canDrag) {
      e.stopPropagation();
      const isAlreadySelected = selectedIds.has(clickedBlock.id);

      if (!isAlreadySelected) {
        onSelect(clickedBlock.id, e.shiftKey);
      }

      if (e.button !== 0) return;

      startDrag(e, clickedBlock);
    }
    // For creation tools (rect, ellipse, diamond, etc.): let event bubble
    // to the background handler so new shapes can be created over existing ones
  };

  return (
    <svg
      className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
      style={{ zIndex: 1 }}
    >
      <defs>
        {shapes.filter(b => b.canvasStyleExt?.gradient?.from && b.canvasStyleExt?.gradient?.to).map(b => {
          const g = b.canvasStyleExt!.gradient!;
          const v = gradientVector(g.angle ?? 135);
          return (
            <linearGradient key={b.id} id={`grad-${b.id}`} x1={v.x1} y1={v.y1} x2={v.x2} y2={v.y2}>
              <stop offset="0%" stopColor={g.from} />
              <stop offset="100%" stopColor={g.to} />
            </linearGradient>
          );
        })}
      </defs>
      {shapes.filter(b => b.shapeKind !== 'arrow' && b.shapeKind !== 'line' && b.shapeKind !== 'freedraw').map(b => {
        return (
          <g 
            key={b.id} 
            id={b.id}
            style={{
              pointerEvents: 'auto',
              opacity: markedIds?.has(b.id) ? 0.3 : undefined,
              transform: (() => {
                // During drag, return undefined so React leaves useDrag's translate3d intact.
                if (activeDragOffsets.has(b.id)) return undefined;
                const rotation = b.canvasStyleExt?.rotation ?? 0;
                const flipH = b.canvasStyleExt?.flipH ? ' scaleX(-1)' : '';
                const flipV = b.canvasStyleExt?.flipV ? ' scaleY(-1)' : '';
                // Return '' (not undefined) so React clears residual translate after drop
                return (rotation || flipH || flipV) ? `rotate(${rotation}deg)${flipH}${flipV}` : '';
              })(),
              transformOrigin: `${(b.x ?? 0) + (b.width ?? 0) / 2}px ${(b.y ?? 0) + (b.height ?? 0) / 2}px`,
            }}
          >
            <ShapeEl
              block={b}
              isSelected={selectedIds.has(b.id)}
              activeTool={activeTool}
              gradientId={b.canvasStyleExt?.gradient?.from && b.canvasStyleExt?.gradient?.to ? `grad-${b.id}` : undefined}
              onPointerDown={(e) => handleShapePointerDown(e, b)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onContextMenu?.(e, b.id);
              }}
            />
          </g>
        );
      })}
    </svg>
  );
}
