"use client";

import { useStore, generateId } from '@/data/store';
import { useTabPreview } from '@/components/layout/TabPreview';
import { headerSplitPosition } from '@/lib/splitLayout';
import { useSplitDragStore } from '@/data/splitDragStore';
import { useChatStore } from '@/data/chatStore';
import { PaneOptionsButton } from '@/components/pane/PaneTabStrip';
import { ChatSessionTabs, activateSessionTab, closeSessionTab, useChatSessionTabs } from '@/components/chat/ChatSessionTabs';
import { ChatTabContextMenu, type ChatTabMenuTarget } from '@/components/chat/ChatTabContextMenu';
import { FadingText } from './FadingText';
import { pageIconColor } from '@/lib/entityColors';
import { estimateTabWidth, layoutTabs, minTabWidth, type TabLayoutItem } from '@/lib/tabSizing';
import { resolveEntityTabIcon } from '@/lib/tabIcons';
import { getEntityIcon } from '@/data/icons';
import {
  ArrowLeft, ArrowRight, RotateCw, Home, MessageCircle, MessageCircleDashed, GitBranch,
  ListTodo, Menu, X, ChevronRight, ChevronLeft, ChevronDown, Plus, PanelLeftClose, PanelLeftOpen, Columns2, Shrink,
  File, FileText, Frame, Folder, Search, Plug,
  MoreVertical, BookOpen, Pencil, Code2
} from 'lucide-react';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/utils';
import { Tooltip } from './Tooltip';
import { ColumnPickerPopup } from './ColumnPickerPopup';
import { NEW_PAGE_KINDS, NewPageKindRow, type NewPageType } from '@/components/ui/new-page-chip';
import { createEmptyInteractivePage } from '@/data/interactivePages';
import { ScrollFade } from '@/components/ui/ScrollFade';
import { MenuSearch, MenuSection, usePopupLayer, usePresenceValue } from '@/components/ui/menu';
import { useAnchoredPopup } from '@/lib/ui/useAnchoredPopup';
import { Portal } from './Portal';
import { stripHtml } from '@/lib/utils';
import { isDesktop } from '@/lib/env';
import { useAppReady } from '@/hooks/useAppReady';
import React, { memo, useState, useRef, useLayoutEffect, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useTabReorderDrag } from '@/lib/useTabReorderDrag'
import { buildHeaderOrder, chatHeaderKey, docHeaderKey, parseHeaderKey } from '@/lib/headerTabs'
import { SplitDocStrip } from './SplitDocStrip'

// â”€â”€â”€ Concave corner SVG â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function ConcaveCorner({ side, r = 12, isDragOver }: { side: 'left' | 'right'; r?: number; isDragOver?: boolean }) {
  const overlap = 1;
  const size = r + overlap;

  return (
    <div
      className="absolute z-10 pointer-events-none overflow-hidden"
      style={{
        bottom: 0,
        [side === 'left' ? 'left' : 'right']: -r,
        width: size,
        height: size,
      }}
    >
      <div
        className="absolute w-[200%] h-[200%]"
        style={{
          bottom: 0,
          [side === 'left' ? 'right' : 'left']: 0,
          [side === 'left' ? 'borderBottomRightRadius' : 'borderBottomLeftRadius']: size,
          borderBottom: '1px solid color-mix(in srgb, var(--bone-100) 10%, var(--app-background))',
          [side === 'left' ? 'borderRight' : 'borderLeft']: '1px solid color-mix(in srgb, var(--bone-100) 10%, var(--app-background))',
          boxShadow: `0 0 0 100px var(--app-background)`
        }}
      />
      {isDragOver && (
        <div
          className="absolute w-[200%] h-[200%]"
          style={{
            bottom: 0,
            [side === 'left' ? 'right' : 'left']: 0,
            [side === 'left' ? 'borderBottomRightRadius' : 'borderBottomLeftRadius']: size,
            borderBottom: '1px solid var(--bone-10)',
            [side === 'left' ? 'borderRight' : 'borderLeft']: '1px solid var(--bone-10)',
            boxShadow: `0 0 0 100px var(--bone-5)`
          }}
        />
      )}
    </div>
  );
}




/** In-tab page controls (active tab / split column tab): read-edit toggle for notes, \u22ef options. */
const TabEntityControls = ({ entityId }: { entityId: string; compact?: boolean }) => {
  const entities = useStore(s => s.entities);
  const openContextMenu = useStore(s => s.openContextMenu);
  const contextMenu = useStore(s => s.contextMenu);

  if (!entityId || ['dashboard', 'chat', 'tracker', 'brain', 'plugins', 'routines'].includes(entityId)) return null;
  const ent = entities.find(e => e.id === entityId);
  if (!ent) return null;
  const isOptionsOpen = contextMenu?.entityId === entityId && contextMenu?.source === 'tab';

  return (
    <Tooltip content="Options">
      <button
        onMouseDown={e => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          openContextMenu(entityId, rect.left, rect.bottom + 6, 'tab');
        }}
        aria-label="Tab options"
        className={cn(
          "flex items-center justify-center w-[22px] h-[22px] shrink-0 rounded-[5px] text-[var(--bone-100)] transition-[opacity,background-color] hover:bg-[var(--hover-bg)] [-webkit-app-region:no-drag]",
          isOptionsOpen ? "opacity-100 bg-[var(--bone-10)]" : "opacity-60 hover:opacity-100"
        )}
      >
        <MoreVertical className="block w-[17px] h-[17px]" strokeWidth={2} />
      </button>
    </Tooltip>
  );
};

