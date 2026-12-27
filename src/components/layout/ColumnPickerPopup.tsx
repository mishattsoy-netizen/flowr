'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Globe, Terminal, LayoutGrid, File, Frame } from 'lucide-react';
import { useStore, generateId } from '@/data/store';
import { useBrowserTabsStore } from '@/data/browserTabsStore';
import { useLauncherTabsStore } from '@/data/launcherTabsStore';
import { getEntityIcon } from '@/data/icons';
import { cn, stripHtml } from '@/lib/utils';
import { Portal } from './Portal';
import { NEW_PAGE_KINDS, NewPageKindRow, PageTypeChip, type NewPageType } from '@/components/ui/new-page-chip';
import { createEmptyInteractivePage } from '@/data/interactivePages';
import { ScrollFade } from '@/components/ui/ScrollFade';
import { MenuSearch, MenuSection } from '@/components/ui/menu';
import { useAnchoredPopup } from '@/lib/ui/useAnchoredPopup';

interface ColumnPickerPopupProps {
  column: 'left' | 'right';
  anchor: { x: number; y: number };
  onClose: () => void;
  /** 'closing' plays the exit animation while the parent keeps this mounted for one beat. */
  popupState?: 'open' | 'closing';
  /** Pane strips only take content pages (notes, canvases, folders) — no Chat / Browser / Launcher rows. */
  contentOnly?: boolean;
}

const POPUP_W = 248;

type IconType = typeof File;
interface Row {
  key: string;
  label: string;
  Icon: IconType;
  run: () => void;
  color?: string;
  idx?: number;
}

/**
 * Split v2 column picker (5l.4) — same popup as the fullscreen tabs "+" (NewTabPopup):
 * flowr-menu surface, boxed search field, arrow-key navigation, section labels and the
 * coloured chip rows for new pages. Picks what fills this column: open tabs, tools
 * (Chat, Browser, Launcher; Terminal soon) or a new Note/Canvas.
 */
