"use client";

import { useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { HandlePosition, ResizeHandle } from './ResizeHandle';

const HANDLES: HandlePosition[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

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

interface MultiSelectionBoxProps {
  boundingBox: { x: number; y: number; w: number; h: number } | null;
  selectedCount: number;
  onResizeStart: (handle: HandlePosition, e: React.PointerEvent) => void;
  onRotateStart?: (e: React.PointerEvent) => void;
  /** Scale tool (S7): render the handle frame even for a single selected layer. */
  force?: boolean;
  /** Scale tool: no corner rotation zones. */
  hideRotate?: boolean;
}

import { useDragState } from '@/lib/canvasDragState';

export function MultiSelectionBox({ boundingBox, selectedCount, onResizeStart, onRotateStart, force = false, hideRotate = false }: MultiSelectionBoxProps) {
  const boxRef = useRef<HTMLDivElement>(null);

  // After every React render (e.g. post-commit), clear stale transform set by drag subscription,
  // BUT only if no drag is currently active (so mid-drag React renders don't cause 1-frame jitter).
  useLayoutEffect(() => {
    const el = boxRef.current;
    const isDragging = Object.keys(useDragState.getState().offsets).length > 0;
    if (el && el.style.transform && !isDragging) {
      el.style.transform = '';
    }
  });

  if ((!force && selectedCount < 2) || !boundingBox) return null;

  return (
    <div
      ref={boxRef}
      id="multi-selection-box"
      className="absolute pointer-events-none z-[2999]"
      style={{
        left: boundingBox.x,
        top: boundingBox.y,
        width: boundingBox.w,
        height: boundingBox.h,
      }}
    >
      {/* Sharp-corner selection outline sitting exactly 1px outside of the bounding box */}
      <div className="absolute -inset-[1px] border border-[var(--brand-blue)] pointer-events-none rounded-none z-[190] transition-opacity duration-150 ease-out" />

      {/* Corner rotation trigger zones (Figma-style) */}
      {onRotateStart && !hideRotate && (
        <div className="absolute inset-0 pointer-events-none transition-opacity duration-150 ease-out z-[195]">
          {CORNER_ROTATE_ZONES.map(({ id, cls, cursor }) => (
            <div
              key={id}
              className={cn("absolute w-6 h-6 z-[195]", cls)}
              style={{
                cursor: ROTATE_CURSORS[cursor],
                pointerEvents: 'auto',
              }}
              onPointerDown={onRotateStart}
            />
          ))}
        </div>
      )}

      {/* 8 resize handles */}
      <div className="absolute inset-0 pointer-events-none transition-opacity duration-150 ease-out z-[200]">
        {HANDLES.map(h => (
          <ResizeHandle
            key={h}
            position={h}
            isSelected={true}
            onResizeStart={(pos, e) => onResizeStart(pos, e)}
          />
        ))}
      </div>
    </div>
  );
}