const StaticTabPill = ({ tabId, BAR_H, isDragOver }: any) => {
  const entities = useStore(s => s.entities);
  const deletedPages = useStore(s => s.deletedPages);
  const chatConversations = useStore(s => s.chatConversations);
  const activeChatId = useStore(s => s.activeChatId);
  const isTempChat = useChatStore(s => s.mode === 'temp');
  const chatSurface = useChatStore(s => s.surface);
  const removeTab = useStore(s => s.removeTab);
  const readModeStates = useStore(s => s.readModeStates);

  const getTabMeta = (id: string) => {
    if (id === 'dashboard') return { title: 'Home', Icon: resolveEntityTabIcon('dashboard'), entity: undefined as any };
    if (id === 'chat') {
      const ac = chatConversations.find(c => c.id === activeChatId);
      const codeSurface = chatSurface === 'code';
      return {
        title: isTempChat ? 'Temporary Chat' : (ac?.title || (codeSurface ? 'Code' : 'Chat')),
        Icon: codeSurface ? Code2 : resolveEntityTabIcon('chat'),
        entity: undefined as any,
      };
    }
    if (id === 'tracker') return { title: 'Tasks', Icon: resolveEntityTabIcon('tracker'), entity: undefined as any };
    if (id === 'plugins') return { title: 'Plugins', Icon: resolveEntityTabIcon('plugins'), entity: undefined as any };
    if (id === 'routines') return { title: 'Routines', Icon: resolveEntityTabIcon('routines'), entity: undefined as any };
    const entity = entities.find(e => e.id === id);
    if (entity) {
      const Icon = resolveEntityTabIcon(id, entity, !!readModeStates[id]);
      return { title: entity.title, Icon, entity };
    }
    const deleted = deletedPages[id];
    if (deleted) {
      const Icon = resolveEntityTabIcon(id, { type: deleted.type });
      return { title: deleted.title, Icon, entity: undefined as any };
    }
    return { title: null, Icon: null, entity: undefined as any };
  };

  const { title, Icon, entity } = getTabMeta(tabId);
  if (!title && tabId !== 'dashboard' && tabId !== 'chat' && tabId !== 'tracker' && tabId !== 'plugins' && tabId !== 'routines') return null;
  const color = pageIconColor(entity);

  return (
    <Tooltip content={stripHtml(title || '')} position="bottom">
      <div
        className="relative flex-shrink min-w-0 max-w-[280px] [-webkit-app-region:no-drag] select-none group"
        style={{ height: BAR_H, zIndex: 20 }}
      >
        <div
          className={cn(
            "absolute inset-x-0 top-[6px] bottom-[6px] rounded-[8px] transition-colors pointer-events-none",
            isDragOver
              ? "border border-[var(--bone-12)] bg-[var(--bone-5)]"
              : "border border-[var(--bone-10)] bg-sidebar"
          )}
        />
        <div className="relative z-10 w-full h-full flex items-center gap-[6px]" style={{ paddingLeft: 10, paddingRight: 5 }}>
          {Icon && (
            <Icon
              strokeWidth={2}
              style={{ width: 18, height: 18, flexShrink: 0, ...(color ? { color } : {}) }}
              className={color ? "block" : "block text-[var(--bone-100)] opacity-90"}
            />
          )}
          <FadingText
            text={stripHtml(title || '')}
            className="flex-1 min-w-0 font-normal text-[var(--bone-100)]"
            style={{ fontSize: 15, lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden', position: 'relative', top: 0.5 }}
          />
          <TabEntityControls entityId={tabId} />
          <button
            data-close="true"
            onMouseDown={e => e.stopPropagation()}
            onClick={e => { e.stopPropagation(); removeTab(tabId); }}
            aria-label={`Close ${stripHtml(title || '')}`}
            className="flex items-center justify-center w-[22px] h-[22px] shrink-0 rounded-[5px] text-[var(--bone-100)] opacity-60 transition-[opacity,background-color] hover:opacity-100 hover:bg-[var(--hover-bg)]"
          >
            <X strokeWidth={2.5} className="w-4 h-4" />
          </button>
        </div>
      </div>
    </Tooltip>
  );
};

/**
 * "+" popup in the tab bar (Claude-artifacts style): a search field that takes
 * focus immediately, the 3 most recently opened/edited pages, and the New list.
 * Arrow keys move the highlight, Enter runs it, Escape closes.
 */

function NewTabPopup({ anchor, onClose, popupState = "open" }: { anchor: { x: number; y: number }; onClose: () => void; popupState?: "open" | "closing" }) {
  // Portaled to document.body (see Portal): placed with fixed coordinates, clamped to the
  // viewport and flipped above the "+" button when the window is too short below it.
  const popup = useAnchoredPopup({
    open: true,
    anchor,
    width: 248,
    height: 360,
    prefer: 'below',
    align: 'start',
    gap: 0,
  });
  const entities = useStore(s => s.entities);
  const recentEntityIds = useStore(s => s.recentEntityIds);
  const setActiveEntityId = useStore(s => s.setActiveEntityId);
  const addEntity = useStore(s => s.addEntity);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Focus after the click that opened us has settled (rAF wins over the "+"
    // button keeping focus on mouseup).
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, []);

  const openPage = (id: string) => {
    const st = useStore.getState();
    if (!st.openTabIds.includes(id)) useStore.setState({ openTabIds: [...st.openTabIds, id] });
    setActiveEntityId(id);
    onClose();
  };

  const createPage = (type: NewPageType) => {
    if (type === "interactive") {
      // Interactive pages live in the vault (.page.html): create one seeded with the EMPTY page
      // marker so PageView shows the template picker / ask-agent screen, then open it as a tab.
      void createEmptyInteractivePage().then((id) => {
        if (id) openPage(id);
        else onClose();
      });
      return;
    }
    const newId = generateId();
    addEntity({
      id: newId,
      title: `Untitled ${type === "note" ? "Note" : "Design page"}`,
      type,
      parentId: null,
      lastModified: Date.now(),
    });
    setActiveEntityId(newId);
    onClose();
  };

  const pages = entities.filter(e => e.type === "note" || e.type === "canvas");

  // Recent = most recently opened (store.recentEntityIds), topped up with the
  // most recently edited pages so the list always has 3 entries when possible.
  const recents: typeof entities = [];
  const seen = new Set<string>();
  for (const id of recentEntityIds) {
    const ent = entities.find(e => e.id === id && (e.type === "note" || e.type === "canvas" || e.type === "page"));
    if (ent && !seen.has(ent.id)) { seen.add(ent.id); recents.push(ent); }
    if (recents.length === 3) break;
  }
  if (recents.length < 3) {
    const byModified = pages.filter(e => !seen.has(e.id)).sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0));
    for (const ent of byModified) { if (recents.length === 3) break; seen.add(ent.id); recents.push(ent); }
  }

  const q = query.trim().toLowerCase();
  const results = q
    ? pages.filter(e => stripHtml(e.title || "").toLowerCase().includes(q)).sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0)).slice(0, 8)
    : [];

  type Item = { key: string; label: string; Icon: React.ComponentType<{ strokeWidth?: number; className?: string }>; run: () => void; color?: string };
  const pageIcon = (e: (typeof entities)[number]) => (e.icon ? getEntityIcon(e.icon) : e.type === "canvas" ? Frame : File);
  const recentItems: Item[] = q ? [] : recents.map(e => ({ key: `r-${e.id}`, label: stripHtml(e.title || "Untitled"), Icon: pageIcon(e), run: () => openPage(e.id) }));
  const resultItems: Item[] = q ? results.map(e => ({ key: `s-${e.id}`, label: stripHtml(e.title || "Untitled"), Icon: pageIcon(e), run: () => openPage(e.id) })) : [];
  const newItems: Item[] = q
    ? []
    : NEW_PAGE_KINDS.filter(k => !k.soon).map(k => ({
        key: `new-${k.type}`,
        label: k.label,
        Icon: k.Icon,
        color: k.color,
        run: () => createPage(k.type),
      }));
  const listItems: Item[] = q ? resultItems : [...recentItems, ...newItems];

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
    if (!listItems.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActiveIndex(i => (i + 1) % listItems.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActiveIndex(i => (i - 1 + listItems.length) % listItems.length); }
    else if (e.key === "Enter") {
      e.preventDefault();
      listItems[Math.min(activeIndex, listItems.length - 1)]?.run();
    }
  };

  const rowCls = (active: boolean) =>
    cn("flowr-menu-item", active && "bg-[var(--hover-bg)]");
  const sectionLabel = (text: string) => <MenuSection>{text}</MenuSection>;
  const renderRow = (item: Item, index: number) => {
    const active = index === activeIndex;
    if (item.color) {
      // Chip rows: uniform 8px inset around the chip (same gaps to every button edge), launcher style.
      return (
        <button
          key={item.key}
          type="button"
          onMouseEnter={() => setActiveIndex(index)}
          onClick={item.run}
          className={cn(
            'flex w-full items-center gap-2.5 rounded-[8px] p-2 text-left text-[13px] font-medium tracking-wide transition-colors',
            active ? 'bg-[var(--hover-bg)] text-[var(--bone-100)]' : 'text-[var(--bone-90)] hover:bg-[var(--hover-bg)]',
          )}
        >
          <span
            className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[5px]"
            style={{ backgroundColor: `color-mix(in srgb, ${item.color} 18%, transparent)`, color: item.color }}
          >
            <item.Icon strokeWidth={2} className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
        </button>
      );
    }
    return (
      <button
        key={item.key}
        type="button"
        onMouseEnter={() => setActiveIndex(index)}
        onClick={item.run}
        className={rowCls(active)}
      >
        <item.Icon strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0 text-[var(--bone-60)]" />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
      </button>
    );
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-[9998]" onClick={onClose} />
      <div
        ref={popup.ref}
        data-flowr-popup="new-tab"
        className="flowr-menu fixed z-[9999] w-[248px] overflow-y-auto [-webkit-app-region:no-drag]"
        data-popup-state={popupState}
        data-popup-motion={popup.side === 'above' ? 'up-left' : 'down-left'}
        style={popup.style}
        onClick={e => e.stopPropagation()}
      >
        {/* Search field — focused on open */}
        <MenuSearch
          inputRef={inputRef}
          autoFocus
          value={query}
          onChange={v => { setQuery(v); setActiveIndex(0); }}
          onKeyDown={onKeyDown}
          placeholder="Search pages…"
          ariaLabel="Search pages"
        />

        {q ? (
          <>
            {sectionLabel("Pages")}
            {listItems.length === 0 ? (
              <div className="px-2 py-2 text-[12.5px] text-[var(--bone-35)]">No matching pages</div>
            ) : (
              <ScrollFade className="flex max-h-[244px] flex-col gap-[1px] overflow-y-auto">{listItems.map(renderRow)}</ScrollFade>
            )}
          </>
        ) : (
          <>
            {recentItems.length > 0 && (
              <>
                {sectionLabel("Recent")}
                <div className="flex flex-col gap-[1px]">{recentItems.map(renderRow)}</div>
                <div className="mx-2 mt-1.5 h-px bg-[var(--bone-6)]" />
              </>
            )}
            <div className="mt-1.5">
              {sectionLabel("New")}
              <div className="flex flex-col gap-[1px]">{newItems.map((item, i) => renderRow(item, recentItems.length + i))}</div>
              {NEW_PAGE_KINDS.filter(k => k.soon).map(k => (
                <NewPageKindRow key={k.type} kind={k} />
              ))}
            </div>
          </>
        )}
      </div>
    </Portal>
  );
}

