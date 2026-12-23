'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Globe, Terminal, LayoutGrid, FileText, Frame, File, Search } from 'lucide-react';
import { useStore, generateId } from '@/data/store';
import { getEntityIcon } from '@/data/icons';
import { stripHtml } from '@/lib/utils';
import { Portal } from './Portal';

interface ColumnPickerPopupProps {
  column: 'left' | 'right';
  anchor: { x: number; y: number };
  onClose: () => void;
}

const POPUP_W = 280;

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="px-2.5 pb-1 pt-2 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--bone-35)]">{children}</div>;
}

/**
 * Split v2 column picker (5l.4): opened from a column's "+". Picks what fills that column —
 * open tabs, tools (Chat, Browser/Terminal as "soon" placeholders, Launcher) or a new Note/Canvas —
 * and a search field to find any page.
 */
export function ColumnPickerPopup({ column, anchor, onClose }: ColumnPickerPopupProps) {
  const entities = useStore((s) => s.entities);
  const openTabIds = useStore((s) => s.openTabIds);
  const leftId = useStore((s) => s.splitViewLeftId);
  const rightId = useStore((s) => s.splitViewRightId);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const otherId = column === 'left' ? rightId : leftId;

  useEffect(() => {
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  /** Put `id` (or null = launcher) into this column and focus it. */
  const place = (id: string | null) => {
    useStore.getState().setColumnEntity(column, id);
    if (id) {
      const st = useStore.getState();
      if (!st.openTabIds.includes(id)) useStore.setState({ openTabIds: [...st.openTabIds, id] });
      useStore.getState().setActiveEntityId(id);
    } else {
      const st = useStore.getState();
      const other = column === 'left' ? st.splitViewRightId : st.splitViewLeftId;
      if (other) useStore.getState().setActiveEntityId(other);
    }
    onClose();
  };

  const newPage = (type: 'note' | 'canvas') => {
    const id = generateId();
    useStore.getState().addEntity({
      id,
      title: `Untitled ${type === 'note' ? 'Note' : 'Canvas'}`,
      type,
      parentId: null,
      lastModified: Date.now(),
    });
    place(id);
  };

  const pageIcon = (e: (typeof entities)[number]) => (e.icon ? getEntityIcon(e.icon) : e.type === 'canvas' ? Frame : FileText);

  const pages = useMemo(
    () => entities.filter((e) => e.type === 'note' || e.type === 'canvas'),
    [entities],
  );

  // "Open" = the current open-tab strip (pages only), newest-appearance order.
  const openItems = openTabIds
    .map((id) => entities.find((e) => e.id === id))
    .filter((e): e is (typeof entities)[number] => !!e && (e.type === 'note' || e.type === 'canvas'));

  const q = query.trim().toLowerCase();
  const results = q
    ? pages
        .filter((e) => stripHtml(e.title || '').toLowerCase().includes(q))
        .sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0))
        .slice(0, 8)
    : [];

  const row = 'flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left text-[13px] text-[var(--bone-90)] transition-colors hover:bg-[var(--hover-bg)]';
  const soonRow = 'flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left text-[13px] text-[var(--bone-35)] cursor-default';

  const left = Math.max(8, Math.min(anchor.x, (typeof window !== 'undefined' ? window.innerWidth : 1440) - POPUP_W - 12));

  return (
    <Portal>
      <div
        ref={rootRef}
        role="dialog"
        aria-label="Open in column"
        className="fixed z-[90] w-[280px] overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] shadow-[0_16px_48px_rgba(0,0,0,0.45)]"
        style={{ left, top: anchor.y }}
      >
        <div className="flex items-center gap-2 border-b border-[var(--bone-10)] py-2.5 pl-3 pr-3.5">
          <Search className="h-4 w-4 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && q && results[0]) place(results[0].id);
            }}
            placeholder="Open in this column…"
            aria-label="Open in column"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]"
          />
        </div>
        <div className="flex max-h-[min(60vh,380px)] flex-col gap-0.5 overflow-y-auto p-1.5 scrollbar-thin">
          {q ? (
            results.length ? (
              results.map((e) => {
                const Icon = pageIcon(e);
                return (
                  <button key={e.id} type="button" onClick={() => place(e.id)} className={row}>
                    <Icon strokeWidth={2} className="h-4 w-4 shrink-0 opacity-70" />
                    <span className="min-w-0 flex-1 truncate">{stripHtml(e.title || 'Untitled')}</span>
                  </button>
                );
              })
            ) : (
              <div className="px-2.5 py-2 text-[12.5px] text-[var(--bone-35)]">No matching pages</div>
            )
          ) : (
            <>
              {openItems.length > 0 ? (
                <>
                  <SectionLabel>Open</SectionLabel>
                  {openItems.map((e) => {
                    const Icon = pageIcon(e);
                    return (
                      <button key={e.id} type="button" onClick={() => place(e.id)} className={row}>
                        <Icon strokeWidth={2} className="h-4 w-4 shrink-0 opacity-70" />
                        <span className="min-w-0 flex-1 truncate">{stripHtml(e.title || 'Untitled')}</span>
                      </button>
                    );
                  })}
                </>
              ) : null}
              <SectionLabel>Tools</SectionLabel>
              {otherId !== 'chat' ? (
                <button type="button" onClick={() => place('chat')} className={row}>
                  <MessageCircle strokeWidth={2} className="h-4 w-4 shrink-0 opacity-70" />
                  <span className="flex-1">Chat</span>
                </button>
              ) : null}
              <div className={soonRow} aria-disabled="true">
                <Globe strokeWidth={2} className="h-4 w-4 shrink-0 opacity-70" />
                <span className="flex-1">Browser</span>
                <span className="rounded-[5px] border border-[var(--bone-10)] px-1.5 py-0.5 text-[10px] uppercase tracking-wide">Soon</span>
              </div>
              <div className={soonRow} aria-disabled="true">
                <Terminal strokeWidth={2} className="h-4 w-4 shrink-0 opacity-70" />
                <span className="flex-1">Terminal</span>
                <span className="rounded-[5px] border border-[var(--bone-10)] px-1.5 py-0.5 text-[10px] uppercase tracking-wide">Soon</span>
              </div>
              <button type="button" onClick={() => place(null)} className={row}>
                <LayoutGrid strokeWidth={2} className="h-4 w-4 shrink-0 opacity-70" />
                <span className="flex-1">Launcher</span>
              </button>
              <SectionLabel>New</SectionLabel>
              <button type="button" onClick={() => newPage('note')} className={row}>
                <File strokeWidth={2} className="h-4 w-4 shrink-0 opacity-70" />
                <span className="flex-1">Note</span>
              </button>
              <button type="button" onClick={() => newPage('canvas')} className={row}>
                <Frame strokeWidth={2} className="h-4 w-4 shrink-0 opacity-70" />
                <span className="flex-1">Canvas</span>
              </button>
            </>
          )}
        </div>
      </div>
    </Portal>
  );
}
