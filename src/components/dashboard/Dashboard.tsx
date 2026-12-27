'use client';

import { useState, useRef, useEffect, useMemo } from 'react';
import { useEscapeClose, usePopupLayer, usePresenceValue } from '@/components/ui/menu';
import { Plus, FileText, Frame, ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SearchFieldButton } from '@/components/ui/search-field';
import { NEW_PAGE_KINDS, NewPageKindRow } from '@/components/ui/new-page-chip';
import { createEmptyInteractivePage } from '@/data/interactivePages';
import { useStore, Entity, generateId } from '@/data/store';
import { NoteBlockPreview, CanvasMiniPreview } from '@/components/preview/ContentPreview';
import { useCanvasEngine } from '@/data/canvasEngine';
import { SmartTaskStackWidget } from '@/components/workspace/widgets/SmartTaskStackWidget';
import { ShortcutsWidget } from '@/components/workspace/widgets/ShortcutsWidget';
import { loadBentoLayout, saveBentoLayout, loadBentoLayoutSync } from '@/lib/bentoLocal';
import { HorizontalOverlayScrollbar } from '@/components/tracker/HorizontalOverlayScrollbar';
import type { BentoLayoutItem } from '@/components/bento/types';
import { Skeleton } from '@/components/ui/Skeleton';
function formatAge(ts: number) {
  if (!ts) return '';
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}


