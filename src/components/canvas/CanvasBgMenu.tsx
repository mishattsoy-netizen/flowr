'use client';

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export interface BgMenuItem {
  key: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  run: () => void;
}

/** Canvas background right-click menu (whiteboard S7) at the cursor position. */
export function CanvasBgMenu({ x, y, items, onClose }: { x: number; y: number; items: BgMenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', onDown, true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  if (typeof document === 'undefined') return null;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const left = Math.max(8, Math.min(x, vw - 236));
  const top = Math.max(8, Math.min(y, vh - (items.length * 34 + 28)));
  return createPortal(
    <div ref={ref} className="fixed z-[5700] w-[228px]" style={{ left, top }} data-canvas-bg-menu>
      <div className="flowr-menu" role="menu" aria-label="Design page actions" data-popup-state="open" data-popup-motion="down-left">
        {items.map((it) => (
          <button
            key={it.key}
            type="button"
            role="menuitem"
            disabled={it.disabled}
            className="flowr-menu-item w-full justify-between disabled:opacity-40"
            onClick={() => { it.run(); onClose(); }}
          >
            <span className={it.danger ? 'text-[var(--tone-red)]' : undefined}>{it.label}</span>
            {it.shortcut && <span className="text-[10px] text-[var(--bone-40)]">{it.shortcut}</span>}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
