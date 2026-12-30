'use client';

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

const GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: 'Tools',
    items: [
      ['V', 'Select'], ['H', 'Pan'], ['R', 'Rectangle'], ['O', 'Ellipse'], ['D', 'Diamond'],
      ['A', 'Arrow'], ['L', 'Line'], ['P', 'Draw'], ['N', 'Sticky note'], ['T', 'Text'],
      ['I', 'Image'], ['F', 'Section'], ['E', 'Eraser'], ['Q', 'Tool lock'],
    ],
  },
  {
    title: 'Edit',
    items: [
      ['Ctrl+Z', 'Undo'], ['Ctrl+Y', 'Redo'], ['Ctrl+A', 'Select all'],
      ['Ctrl+C / X / V', 'Copy / Cut / Paste'], ['Ctrl+D', 'Duplicate'], ['Delete', 'Delete selection'],
      ['Ctrl+G', 'Group'], ['Ctrl+Shift+G', 'Ungroup'], ['Arrows', 'Nudge 1 px (Shift 10 px)'],
      ['Ctrl+] / [', 'Bring forward / send backward'], ['Ctrl+Shift+] / [', 'Bring to front / send to back'],
      ['Ctrl+K', 'Link selected text'], ['W / Alt+W', 'Auto ↔ fixed text width'],
    ],
  },
  {
    title: 'Canvas',
    items: [
      ['Click / Shift+click', 'Select / add or remove from selection'], ['Ctrl+click', 'Deep-select one layer in a group'],
      ['Space + drag', 'Pan'], ['Ctrl+wheel', 'Zoom'], ['Shift+1', 'Zoom to fit'],
      ['Shift+2', 'Zoom to selection'], ["Ctrl+'", 'Grid snap'], ['Ctrl+F', 'Find in canvas'],
      ['?', 'This sheet'], ['Esc', 'Exit editing / close'],
      ['Tab / Shift+Tab', 'Next sticky note'], ['Ctrl+Arrow', 'Add connected node'],
      ['Alt+Arrow', 'Jump to connected node'], ['Enter / Esc', 'Finish arrow or line'],
    ],
  },
];

/** Keyboard shortcuts sheet (whiteboard S7) — opened with `?` or the chrome button. */
export function CanvasShortcutsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div
      data-shortcuts-sheet
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      className="fixed inset-0 z-[6500] flex items-center justify-center bg-black/55"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="relative max-h-[82vh] w-[760px] max-w-[calc(100vw-32px)] overflow-y-auto rounded-[16px] border border-[var(--bone-12)] bg-panel p-6 shadow-[0_24px_64px_rgba(0,0,0,0.5)]">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[var(--bone-100)]">Design page shortcuts</h2>
          <button
            type="button"
            aria-label="Close shortcuts"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-6">
          {GROUPS.map((g) => (
            <div key={g.title}>
              <div className="mb-2 text-[10px] font-ui-label uppercase tracking-wide text-[var(--bone-40)]">{g.title}</div>
              <ul className="space-y-1.5">
                {g.items.map(([k, label]) => (
                  <li key={k + label} className="flex items-center justify-between gap-3 text-[12px] text-[var(--bone-80)]">
                    <span>{label}</span>
                    <kbd className="shrink-0 rounded-[6px] border border-[var(--bone-15)] bg-[var(--bone-6)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--bone-70)]">{k}</kbd>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
