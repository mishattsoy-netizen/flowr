'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Plus, Pencil, Copy, Trash2, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useEscapeClose, usePopupLayer } from '@/components/ui/menu';

export interface CanvasPageInfo {
  id: string;
  name: string;
  shapeCount: number;
}

interface Props {
  pages: CanvasPageInfo[];
  activePageId: string;
  onSwitch: (id: string) => void;
  onAdd: () => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onRemove: (id: string) => void;
}

/**
 * Page switcher chip ("Page 1 ▾") with the pages menu (whiteboard S7): switch, rename inline,
 * duplicate, delete (disabled on the last page) and add. Portalled to <body> so the canvas
 * transforms can't clip it.
 */
export function CanvasPagesMenu({ pages, activePageId, onSwitch, onAdd, onRename, onDuplicate, onRemove }: Props) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  usePopupLayer(open, () => setOpen(false));
  useEscapeClose(open, () => setOpen(false));
  const active = pages.find((p) => p.id === activePageId) ?? pages[0];

  useEffect(() => {
    if (!open || !btnRef.current) { setPos(null); return; }
    const place = () => {
      const r = btnRef.current!.getBoundingClientRect();
      setPos({ left: Math.max(8, Math.min(window.innerWidth - 272, r.left)), top: r.bottom + 6 });
    };
    place();
    const raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [open]);

  const commitRename = () => {
    if (editingId) {
      const name = draft.trim();
      if (name) onRename(editingId, name);
    }
    setEditingId(null);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={`Pages — current: ${active?.name ?? 'Page 1'}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => { setOpen((v) => !v); setEditingId(null); }}
        onPointerDown={(e) => e.stopPropagation()}
        className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded-[6px] border border-[var(--bone-10)] bg-[var(--card-bg)] px-2 text-[11.5px] font-medium text-[var(--bone-90)] transition-colors hover:border-[var(--bone-20)] hover:text-[var(--bone-100)] cursor-pointer shadow-[0_2px_8px_rgba(0,0,0,0.12)] transition-colors duration-150 hover:border-[var(--brand-blue)] cursor-pointer"
      >
        <span className="min-w-0 flex-1 truncate text-left">{active?.name ?? 'Page 1'}</span>
        {pages.length > 1 && (
          <span className="shrink-0 text-[10px] tabular-nums text-[var(--bone-40)]">
            {pages.indexOf(active) + 1}/{pages.length}
          </span>
        )}
        <ChevronDown className="w-3 h-3 shrink-0 text-[var(--bone-50)]" />
      </button>

      {open && pos && typeof document !== 'undefined' && createPortal(
        <div ref={menuRef} className="fixed z-[5700] w-[264px]" style={{ left: pos.left, top: pos.top }}>
          <div className="flowr-menu" role="menu" aria-label="Design pages" data-popup-state="open" data-popup-motion="down-left" onPointerDown={(e) => e.stopPropagation()}>
            <div className="flowr-menu-label">Pages</div>
            {pages.map((p) => {
              const isActive = p.id === activePageId;
              const isEditing = editingId === p.id;
              return (
                <div key={p.id} className="flex items-center gap-1 px-1">
                  {isEditing ? (
                    <input
                      autoFocus
                      value={draft}
                      aria-label="Page name"
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') commitRename();
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      onBlur={commitRename}
                      className="h-7 flex-1 rounded-[8px] border border-[var(--brand-blue)] bg-[var(--card-bg)] px-2 text-[12px] text-[var(--bone-100)] outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      onClick={() => { onSwitch(p.id); setOpen(false); }}
                      className={cn(
                        'flowr-menu-item flex-1 justify-between',
                        isActive && 'bg-[var(--tone-blue-soft)]',
                      )}
                    >
                      <span className="truncate">{p.name}</span>
                      <span className="flex items-center gap-2 text-[10px] tabular-nums text-[var(--bone-40)]">
                        {p.shapeCount}
                        {isActive && <Check className="flowr-menu-check" />}
                      </span>
                    </button>
                  )}
                  {!isEditing && (
                    <span className="flex items-center gap-0.5">
                      <IconBtn label={`Rename ${p.name}`} onClick={() => { setEditingId(p.id); setDraft(p.name); }}>
                        <Pencil className="w-3 h-3" />
                      </IconBtn>
                      <IconBtn label={`Duplicate ${p.name}`} onClick={() => onDuplicate(p.id)}>
                        <Copy className="w-3 h-3" />
                      </IconBtn>
                      <IconBtn label={`Delete ${p.name}`} disabled={pages.length <= 1} onClick={() => onRemove(p.id)}>
                        <Trash2 className="w-3 h-3" />
                      </IconBtn>
                    </span>
                  )}
                </div>
              );
            })}
            <div className="px-1 pt-1 pb-1">
              <button
                type="button"
                className="flowr-menu-item w-full justify-start gap-2"
                onClick={() => onAdd()}
              >
                <Plus className="w-3.5 h-3.5" /> New page
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--bone-100)] opacity-50 hover:opacity-100 hover:bg-[var(--hover-bg)] disabled:opacity-30 disabled:cursor-default cursor-pointer"
    >
      {children}
    </button>
  );
}
