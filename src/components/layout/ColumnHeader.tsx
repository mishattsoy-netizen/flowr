"use client";

import { useState } from 'react';
import { useTabPreview } from '@/components/layout/TabPreview';
import { useStore, generateId } from '@/data/store';
import { useChatStore } from '@/data/chatStore';
import { getEntityIcon } from '@/data/icons';
import { X, Shrink, ArrowLeftRight, FileText, Frame, Folder, Home, MessageCircle, ListTodo, BookOpen, Pencil, MoreVertical, Plus, Search, PanelLeftOpen, RotateCcw, LibraryBig, Lock, Globe } from 'lucide-react';
import { cn, stripHtml } from '@/lib/utils';
import { isDesktop } from '@/lib/env';
import { Tooltip } from '@/components/layout/Tooltip';
import { ColumnPickerPopup } from './ColumnPickerPopup';
import { useEscapeClose, usePopupLayer, usePresenceValue } from '@/components/ui/menu';
import { Portal } from '@/components/layout/Portal';
import { create } from 'zustand';

const useHeaderHoverStore = create<{ isHovered: boolean; setHovered: (v: boolean) => void }>((set) => ({
  isHovered: false,
  setHovered: (isHovered) => set({ isHovered })
}));

// ─── Concave corner SVG (same as HeaderBar) ──────────────────────────────────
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
            boxShadow: `0 0 0 100px var(--bone-5)`
          }}
        />
      )}
    </div>
  );
}

interface ColumnHeaderProps {
  column: 'left' | 'right';
  entityId: string | null; // null = empty column
}

function getTitleAndIcon(
  entityId: string | null,
  entities: ReturnType<typeof useStore.getState>['entities'],
  chatConversations: ReturnType<typeof useStore.getState>['chatConversations'],
  activeChatId: string | null,
  isTempChat: boolean,
) {
  if (!entityId || entityId === 'dashboard') return { title: 'Home', Icon: Home };
  if (entityId === 'chat') {
    const ac = chatConversations.find(c => c.id === activeChatId);
    return { title: isTempChat ? 'Temporary Chat' : (ac?.title || 'Chat'), Icon: MessageCircle };
  }
  if (entityId === 'tracker') return { title: 'Tasks', Icon: ListTodo };
  if (entityId === 'brain') return { title: 'Memory', Icon: LibraryBig };
  if (entityId === 'browser') return { title: 'Browser', Icon: Globe };
  const entity = entities.find(e => e.id === entityId);
  if (entity) {
    const Icon = entity.icon ? getEntityIcon(entity.icon) : entity.type === 'canvas' ? Frame : entity.type === 'folder' ? Folder : FileText;
    return { title: entity.title, Icon };
  }
  return { title: null, Icon: null };
}

