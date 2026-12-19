"use client";

import { cn } from '@/lib/utils';

export type HandlePosition = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface ResizeHandleProps {
  position: HandlePosition;
  onResizeStart: (position: HandlePosition, e: React.PointerEvent) => void;
  isSelected?: boolean;
  gap?: number;
}

const CURSOR_MAP: Record<HandlePosition, string> = {
  nw: 'nw-resize',
  n: 'n-resize',
  ne: 'ne-resize',
  e: 'e-resize',
  se: 'se-resize',
  s: 's-resize',
  sw: 'sw-resize',
  w: 'w-resize',
};

const POSITION_CLASSES: Record<HandlePosition, string> = {
  nw: '-top-[5px] -left-[5px] w-2 h-2',
  n: '-top-[5px] left-[5px] right-[5px] h-3',
  ne: '-top-[5px] -right-[5px] w-2 h-2',
  e: 'top-[5px] bottom-[5px] -right-[5px] w-3',
  se: '-bottom-[5px] -right-[5px] w-2 h-2',
  s: '-bottom-[5px] left-[5px] right-[5px] h-3',
  sw: '-bottom-[5px] -left-[5px] w-2 h-2',
  w: 'top-[5px] bottom-[5px] -left-[5px] w-3',
};

function getGapStyle(position: HandlePosition, gap?: number): React.CSSProperties {
  if (!gap) return {};
  const base = 5;
  const off = `${base + gap}px`;
  switch (position) {
    case 'nw': return { top: `-${off}`, left: `-${off}` };
    case 'n': return { top: `-${off}` };
    case 'ne': return { top: `-${off}`, right: `-${off}` };
    case 'e': return { right: `-${off}` };
    case 'se': return { bottom: `-${off}`, right: `-${off}` };
    case 's': return { bottom: `-${off}` };
    case 'sw': return { bottom: `-${off}`, left: `-${off}` };
    case 'w': return { left: `-${off}` };
  }
}

export function ResizeHandle({ position, onResizeStart, isSelected, gap }: ResizeHandleProps) {
  const isCorner = ['nw', 'ne', 'se', 'sw'].includes(position);

  return (
    <div
      className={cn(
        "absolute z-[200]",
        isCorner ? "bg-[var(--app-panel)] border border-[var(--brand-blue)] rounded-[2px] shadow-sm transition-all duration-150 ease-out" : "",
        // pointer-events-auto is explicit (not inherited): frame roots are pointer-events-none,
        // and the handles must stay interactive inside them.
        isSelected ? "pointer-events-auto" : "pointer-events-none opacity-0 scale-100",
        isCorner && isSelected ? "opacity-100 scale-100 hover:scale-135 hover:bg-[var(--brand-blue)] hover:border-[var(--brand-blue)]" : "",
        !isCorner && isSelected ? "bg-transparent hover:bg-transparent scale-100" : "", // Invisible edge handles
        POSITION_CLASSES[position],
      )}
      style={{ cursor: CURSOR_MAP[position], ...getGapStyle(position, gap) }}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onResizeStart(position, e);
      }}
    />
  );
}