export const HeaderBar = memo(function HeaderBar({ leftWidth, rightWidth, resolvedEntityId }: { leftWidth?: number, rightWidth?: number, resolvedEntityId?: string }) {
  const activeEntityId = useStore(s => s.activeEntityId);
  const entities = useStore(s => s.entities);
  const deletedPages = useStore(s => s.deletedPages);
  const goBack = useStore(s => s.goBack);
  const goForward = useStore(s => s.goForward);
  const setActiveEntityId = useStore(s => s.setActiveEntityId);
  const toggleSidebar = useStore(s => s.toggleSidebar);
  const toggleCommandPalette = useStore(s => s.toggleCommandPalette);
  const openContextMenu = useStore(s => s.openContextMenu);
  const isTabsHeaderVisible = useStore(s => s.isTabsHeaderVisible);
  const openTabIds = useStore(s => s.openTabIds);
  const headerTabOrder = useStore(s => s.headerTabOrder);
  const activeTabId = useStore(s => s.activeTabId);
  const setActiveTab = useStore(s => s.setActiveTab);
  const removeTab = useStore(s => s.removeTab);
  const addEntity = useStore(s => s.addEntity);
  const isTempChat = useChatStore(s => s.mode === 'temp');
  const chatSurface = useChatStore(s => s.surface);
  const isSidebarCollapsed = useStore(s => s.isSidebarCollapsed);
  const toggleSplitView = useStore(s => s.toggleSplitView);
  const selectedSidebarIds = useStore(s => s.selectedSidebarIds);
  const splitViewActive = useStore(s => s.splitViewActive);
  const splitViewLeftId = useStore(s => s.splitViewLeftId);
  const splitViewPosition = useStore(s => s.splitViewPosition);
  const columnDragOver = useStore(s => s.columnDragOver);
  const tabPreview = useTabPreview();

  const [isMounted, setIsMounted] = useState(false);
  const [storeHydrated, setStoreHydrated] = useState(false);

  const { isReady: hasHydrated } = useAppReady();

  // Live sidebar width (tracks CSS-var resizing while dragging) + measured nav right edge + window width
  const [winW, setWinW] = useState<number>(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));
  const [liveW, setLiveW] = useState<number>(leftWidth || 0);
  const [navRight, setNavRight] = useState(0);
  const navRef = useRef<HTMLDivElement>(null);
  const collapsedNavWidthRef = useRef(0);
  useEffect(() => {
    // Track the sidebar SHELL (the element whose width transitions), not .sidebar-root: during
    // the collapse/expand morph the inner root is frozen at its target width, which made the
    // header nav jump twice and the tabs twitch. The shell width animates smoothly.
    const el = document.querySelector('[data-sidebar-shell]') as HTMLElement | null;
    const update = () => {
      const w = el ? el.getBoundingClientRect().width : 0;
      if (w > 0) setLiveW(w);
      else if (leftWidth) setLiveW(leftWidth);
    };
    update();
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update);
      ro.observe(el);
    }
    const onWin = () => {
      update();
      setWinW(window.innerWidth);
      const r = navRef.current?.getBoundingClientRect();
      if (r) setNavRight(r.right);
    };
    window.addEventListener('resize', onWin);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', onWin);
    };
  }, [leftWidth]);
  // Remember the collapsed rail's natural nav width (5 × 32px buttons) so expanding starts from
  // the same visual width and then glides with the sidebar instead of snapping left first.
  useEffect(() => {
    const measure = () => {
      if (!isSidebarCollapsed) return;
      const el = navRef.current;
      if (!el) return;
      const w = el.getBoundingClientRect().width;
      if (w > 0) collapsedNavWidthRef.current = w;
      setNavRight(el.getBoundingClientRect().right);
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (navRef.current && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(navRef.current);
    }
    return () => ro?.disconnect();
  }, [isSidebarCollapsed, liveW, winW, hasHydrated]);
  useEffect(() => {
    const measure = () => {
      const r = navRef.current?.getBoundingClientRect();
      if (r) setNavRight(r.right);
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (navRef.current && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(navRef.current);
    }
    return () => ro?.disconnect();
  }, [liveW, winW, hasHydrated, isSidebarCollapsed]);

  // ── Tab strip sizing (5m.7a4): measured clipping row + overflow menu ──
  const chatSessionTabs = useChatSessionTabs();
  const [chatTabMenu, setChatTabMenu] = useState<ChatTabMenuTarget | null>(null);
  const splitViewRightId = useStore(s => s.splitViewRightId);
  const rightIsChatSurface = splitViewActive && splitViewRightId === 'chat';
  const [mainClipW, setMainClipW] = useState(0);
  const [clipResizing, setClipResizing] = useState(false);
  const clipResizeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const markClipResize = useCallback(() => {
    setClipResizing(true);
    if (clipResizeTimer.current) clearTimeout(clipResizeTimer.current);
    clipResizeTimer.current = setTimeout(() => setClipResizing(false), 140);
  }, []);
  const clipRO = useRef<ResizeObserver | null>(null);
  const clipElRef = useRef<HTMLDivElement | null>(null);
  const chatChipDrag = useTabReorderDrag({
    containerRef: clipElRef,
    // Fullscreen header chips (chats AND documents) share data-header-tab so a chat can be
    // dragged across a document and vice versa; both drag paths commit via reorderHeaderTab.
    selector: '[data-header-tab]',
    attr: 'data-header-tab',
    reorder: (from, to) => useStore.getState().reorderHeaderTab(from, to),
  });
  const setClipRow = useCallback((el: HTMLDivElement | null) => {
    clipElRef.current = el;
    clipRO.current?.disconnect();
    clipRO.current = null;
    if (!el) return;
    const measure = (w: number) => setMainClipW(prev => { if (Math.abs(prev - w) > 1) { markClipResize(); return w; } return prev; });
    measure(el.getBoundingClientRect().width);
    const ro = new ResizeObserver((entries) => measure(entries[0]?.contentRect.width ?? 0));
    ro.observe(el);
    clipRO.current = ro;
  }, [markClipResize]);
  useEffect(() => {
    const onWinResize = () => {
      const el = clipElRef.current;
      if (!el) return;
      const w = el.getBoundingClientRect().width;
      setMainClipW(prev => { if (Math.abs(prev - w) > 1) { markClipResize(); return w; } return prev; });
    };
    window.addEventListener('resize', onWinResize);
    return () => window.removeEventListener('resize', onWinResize);
  }, [markClipResize]);
  const [mainMenu, setMainMenu] = useState<{ x: number; y: number } | null>(null);
  // Portaled overflow-tab menu: clamped to the viewport, flips above the chevron when short on room.
  const mainMenuPopup = useAnchoredPopup({
    open: mainMenu !== null,
    anchor: mainMenu,
    width: 260,
    height: 320,
    prefer: 'below',
    align: 'start',
    gap: 0,
  });
  useEffect(() => {
    if (!mainMenu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('[data-main-menu]')) return;
      setMainMenu(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMainMenu(null); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [mainMenu]);


  const isDesktopEnv = isDesktop();
  const isMac = typeof window !== 'undefined' && window.navigator.userAgent.indexOf('Mac') !== -1;

  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    if (!isMac || typeof window === 'undefined') return;
    // @ts-ignore
    const desk = window.flowrDesktop;
    if (desk && desk.onFullscreenChange) {
      desk.isFullscreen().then(setIsFullscreen);
      return desk.onFullscreenChange(setIsFullscreen);
    }

    const checkFullscreen = () => {
      setIsFullscreen(window.innerHeight === window.screen.height);
    };
    checkFullscreen();
    window.addEventListener('resize', checkFullscreen);
    return () => window.removeEventListener('resize', checkFullscreen);
  }, [isMac]);

  // â”€â”€â”€ Sizing â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const BAR_H = isDesktopEnv ? 44 : 40; // fixed header height
  const M = 6;                    // uniform tab spacing: hover container top/bottom margins + strip gap (px)
  const R_ACTIVE = 12;                  // concave bridge under selected tab
  const R_INACTIVE = 8;                    // selected top corners + unselected hover container

  const [newItemPopup, setNewItemPopup] = useState<{ x: number; y: number } | null>(null);
  const [columnPicker, setColumnPicker] = useState<{ column: 'left' | 'right'; x: number; y: number; contentOnly?: boolean } | null>(null);
  const newTabPresence = usePresenceValue(newItemPopup);
  const columnPickerPresence = usePresenceValue(columnPicker);
  usePopupLayer(mainMenu !== null, () => setMainMenu(null));
  usePopupLayer(newItemPopup !== null, () => setNewItemPopup(null));
  usePopupLayer(columnPicker !== null, () => setColumnPicker(null));

  // â”€â”€â”€ Drag-to-reorder (push-aside model) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // The array order is FIXED during drag. The dragged tab is translated to follow
  // the pointer (instant). Static tabs between the dragged slot and the *target*
  // slot are translated aside by exactly the dragged tab's footprint (width + gap)
  // and that translate runs through a CSS transition â†’ they slide, never teleport.
  // Nothing reorders mid-drag, so there is no commit-time reflow â†’ no bounce.
  // On release we commit the reorder once and settle the released tab from its
  // pointer position into its new slot via a one-shot FLIP (measured in a layout
  // effect, so it never snaps).
  const tabsRef = useRef<HTMLDivElement>(null);

  // render-facing drag state
  const [drag, setDrag] = useState<{ id: string; origIndex: number; targetIndex: number; width: number } | null>(null);
  const [dragOffsetX, setDragOffsetX] = useState<number>(0);
  const [release, setRelease] = useState<{ id: string; dx: number } | null>(null);
  const [releasePlay, setReleasePlay] = useState<boolean>(false);
  const [releaseTick, setReleaseTick] = useState<number>(0);

  // handler-side drag state (mutable, avoids stale closures / re-renders)
  const dragStartX = useRef<number>(0);
  const hasMoved = useRef<boolean>(false);
  const latestOffsetRef = useRef<number>(0);
  const releasePendingRef = useRef<{ id: string; naturalLeft: number; latestOffset: number } | null>(null);
  const releaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const releaseRafRef = useRef<{ outer: number | null; inner: number | null; cancelled: boolean }>({ outer: null, inner: null, cancelled: false });

  type DragInfo = {
    id: string; origIndex: number;
    targetIndex: number;
    width: number;
    grabOffset: number;
    containerLeft: number;
    containerWidth: number;
    naturalLefts: number[];
    screenCenters: number[];
  };
  const dragInfoRef = useRef<DragInfo | null>(null);

  // Push-aside translate for a static tab, in px. Tabs strictly between the
  // dragged origin (d) and the target slot (t) shift by exactly ±(width+gap).
  const pushShift = (i: number, d: number, t: number, width: number) => {
    if (d === t) return 0;
    const mag = width + M;
    if (t > d) return i > d && i <= t ? -mag : 0;   // dragged moves right → in-between slide left
    return i < d && i >= t ? mag : 0;               // dragged moves left  → in-between slide right
  };

  const onTabMouseDown = (e: React.MouseEvent, tabId: string) => {
    if (e.button !== 0) return;
    if (splitViewActive) return; // Disable drag in split view
    if ((e.target as HTMLElement).closest('[data-close]')) return;

    const container = tabsRef.current;
    if (!container) return;
    const key = docHeaderKey(tabId);

    // All fullscreen chips (documents + chats share data-header-tab) take part in hit-testing so
    // a document can cross a chat tab in the unified order.
    const els = Array.from(container.querySelectorAll('[data-header-tab]')) as HTMLElement[];
    const keys = els.map(el => el.getAttribute('data-header-tab') || '');
    const origIndex = keys.indexOf(key);
    if (origIndex < 0) return;
    const draggedEl = els[origIndex];
    if (!draggedEl) return;

    // Finish/cancel any previous release settle so its transform/z-index can't override this drag.
    if (releaseTimerRef.current) { clearTimeout(releaseTimerRef.current); releaseTimerRef.current = null; }
    const prevRaf = releaseRafRef.current;
    prevRaf.cancelled = true;
    if (prevRaf.outer != null) cancelAnimationFrame(prevRaf.outer);
    if (prevRaf.inner != null) cancelAnimationFrame(prevRaf.inner);
    prevRaf.outer = null;
    prevRaf.inner = null;
    setRelease(null);
    setReleasePlay(false);

    const naturalLefts = els.map(el => el.offsetLeft);
    const containerLeft = container.getBoundingClientRect().left;
    const grabOffset = e.clientX - (containerLeft + draggedEl.offsetLeft);
    // screen-level centers (match clientX in onMove) — must use the tab's
    // *natural* screen position so thresholds never drift with push transforms.
    const screenCenters = els.map(el => {
      const r = el.getBoundingClientRect(); // already excludes transform
      return r.left + r.width / 2;
    });

    dragInfoRef.current = {
      id: key, origIndex, targetIndex: origIndex,
      width: draggedEl.offsetWidth, grabOffset, containerLeft,
      containerWidth: container.offsetWidth,
      naturalLefts, screenCenters,
    };
    dragStartX.current = e.clientX;
    hasMoved.current = false;
    latestOffsetRef.current = 0;

    const onMove = (ev: MouseEvent) => {
      const di = dragInfoRef.current;
      if (!di) return;
      const pointerX = ev.clientX;

      if (!hasMoved.current) {
        if (Math.abs(pointerX - dragStartX.current) <= 4) return;
        hasMoved.current = true;
        setDrag({ id: tabId, origIndex, targetIndex: origIndex, width: di.width });
      }

      // dragged tab follows the pointer instantly (its natural slot never moves,
      // because the array is fixed during drag → no glue recalculation needed)
      const rawOffset = pointerX - di.containerLeft - di.naturalLefts[origIndex] - di.grabOffset;
      const minOffset = di.naturalLefts[0] - di.naturalLefts[origIndex];
      const maxOffset = di.containerWidth - 8 - di.width - di.naturalLefts[origIndex];
      const offset = Math.max(minOffset, Math.min(rawOffset, maxOffset));
      latestOffsetRef.current = offset;
      setDragOffsetX(offset);

      // target slot from STABLE screen-level centers (measured once at mousedown):
      // the dragged chip's CENTER crossing a sibling's center switches the target slot.
      const draggedTabCenter = pointerX - di.grabOffset + (di.width / 2);
      const centers = di.screenCenters;
      let t = origIndex;
      for (let i = origIndex + 1; i < centers.length; i++) {
        if (draggedTabCenter > centers[i]) t = i;
        else break;
      }
      for (let i = origIndex - 1; i >= 0; i--) {
        if (draggedTabCenter < centers[i]) t = i;
        else break;
      }
      if (t !== di.targetIndex) {
        di.targetIndex = t;
        setDrag(d => (d ? { ...d, targetIndex: t } : d));
      }
    };

    const onUp = (ev: MouseEvent) => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);

      const di = dragInfoRef.current;
      dragInfoRef.current = null;

      if (!hasMoved.current) {
        const state = useStore.getState();
        if (ev.shiftKey && tabId !== state.activeEntityId) {
          useStore.setState({
            splitViewActive: true,
            splitViewLeftId: state.activeEntityId || 'dashboard',
            splitViewRightId: tabId
          });
        } else {
          setActiveTab(tabId);
        }
        setDrag(null);
        setDragOffsetX(0);
        return;
      }

      const targetIndex = di ? di.targetIndex : origIndex;
      const naturalLeftD = di ? di.naturalLefts[origIndex] : 0;
      releasePendingRef.current = {
        id: di?.id ?? key,
        naturalLeft: naturalLeftD,
        latestOffset: latestOffsetRef.current,
      };

      // commit the reorder exactly once, on release — unified order (docs + chats mixed)
      if (targetIndex !== origIndex) {
        const fromKey = keys[origIndex];
        const toKey = keys[targetIndex];
        if (fromKey && toKey) useStore.getState().reorderHeaderTab(fromKey, toKey);
      } else {
        setReleaseTick(x => x + 1); // no reorder — just settle the dragged tab back
      }
      setDrag(null);
      setDragOffsetX(0);
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  // Release-FLIP: settle the released tab from its pointer position into its slot.
  // Runs synchronously before paint, so the first painted frame already shows it
  // at the pointer and it animates to 0 â€” never snaps forward, never snaps back.
  useLayoutEffect(() => {
    const pending = releasePendingRef.current;
    if (!pending) return;
    releasePendingRef.current = null;

    const container = tabsRef.current;
    const el = container?.querySelector(`[data-header-tab="${pending.id}"]`) as HTMLElement | null;
    if (!el) return;

    const visualLeft = pending.naturalLeft + pending.latestOffset; // where it was under the pointer
    const newNatural = el.offsetLeft;                            // its slot now (post-commit), excludes transforms
    const dx = visualLeft - newNatural;

    // INVERT (before paint, transition none): paint the tab exactly where it was
    // under the pointer, so the settle never "from"-animates off the pointer.
    setRelease({ id: pending.id, dx });
    setReleasePlay(false);

    // Double rAF: the INVERT frame must PAINT before we switch to PLAY, otherwise
    // the transition anchors to the stale drag transform and the tab jumps on release.
    const handle = releaseRafRef.current;
    handle.cancelled = false;
    handle.outer = requestAnimationFrame(() => {
      handle.inner = requestAnimationFrame(() => {
        if (handle.cancelled) return;
        // PLAY: turn the transition on and animate dx → 0 into the slot.
        setRelease({ id: pending.id, dx: 0 });
        setReleasePlay(true);
      });
    });
    if (releaseTimerRef.current) clearTimeout(releaseTimerRef.current);
    releaseTimerRef.current = setTimeout(() => { setRelease(null); setReleasePlay(false); }, 320);
  }, [openTabIds, headerTabOrder, releaseTick]);

  // Cancel a pending release settle only when the bar unmounts — dependency changes elsewhere
  // (e.g. a quick follow-up reorder) must not strand the release state at z-40 / dx>0.
  useEffect(() => () => {
    const handle = releaseRafRef.current;
    handle.cancelled = true;
    if (handle.outer != null) cancelAnimationFrame(handle.outer);
    if (handle.inner != null) cancelAnimationFrame(handle.inner);
    if (releaseTimerRef.current) { clearTimeout(releaseTimerRef.current); releaseTimerRef.current = null; }
  }, []);

  // â”€â”€â”€ Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Prefer the hydration-safe resolved id (from Shell) over the raw store
  // value for the tab-highlight/title computation specifically — this is the
  // one place a stale/un-hydrated activeEntityId was visibly wrong during
  // every page load. Other activeEntityId reads in this file (inside click
  // handlers, e.g. around line 403-415) are unaffected — they only run after
  // a user interaction, which can't happen before mount, so they don't need
  // this.
  const effectiveHeaderEntityId = resolvedEntityId ?? activeEntityId;
  const isChatMainView = !splitViewActive && effectiveHeaderEntityId === 'chat';
  const isDashboard = effectiveHeaderEntityId === 'dashboard' || !effectiveHeaderEntityId;

  const getPath = (id: string | null): any[] => {
    if (!id || id === 'dashboard') return [];
    if (id === 'chat') return [{ id: 'chat', title: chatSurface === 'code' ? 'Code' : 'Chat', icon: 'MessageCircle' }];
    if (id === 'tracker') return [{ id: 'tracker', title: 'Tasks', icon: 'ListTodo' }];
    if (id === 'plugins') return [{ id: 'plugins', title: 'Plugins', icon: 'Plug' }];
    if (id === 'routines') return [{ id: 'routines', title: 'Routines', icon: 'Clock' }];
    const entity = entities.find(e => e.id === id);
    if (!entity) return [];
    const parts: any[] = [{ id: entity.id, title: entity.title, icon: entity.icon }];
    let cur = entity;
    while (cur.parentId) {
      const p = entities.find(e => e.id === cur.parentId);
      if (p) { parts.unshift({ id: p.id, title: p.title, icon: p.icon }); cur = p; } else break;
    }
    return parts;
  };

  /** Main pages live in the sidebar nav — they never appear as tabs in the strip. */
  const isMainPageTab = (id: string) => id === 'dashboard' || id === 'chat' || id === 'tracker' || id === 'plugins' || id === 'routines';
  const visibleTabIds = openTabIds.filter(id => !isMainPageTab(id));

  const readModeStates = useStore(s => s.readModeStates);
  const getTabMeta = (tabId: string) => {
    const entity = entities.find(e => e.id === tabId);
    let title = entity?.title;
    let Icon: any = null;
    if (tabId === 'dashboard') title = 'Home';
    else if (tabId === 'chat') title = isTempChat ? 'Temporary Chat' : 'Chat';
    else if (tabId === 'tracker') title = 'Tasks';
    else if (tabId === 'plugins') title = 'Plugins';
    else if (tabId === 'routines') title = 'Routines';
    else if (!entity && deletedPages[tabId]) title = deletedPages[tabId].title;
    const deleted = deletedPages[tabId];
    Icon = entity
      ? resolveEntityTabIcon(tabId, entity, !!readModeStates[tabId])
      : deleted
        ? resolveEntityTabIcon(tabId, { type: deleted.type })
        : resolveEntityTabIcon(tabId);
    return { title, Icon };
  };

  const btnCls = (ok: boolean) =>
    `flex items-center justify-center w-8 h-8 rounded-[8px] [-webkit-app-region:no-drag] ${ok ? 'text-[var(--bone-100)] opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)] cursor-pointer transition-[opacity,background-color]' : 'text-border opacity-30 cursor-default'}`;
  const getSafeRightPadding = () => {
    if (!isDesktopEnv) return undefined;
    const isMacGap = isMac || isFullscreen;
    const controlsOffset = isMacGap ? 20 : 140;
    const controlsWidth = splitViewActive ? 150 : 50; // split view has 4 buttons, single view has 1 button
    const requiredSpace = controlsOffset + controlsWidth;
    const reservedSpace = isMac ? (rightWidth || 0) : Math.max(rightWidth || 0, 140);
    const deficit = requiredSpace - reservedSpace;
    return deficit > 0 ? deficit : undefined;
  };

  const safeRightPadding = getSafeRightPadding();

  // Desktop split header geometry (matches SplitViewLayout columns pixel-for-pixel; follows live sidebar width)
  const splitContentLeft = Math.max(0, liveW) + 16;
  const splitContentW = Math.max(0, winW - Math.max(0, liveW) - 32);
  // Same range as SplitViewLayout (incl. the 50% minimum for wide main pages) so the split header
  // tracks its column exactly.
  const splitDragging = useSplitDragStore(s => s.resizing);
  const splitDragPct = useSplitDragStore(s => s.pct);
  const splitDragHideSide = useSplitDragStore(s => s.hideSide);
  // While the divider is dragged the headers follow the live drag position (same rule as the
  // columns) with no width transition — otherwise they animates 240ms behind the columns.
  const splitPosClamped = headerSplitPosition(splitViewPosition, { pct: splitDragPct, hideSide: splitDragHideSide }, splitViewLeftId, splitViewRightId);
  const splitHeadTransition = splitDragging ? 'none' : 'width 240ms cubic-bezier(0.22, 1, 0.36, 1)';
  const splitLeftHeadTransition = splitDragging ? 'none' : 'width 240ms cubic-bezier(0.22, 1, 0.36, 1), margin-left 240ms cubic-bezier(0.22, 1, 0.36, 1)';
  const splitLeftColW = Math.max(0, (splitContentW * splitPosClamped) / 100 - 4);
  const splitRightColW = Math.max(0, splitContentW - splitLeftColW - 8);
  const splitLeftNavTrim = Math.min(Math.max(0, navRight - splitContentLeft), Math.max(0, splitLeftColW - 60));
  const splitLeftHeadW = Math.max(0, splitLeftColW - splitLeftNavTrim);

  // Unified strip: chat session tabs and document tabs share one persisted order
  // (`headerTabOrder` keys `doc:<id>` / `chat:<key>`); unknown open keys append docs then chats.
  const mainHasClose = visibleTabIds.length > 0;
  const chatTabByKey = new Map(chatSessionTabs.tabs.map(ct => [chatHeaderKey(ct.key), ct]));
  const docItemFor = (id: string): TabLayoutItem => {
    const meta = getTabMeta(id);
    const ent = entities.find(e => e.id === id);
    const isActive = activeTabId === id;
    const controls = isActive && ent ? 1 : 0;
    return {
      key: docHeaderKey(id),
      active: isActive,
      natural: estimateTabWidth(stripHtml(meta.title || '').length, { controls, close: mainHasClose, max: 200 }),
      min: minTabWidth({ controls, close: mainHasClose }),
    };
  };
  const chatItemFor = (ct: typeof chatSessionTabs.tabs[number]): TabLayoutItem => ({
    key: chatHeaderKey(ct.key),
    active: isChatMainView && ct.active,
    natural: estimateTabWidth(ct.title.length, { controls: 0, close: true, max: 190 }),
    min: minTabWidth({ close: true }),
  });
  const unifiedHeaderKeys = buildHeaderOrder(headerTabOrder, visibleTabIds, chatSessionTabs.tabs.map(ct => ct.key));
  const mainItems: TabLayoutItem[] = [];
  for (const fullKey of unifiedHeaderKeys) {
    const parsed = parseHeaderKey(fullKey);
    if (!parsed) continue;
    if (parsed.kind === 'chat') {
      const ct = chatTabByKey.get(fullKey);
      if (ct) mainItems.push(chatItemFor(ct));
    } else if (visibleTabIds.includes(parsed.id)) {
      mainItems.push(docItemFor(parsed.id));
    }
  }
  const MAIN_CTRLS_W = 78; // overflow chevron + new tab + gaps, rendered inline after the last tab
  const mainLayout = layoutTabs(Math.max(0, mainClipW - MAIN_CTRLS_W), mainItems, M);
  const mainVisibleTabIds = mainLayout.visible;
  const mainHiddenTabIds = mainLayout.hidden;

  if (!isTabsHeaderVisible && !isDesktopEnv) return null;

  return (
    <div
      className={cn(
        "w-full flex items-center shrink-0 relative z-30 [-webkit-app-region:drag] group/header font-medium",
        isDesktopEnv ? "px-2 gap-2 bg-[var(--app-dark)]" : "pr-3 bg-sidebar",
        (!isDesktopEnv && isSidebarCollapsed) ? "pl-3" : ""
      )}
      style={{ height: BAR_H }}
    >
      {/* — Visual bottom border line — */}
      {!isDesktopEnv && <div className="absolute inset-x-0 bottom-0 h-[1px] bg-[var(--bone-10)] z-0" />}

      {/* Web: collapsed sidebar buttons */}
      {!isDesktopEnv && isSidebarCollapsed && (
        <div className="flex items-center gap-1 shrink-0 z-10">
          <button
            onClick={toggleSidebar}
            className="flex items-center justify-center w-8 h-8 rounded-[8px] text-[var(--bone-100)] shrink-0 transition-[opacity,background-color] opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)] [-webkit-app-region:no-drag]"
          >
            <PanelLeftOpen strokeWidth={2} className="w-[18px] h-[18px]" />
          </button>
          <button
            onClick={toggleCommandPalette}
            className="flex items-center justify-center w-8 h-8 rounded-[8px] text-[var(--bone-100)] shrink-0 transition-[opacity,background-color] opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)] [-webkit-app-region:no-drag]"
          >
            <Search strokeWidth={2} className="w-[18px] h-[18px]" />
          </button>
        </div>
      )}

      {/* Desktop nav */}
      {isDesktopEnv && (
        <div ref={navRef} className={`flex items-center gap-1 shrink-0 z-10 ${isMac && !isFullscreen ? 'pl-[72px]' : 'pl-[12px]'}`} style={{ width: isSidebarCollapsed ? undefined : Math.max(liveW || leftWidth || 0, collapsedNavWidthRef.current || 0) }}>
          <Tooltip content="Go Back">   <button onClick={goBack} className={btnCls(true)}><ArrowLeft strokeWidth={2} className="w-[18px] h-[18px]" /></button></Tooltip>
          <Tooltip content="Go Forward"><button onClick={goForward} className={btnCls(true)}><ArrowRight strokeWidth={2} className="w-[18px] h-[18px]" /></button></Tooltip>
          <Tooltip content="Refresh">    <button onClick={() => window.location.reload()} className={btnCls(true)}><RotateCw strokeWidth={2} className="w-[18px] h-[18px]" /></button></Tooltip>
          <Tooltip content="Search">     <button onClick={toggleCommandPalette} className={btnCls(true)}><Search strokeWidth={2} className="w-[18px] h-[18px]" /></button></Tooltip>
          <Tooltip content={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}>
            <button onClick={toggleSidebar} className={btnCls(true)}>
              {isSidebarCollapsed ? <PanelLeftOpen strokeWidth={2} className="w-[18px] h-[18px]" /> : <PanelLeftClose strokeWidth={2} className="w-[18px] h-[18px]" />}
            </button>
          </Tooltip>
        </div>
      )}

      {/* Mobile title */}
      <div className="flex md:hidden flex-1 items-center px-1 min-w-0 font-semibold text-sm text-[var(--bone-100)] truncate z-10">
        {isDashboard ? 'Home' : effectiveHeaderEntityId === 'tracker' ? 'Tasks' : effectiveHeaderEntityId === 'chat' ? (chatSurface === 'code' ? 'Code' : 'Chat') :
          stripHtml(entities.find(e => e.id === effectiveHeaderEntityId)?.title || '')}
      </div>

      {/* ——————————————————————————————————————————————————————————————————————————————————————————————————
          items-end: tab layout boxes sit at the bottom edge
      ———————————————————————————————————————————————————————————————————————————————————————————————————— */}
      <div
        ref={tabsRef}
        className="hidden md:flex flex-1 items-center min-w-0 z-10 relative"
        style={{ height: BAR_H, gap: M, paddingLeft: splitViewActive ? 0 : 10, paddingRight: splitViewActive ? 0 : (safeRightPadding ?? 8), overflow: 'clip', overflowClipMargin: '2px' }}
      >
        {!splitViewActive && (
          <>
            <div ref={setClipRow} className="flex flex-1 min-w-0 items-center h-full overflow-hidden" style={{ gap: M }}>
              {!hasHydrated && (
                <div className="flex gap-[6px] items-center h-full">
                  {[1, 2, 3].map(i => (
                    <div key={i} className="flex items-center gap-[5px] h-[30px] px-3 rounded-[8px]" style={{ backgroundColor: 'var(--bone-5)' }}>
                      <Skeleton className="w-4 h-4 rounded-sm bg-[var(--bone-10)]" />
                      <Skeleton className="w-20 h-3 rounded-sm bg-[var(--bone-10)]" />
                    </div>
                  ))}
                </div>
              )}

              {hasHydrated && mainVisibleTabIds.map((fullKey, idx) => {
                const parsedKey = parseHeaderKey(fullKey);
                if (!parsedKey) return null;
                if (parsedKey.kind === 'chat') {
                  const ct = chatTabByKey.get(fullKey);
                  if (!ct) return null;
                  const cw = mainLayout.widths[fullKey] ?? 0;
                  const cactive = isChatMainView && ct.active;
                  const ChatIcon = ct.kind === 'temp' ? MessageCircleDashed : ct.sessionMode === 'code' ? Code2 : MessageCircle;
                  const chatPreviewTarget = cactive ? null : { kind: 'chat' as const, key: ct.key, title: ct.title };
                  return (
                    <div
                      key={fullKey}
                      data-tab-id={fullKey}
                      data-session-tab={ct.key}
                      data-header-tab={fullKey}
                      onMouseEnter={chatPreviewTarget ? (e) => tabPreview.open(chatPreviewTarget, e.currentTarget) : undefined}
                      onMouseLeave={chatPreviewTarget ? tabPreview.close : undefined}
                      onMouseDown={(e) => { tabPreview.close(); chatChipDrag.onMouseDown(e, fullKey) }}
                      onAuxClick={(e) => {
                        if (e.button === 1) {
                          e.preventDefault();
                          closeSessionTab(ct);
                        }
                      }}
                      onContextMenu={(e) => {
                        if (ct.kind === 'new' || ct.kind === 'temp') return;
                        e.preventDefault();
                        e.stopPropagation();
                        setChatTabMenu({ key: ct.key, x: e.clientX, y: e.clientY });
                      }}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('[data-close]')) return;
                        if (chatChipDrag.wasDragged()) return;
                        if (!cactive) activateSessionTab(ct);
                      }}
                      className="relative flex min-w-0 [-webkit-app-region:no-drag] cursor-pointer select-none group"
                      style={{
                        height: BAR_H,
                        zIndex: cactive ? 20 : 10,
                        flex: '0 0 auto',
                        maxWidth: cw,
                        transition: clipResizing ? 'none' : 'max-width 200ms cubic-bezier(0.2, 0, 0, 1)',
                        ...chatChipDrag.styleFor(ct.key, idx),
                      }}
                    >
                      <div className={cn(
                        "absolute inset-x-0 top-[6px] bottom-[6px] rounded-[8px] border border-transparent transition-colors pointer-events-none",
                        cactive ? "border-[var(--bone-10)] bg-sidebar" : "group-hover:bg-[var(--hover-bg)]"
                      )} />
                      <div className="relative z-10 w-full h-full flex items-center gap-[6px]" style={{ paddingLeft: 10, paddingRight: 5 }}>
                        {ct.dot ? (
                          <span aria-label={ct.dot.label} className={cn('block h-[6px] w-[6px] shrink-0 rounded-full mr-1', ct.dot.cls)} />
                        ) : (
                          <ChatIcon strokeWidth={2} className={cn('block shrink-0', cactive ? 'text-[var(--bone-100)] opacity-90' : 'text-[var(--bone-60)] group-hover:text-[var(--bone-90)]')} style={{ width: 18, height: 18 }} />
                        )}
                        <FadingText
                          text={ct.title}
                          className={cn("flex-1 min-w-0 font-normal", cactive ? "text-[var(--bone-100)]" : "text-[var(--bone-60)] group-hover:text-[var(--bone-90)]")}
                          style={{ fontSize: 15, lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden', position: 'relative', top: 0.5 }}
                        />
                        {ct.branched ? <GitBranch className="block h-3 w-3 shrink-0 text-[var(--bone-35)]" strokeWidth={2} /> : null}
                        <div className="flex items-center gap-1 shrink-0">
                          <span aria-hidden className="block w-0 shrink-0" />
                          <button
                            data-close="true"
                            onMouseDown={e => e.stopPropagation()}
                            onClick={e => { e.stopPropagation(); closeSessionTab(ct); }}
                            aria-label={`Close ${ct.title}`}
                            className={cn(
                              "flex items-center justify-center w-[22px] h-[22px] shrink-0 rounded-[5px] text-[var(--bone-100)] transition-[opacity,background-color] hover:bg-[var(--hover-bg)]",
                              cactive ? "opacity-60 hover:opacity-100" : "opacity-0 group-hover:opacity-70 hover:!opacity-100"
                            )}
                          >
                            <X strokeWidth={2.5} className="block w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                }
                const tabId = parsedKey.id;
                const isActive = activeTabId === tabId;
                const isDragged = drag?.id === tabId;
                const isReleased = release?.id === fullKey;
                const { title, Icon } = getTabMeta(tabId);
                if (!title) return null;
                const showClose = visibleTabIds.length > 0;
                const iconColor = pageIconColor(entities.find(e => e.id === tabId));

                // Per-tab motion — all transform-based (no flex reflow during drag), so all of it
                // can be transitioned. Static tabs slide aside via pushShift; the dragged tab
                // tracks the pointer with no transition; the released tab settles through FLIP.
                let transform: string | undefined = undefined;
                const WIDTH_T = 'max-width 200ms cubic-bezier(0.2, 0, 0, 1), background-color 150ms ease, border-color 150ms ease, color 150ms ease';
                let transition = clipResizing ? 'none' : WIDTH_T;
                let zIndex = isActive ? 20 : 10;
                if (isDragged) {
                  transform = `translateX(${dragOffsetX}px)`;
                  transition = 'none';
                  zIndex = 40;
                } else if (isReleased) {
                  transform = `translateX(${release!.dx}px)`;
                  transition = releasePlay ? `transform 160ms cubic-bezier(0.2, 0, 0, 1), ${WIDTH_T}` : 'none';
                  zIndex = 40;
                } else if (drag) {
                  const s = pushShift(idx, drag.origIndex, drag.targetIndex, drag.width);
                  transform = s ? `translateX(${s}px)` : undefined;
                  transition = 'transform 160ms cubic-bezier(0.2, 0, 0, 1)';
                }

                const previewTarget = isActive ? null : { kind: 'entity' as const, id: tabId, title: stripHtml(title || '') };
                const tabEl = (
                    <div
                      key={fullKey}
                      data-tab-id={tabId}
                      data-header-tab={fullKey}
                      onMouseEnter={previewTarget ? (e) => tabPreview.open(previewTarget, e.currentTarget) : undefined}
                      onMouseLeave={previewTarget ? tabPreview.close : undefined}
                      onMouseDown={e => { tabPreview.close(); onTabMouseDown(e, tabId) }}
                      className="relative flex min-w-0 [-webkit-app-region:no-drag] cursor-pointer select-none group"
                      style={{
                        height: BAR_H,
                        zIndex,
                        transform,
                        transition,
                        flex: '0 0 auto',
                        maxWidth: mainLayout.widths[fullKey] ?? 0,
                      }}
                    >
                      {/* ——— Tab chip: floating rounded rect; active carries the panel stroke + fill ——— */}
                      <div
                        className={cn(
                          "absolute inset-x-0 top-[6px] bottom-[6px] rounded-[8px] border border-transparent transition-colors pointer-events-none",
                          isActive
                            ? "border-[var(--bone-10)] bg-sidebar"
                            : "group-hover:bg-[var(--hover-bg)]"
                        )}
                      />

                      {/* ——— Content ——— */}
                      <div className="relative z-10 w-full h-full flex items-center gap-[6px]" style={{ paddingLeft: 10, paddingRight: 5 }}>
                        {Icon && (
                          <Icon
                            strokeWidth={2}
                            style={{ width: 18, height: 18, flexShrink: 0, ...(iconColor ? { color: iconColor } : {}) }}
                            className={cn('block', iconColor ? undefined : (isActive ? "text-[var(--bone-100)] opacity-90" : "text-[var(--bone-60)] group-hover:text-[var(--bone-90)]"))}
                          />
                        )}

                        <FadingText
                          text={stripHtml(title || '')}
                          className={cn(
                            "flex-1 min-w-0 font-normal",
                            isActive ? "text-[var(--bone-100)]" : "text-[var(--bone-60)] group-hover:text-[var(--bone-90)]"
                          )}
                          style={{ fontSize: 15, lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden', position: 'relative', top: 0.5 }}
                        />

                        <div className="flex items-center gap-1 shrink-0">
                          {(() => {
                            const hasOptions = !!tabId && !!entities.find(e => e.id === tabId) && !['dashboard', 'chat', 'tracker', 'brain', 'plugins', 'routines'].includes(tabId);
                            return (
                              <div
                                className="flex items-center justify-center overflow-hidden shrink-0 transition-[width,opacity] duration-200 ease-out"
                                style={{ width: isActive && hasOptions ? 22 : 0, opacity: isActive && hasOptions ? 1 : 0 }}
                              >
                                {isActive && hasOptions ? <TabEntityControls entityId={tabId} /> : null}
                              </div>
                            );
                          })()}
                          {showClose && (
                            <button
                              data-close="true"
                              onMouseDown={e => e.stopPropagation()}
                              onClick={e => { e.stopPropagation(); removeTab(tabId); }}
                              aria-label={`Close ${stripHtml(title || '')}`}
                              className={cn(
                                "flex items-center justify-center w-[22px] h-[22px] shrink-0 rounded-[5px] text-[var(--bone-100)] transition-[opacity,background-color] hover:bg-[var(--hover-bg)]",
                                isActive ? "opacity-60 hover:opacity-100" : "opacity-0 group-hover:opacity-70 hover:!opacity-100"
                              )}
                            >
                              <X strokeWidth={2.5} className="block w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                );
                return previewTarget ? tabEl : (
                  <Tooltip key={fullKey} content={stripHtml(title || '')} position="bottom">
                    {tabEl}
                  </Tooltip>
                );
              })}
{/* Right cluster: overflow chevron (always visible) + new tab */}
            <div className="flex items-center h-full shrink-0 [-webkit-app-region:no-drag]" style={{ gap: 4, paddingLeft: 6 }}>
              {mainHiddenTabIds.length > 0 && (
                <Tooltip content="More tabs">
                  <button
                    type="button"
                    aria-label="More tabs"
                    onClick={e => {
                      e.stopPropagation();
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      const w = 260;
                      setMainMenu(m => (m ? null : { x: Math.max(8, Math.min(r.left, window.innerWidth - w - 12)), y: r.bottom + 6 }));
                    }}
                    className={cn(
                      "flex items-center justify-center w-8 h-8 rounded-[8px] text-[var(--bone-100)] transition-[opacity,background-color] shrink-0",
                      mainMenu ? "opacity-100 bg-[var(--bone-10)]" : "opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]"
                    )}
                  >
                    <ChevronDown strokeWidth={2} className="block w-[18px] h-[18px]" />
                  </button>
                </Tooltip>
              )}
              <button
                aria-label="New tab"
                onClick={e => { e.stopPropagation(); if (newItemPopup) { setNewItemPopup(null); return; } const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); const popW = 248; setNewItemPopup({ x: Math.max(8, Math.min(r.left - 4, window.innerWidth - popW - 12)), y: r.bottom + 8 }); }}
                className={cn(
                  "flex items-center justify-center w-8 h-8 rounded-[8px] text-[var(--bone-100)] transition-[opacity,background-color] shrink-0",
                  newItemPopup ? "opacity-100 bg-[var(--bone-10)]" : "opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]"
                )}
              >
                <Plus strokeWidth={2} className="w-[18px] h-[18px]" />
              </button>
            </div>
            </div>

            
          </>
        )}

        {splitViewActive && !isDesktopEnv && (
          <div className="flex flex-1 h-full relative min-w-0 overflow-hidden" style={{ gap: 0 }}>
            {/* Proportional halves of the header's tab area (matches the split ratio; the split-controls cluster is reserved via the right half's padding). */}
            <div className="flex items-end h-full min-w-0 group/split-header" style={{ width: `calc(${splitPosClamped}% - 0px)`, paddingLeft: 10, overflow: 'clip', overflowClipMargin: '2px', transition: splitHeadTransition }}>
              {splitViewLeftId === 'chat' && <ChatSessionTabs tabs={chatSessionTabs.tabs} alwaysShow />}
              <div className="flex items-end h-full min-w-0 gap-[6px]">
                {splitViewLeftId !== 'chat' && (
                  <SplitDocStrip
                    activeId={splitViewLeftId}
                    barH={isDesktopEnv ? 44 : 40}
                    newTabOpen={columnPicker?.column === 'left'}
                    onActivate={(id) => useStore.getState().setColumnEntity('left', id)}
                    onNewTab={(x, y) => setColumnPicker({ column: 'left', x: Math.max(8, Math.min(x, window.innerWidth - 280 - 12)), y })}
                  />
                )}
              </div>
            </div>
            <div className="flex items-end h-full min-w-0 flex-1 group/split-header" style={{ paddingLeft: 10, paddingRight: 8, overflow: 'clip', overflowClipMargin: '2px' }}>
              {rightIsChatSurface && <ChatSessionTabs tabs={chatSessionTabs.tabs} alwaysShow />}
            </div>
          </div>
        )}
      </div>

      {/* Desktop split header: aligned pixel-exact above its own column (same x and width as SplitViewLayout columns) */}
      {splitViewActive && isDesktopEnv && (
        <div className="hidden md:flex absolute z-20 items-stretch h-full pointer-events-none" style={{ left: splitContentLeft, width: splitContentW, top: 0 }}>
          <div className="flex items-end h-full min-w-0 group/split-header pointer-events-auto" style={{ marginLeft: splitLeftNavTrim, width: splitLeftHeadW, paddingLeft: 10, overflow: 'clip', overflowClipMargin: '2px', transition: splitLeftHeadTransition }}>
            {splitViewLeftId === 'chat' ? (
              <ChatSessionTabs tabs={chatSessionTabs.tabs} alwaysShow />
            ) : (
              <div className="flex items-end h-full min-w-0 gap-[6px] flex-1">
                <SplitDocStrip
                  activeId={splitViewLeftId}
                  barH={BAR_H}
                  newTabOpen={columnPicker?.column === 'left'}
                  onActivate={(id) => useStore.getState().setColumnEntity('left', id)}
                  onNewTab={(x, y) => setColumnPicker({ column: 'left', x: Math.max(8, Math.min(x, window.innerWidth - 280 - 12)), y })}
                />
              </div>
            )}
          </div>
          <div className="flex items-end h-full min-w-0 group/split-header pointer-events-auto" style={{ marginLeft: 8, width: splitRightColW, paddingLeft: 10, paddingRight: isMac ? 80 : 196, overflow: 'clip', overflowClipMargin: '2px', transition: splitHeadTransition }}>
            {rightIsChatSurface ? (
              <ChatSessionTabs tabs={chatSessionTabs.tabs} alwaysShow />
            ) : (
              <SplitDocStrip
                activeId={splitViewRightId}
                barH={BAR_H}
                newTabOpen={columnPicker?.column === 'right'}
                showBrowserTabs
                onActivate={(id) => useStore.getState().setColumnEntity('right', id)}
                onNewTab={(x, y) => setColumnPicker({ column: 'right', x, y, contentOnly: true })}
              />
            )}
          </div>
        </div>
      )}

      {tabPreview.node}
      <ChatTabContextMenu menu={chatTabMenu} onClose={() => setChatTabMenu(null)} />

      {/* Split View Toggle */}
      {splitViewActive ? (
        <div className={cn("flex items-center gap-1 shrink-0 z-40 [-webkit-app-region:no-drag] pr-0 group/splitctrls", isDesktopEnv ? `absolute top-0 ${isMac ? 'right-[20px]' : 'right-[140px]'}` : "")} style={{ height: BAR_H }}>
          <PaneOptionsButton />
          <Tooltip content="Exit split view">
            <button onClick={toggleSplitView} className="flex items-center justify-center w-8 h-8 rounded-[8px] text-[var(--bone-100)] shrink-0 bg-[var(--bone-10)] hover:bg-[var(--hover-bg)] transition-[background-color]">
              <Shrink strokeWidth={2} className="block w-[18px] h-[18px]" />
            </button>
          </Tooltip>
        </div>
      ) : (
        <div
          className={cn("flex items-center justify-center gap-1 shrink-0 pr-0 z-10 [-webkit-app-region:no-drag]", isDesktopEnv ? `absolute top-0 ${isMac ? 'right-[20px]' : 'right-[140px]'}` : "")}
          style={{ height: BAR_H }}
        >
          <Tooltip content="Split view">
            <button
              onClick={e => { e.stopPropagation(); toggleSplitView(); }}
              className={cn(
                `flex items-center justify-center text-[var(--bone-100)] rounded-[8px] shrink-0 transition-opacity ${isDesktopEnv ? 'w-8 h-8' : 'w-7 h-7'}`,
                "opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]"
              )}
            >
              <Columns2 strokeWidth={2} className="w-[18px] h-[18px]" />
            </button>
          </Tooltip>
        </div>
      )}

      {/* Right Window Controls Reserve */}
      {isDesktopEnv && (
        <div className="flex shrink-0 items-center justify-end" style={{ width: isMac ? (rightWidth || 0) : Math.max(rightWidth || 0, 140) }}>
        </div>
      )}

      {mainMenu && typeof document !== 'undefined' && createPortal(
        <div
          ref={mainMenuPopup.ref}
          data-main-menu
          data-flowr-popup="main-menu"
          role="menu"
          data-popup-state="open"
          data-popup-motion={mainMenuPopup.side === 'above' ? 'up-left' : 'down-left'}
          className="flowr-menu fixed z-[9999] w-[260px] overflow-y-auto [-webkit-app-region:no-drag]"
          style={mainMenuPopup.style}
          onMouseDown={e => e.stopPropagation()}
        >
          {mainHiddenTabIds.map(id => {
            const parsedHidden = parseHeaderKey(id);
            if (!parsedHidden) return null;
            if (parsedHidden.kind === 'chat') {
              const ct = chatTabByKey.get(id);
              if (!ct) return null;
              return (
                <div key={id} className="flex items-center gap-1">
                  <button type="button" role="menuitem" className="flowr-menu-item min-w-0 flex-1" onClick={() => { activateSessionTab(ct); setMainMenu(null); }}>
                    {ct.dot ? <span className={cn('h-[6px] w-[6px] shrink-0 rounded-full', ct.dot.cls)} /> : ct.sessionMode === 'code' ? <Code2 strokeWidth={2} className="shrink-0" /> : <MessageCircle strokeWidth={2} className="shrink-0" />}
                    <span className="min-w-0 flex-1 truncate">{ct.title}</span>
                  </button>
                </div>
              );
            }
            const docId = parsedHidden.id;
            const meta = getTabMeta(docId);
            const Icon = meta.Icon;
            const color = pageIconColor(entities.find(e => e.id === docId));
            return (
              <div key={id} className="flex items-center gap-1">
                <button type="button" role="menuitem" className="flowr-menu-item min-w-0 flex-1" onClick={() => { setActiveTab(docId); setMainMenu(null); }}>
                  {Icon && <Icon strokeWidth={2} style={color ? { color, opacity: 1 } : undefined} />}
                  <span className="min-w-0 flex-1 truncate">{stripHtml(meta.title || '')}</span>
                </button>
                <button type="button" aria-label={`Close ${stripHtml(meta.title || '')}`} onClick={() => removeTab(docId)} className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-50)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]">
                  <X className="block h-3.5 w-3.5" strokeWidth={2.5} />
                </button>
              </div>
            );
          })}
        </div>,
        document.body
      )}

      {newTabPresence.mounted && newTabPresence.value && (
        <NewTabPopup
          anchor={newTabPresence.value}
          popupState={newTabPresence.state}
          onClose={() => setNewItemPopup(null)}
        />
      )}
      {columnPickerPresence.mounted && columnPickerPresence.value && (
        <ColumnPickerPopup
          column={columnPickerPresence.value.column}
          anchor={{ x: columnPickerPresence.value.x, y: columnPickerPresence.value.y }}
          contentOnly={columnPickerPresence.value.contentOnly}
          popupState={columnPickerPresence.state}
          onClose={() => setColumnPicker(null)}
        />
      )}
    </div>
  );
});