export function ColumnHeader({ column, entityId }: ColumnHeaderProps) {
  const entities = useStore(s => s.entities);
  const splitViewActiveHdr = useStore(s => s.splitViewActive);
  const splitActiveColumnHdr = useStore(s => s.splitActiveColumn);
  const tabPreview = useTabPreview();
  const chatConversations = useStore(s => s.chatConversations);
  const activeChatId = useStore(s => s.activeChatId);
  const isTempChat = useChatStore(s => s.mode === 'temp');
  const removeTab = useStore(s => s.removeTab);
  const toggleSplitView = useStore(s => s.toggleSplitView);
  const setSplitViewPosition = useStore(s => s.setSplitViewPosition);
  const swapColumns = useStore(s => s.swapColumns);
  const colLocked = useStore(s => s.splitViewLocked === column);
  const setSplitViewLocked = useStore(s => s.setSplitViewLocked);
  const splitViewLeftId = useStore(s => s.splitViewLeftId);
  const splitViewRightId = useStore(s => s.splitViewRightId);
  const setColumnEntity = useStore(s => s.setColumnEntity);
  const addEntity = useStore(s => s.addEntity);

  const isReadMode = useStore(s => !!s.readModeStates[entityId || '']);
  const setReadMode = useStore(s => s.setReadMode);
  
  const isSidebarCollapsed = useStore(s => s.isSidebarCollapsed);
  const toggleCommandPalette = useStore(s => s.toggleCommandPalette);
  const toggleSidebar = useStore(s => s.toggleSidebar);

  const [newItemPopup, setNewItemPopup] = useState<{ x: number; y: number } | null>(null);
  const [columnPicker, setColumnPicker] = useState<{ x: number; y: number } | null>(null);
  const columnPickerPresence = usePresenceValue(columnPicker);
  const newItemPresence = usePresenceValue(newItemPopup);
  usePopupLayer(newItemPopup !== null, () => setNewItemPopup(null));
  usePopupLayer(columnPicker !== null, () => setColumnPicker(null));
  useEscapeClose(newItemPopup !== null, () => setNewItemPopup(null));
  useEscapeClose(columnPicker !== null, () => setColumnPicker(null));

  const columnDragOver = useStore(s => s.columnDragOver);
  const isDragOver = columnDragOver === column;

  const isDesktopEnv = isDesktop();

  const BAR_H = isDesktopEnv ? 44 : 40;
  const M = 6;
  const R_ACTIVE = 12;
  const R_INACTIVE = 8;

  const { title, Icon } = getTitleAndIcon(entityId, entities, chatConversations, activeChatId, isTempChat);

  const isHovered = useHeaderHoverStore(s => s.isHovered);
  const setHovered = useHeaderHoverStore(s => s.setHovered);

  const contextMenu = useStore(s => s.contextMenu);
  const isOptionsOpen = contextMenu?.entityId === entityId && contextMenu?.source === 'tab';

  // Unfocused column showing a note / canvas → hovering its tab pill previews the content.
  const colEntity = entityId ? entities.find(e => e.id === entityId) : undefined;
  const previewTarget =
    splitViewActiveHdr && splitActiveColumnHdr !== column && colEntity && (colEntity.type === 'note' || colEntity.type === 'canvas')
      ? { kind: 'entity' as const, id: colEntity.id, title: stripHtml(colEntity.title || '') }
      : null;

  return (
    <div
      className="w-full flex items-center shrink-0 relative z-10 bg-sidebar group/header"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        height: BAR_H,
        paddingLeft: (!isDesktopEnv && isSidebarCollapsed && column === 'left')
          ? 12
          : (entityId === 'dashboard' || entityId === 'tracker' || entityId === 'chat' || entityId === 'brain' || entityId === 'browser')
            ? (isDesktopEnv ? 30 : 20)
            : 10,
        paddingRight: 12
      }}
    >
      {/* Single continuous bottom border across the ENTIRE header (matches
          HeaderBar's approach). The active tab's app-background fill + concave
          corners paint over it, cutting the line cleanly under the tab. */}
      <div
        className="absolute inset-x-0 bottom-0 h-[1px] pointer-events-none z-0"
        style={{ backgroundColor: 'color-mix(in srgb, var(--bone-100) 10%, var(--app-background))' }}
      />

      {/* Row content — items-center so buttons + tab text share the bar's
          vertical center (y = BAR_H/2), identical to HeaderBar. */}
      <div className="flex items-center w-full relative z-10" style={{ height: BAR_H, gap: M }}>
        {!isDesktopEnv && column === 'left' && isSidebarCollapsed && (
          <div
            className={cn(
              "flex items-center gap-1 shrink-0 z-10",
              (entityId === 'dashboard' || entityId === 'tracker' || entityId === 'chat' || entityId === 'brain' || entityId === 'browser') ? "mr-[1px]" : "mr-[2px]"
            )}
          >
            <button
              onClick={toggleSidebar}
              className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] text-[var(--bone-100)] opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)] transition-colors cursor-pointer shrink-0"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
            <button
              onClick={() => toggleCommandPalette()}
              className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] text-[var(--bone-100)] opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)] transition-colors cursor-pointer shrink-0"
            >
              <Search className="w-4 h-4" />
            </button>
            {!(entityId === 'dashboard' || entityId === 'tracker' || entityId === 'chat' || entityId === 'brain' || entityId === 'browser') && (
              <div className="w-[1px] h-4 bg-[var(--bone-10)] ml-1 mr-0 shrink-0" />
            )}
          </div>
        )}
      {entityId ? (
        <>
          {/* Options + Read/Edit — wrapped together so the extra 1px margin
              (on top of the row's 6px gap) lands only between this group and
              the tab, matching the button's own centered top/bottom margin
              ((BAR_H - buttonSize) / 2 = 7px on web) for aligned corners. */}
          {(entityId !== 'dashboard' && entityId !== 'chat' && entityId !== 'tracker' && entityId !== 'brain' && entityId !== 'browser') && (
            <div className="flex items-center gap-1 h-full shrink-0 mr-[1px]">
              <Tooltip content="More Options">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    useStore.getState().openContextMenu(entityId, rect.left, rect.bottom + 6, 'tab');
                  }}
                  className={cn(
                    "flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] text-[var(--bone-100)] transition-colors cursor-pointer z-20 shrink-0",
                    isOptionsOpen ? "opacity-100 bg-[var(--bone-10)]" : "opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]"
                  )}
                >
                  <MoreVertical className="w-4 h-4" />
                </button>
              </Tooltip>

              {entities.find(e => e.id === entityId)?.type === 'note' && (
                <Tooltip content={isReadMode ? "Switch to Edit Mode" : "Switch to Reading Mode"}>
                  <button
                    onClick={e => { e.stopPropagation(); setReadMode(entityId, !isReadMode); }}
                    className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] text-[var(--bone-100)] opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)] transition-colors cursor-pointer z-20 shrink-0"
                  >
                    {isReadMode ? (
                      <BookOpen className="w-4 h-4" />
                    ) : (
                      <Pencil className="w-4 h-4" />
                    )}
                  </button>
                </Tooltip>
              )}
            </div>
          )}

          {/* ── Tab pill — identical to HeaderBar's StaticTabPill ──
              Chat columns carry their own chat header, so no pill for them. */}
          {entityId !== 'chat' ? (() => {
            const pillEl = (
            <div
              onMouseEnter={previewTarget ? (e) => tabPreview.open(previewTarget, e.currentTarget) : undefined}
              onMouseLeave={previewTarget ? tabPreview.close : undefined}
              onMouseDown={previewTarget ? () => tabPreview.close() : undefined}
              className="relative flex-shrink min-w-0 max-w-[200px]"
              style={{ height: BAR_H, zIndex: 20 }}
            >
            {/* Tab background */}
            <div
              className="absolute inset-x-0 top-[6px] bottom-0"
            >
              <div
                className="absolute inset-0 bg-[var(--app-background)]"
                style={{ borderRadius: `${R_INACTIVE}px ${R_INACTIVE}px 0 0` }}
              />
              {isDragOver && (
                <div 
                  className="absolute inset-0 bg-[var(--bone-5)] pointer-events-none"
                  style={{ borderRadius: `${R_INACTIVE}px ${R_INACTIVE}px 0 0` }}
                />
              )}
              <div
                className="absolute inset-0 border-t border-l border-r pointer-events-none"
                style={{
                  borderColor: 'color-mix(in srgb, var(--bone-100) 10%, var(--app-background))',
                  borderRadius: `${R_INACTIVE}px ${R_INACTIVE}px 0 0`,
                  WebkitMaskImage: `linear-gradient(to bottom, black calc(100% - ${R_ACTIVE + 1}px), transparent calc(100% - ${R_ACTIVE + 1}px))`,
                  maskImage: `linear-gradient(to bottom, black calc(100% - ${R_ACTIVE + 1}px), transparent calc(100% - ${R_ACTIVE + 1}px))`
                }}
              />
              <ConcaveCorner side="left"  r={R_ACTIVE} isDragOver={isDragOver} />
              <ConcaveCorner side="right" r={R_ACTIVE} isDragOver={isDragOver} />
            </div>

            {/* Content */}
            <div
              className="relative z-10 w-full h-full flex items-center gap-[5px]"
              style={{ paddingLeft: 12, paddingRight: isDesktopEnv ? 38 : 32 }}
            >
              {Icon && (
                <Icon strokeWidth={2} style={{ width: 14, height: 14, flexShrink: 0 }}
                  className="text-[var(--bone-100)] opacity-90"
                />
              )}
              <span
                className="flex-1 min-w-0 font-medium text-[var(--bone-100)] truncate"
                style={{ fontSize: 13, lineHeight: 1 }}
              >
                {stripHtml(title || '')}
              </span>
              {/* X close button — inside the tab, same as HeaderBar */}
              <button
                onClick={e => {
                  e.stopPropagation();
                  if ((column === 'left' && !splitViewRightId) || (column === 'right' && !splitViewLeftId)) {
                    toggleSplitView();
                  } else {
                    removeTab(entityId);
                  }
                }}
                className={cn(
                  "absolute top-1/2 -translate-y-1/2 hover:bg-[var(--hover-bg)] rounded-[4px] flex items-center justify-center shrink-0 opacity-50 hover:opacity-100",
                  isDesktopEnv ? "right-[12px]" : "right-1.5"
                )}
                style={{ width: 18, height: 18 }}
              >
                <X strokeWidth={2.5} className="w-3 h-3" />
              </button>
            </div>
          </div>
            );
            return previewTarget ? pillEl : (
              <Tooltip content={stripHtml(title || '')} position="bottom">{pillEl}</Tooltip>
            );
          })() : null}

          {/* New Entity Button (next to active tab) — chat columns have their own chat header controls */}
          {entityId !== 'brain' && entityId !== 'chat' && entityId !== 'browser' && (
            <Tooltip content="Open in column">
              <button
                aria-label="Open in column"
                onClick={(e) => {
                  e.stopPropagation();
                  if (columnPicker) {
                    setColumnPicker(null);
                    return;
                  }
                  const rect = e.currentTarget.getBoundingClientRect();
                  setColumnPicker({ x: Math.max(8, Math.min(rect.left, window.innerWidth - 280 - 12)), y: rect.bottom + 8 });
                }}
                className={cn(
                  "flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] text-[var(--bone-100)] transition-colors shrink-0 ml-[1px]",
                  columnPicker ? "opacity-100 bg-[var(--bone-10)]" : "opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]"
                )}
              >
                <Plus strokeWidth={2} className="w-4 h-4" />
              </button>
            </Tooltip>
          )}

          {/* Spacer */}
          <div className="flex-1 min-w-0" />

          {/* ── Right-side controls ── */}
          <div className="flex items-center gap-1 shrink-0 z-10">
            {column === 'right' && (
              <div className={cn("flex items-center transition-opacity", isHovered ? "opacity-100" : "opacity-0")}>
                <Tooltip content="Reset ratio">
                  <button
                    onClick={e => { e.stopPropagation(); setSplitViewPosition(50); }}
                    className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] text-[var(--bone-100)] shrink-0 hover:bg-[var(--hover-bg)] z-10 transition-colors"
                  >
                    <RotateCcw strokeWidth={2} className="w-4 h-4" />
                  </button>
                </Tooltip>
              </div>
            )}
            {entityId && entityId !== 'chat' && (
              <div className={cn("flex items-center gap-0.5 transition-opacity", colLocked || isHovered ? "opacity-100" : "opacity-0")}>
                <Tooltip content={colLocked ? 'Unlock column' : 'Lock column'}>
                  <button
                    aria-label={colLocked ? 'Unlock column' : 'Lock column'}
                    aria-pressed={colLocked}
                    onClick={e => { e.stopPropagation(); setSplitViewLocked(column); }}
                    className={cn(
                      "flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] shrink-0 z-10 transition-opacity",
                      colLocked ? "" : "text-[var(--bone-100)] opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]"
                    )}
                    style={colLocked ? { color: 'var(--brand-blue)', background: 'color-mix(in srgb, var(--brand-blue) 14%, transparent)' } : undefined}
                  >
                    <Lock strokeWidth={2} className="w-4 h-4" fill={colLocked ? "currentColor" : "none"} />
                  </button>
                </Tooltip>
              </div>
            )}
            {column === 'right' && splitViewLeftId !== 'brain' && (
              <Tooltip content="Swap columns">
                <button
                  onClick={e => { e.stopPropagation(); swapColumns(); }}
                  className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] text-[var(--bone-100)] shrink-0 hover:bg-[var(--hover-bg)] z-10 transition-colors"
                >
                  <ArrowLeftRight strokeWidth={2} className="w-4 h-4" />
                </button>
              </Tooltip>
            )}
            {column === 'right' && (
              <Tooltip content={splitViewLeftId === 'brain' ? "Close split view" : "Exit split view"}>
                <button
                  onClick={e => { e.stopPropagation(); toggleSplitView(); }}
                  className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] text-[var(--bone-100)] shrink-0 bg-[var(--bone-6)] hover:bg-[var(--bone-12)] z-10 transition-colors"
                >
                  {splitViewLeftId === 'brain' ? (
                    <X strokeWidth={2.5} className="w-4 h-4" />
                  ) : (
                    <Shrink strokeWidth={2} className="w-4 h-4" />
                  )}
                </button>
              </Tooltip>
            )}
          </div>
        </>
      ) : (
        <>
          {/* Empty column controls - Left side */}
          <Tooltip content="Open in column">
            <button
              aria-label="Open in column"
              onClick={(e) => {
                e.stopPropagation();
                if (columnPicker) {
                  setColumnPicker(null);
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                setColumnPicker({ x: Math.max(8, Math.min(rect.left, window.innerWidth - 280 - 12)), y: rect.bottom + 8 });
              }}
              className={cn(
                "flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] text-[var(--bone-100)] transition-colors shrink-0 ml-[1px]",
                columnPicker ? "opacity-100 bg-[var(--bone-10)]" : "opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]"
              )}
            >
              <Plus strokeWidth={2} className="w-4 h-4" />
            </button>
          </Tooltip>

          {/* Spacer */}
          <div className="flex-1 min-w-0" />

          {/* Right side controls */}
          <div className="flex items-center gap-1 shrink-0 ml-auto z-10">
            {column === 'right' && (
              <div className={cn("flex items-center transition-opacity", isHovered ? "opacity-100" : "opacity-0")}>
                <Tooltip content="Reset ratio">
                  <button
                    onClick={e => { e.stopPropagation(); setSplitViewPosition(50); }}
                    className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] text-[var(--bone-100)] shrink-0 hover:bg-[var(--hover-bg)] z-10 transition-colors"
                  >
                    <RotateCcw strokeWidth={2} className="w-4 h-4" />
                  </button>
                </Tooltip>
              </div>
            )}
            {column === 'right' && (
              <Tooltip content="Swap columns">
                <button
                  onClick={e => { e.stopPropagation(); swapColumns(); }}
                  className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] text-[var(--bone-100)] shrink-0 hover:bg-[var(--hover-bg)] z-10 transition-colors"
                >
                  <ArrowLeftRight strokeWidth={2} className="w-4 h-4" />
                </button>
              </Tooltip>
            )}
            {column === 'right' && (
              <Tooltip content="Exit split view">
                <button
                  onClick={e => { e.stopPropagation(); toggleSplitView(); }}
                  className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-medium)] text-[var(--bone-100)] shrink-0 bg-[var(--bone-6)] hover:bg-[var(--bone-12)] transition-colors"
                >
                  <Shrink strokeWidth={2} className="w-4 h-4" />
                </button>
              </Tooltip>
            )}
          </div>
        </>
      )}
      </div>


      {/* New-item popup */}
      {newItemPresence.mounted && newItemPresence.value && (
        <Portal>
          {newItemPopup && <div className="fixed inset-0 z-[9998]" onClick={() => setNewItemPopup(null)} />}
          <div
            className="fixed z-[9999] flowr-menu min-w-[160px] [-webkit-app-region:no-drag]"
            data-popup-state={newItemPresence.state}
            style={{ left: newItemPresence.value.x, top: newItemPresence.value.y }}
          >
            {([
              { type: 'note' as const, label: 'Note', icon: FileText },
              { type: 'canvas' as const, label: 'Canvas', icon: Frame },
            ] as const).map(opt => (
              <button
                key={opt.type}
                onClick={() => {
                  const newId = generateId();
                  addEntity({
                    id: newId,
                    title: `Untitled ${opt.label}`,
                    type: opt.type,
                    parentId: null,
                    lastModified: Date.now(),
                  });
                  setColumnEntity(column, newId);
                  setNewItemPopup(null);
                }}
                className="popup-item group w-full flex items-center gap-2 px-3 text-sm transition-none"
              >
                <opt.icon strokeWidth={2} className="w-4 h-4 shrink-0 text-[var(--bone-100)] opacity-70 group-hover:opacity-100" />
                <span className="flex-1 text-left font-medium tracking-wide">{opt.label}</span>
              </button>
            ))}
          </div>
        </Portal>
      )}
      {columnPickerPresence.mounted && columnPickerPresence.value && (
        <ColumnPickerPopup
          column={column}
          anchor={columnPickerPresence.value}
          popupState={columnPickerPresence.state}
          onClose={() => setColumnPicker(null)}
        />
      )}
      {tabPreview.node}
    </div>
  );
}

export default ColumnHeader;