export function Dashboard({ isLoading }: { isLoading?: boolean }) {
  const user: any = null; // cloud auth removed in the fork (single local user)
  const cachedDisplayName = useStore(state => state.cachedDisplayName);
  const setCachedDisplayName = useStore(state => state.setCachedDisplayName);
  const displayName = user?.user_metadata?.display_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || cachedDisplayName || '';

  useEffect(() => {
    if (user) {
      const name = user.user_metadata?.display_name || user.user_metadata?.full_name || user.email?.split('@')[0] || '';
      if (name && name !== cachedDisplayName) {
        setCachedDisplayName(name);
      }
    }
  }, [user, cachedDisplayName, setCachedDisplayName]);

  const setCommandPaletteOpen = useStore(state => state.setCommandPaletteOpen);
  const addEntity = useStore(state => state.addEntity);
  const now = new Date();

  // Recents state
  const recentEntityIds = useStore(state => state.recentEntityIds);
  const entities = useStore(state => state.entities);
  const setActiveEntityId = useStore(state => state.setActiveEntityId);
  const isFullWidth = useStore(state => state.isFullWidth);
  const [recentSort, setRecentSort] = useState<'opened' | 'edited'>('opened');
  const [showSortPicker, setShowSortPicker] = useState(false);

  // Layout shortcuts state
  const [dashboardLayout, setDashboardLayout] = useState<BentoLayoutItem[]>(() => {
    const cached = loadBentoLayoutSync('dashboard');
    if (cached && cached.items) {
      return cached.items;
    }
    return [
      { i: 'dashboard-recent',         type: 'recent',      row: 0, order: 0, w: 2, h: 4 },
      { i: 'dashboard-tasks-today',    type: 'smart-tasks', row: 0, order: 1, w: 4, h: 2 },
      { i: 'dashboard-shortcuts',      type: 'shortcuts',   row: 2, order: 0, w: 4, h: 2 },
    ];
  });
  const [showPlusPopup, setShowPlusPopup] = useState(false);
  const plusPresence = usePresenceValue(showPlusPopup);
  const sortPresence = usePresenceValue(showSortPicker);
  usePopupLayer(showPlusPopup, () => setShowPlusPopup(false));
  usePopupLayer(showSortPicker, () => setShowSortPicker(false));
  useEscapeClose(showPlusPopup, () => setShowPlusPopup(false));
  useEscapeClose(showSortPicker, () => setShowSortPicker(false));
  const plusPopupRef = useRef<HTMLDivElement>(null);
  const plusButtonRef = useRef<HTMLButtonElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const sortPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const cached = loadBentoLayoutSync('dashboard');
    if (cached && cached.items) {
      setDashboardLayout(cached.items);
    } else {
      setDashboardLayout([
        { i: 'dashboard-recent',         type: 'recent',      row: 0, order: 0, w: 2, h: 4 },
        { i: 'dashboard-tasks-today',    type: 'smart-tasks', row: 0, order: 1, w: 4, h: 2 },
        { i: 'dashboard-shortcuts',      type: 'shortcuts',   row: 2, order: 0, w: 4, h: 2 },
      ]);
    }

    loadBentoLayout('dashboard').then(saved => {
      if (saved && saved.items) {
        setDashboardLayout(saved.items);
      }
    });
  }, []);



  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        plusPopupRef.current && !plusPopupRef.current.contains(e.target as Node) &&
        plusButtonRef.current && !plusButtonRef.current.contains(e.target as Node)
      ) {
        setShowPlusPopup(false);
      }
      if (sortPickerRef.current && !sortPickerRef.current.contains(e.target as Node)) {
        setShowSortPicker(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const recentEntities = useMemo(() => {
    const list = recentEntityIds
      .map(id => entities.find(e => e.id === id))
      .filter((e): e is Entity => !!e && (e.type === 'note' || e.type === 'canvas' || e.type === 'page'))
      .slice(0, 10);
    if (recentSort === 'edited') {
      return [...list].sort((a, b) => (b.lastModified ?? 0) - (a.lastModified ?? 0));
    }
    return list; // 'opened' order is preserved from recentEntityIds
  }, [recentEntityIds, entities, recentSort]);

  const scrollSlider = (direction: 'left' | 'right') => {
    if (sliderRef.current) {
      const scrollAmount = 360;
      sliderRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    }
  };

  const handleCardClick = (entity: Entity) => {
    setActiveEntityId(entity.id);
  };

  return (
    <div className="flex-1 overflow-y-auto px-8 py-8 flex flex-col h-full bg-background select-none items-center">
      <div className={cn("w-full flex flex-col gap-4 flex-1 min-h-0", isFullWidth ? "w-full" : "max-w-[1200px] mx-auto")}>
        {/* Header */}
        <header className="flex items-center justify-between py-2 select-none h-16 shrink-0">
          <div className="flex-1 min-w-0">
            <h1 className="text-2xl font-display font-medium text-foreground mb-0.5">
              Welcome back{displayName ? `, ${displayName}` : ''}
            </h1>
            <p className="text-muted-foreground text-[13px] font-medium">
              {new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(now)}
            </p>
          </div>

          <div className="flex-1 max-w-[280px] mx-4">
            <SearchFieldButton onClick={() => setCommandPaletteOpen(true)} aria-label="Search">
              <span className="truncate text-[var(--bone-35)]">Search...</span>
            </SearchFieldButton>
          </div>

          {/* Action on the right side: square blue add button */}
          <div className="relative">
            <button
              ref={plusButtonRef}
              onClick={() => setShowPlusPopup(!showPlusPopup)}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 btn-pop rounded-[9px] bg-[var(--brand-blue)] px-[15px] text-[14px] font-medium leading-none text-white transition-[background-color,filter] duration-150 ease-out hover:brightness-110"
            >
              <Plus className="h-[18px] w-[18px]" strokeWidth={2} />
              New page
            </button>

            {/* Quick add popup */}
            {plusPresence.mounted && (
              <div
                ref={plusPopupRef}
                data-popup-state={plusPresence.state}
                data-popup-motion="down-right"
                className="absolute right-0 mt-2 z-[300] flowr-menu min-w-[196px]"
              >
                {NEW_PAGE_KINDS.map(kind => (
                  <NewPageKindRow
                    key={kind.type}
                    kind={kind}
                    onPick={(type) => {
                      setShowPlusPopup(false);
                      if (type === 'interactive') {
                        // Vault page seeded with the EMPTY page marker → PageView shows the picker.
                        void createEmptyInteractivePage().then((id) => {
                          if (id) setActiveEntityId(id);
                        });
                        return;
                      }
                      const newId = generateId();
                      addEntity({
                        id: newId,
                        title: `Untitled ${type === 'note' ? 'Note' : 'Design page'}`,
                        type,
                        parentId: null,
                        lastModified: Date.now(),
                      });
                      setActiveEntityId(newId);
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </header>

        {/* Recents Widget */}
        <section
          className={cn(
            "relative rounded-[var(--radius-big)] overflow-hidden px-5 pb-5 pt-4 flex flex-col min-h-[180px] max-h-[365px] basis-0",
            "bg-[var(--bone-2)]"
          )}
          style={{ flexGrow: 261 }}
        >
          <div className="flex items-center justify-between mb-4 shrink-0 z-10 relative">
            <h2 className="text-[16px] font-widget-header font-semibold text-muted-foreground">Recents</h2>
            <div className="flex items-center gap-1.5 no-drag select-none">
              {/* Sort picker */}
              <div ref={sortPickerRef} className="relative">
                <button
                  onClick={() => setShowSortPicker(p => !p)}
                  className="flex items-center gap-1 pl-3 pr-2 h-8 rounded-[7px] text-[12px] font-medium text-[var(--bone-60)] bg-[var(--bone-3)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-colors"
                >
                  {recentSort === 'opened' ? 'Last opened' : 'Last edited'}
                  <ChevronDown className="w-3 h-3" />
                </button>
                {sortPresence.mounted && (
                  <div data-popup-state={sortPresence.state} data-popup-motion="down-right" className="absolute right-0 mt-1 z-[300] flowr-menu min-w-[140px]">
                    {([['opened', 'Last opened'], ['edited', 'Last edited']] as const).map(([val, label]) => (
                      <button
                        key={val}
                        onClick={() => { setRecentSort(val); setShowSortPicker(false); }}
                        className={cn(
                          "popup-item",
                          recentSort === val && "text-[var(--bone-100)] bg-[var(--app-dark)]"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {/* Scroll arrows */}
              {recentEntities.length > 3 && !isLoading && (
                <>
                  <button
                    onClick={() => scrollSlider('left')}
                    className="w-7 h-8 flex items-center justify-center rounded-[7px] text-[var(--bone-60)] bg-[var(--bone-3)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-colors"
                  >
                    <ChevronLeft className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    onClick={() => scrollSlider('right')}
                    className="w-7 h-8 flex items-center justify-center rounded-[7px] text-[var(--bone-60)] bg-[var(--bone-3)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-colors"
                  >
                    <ChevronRight className="w-[18px] h-[18px]" />
                  </button>
                </>
              )}
            </div>
          </div>

          {isLoading ? (
            <div className="flex gap-4 pb-1.5 overflow-hidden flex-1 pointer-events-none">
              {[1, 2, 3].map((i) => (
                <div key={i} className="flex-shrink-0 w-[280px] h-full bg-[var(--card-bg)] border border-[var(--bone-10)] rounded-[16px] flex flex-col p-4">
                  <div className="flex justify-between items-center mb-3">
                    <Skeleton className="h-3 w-16 bg-[var(--bone-5)] rounded-sm" />
                    <Skeleton className="h-3 w-10 bg-[var(--bone-5)] rounded-sm" />
                  </div>
                  <Skeleton className="h-6 w-3/4 bg-[var(--bone-5)] rounded-sm mb-4" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-2.5 w-full bg-[var(--bone-5)] rounded-sm" />
                    <Skeleton className="h-2.5 w-5/6 bg-[var(--bone-5)] rounded-sm" />
                    <Skeleton className="h-2.5 w-4/6 bg-[var(--bone-5)] rounded-sm" />
                  </div>
                </div>
              ))}
            </div>
          ) : recentEntities.length > 0 ? (
            <HorizontalOverlayScrollbar
              scrollRef={node => { sliderRef.current = node; }}
              scrollClassName="flex gap-4 pb-1.5 pr-10"
            >
              {recentEntities.map(entity => {
                const isNote = entity.type === 'note';
                const Icon = isNote ? FileText : Frame;
                const parentEntity = entity.parentId ? entities.find(e => e.id === entity.parentId) : null;
                const locationLabel = parentEntity?.title || 'Unsorted';

                return (
                  <button
                    key={entity.id}
                    onClick={() => handleCardClick(entity)}
                    className="group flex-shrink-0 w-[280px] h-full min-h-0 bg-[var(--surface-nested)] border border-[var(--bone-10)] rounded-[16px] text-left flex flex-col hover:bg-[var(--hover-bg)] hover:border-[var(--bone-15)] transition-all duration-200 cursor-pointer overflow-hidden"
                    style={{ paddingTop: '0.875rem', paddingLeft: '1rem', paddingRight: '1rem', paddingBottom: isNote ? 0 : '1rem' }}
                  >
                    {/* Card Header */}
                    <div className="flex items-center justify-between text-[12px] text-[var(--bone-30)] font-medium shrink-0 mb-1.5">
                      <div className="flex items-center gap-1.5">
                        <Icon className="w-4 h-4 text-[var(--bone-100)] opacity-30" />
                        <span>{isNote ? 'Note' : 'Design page'}</span>
                        <span>·</span>
                        <span className="truncate max-w-[85px]">{locationLabel}</span>
                      </div>
                      <span>{formatAge(entity.lastModified)}</span>
                    </div>

                    {/* Card Title */}
                    <h3 className="font-sans font-medium text-[17px] text-[var(--bone-100)] line-clamp-1 shrink-0 mb-2.5">
                      {entity.title || 'Untitled'}
                    </h3>

                    {/* Preview — fills remaining space with fade-out */}
                    <div className="relative flex-1 min-h-0 overflow-hidden">
                      {isNote ? (
                        <NoteBlockPreview blocks={(Array.isArray(entity.content) ? entity.content : []).filter(b => !['shape','frame','column'].includes(b.type))} />
                      ) : (
                        <LiveCanvasMiniPreview canvasId={entity.id} />
                      )}
                      {isNote && (
                        <div className="absolute inset-x-0 bottom-0 h-12 pointer-events-none bg-gradient-to-b from-transparent to-[var(--surface-nested)] group-hover:to-[var(--surface-nested-hover)] transition-colors duration-200" />
                      )}
                    </div>

                  </button>
                );
              })}
            </HorizontalOverlayScrollbar>
          ) : (
            <div className="w-full h-full min-h-0 flex flex-col items-center justify-center gap-3 p-4 bg-[var(--bone-3)] rounded-[9px] min-h-[140px] text-center transition-[background-color,color] duration-200">
              <div className="text-center max-w-[320px]">
                <p className="text-[17px] font-semibold text-bone-100 opacity-40">No recent documents</p>
                <p className="text-[13px] text-bone-70 opacity-40 mt-1 leading-snug text-balance">Your recently updated Notes and Canvases will appear here.</p>
              </div>
                </div>
              )}

          <div className="pointer-events-none absolute inset-0 rounded-[var(--radius-big)] border border-[var(--bone-6)]" />
        </section>

        {/* Bottom widgets grid */}
        <div
          className="grid grid-cols-1 md:grid-cols-3 gap-4 min-h-[320px] max-h-[680px] basis-0 select-none"
          style={{ flexGrow: 485 }}
        >
          {/* Tasks (2/3 width) */}
          <div className="md:col-span-2 flex flex-col relative rounded-[var(--radius-big)] overflow-hidden">
            <div className="flex-1 min-h-0">
              <SmartTaskStackWidget contextId="dashboard" isLoading={isLoading} />
            </div>
            <div className="pointer-events-none absolute inset-0 rounded-[var(--radius-big)] border border-[var(--bone-6)]" />
          </div>

          {/* Shortcuts (1/3 width) */}
          <div className="flex flex-col relative rounded-[var(--radius-big)] overflow-hidden">
            <div className="flex-1 min-h-0">
              <ShortcutsWidget contextId="dashboard" isLoading={isLoading} />
            </div>
            <div className="pointer-events-none absolute inset-0 rounded-[var(--radius-big)] border border-[var(--bone-6)]" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Dashboard recent-card canvas preview — reads the canvas engine store (whiteboard S1). */
function LiveCanvasMiniPreview({ canvasId }: { canvasId: string }) {
  const blocks = useCanvasEngine(canvasId, (s) => s.blocks);
  return <CanvasMiniPreview canvasBlocks={blocks} />;
}