export function ColumnPickerPopup({ column, anchor, onClose, contentOnly, popupState = 'open' }: ColumnPickerPopupProps) {
  // Portaled to document.body: fixed placement from the anchor point, clamped to the viewport and
  // flipped above the trigger when the column / window is too short below it.
  const popup = useAnchoredPopup({
    open: true,
    anchor,
    width: POPUP_W,
    height: 420,
    prefer: 'below',
    align: 'start',
    gap: 0,
  });
  const entities = useStore((s) => s.entities);
  const openTabIds = useStore((s) => s.openTabIds);
  const recentEntityIds = useStore((s) => s.recentEntityIds);
  const leftId = useStore((s) => s.splitViewLeftId);
  const rightId = useStore((s) => s.splitViewRightId);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0)
  // Keyboard navigation scrolls the list; hover never does (avoids scroll jank/teleport).
  const navByKeyRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const otherId = column === 'left' ? rightId : leftId;

  useEffect(() => {
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  // Keep the highlight on the top match for every new query.
  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  /** Put `id` (or null = launcher) into this column and focus it. */
  const place = (id: string | null) => {
    if (id === 'browser') {
      // Browser tabs are split-only and multi-tab: each pick opens a new browser tab.
      const bt = useBrowserTabsStore.getState();
      bt.hydrate();
      bt.openTab();
      useStore.getState().setColumnEntity(column, 'browser');
      const st = useStore.getState();
      if (st.openTabIds.includes('browser')) {
        useStore.setState({ openTabIds: st.openTabIds.filter((x) => x !== 'browser') });
      }
      onClose();
      return;
    }
    useStore.getState().setColumnEntity(column, id === null ? 'launcher' : id);
    if (id) {
      const st = useStore.getState();
      if (!st.openTabIds.includes(id)) useStore.setState({ openTabIds: [...st.openTabIds, id] });
      useStore.getState().setActiveEntityId(id);
    } else {
      // Launcher selected: open a new launcher tab in this workspace header.
      const lt = useLauncherTabsStore.getState();
      lt.hydrate();
      lt.openTab();
      const st = useStore.getState();
      const other = column === 'left' ? st.splitViewRightId : st.splitViewLeftId;
      if (other) useStore.getState().setActiveEntityId(other);
    }
    onClose();
  };

  const newPage = (type: NewPageType) => {
    if (type === 'interactive') {
      // Interactive pages are vault pages: create one with the EMPTY page marker (template picker
      // shows in PageView), then place it in this column.
      void createEmptyInteractivePage().then((id) => {
        if (id) place(id);
        else onClose();
      });
      return;
    }
    const id = generateId();
    useStore.getState().addEntity({
      id,
      title: `Untitled ${type === 'note' ? 'Note' : 'Design page'}`,
      type,
      parentId: null,
      lastModified: Date.now(),
    });
    place(id);
  };

  const pageIcon = (e: (typeof entities)[number]) => (e.icon ? getEntityIcon(e.icon) : e.type === 'canvas' ? Frame : File);

  const pages = useMemo(
    () => entities.filter((e) => e.type === 'note' || e.type === 'canvas' || e.type === 'page'),
    [entities],
  );

  // "Recent" = recently opened/edited pages that are NOT already open as header tabs.
  const openPageDocIds = new Set(
    openTabIds.filter((id) => {
      const e = entities.find((x) => x.id === id);
      return !!e && (e.type === 'note' || e.type === 'canvas' || e.type === 'page');
    }),
  );
  const recentCandidates: typeof entities = [];
  const seenRecent = new Set<string>();
  for (const id of recentEntityIds) {
    if (openPageDocIds.has(id) || seenRecent.has(id)) continue;
    const ent = entities.find((e) => e.id === id && (e.type === 'note' || e.type === 'canvas' || e.type === 'page'));
    if (ent) {
      seenRecent.add(ent.id);
      recentCandidates.push(ent);
    }
    if (recentCandidates.length === 3) break;
  }
  if (recentCandidates.length < 3) {
    const byModified = pages
      .filter((e) => !seenRecent.has(e.id) && !openPageDocIds.has(e.id))
      .sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0));
    for (const ent of byModified) {
      if (recentCandidates.length === 3) break;
      seenRecent.add(ent.id);
      recentCandidates.push(ent);
    }
  }

  const q = query.trim().toLowerCase();
  const results = q
    ? pages
        .filter((e) => stripHtml(e.title || '').toLowerCase().includes(q))
        .sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0))
        .slice(0, 8)
    : [];

  const openRows: Row[] = q
    ? []
    : recentCandidates.map((e) => ({ key: `o-${e.id}`, label: stripHtml(e.title || 'Untitled'), Icon: pageIcon(e), run: () => place(e.id) }));
  const openKeys = new Set(openRows.map((r) => r.key));
  const toolLeadRows: Row[] = q
    ? []
    : [
        ...(!contentOnly && otherId !== 'chat' ? [{ key: 't-chat', label: 'Chat', Icon: MessageCircle, run: () => place('chat') }] : []),
        // Launcher always sits above Browser (it is the empty-column option).
        { key: 't-launcher', label: 'Launcher', Icon: LayoutGrid, run: () => place(null) },
        ...(otherId !== 'browser' ? [{ key: 't-browser', label: 'Browser', Icon: Globe, run: () => place('browser') }] : []),
      ];
  const toolTailRows: Row[] = [];
  const newRows: Row[] = q
    ? []
    : NEW_PAGE_KINDS.filter((k) => !k.soon).map((k) => ({
        key: `n-${k.type}`,
        label: k.label,
        Icon: k.Icon,
        color: k.color,
        run: () => newPage(k.type),
      }));
  const searchRows: Row[] = q
    ? results.map((e) => ({ key: `s-${e.id}`, label: stripHtml(e.title || 'Untitled'), Icon: pageIcon(e), run: () => place(e.id) }))
    : [];

  // Flat order for arrow-key navigation (matches the rendered order).
  const listItems: Row[] = q ? searchRows : [...openRows, ...toolLeadRows, ...toolTailRows, ...newRows];
  listItems.forEach((r, i) => {
    r.idx = i;
  });

  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [q]);

  useEffect(() => {
    if (!navByKeyRef.current) return;
    navByKeyRef.current = false;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!listItems.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      navByKeyRef.current = true;
      setActiveIndex((i) => (i + 1) % listItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      navByKeyRef.current = true;
      setActiveIndex((i) => (i - 1 + listItems.length) % listItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      listItems[Math.min(activeIndex, listItems.length - 1)]?.run();
    }
  };

  const sectionLabel = (text: string) => <MenuSection>{text}</MenuSection>;

  const renderRow = (row: Row) => {
    const active = row.idx === activeIndex;
    if (row.color) {
      // Chip rows: uniform 8px inset around the chip — same as the fullscreen "+" popup.
      return (
        <button
          key={row.key}
          type="button"
          data-idx={row.idx}
          onMouseEnter={() => setActiveIndex(row.idx ?? 0)}
          onClick={row.run}
          className={cn(
            'flex w-full items-center gap-2.5 rounded-[8px] p-2 text-left text-[13px] font-medium tracking-wide transition-colors',
            active ? 'bg-[var(--hover-bg)] text-[var(--bone-100)]' : 'text-[var(--bone-90)] hover:bg-[var(--hover-bg)]',
          )}
        >
          <PageTypeChip color={row.color} icon={row.Icon} />
          <span className="min-w-0 flex-1 truncate">{row.label}</span>
        </button>
      );
    }
    return (
      <button
        key={row.key}
        type="button"
        data-idx={row.idx}
        onMouseEnter={() => setActiveIndex(row.idx ?? 0)}
        onClick={row.run}
        className={cn('flowr-menu-item', active && 'bg-[var(--hover-bg)]')}
      >
        <row.Icon strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0 text-[var(--bone-60)]" />
        <span className="min-w-0 flex-1 truncate">{row.label}</span>
      </button>
    );
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-[9998]" onClick={onClose} />
      <div
        ref={popup.ref}
        role="dialog"
        aria-label="Open in column"
        data-flowr-popup="column-picker"
        data-popup-state={popupState}
        data-popup-motion={popup.side === 'above' ? 'up-left' : 'down-left'}
        className="flowr-menu fixed z-[9999] w-[248px] overflow-y-auto [-webkit-app-region:no-drag]"
        style={popup.style}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search field — focused on open, same box as the fullscreen "+" popup */}
        <MenuSearch
          inputRef={inputRef}
          autoFocus
          value={query}
          onChange={(v) => setQuery(v)}
          onKeyDown={onKeyDown}
          placeholder="Open in this column…"
          ariaLabel="Open in column"
        />

        <div ref={listRef} className="flex flex-col">
          {q ? (
            <>
              {sectionLabel('Pages')}
              {searchRows.length === 0 ? (
                <div className="px-2 py-2 text-[12.5px] text-[var(--bone-35)]">No matching pages</div>
              ) : (
                <ScrollFade className="flex max-h-[244px] flex-col gap-[1px] overflow-y-auto">{searchRows.map(renderRow)}</ScrollFade>
              )}
            </>
          ) : (
            <>
              {openRows.length > 0 ? (
                <>
                  {sectionLabel('Recent')}
                  <ScrollFade className="flex max-h-[244px] flex-col gap-[1px] overflow-y-auto">{openRows.map(renderRow)}</ScrollFade>
                  <div className="mx-2 mt-1.5 h-px bg-[var(--bone-6)]" />
                </>
              ) : null}
              <div className={cn(openKeys.size > 0 && 'mt-1.5')}>
                {sectionLabel('Tools')}
                <div className="flex flex-col gap-[1px]">
                  {toolLeadRows.map(renderRow)}
                  <button type="button" disabled className="flowr-menu-item">
                    <Terminal strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0 text-[var(--bone-60)]" />
                    <span className="min-w-0 flex-1 truncate">Terminal</span>
                    <span className="pr-0.5 text-[11px]">Soon</span>
                  </button>
                  {toolTailRows.map(renderRow)}
                </div>
              </div>
              <div className="mx-2 mt-1.5 h-px bg-[var(--bone-6)]" />
              <div className="mt-1.5">
                {sectionLabel('New')}
                <div className="flex flex-col gap-[1px]">{newRows.map(renderRow)}</div>
                {NEW_PAGE_KINDS.filter((k) => k.soon).map((k) => (
                  <NewPageKindRow key={k.type} kind={k} />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </Portal>
  );
}

