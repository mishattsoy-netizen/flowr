"use client";

import { useStore, generateId, generateTaskId } from '@/data/store';
import { createEmptyInteractivePage } from '@/data/interactivePages';
import { focusedEntityId } from '@/lib/splitLayout';
import { requestDelete, requestDeleteChat } from '@/data/deleteActions';
import { updateAppearance } from '@/data/appearanceSettings';
import { vaultClient } from '@/data/vaultClient';
import { useChatStore } from '@/data/chatStore';
import { ProjectPickerModal, projectNameFor } from '@/components/chat/ProjectPicker';
import {
  selectSidebarChat,
  openChatInNewTab,
  selectSidebarMainPage,
  selectSidebarNewChat,
} from '@/lib/sidebarNavigation';
import { usePendingMemoryCount } from '@/data/memoryPending';
// Cloud auth, sign-out dialog and PWA install button were removed in the fork.
const useAuth = () => ({ user: null as any, tier: 'max' as any });
const InstallButton = (_props: any) => null;
import type { EntityType, Entity, SidebarSectionId, AppTask } from '@/data/store';
import { getDescendantIds } from '@/data/store.helpers';
import { getEntityIcon } from '@/data/icons';

import { Search, Home, LayoutDashboard, Star, ChevronRight, ChevronDown, Moon, Plus, ChevronLeft, Folder, Sun, X, FileText, Frame, MoreVertical, GitBranch, Settings, Columns, GripVertical, Activity, ListTodo, ChevronsUpDown, MessageCircle, Calendar, Clock, Trash2, RefreshCw, Pencil, ExternalLink, PanelLeftClose, PanelLeftOpen, Pen, CheckSquare, Settings2, Tag, Inbox, LibraryBig, AppWindow, Send, MousePointerClick, Sparkles, Code2, FolderInput, FolderOpen } from 'lucide-react';
import { useTheme } from '@/components/ThemeProvider';
import { Toggle } from '../ui/Toggle';
import { cn } from '@/lib/utils';
import { useEscapeClose, usePopupLayer, usePresenceValue } from '@/components/ui/menu';
import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { isDesktop } from '@/lib/env';
import { useDeferredLoading } from '@/hooks/use-deferred-loading';
import { TreeItem, AfterFolderSpacer, isRootFolder } from './TreeItem';
import { ScrollArea } from './ScrollArea';
import { NEW_PAGE_KINDS, NewPageKindRow } from '@/components/ui/new-page-chip';
import { Tooltip } from './Tooltip';
import { SidebarUtilityLinks } from './SidebarUtilityLinks';
import { ActivityIsland } from './ActivityIsland';
import { Skeleton } from '@/components/ui/Skeleton';
import { useTooltipSuppression } from './TooltipOverlayContext';
import UpdateBanner from './UpdateBanner';
import { SidebarSkeleton } from './SidebarSkeleton';
import { ChatHistorySkeleton } from '../chat/ChatSkeleton';
import { Popup, PopupButton } from '@/components/ui/popup';
import React from 'react';
import { stripHtml } from '@/lib/utils';
import {
  autoFoldByRecency,
  groupChatsByDate,
  latestModifiedInSubtree,
  resolveCollapsed,
  toggleCollapsed,
} from '@/lib/sidebarFold';
import { createPortal } from 'react-dom';
import { draggable, monitorForElements, dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { disableNativeDragPreview } from '@atlaskit/pragmatic-drag-and-drop/element/disable-native-drag-preview';

function arrayMove<T>(array: T[], from: number, to: number): T[] {
  const newArray = array.slice();
  newArray.splice(to < 0 ? newArray.length + to : to, 0, newArray.splice(from, 1)[0]);
  return newArray;
}

function DroppableZone({ id, children, className }: { id: string, children: React.ReactNode, className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return dropTargetForElements({
      element: el,
      getData: () => ({ id }),
    });
  }, [id]);
  return <div ref={ref} className={className}>{children}</div>;
}

function SidebarMainTab({ tab, isActive, onClick }: { tab: any, isActive: boolean, onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return draggable({
      element: el,
      getInitialData: () => ({ id: tab.id, entityType: 'main_page' }),
    });
  }, [tab.id]);

  return (
    <button
      ref={ref}
      data-tour-id={`nav-${tab.id}`}
      onClick={onClick}
      aria-label={tab.label}
      className={cn(
        "sidebar-tab-btn relative z-10 flex-1 flex flex-nowrap items-center justify-center h-8 rounded-[8px] transition-colors duration-150 font-medium text-[15px] tracking-wide whitespace-nowrap",
        isActive
          ? "text-[var(--bone-100)]"
          : "text-[var(--bone-90)] hover:text-[var(--bone-100)]"
      )}
    >
      <tab.icon className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />
      {/* The label is shown in full or hidden entirely (container query in globals.css switches the
          strip to icon-only when the labels stop fitting) — never squeezed or wrapped. */}
      <span className="sidebar-tab-label inline-block whitespace-nowrap">{tab.label}</span>
    </button>
  );
}

/** Compact-strip icon button — 40×40 square, same style everywhere in the rail. */
function RailButton({
  label,
  icon: Icon,
  iconNode,
  active,
  onClick,
}: {
  label: string;
  icon?: React.ComponentType<{ strokeWidth?: number; className?: string }>;
  iconNode?: React.ReactNode;
  active?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <Tooltip content={label} delay={300}>
      <button
        type="button"
        aria-label={label}
        aria-current={active ? "page" : undefined}
        onClick={onClick}
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-transparent transition-colors duration-150",
          active
            ? "bg-[var(--bone-10)] text-[var(--bone-100)]"
            : "text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]"
        )}
      >
        {iconNode ?? (Icon ? <Icon strokeWidth={2} className="h-[18px] w-[18px]" /> : null)}
      </button>
    </Tooltip>
  );
}

/** Rail section divider — same width as the rail buttons (40px). */
function RailDivider() {
  return <div className="my-1 h-px w-10 shrink-0 rounded-full bg-[var(--bone-15)]" aria-hidden="true" />;
}

function TrackerFolderItem({
  ws,
  allTasks,
  collapsedTrackerFolders,
  setCollapsedTrackerFolders,
  trackerFilterEntityIds,
  trackerFilterTags,
  toggleTrackerFilterEntityId,
  toggleTrackerFilterTag,
  clearTrackerFilterEntityIds,
  clearTrackerFilterTags,
  setTrackerFilterEntityIds,
  setTrackerFilterTags,
}: {
  ws: Entity;
  allTasks: AppTask[];
  collapsedTrackerFolders: Record<string, boolean>;
  setCollapsedTrackerFolders: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  trackerFilterEntityIds: string[];
  trackerFilterTags: string[];
  toggleTrackerFilterEntityId: (id: string) => void;
  toggleTrackerFilterTag: (tag: string) => void;
  clearTrackerFilterEntityIds: () => void;
  clearTrackerFilterTags: () => void;
  setTrackerFilterEntityIds: (ids: string[]) => void;
  setTrackerFilterTags: (tags: string[]) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [closestEdge, setClosestEdge] = useState<'top' | 'bottom' | null>(null);
  const [preview, setPreview] = useState<boolean>(false);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;

    const handleDragStart = (e: DragEvent) => {
      e.dataTransfer!.effectAllowed = 'move';
      e.dataTransfer!.dropEffect = 'move';
      document.body.style.cursor = 'grabbing';
    };
    el.addEventListener('dragstart', handleDragStart, { capture: true });

    const cleanup = draggable({
      element: el,
      getInitialData: () => ({ id: ws.id, entityType: 'folder', parentId: null, depth: 0, type: 'tree-item' }),
      onGenerateDragPreview: ({ nativeSetDragImage }) => {
        disableNativeDragPreview({ nativeSetDragImage });
        setPreview(true);
      },
      onDrag: ({ location }) => {
        const node = previewRef.current;
        if (!node) return;
        node.style.transform = `translate(${location.current.input.clientX}px, ${location.current.input.clientY}px)`;
      },
      onDragStart: () => {
        setIsDragging(true);
        setPreview(true);
      },
      onDrop: () => {
        setIsDragging(false);
        setPreview(false);
      },
    });

    return () => {
      el.removeEventListener('dragstart', handleDragStart, { capture: true } as EventListenerOptions);
      cleanup();
    };
  }, [ws.id]);

  useEffect(() => {
    const el = ref.current;
    if (!el || isDragging) return;
    return dropTargetForElements({
      element: el,
      canDrop: ({ source }) => {
        if (source.data.type !== 'tree-item') return false;
        if (source.data.entityType !== 'folder' || source.data.parentId != null) return false;
        if (source.data.id === ws.id) return false;
        return true;
      },
      getData: ({ input, element }) => {
        const rect = element.getBoundingClientRect();
        // Fallback for missing input.clientY if pragmatic-dnd is acting up
        const clientY = input?.clientY || (typeof window !== 'undefined' ? (window as any)._dragCursorY || 0 : 0);
        const edge = clientY < rect.top + rect.height / 2 ? 'top' : 'bottom';
        return {
          type: 'tree-item',
          id: ws.id,
          edge,
          isAfterFolder: false,
          isInsertInsideBottom: false,
          visualEdge: edge,
          visualDepth: 0
        };
      },
      onDragEnter: ({ self }) => setClosestEdge(self.data.visualEdge as 'top' | 'bottom'),
      onDrag: ({ self }) => setClosestEdge(self.data.visualEdge as 'top' | 'bottom'),
      onDragLeave: () => setClosestEdge(null),
      onDrop: () => setClosestEdge(null),
    });
  }, [ws.id, isDragging]);

  const count = allTasks.filter(t => t.entityId === ws.id && !t.completed).length;
  const wsTags = Array.from(new Set(
    allTasks
      .filter(t => t.entityId === ws.id && t.tag && t.tag.trim())
      .map(t => t.tag!.trim())
  )).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const hasTags = wsTags.length > 0;
  const isCollapsed = collapsedTrackerFolders[ws.id] ?? false;
  const isActive = trackerFilterEntityIds.includes(ws.id) && trackerFilterTags.length === 0;

  return (
    <div ref={ref} className={cn("relative group/treeitem flex flex-col gap-[1px]", isDragging && "opacity-50")}>
      {/* Space Row */}
      <div
        ref={rowRef}
        onClick={(e) => {
          if (e.shiftKey) {
            e.preventDefault();
            toggleTrackerFilterEntityId(ws.id);
          } else {
            clearTrackerFilterEntityIds();
            clearTrackerFilterTags();
            setTrackerFilterEntityIds([ws.id]);
          }
        }}
        className={cn(
          "sidebar-item-row group relative flex w-full select-none items-center h-8 px-3 rounded-[8px] border border-transparent cursor-pointer",
          isActive
            ? "!bg-[var(--bone-10)] text-[var(--bone-100)]"
            : "text-[var(--bone-90)] hover:text-[var(--bone-100)] [&:hover:not(:has(.sidebar-actions:hover))]:bg-[var(--bone-6)]",
          "text-[15px]"
        )}
        style={{ paddingLeft: '10px', paddingRight: '3px' }}
      >
        {/* Icon & Hover Chevron Overlay */}
        <div className="relative flex items-center justify-center w-[18px] h-[18px] shrink-0 text-[var(--bone-100)] opacity-70 group-hover:opacity-100">
          <div className={cn(
            "flex items-center justify-center w-full h-full",
            hasTags && "group-hover:opacity-0"
          )}>
            {(() => {
              const RootFolderIcon = getEntityIcon(ws.icon);
              return <RootFolderIcon strokeWidth={2} className="w-[18px] h-[18px]" />;
            })()}
          </div>

          {hasTags && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setCollapsedTrackerFolders(prev => ({ ...prev, [ws.id]: !isCollapsed }));
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="sidebar-actions absolute btn-sidebar-utility opacity-0 group-hover:opacity-100"
              style={{ top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }}
            >
              {isCollapsed ? (
                <ChevronRight strokeWidth={2} className="w-[18px] h-[18px]" />
              ) : (
                <ChevronDown strokeWidth={2} className="w-[18px] h-[18px]" />
              )}
            </button>
          )}
        </div>

        <span className="ml-[7px] flex-1 text-left text-[15px] truncate">{ws.title}</span>
        {count > 0 && (
          <span className="shrink-0 w-[24px] h-[24px] flex items-center justify-center rounded-[4px] bg-[var(--bone-6)] text-[13px] font-ui font-medium text-[var(--bone-90)]">
            {count}
          </span>
        )}

      </div>

      {closestEdge && (
        <div
          className={cn(
            "absolute h-px bg-[var(--bone-30)] pointer-events-none z-10",
            closestEdge === 'top' ? '-top-px' : '-bottom-px'
          )}
          style={{ left: '8px', right: '3px' }}
        />
      )}

      {/* Tags list (depth 1) */}
      {hasTags && (
        <div
          className={cn(
            "grid transition-all duration-100 ease-out",
            !isCollapsed ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
          )}
        >
          <div className="overflow-hidden relative">
            <div className="absolute top-0 bottom-0 w-[1px] bg-[var(--bone-6)] pointer-events-none" style={{ left: '14px' }} />
            <div className="flex flex-col gap-[1px]">
              {wsTags.map(tag => {
                const isTagActive = trackerFilterEntityIds.includes(ws.id) && trackerFilterTags.includes(tag);
                const tagCount = allTasks.filter(t => t.entityId === ws.id && t.tag?.trim() === tag && !t.completed).length;
                return (
                  <div
                    key={tag}
                    onClick={(e) => {
                      if (e.shiftKey) {
                        e.preventDefault();
                        if (trackerFilterEntityIds.includes(ws.id)) {
                          toggleTrackerFilterTag(tag);
                        } else {
                          clearTrackerFilterEntityIds();
                          clearTrackerFilterTags();
                          setTrackerFilterEntityIds([ws.id]);
                          setTrackerFilterTags([tag]);
                        }
                      } else {
                        clearTrackerFilterEntityIds();
                        clearTrackerFilterTags();
                        setTrackerFilterEntityIds([ws.id]);
                        setTrackerFilterTags([tag]);
                      }
                    }}
                    className={cn(
                      "sidebar-item-row group relative flex w-full select-none items-center h-8 px-3 rounded-[8px] border border-transparent cursor-pointer",
                      isTagActive
                        ? "!bg-[var(--bone-10)] text-[var(--bone-100)]"
                        : "text-[var(--bone-90)] hover:text-[var(--bone-100)] [&:hover:not(:has(.sidebar-actions:hover))]:bg-[var(--bone-6)]",
                      "text-[15px]"
                    )}
                    style={{ paddingLeft: '26px', paddingRight: '3px' }}
                  >
                    <div className={cn(
                      "w-[16px] shrink-0 flex items-center justify-center text-[var(--bone-100)]",
                      isTagActive ? "opacity-100" : "opacity-70 group-hover:opacity-100"
                    )}>
                      <Tag strokeWidth={2} className="w-[18px] h-[18px]" />
                    </div>
                    <span className="ml-[7px] flex-1 text-left text-[15px] tracking-wide truncate">{tag}</span>
                    {tagCount > 0 && (
                      <span className="shrink-0 w-[24px] h-[24px] flex items-center justify-center rounded-[4px] bg-[var(--bone-6)] text-[13px] font-ui font-medium text-[var(--bone-90)]">
                        {tagCount}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {preview &&
        createPortal(
          <div
            ref={previewRef}
            className="fixed top-0 left-0 z-[10000] pointer-events-none"
            style={{ transform: 'translate(-9999px, -9999px)' }}
          >
            <div className="-translate-x-1/2 -translate-y-1/2">
              <div className="w-[240px] bg-sidebar rounded-[8px] opacity-85 shadow-lg border border-[var(--bone-10)]">
                <TreeItem
                  entity={ws}
                  depth={0}
                  isDragOverlay
                  disableNesting
                />
              </div>
            </div>
          </div>,
          document.body
        )
      }
    </div>
  );
}

export const Sidebar = React.memo(function Sidebar({ forceFull, initialEntityId, resizing }: { forceFull?: boolean, initialEntityId?: string, resizing?: boolean }) {
  const entities = useStore(state => state.entities);
  const collapsedIds = useStore(state => state.collapsedIds);
  const [collapsedTrackerFolders, setCollapsedTrackerFolders] = useState<Record<string, boolean>>({});
  const trackerFilterTags = useStore(state => state.trackerFilterTags);
  const setTrackerFilterTags = useStore(state => state.setTrackerFilterTags);
  const toggleTrackerFilterTag = useStore(state => state.toggleTrackerFilterTag);
  const trackerFilterEntityIds = useStore(state => state.trackerFilterEntityIds);
  const setTrackerFilterEntityIds = useStore(state => state.setTrackerFilterEntityIds);
  const toggleTrackerFilterEntityId = useStore(state => state.toggleTrackerFilterEntityId);
  const clearTrackerFilterTags = useStore(state => state.clearTrackerFilterTags);
  const clearTrackerFilterEntityIds = useStore(state => state.clearTrackerFilterEntityIds);
  const activeEntityId = useStore(state => state.activeEntityId);
  const sidebarFocusedId = useStore(state => focusedEntityId(state));
  const pendingMemoryCount = usePendingMemoryCount();
  const favoriteIds = useStore(state => state.favoriteIds);
  const setActiveEntityId = useStore(state => state.setActiveEntityId);
  const openModal = useStore(state => state.openModal);
  const openTaskPanel = useStore(state => state.openTaskPanel);
  const openContextMenu = useStore(state => state.openContextMenu);
  const isSidebarCollapsed = useStore(state => state.isSidebarCollapsed);
  const isSidebarPinned = useStore(state => state.isSidebarPinned);
  const sidebarWidth = useStore(state => state.sidebarWidth);
  const isDesktopEnv = isDesktop();
  const splitViewActive = useStore(state => state.splitViewActive);
  const splitViewLeftId = useStore(state => state.splitViewLeftId);
  const splitViewRightId = useStore(state => state.splitViewRightId);
  const splitActiveColumn = useStore(state => state.splitActiveColumn);
  const sidebarTab = useStore(state => state.sidebarTab);
  const chatSurface = useChatStore(state => state.surface);
  const sidebarSplitLeftId = useStore(state => state.splitViewLeftId);
  const sidebarCtxId = splitViewActive
    ? (((splitActiveColumn === 'right' ? splitViewRightId : splitViewLeftId) === 'chat') ? (chatSurface === 'code' ? 'code' : 'chat') : 'home')
    : (sidebarTab === 'chat' ? 'chat' : sidebarTab === 'code' ? 'code' : 'dashboard');
  /** The chat view itself is focused (not just the Chat sidebar section being open). */
  const chatViewFocused = splitViewActive ? (sidebarCtxId === 'chat' || sidebarCtxId === 'code') : activeEntityId === 'chat';
  const chatSurfaceActive =
    (sidebarCtxId === 'chat' || sidebarCtxId === 'code') &&
    chatViewFocused &&
    chatSurface === (sidebarCtxId === 'code' ? 'code' : 'chat');
  const isCodeSidebar = sidebarCtxId === 'code';

  const toggleSidebar = useStore(state => state.toggleSidebar);
  const toggleSidebarPinned = useStore(state => state.toggleSidebarPinned);
  const toggleCommandPalette = useStore(state => state.toggleCommandPalette);
  const isTabsHeaderVisible = useStore(state => state.isTabsHeaderVisible);
  const { theme: currentTheme, setTheme, resolvedTheme } = useTheme();
  const toggleTheme = useCallback(() => {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    // Keep Settings → Appearance colour mode in flowr.yaml in step with the sidebar toggle.
    void updateAppearance({ theme: next });
  }, [resolvedTheme, setTheme]);
  const toggleFavorite = useStore(state => state.toggleFavorite);
  const allTasks = useStore(state => state.tasks);
  const reorderEntities = useStore(state => state.reorderEntities);
  const sidebarSectionSettings = useStore(state => state.sidebarSectionSettings);
  const hiddenEntityIds = useStore(state => state.hiddenEntityIds);
  const setSectionSortMode = useStore(state => state.setSectionSortMode);
  const contextMenu = useStore(state => state.contextMenu);
  const selectedSidebarIds = useStore(state => state.selectedSidebarIds);
  const setSelectedSidebarIds = useStore(state => state.setSelectedSidebarIds);
  const clearSelectedSidebarIds = useStore(state => state.clearSelectedSidebarIds);
  const addEntity = useStore(state => state.addEntity);
  const setEditingEntityId = useStore(state => state.setEditingEntityId);

  const { user, tier } = useAuth();
  const isGated = tier !== null && tier !== 'pro' && tier !== 'max';
  const isChatTabVisible = useStore(state => state.isChatTabVisible);
  const showChatNav = isChatTabVisible;
  const chatNavVisible = showChatNav;
  const cachedDisplayName = useStore(state => state.cachedDisplayName);
  const setCachedDisplayName = useStore(state => state.setCachedDisplayName);
  const sidebarDisplayName = user?.user_metadata?.display_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || cachedDisplayName || 'Guest';

  useEffect(() => {
    if (user) {
      const name = user.user_metadata?.display_name || user.user_metadata?.full_name || user.email?.split('@')[0] || '';
      if (name && name !== cachedDisplayName) {
        setCachedDisplayName(name);
      }
    }
  }, [user, cachedDisplayName, setCachedDisplayName]);

  const sidebarInitial = sidebarDisplayName.charAt(0).toUpperCase();
  const sidebarAvatarUrl = user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '';

  // Smooth collapse: when collapsing, keep the expanded content during most of the width
  // animation and swap to the compact strip at the end; expanding swaps immediately.
  // While the sidebar is dragged/resized — or animating a toggle — both layers are shown and
  // cross-faded by the Shell via CSS variables (--sb-expanded-opacity / --sb-compact-opacity);
  // the mode swap only happens once the morph ends, so there is never an intermediate render.
  const morphing = !!resizing;
  const effectiveCollapsed = forceFull || morphing ? false : isSidebarCollapsed;

  const rawChatConversations = useChatStore(state => state.conversations);
  const chatConversations = React.useMemo(
    () =>
      rawChatConversations.map((c) => ({
        id: c.id,
        title: c.title,
        updated_at: c.updated,
        created_at: c.created,
        is_favorite: c.favorite === true,
        needs_input: c.needs_input === true,
        error_pending: c.error_pending === true,
        branched: !!c.branched_from,
        channel: c.channel,
        session_mode: c.session_mode === 'code' ? ('code' as const) : ('chat' as const),
        project_root: c.project_root,
        project_name: c.project_name,
      })),
    [rawChatConversations],
  );
  const chatConversationsOnly = React.useMemo(() => chatConversations.filter(c => c.session_mode !== 'code'), [chatConversations]);
  const codeConversations = React.useMemo(() => chatConversations.filter(c => c.session_mode === 'code'), [chatConversations]);
  const pinnedChats = React.useMemo(() => chatConversationsOnly.filter((c) => c.is_favorite), [chatConversationsOnly]);
  const unpinnedChats = React.useMemo(() => chatConversationsOnly.filter((c) => !c.is_favorite), [chatConversationsOnly]);
  // Day-grouped chat list + auto-fold defaults (only the newest non-empty day group starts open).
  const chatDateGroups = React.useMemo(() => groupChatsByDate(unpinnedChats, Date.now()), [unpinnedChats]);
  // Chat list pagination: 12 rows visible by default across all day groups combined; the
  // "Show more" row loads +12, then +20, then +30, and finally everything remaining.
  const [chatVisibleCount, setChatVisibleCount] = useState(12);
  const [chatShowMoreStep, setChatShowMoreStep] = useState(0);
  const chatTotalCount = React.useMemo(
    () => Object.values(chatDateGroups).reduce((n, convs) => n + convs.length, 0),
    [chatDateGroups],
  );
  const chatPaginatedGroups = React.useMemo(() => {
    let budget = chatVisibleCount;
    const groups: { label: string; convs: typeof unpinnedChats }[] = [];
    for (const [label, convs] of Object.entries(chatDateGroups)) {
      if (convs.length === 0 || budget <= 0) continue;
      const shown = convs.slice(0, budget);
      budget -= shown.length;
      groups.push({ label, convs: shown });
    }
    return groups;
  }, [chatDateGroups, chatVisibleCount]);
  const chatShownCount = chatPaginatedGroups.reduce((n, g) => n + g.convs.length, 0);
  const chatHiddenCount = Math.max(0, chatTotalCount - chatShownCount);
  const codeProjectGroups = React.useMemo(() => {
    const map = new Map<string, { root: string; name: string; updated: string; convs: typeof codeConversations }>();
    const unsorted: typeof codeConversations = [];
    for (const c of codeConversations) {
      if (!c.project_root) {
        unsorted.push(c);
        continue;
      }
      const existing = map.get(c.project_root);
      const name = projectNameFor(c.project_root, c.project_name) || 'Project';
      if (!existing) map.set(c.project_root, { root: c.project_root, name, updated: c.updated_at || '', convs: [c] });
      else {
        existing.convs.push(c);
        if ((c.updated_at || '') > existing.updated) {
          existing.updated = c.updated_at || '';
          existing.name = name;
        }
      }
    }
    const projects = [...map.values()]
      .map((g) => ({
        ...g,
        convs: [...g.convs].sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')),
      }))
      .sort((a, b) => b.updated.localeCompare(a.updated));
    const sortedUnsorted = [...unsorted].sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
    return { projects, unsorted: sortedUnsorted };
  }, [codeConversations]);
  // Code sessions auto-fold too: only the project (or Unsorted) holding the newest session starts open.
  const codeFoldDefaults = React.useMemo(() => autoFoldByRecency([
    ...codeProjectGroups.projects.map((p) => ({ key: p.root, count: p.convs.length, latest: Date.parse(p.updated) || 0 })),
    {
      key: '__unsorted__',
      count: codeProjectGroups.unsorted.length,
      latest: codeProjectGroups.unsorted.reduce((max, c) => {
        const at = Date.parse(c.updated_at || '');
        return Number.isFinite(at) && at > max ? at : max;
      }, 0),
    },
  ]), [codeProjectGroups]);
  const loadChatConversations = useChatStore(state => state.loadConversations);
  const activeChatId = useChatStore(state => state.activeChatId);
  const chatMode = useChatStore(state => state.mode);
  const chatSessions = useChatStore(state => state.sessions);
  const [interruptedChatIds, setInterruptedChatIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const res = await fetch('/api/vault/health');
        if (!res.ok) return;
        const data = (await res.json()) as { interrupted?: Array<{ chatId?: string }> };
        if (!alive) return;
        const next = new Set<string>();
        for (const t of data.interrupted ?? []) if (t.chatId) next.add(t.chatId);
        setInterruptedChatIds(next);
      } catch {
        /* health check is advisory */
      }
    };
    void refresh();
    const onRefresh = () => void refresh();
    window.addEventListener('flowr:health-refresh', onRefresh);
    window.addEventListener('focus', onRefresh);
    const timer = window.setInterval(onRefresh, 30_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('flowr:health-refresh', onRefresh);
      window.removeEventListener('focus', onRefresh);
    };
  }, []);
  const isTempChat = chatMode === 'temp';
  const pendingNewChat = chatMode === 'new';
  const isChatHistoryLoading = useChatStore(state => state.conversationsLoading);
  const loadConversation = (id: string) => {
    selectSidebarChat(id);
  };
  const startNewChat = () => {
    selectSidebarNewChat('new');
  };
  const startNewCodeChat = () => {
    clearSelectedSidebarIds();
    selectSidebarNewChat('code');
    useStore.getState().setSidebarTab('code');
  };
  const applyProjectFromPicker = (project: { root: string | null; name?: string | null }) => {
    const id = projectPickerConvId;
    if (!id) return;
    void vaultClient
      .setChatProject(id, { root: project.root, name: project.name })
      .then(() => useChatStore.getState().loadConversations())
      .catch(() => useChatStore.getState().loadConversations());
  };
  const deleteChatConversation = (id: string) => {
    void useChatStore.getState().removeChat(id);
  };
  const renameChatConversation = (id: string, title: string) => {
    void useChatStore.getState().renameChat(id, title);
  };
  const toggleFavoriteChatConversation = (id: string, favorite: boolean) => {
    void useChatStore.getState().setFavorite(id, favorite);
  };
  const addTab = useStore(state => state.addTab);

  // Home tree sections (Pinned / Unsorted / Folders) fold state is derived from
  // `homeFoldDefaults` below; this only stores the user's manual toggles while mounted.
  const [homeFoldOverrides, setHomeFoldOverrides] = useState<Record<string, boolean | undefined>>({});
  const [isChatPinnedCollapsed, setIsChatPinnedCollapsed] = useState(false);
  const [sectionOrder] = useState(['favorites', 'unsorted', 'folders']);
  const [chatEditingId, setChatEditingId] = useState<string | null>(null);
  const [chatEditTitle, setChatEditTitle] = useState('');
  const [chatConfirmDeleteId, setChatConfirmDeleteId] = useState<string | null>(null);
  const [chatMenuOpenId, setChatMenuOpenId] = useState<string | null>(null);

  // Chat row menu shortcuts (Claude-style): R = Rename, Backspace = Delete while the menu is open.
  useEffect(() => {
    if (!chatMenuOpenId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        e.stopPropagation();
        const id = chatMenuOpenId;
        setChatEditingId(id);
        setChatEditTitle(chatConversations.find(c => c.id === id)?.title ?? '');
        setChatMenuOpenId(null);
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        e.stopPropagation();
        const id = chatMenuOpenId;
        if (!requestDeleteChat(id)) setChatConfirmDeleteId(id);
        setChatMenuOpenId(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatMenuOpenId]);
  const [chatMenuPos, setChatMenuPos] = useState({ x: 0, y: 0 });
  const [newPagePopupPos, setNewPagePopupPos] = useState<{ x: number, y: number } | null>(null);
  const newPageCloseTimer = useRef<number | null>(null);
  const keepNewPagePopup = () => {
    if (newPageCloseTimer.current !== null) {
      window.clearTimeout(newPageCloseTimer.current);
      newPageCloseTimer.current = null;
    }
  };
  const scheduleCloseNewPagePopup = () => {
    keepNewPagePopup();
    newPageCloseTimer.current = window.setTimeout(() => {
      setNewPagePopupPos(null);
      newPageCloseTimer.current = null;
    }, 150);
  };
  const [profilePopupPos, setProfilePopupPos] = useState<{ x: number, y?: number, bottom?: number, width: number } | null>(null);
  // One floating popup at a time: opening any sidebar popup closes the others.
  usePopupLayer(newPagePopupPos !== null, () => setNewPagePopupPos(null));
  usePopupLayer(chatMenuOpenId !== null, () => setChatMenuOpenId(null));
  usePopupLayer(profilePopupPos !== null, () => setProfilePopupPos(null));
  const newPagePresence = usePresenceValue(newPagePopupPos);
  const chatMenuPresence = usePresenceValue(chatMenuOpenId ? chatMenuPos : null);
  const profilePresence = usePresenceValue(profilePopupPos);
  useEscapeClose(newPagePopupPos !== null, () => setNewPagePopupPos(null));
  useEscapeClose(chatMenuOpenId !== null, () => setChatMenuOpenId(null));
  useEscapeClose(profilePopupPos !== null, () => setProfilePopupPos(null));
  // Manual expand/collapse choices for the chat day groups and code project groups.
  // Only explicit toggles live here; the auto-fold default fills the rest.
  const [codeCollapsed, setCodeCollapsed] = useState<Record<string, boolean | undefined>>({});
  const [projectPickerConvId, setProjectPickerConvId] = useState<string | null>(null);
  const chatEditInputRef = useRef<HTMLInputElement>(null);
  // These previously started false to match the server's render (the /app
  // interior used to be server-rendered, and a mismatch between server and
  // first-client render causes React hydration errors). /app is now
  // client-only (see src/app/app/AppClient.tsx), so the real values can be
  // read immediately — the store's persist adapter is synchronous
  // localStorage, so it has already hydrated by the time this renders.
  const [isMounted, setIsMounted] = useState(true);
  const [storeHydrated, setStoreHydrated] = useState(() => useStore.persist.hasHydrated());
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  // Suppress tooltips while any sidebar item is being dragged
  useTooltipSuppression(activeDragId !== null);
  const lastClickedRef = useRef<string | null>(null);
  const theme = isMounted ? resolvedTheme : currentTheme;

  const sidebarRef = useRef<HTMLElement>(null);
  const mainScrollRef = React.useRef<HTMLDivElement>(null);
  const pinnedScrollRef = React.useRef<HTMLDivElement>(null);
  const chatScrollRef = React.useRef<HTMLDivElement>(null);
  const codeScrollRef = React.useRef<HTMLDivElement>(null);

  const updateScrollFade = useCallback((target: HTMLDivElement | null) => {
    if (!target) return;
    const scrollTop = target.scrollTop;
    const scrollHeight = target.scrollHeight;
    const clientHeight = target.clientHeight;

    if (scrollHeight <= clientHeight) {
      target.style.setProperty('--scroll-top-offset', '0px');
      target.style.setProperty('--scroll-bottom-offset', '0px');
      return;
    }

    const topOffset = Math.min(scrollTop, 20);
    const bottomOffset = Math.min(scrollHeight - clientHeight - scrollTop, 20);

    target.style.setProperty('--scroll-top-offset', `${topOffset}px`);
    target.style.setProperty('--scroll-bottom-offset', `${bottomOffset}px`);
  }, []);

  const [scrolledLists, setScrolledLists] = useState({ main: false, chat: false, code: false });
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    updateScrollFade(e.currentTarget);
    const t = e.currentTarget;
    const key: 'main' | 'chat' | 'code' | null =
      t === chatScrollRef.current ? 'chat' : t === codeScrollRef.current ? 'code' : t === mainScrollRef.current ? 'main' : null;
    if (!key) return;
    const next = t.scrollTop > 2;
    setScrolledLists(prev => (prev[key] === next ? prev : { ...prev, [key]: next }));
  };
  const [inferredEntityId, setInferredEntityId] = useState<string | null>(initialEntityId || null);

  useEffect(() => {
    setIsMounted(true);

    if (!inferredEntityId) {
      const attr = document.documentElement.getAttribute('data-initial-entity');
      if (attr) setInferredEntityId(attr);
    }

    // Zustand hydration check
    if (useStore.persist.hasHydrated()) {
      setStoreHydrated(true);
    } else {
      const unsub = useStore.persist.onFinishHydration(() => {
        setStoreHydrated(true);
        unsub();
      });
      return unsub;
    }
  }, []);

  React.useEffect(() => {
    if (activeEntityId === 'chat') loadChatConversations();
  }, [activeEntityId]);

  React.useEffect(() => {
    if (chatEditingId && chatEditInputRef.current) {
      const target = chatEditInputRef.current;
      target.focus();
      target.setSelectionRange(target.value.length, target.value.length);
    }
  }, [chatEditingId]);

  const handleChatRenameSubmit = (id: string) => {
    if (chatEditTitle.trim()) renameChatConversation(id, chatEditTitle.trim());
    setChatEditingId(null);
  };

  React.useEffect(() => {
    if (!isMounted) return;

    // Update fades when mounted or when favoriteIds change
    const updateFades = () => {
      updateScrollFade(mainScrollRef.current);
      updateScrollFade(pinnedScrollRef.current);
    };

    requestAnimationFrame(updateFades);
  }, [isMounted, updateScrollFade, favoriteIds]);

  const isEntityVisible = useMemo(() => (e: Entity) => {
    // Brain-only Memories never appear in sidebar/workspace trees.
    if (e.brainOnly) return false;
    return !hiddenEntityIds.includes(e.id);
  }, [hiddenEntityIds]);

  const sortEntities = (entities: Entity[], sectionId: SidebarSectionId) => {
    const mode = (sidebarSectionSettings as any)[sectionId]?.sortMode || 'lastModified';
    if (mode === 'alphabetical') return [...entities].sort((a, b) => a.title.localeCompare(b.title));
    if (mode === 'lastModified') return [...entities].sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0));
    return [...entities].sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
  };

  const foldersBase = useMemo(
    () => sortEntities(entities.filter(e => e.type === 'folder' && !e.parentId && isEntityVisible(e)), 'folders'),
    [entities, isEntityVisible, sidebarSectionSettings]
  );
  const favoriteEntitiesBase = useMemo(
    () => sortEntities(entities.filter(e => favoriteIds.includes(e.id) && isEntityVisible(e)), 'pinned'),
    [entities, favoriteIds, isEntityVisible, sidebarSectionSettings]
  );
  const unsortedEntitiesBase = useMemo(
    () => sortEntities(
      // Unsorted holds only loose content. Folders (any kind) live in the
      // Folders section — a folder with no parent is a top-level folder there.
      entities.filter(e =>
        (e.type === 'note' || e.type === 'canvas' || e.type === 'page') &&
        (!e.parentId || !entities.some(p => p.id === e.parentId)) &&
        isEntityVisible(e)
      ),
      'unsorted'
    ),
    [entities, isEntityVisible, sidebarSectionSettings]
  );
  const displayFolders = foldersBase;
  const displayFavorites = favoriteEntitiesBase;
  const displayUnsorted = unsortedEntitiesBase;

  // Home tree auto-fold: only the section holding the most recently modified item
  // starts open (a folder counts as modified when anything inside its subtree is).
  const homeFoldDefaults = useMemo(() => autoFoldByRecency([
    {
      key: 'favorites',
      count: displayFavorites.length,
      latest: displayFavorites.reduce((max, e) => Math.max(max, e.lastModified || 0), 0),
    },
    {
      key: 'unsorted',
      count: displayUnsorted.length,
      latest: displayUnsorted.reduce((max, e) => Math.max(max, e.lastModified || 0), 0),
    },
    {
      key: 'folders',
      count: displayFolders.length,
      latest: displayFolders.reduce((max, f) => Math.max(max, latestModifiedInSubtree(f.id, entities)), 0),
    },
  ]), [displayFavorites, displayUnsorted, displayFolders, entities]);
  const isFavoritesCollapsed = resolveCollapsed('favorites', homeFoldDefaults, homeFoldOverrides);
  const isUnsortedCollapsed = resolveCollapsed('unsorted', homeFoldDefaults, homeFoldOverrides);
  const isFoldersCollapsed = resolveCollapsed('folders', homeFoldDefaults, homeFoldOverrides);

  // Build a flat list of all selectable entity IDs (pinned + unsorted — NOT spaces)
  const selectableIds = useMemo(() => {
    const ids: string[] = [];
    favoriteEntitiesBase.forEach(e => ids.push(e.id));
    unsortedEntitiesBase.forEach(e => ids.push(e.id));
    return ids;
  }, [favoriteEntitiesBase, unsortedEntitiesBase]);

  const handleShiftClick = useCallback((entityId: string) => {
    const current = [...selectedSidebarIds];
    if (current.includes(entityId)) {
      // Deselect
      setSelectedSidebarIds(current.filter(id => id !== entityId));
    } else {
      // Select
      setSelectedSidebarIds([...current, entityId]);
    }
    lastClickedRef.current = entityId;
  }, [selectedSidebarIds, setSelectedSidebarIds]);

  // True while a pinned item is being dragged OUTSIDE the pinned section — the
  // overlay clone then shows an "unpin" hint, since dropping there only unpins.
  const [showUnpinHint, setShowUnpinHint] = useState(false);

  useEffect(() => {
    return monitorForElements({
      canMonitor: ({ source }) => source.data.type === 'tree-item',
      onDragStart: ({ source }) => {
        setActiveDragId(source.data.id as string);
        setShowUnpinHint(false);
        document.body.style.cursor = 'grabbing';
      },
      onDropTargetChange: ({ source, location }) => {
        const activeId = source.data.id as string;
        if (!activeId || !activeId.startsWith('pinned-')) {
          setShowUnpinHint(false);
          return;
        }
        const target = location.current.dropTargets[0];
        if (!target) {
          setShowUnpinHint(true);
          return;
        }
        const overId = target.data.id as string;
        const inPinned = overId === 'pinned-container' || overId.startsWith('pinned-');
        setShowUnpinHint(!inPinned);
      },
      onDrop: ({ source, location }) => {
        setActiveDragId(null);
        setShowUnpinHint(false);
        document.body.style.cursor = '';
        try {
          const target = location.current.dropTargets[0];
          if (!target) return;

          const activeId = source.data.id as string;
          let overId = target.data.id as string;
          if (!activeId || !overId) return;

          const isPinnedDrag = source.data.isPinned as boolean;
          const entityId = isPinnedDrag ? activeId.replace('pinned-', '') : activeId;
          const entity = entities.find(e => e.id === entityId);
          if (!entity) return;

          const isDraggingRootFolder = isRootFolder(entity);

          // Look up overEntity early so the edge calculation can check the target type.
          let overEntity = entities.find(e => e.id === overId);

          // Helper to get visually sorted siblings matching the target entity's section sort mode
          const getSortedSiblings = (targetEntity: Entity) => {
            const freshEntities = useStore.getState().entities;
            const hiddenEntityIds = useStore.getState().hiddenEntityIds;

            const getSectionId = (): 'folders' | 'unsorted' | null => {
              if (targetEntity.parentId && freshEntities.some(p => p.id === targetEntity.parentId)) return null;
              return isRootFolder(targetEntity) ? 'folders' : 'unsorted';
            };

            const getSectionSiblings = () => {
              const sectionId = getSectionId();
              if (sectionId === 'folders') {
                return freshEntities.filter(e =>
                  e.type === 'folder' &&
                  (!e.parentId || !freshEntities.some(p => p.id === e.parentId)) &&
                  !hiddenEntityIds.includes(e.id)
                );
              }
              if (sectionId === 'unsorted') {
                return freshEntities.filter(e =>
                  (e.type === 'note' || e.type === 'canvas' || e.type === 'page') &&
                  (!e.parentId || !freshEntities.some(p => p.id === e.parentId)) &&
                  !hiddenEntityIds.includes(e.id)
                );
              }
              return freshEntities.filter(e => e.parentId === targetEntity.parentId && !hiddenEntityIds.includes(e.id));
            };

            const sortSiblings = (items: Entity[]) => {
              const sectionId = getSectionId();
              if (!sectionId) {
                return [...items].sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
              }
              const settings = useStore.getState().sidebarSectionSettings;
              const mode = settings?.[sectionId]?.sortMode || 'lastModified';
              if (mode === 'alphabetical') {
                return [...items].sort((a, b) => a.title.localeCompare(b.title));
              }
              if (mode === 'lastModified') {
                return [...items].sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0));
              }
              return [...items].sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
            };

            return sortSiblings(getSectionSiblings());
          };

          // Retrieve edge directly from target data to ensure it aligns with the
          // visual indicator zone, bypassing coordinate retrieval which can be
          // missing/stale on final drop.
          let edge = target.data.edge as string | null | undefined;
          let isInsertInsideBottom = target.data.isInsertInsideBottom === true;
          if (target.data.isAfterFolder === true) {
            if (entity.parentId === overId) {
              // Dragged item is already inside this folder — reorder to last
              // position within the folder instead of moving outside.
              edge = null;
              isInsertInsideBottom = true;
            } else {
              edge = 'bottom';
            }
          }
          if (isInsertInsideBottom) {
            edge = null;
          }
          if (edge === undefined) {
            edge = null;
          }

          // Bottom-edge redirect: if the target is an expanded folder, redirect bottom edge
          // to top edge of its first child (if it has children) to match visual insertion line.
          const collapsedIds = useStore.getState().collapsedIds;
          const isOverFolder = overEntity && overEntity.type === 'folder';
          const isOverExpanded = isOverFolder && !collapsedIds.includes(overId);
          if (edge === 'bottom' && isOverExpanded && !isDraggingRootFolder) {
            const folderChildren = entities
              .filter(e => e.parentId === overId && !hiddenEntityIds.includes(e.id))
              .sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
            if (folderChildren.length > 0) {
              overId = folderChildren[0].id;
              overEntity = folderChildren[0];
              edge = 'top';
            } else {
              edge = null;
            }
          }

          // Top-edge redirect: if the sibling above (at the same parent level) has
          // expanded children, redirect the top edge to "nest inside that sibling"
          // (at the end of its children) — same visual logic as the gap after its
          // expanded children.
          if (edge === 'top' && overEntity && !isDraggingRootFolder) {
            const siblings = getSortedSiblings(overEntity);
            const idx = siblings.findIndex(e => e.id === overEntity!.id);
            if (idx > 0) {
              const prev = siblings[idx - 1];
              const prevChildren = entities
                .filter(e => e.parentId === prev.id && !hiddenEntityIds.includes(e.id))
                .sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
              const prevLastChild = prevChildren[prevChildren.length - 1];
              const isPrevLastChildExpandedFolder = prevLastChild
                && prevLastChild.type === 'folder'
                && !collapsedIds.includes(prevLastChild.id);
              if (prevChildren.length > 0 && !collapsedIds.includes(prev.id) && isPrevLastChildExpandedFolder) {
                overId = prev.id;
                overEntity = prev;
                edge = null;
              }
            }
          }

          // Early return on no-op drops (dragging on itself or adjacent no-op edges)
          if (activeId === overId) return;

          if (edge !== null && overEntity) {
            if ((entity.parentId || null) === (overEntity.parentId || null)) {
              const isDragWS = isRootFolder(entity);
              const isTargetWS = isRootFolder(overEntity);

              if (isDragWS === isTargetWS) {
                const siblings = getSortedSiblings(overEntity);
                const dragIdx = siblings.findIndex(e => e.id === entityId);
                const targetIdx = siblings.findIndex(e => e.id === overEntity.id);
                if (dragIdx !== -1 && targetIdx !== -1) {
                  if (targetIdx === dragIdx - 1 && edge === 'bottom') {
                    return; // No-op drop
                  }
                  if (targetIdx === dragIdx + 1 && edge === 'top') {
                    return; // No-op drop
                  }
                }
              }
            }
          }

          // Dropping in pinned section
          if (overId === 'pinned-container' || overId.startsWith('pinned-')) {
            const overEntityId = overId.startsWith('pinned-') ? overId.replace('pinned-', '') : overId;
            const oldIndex = favoriteEntitiesBase.findIndex(e => e.id === entityId);
            let newIndex = favoriteEntitiesBase.findIndex(e => e.id === overEntityId);
            if (edge === 'bottom') newIndex += 1;

            // Early return on adjacent no-op pinned drops
            if (oldIndex !== -1 && newIndex !== -1) {
              if (newIndex === oldIndex || newIndex === oldIndex + 1) {
                return;
              }
            }

            if (!favoriteIds.includes(entityId)) {
              toggleFavorite(entityId);
            }

            if (oldIndex !== -1 && newIndex !== -1) {
              const insertAt = oldIndex < newIndex ? newIndex - 1 : newIndex;
              if (oldIndex !== insertAt) {
                const reordered = arrayMove(favoriteEntitiesBase, oldIndex, insertAt);
                reorderEntities(reordered.map(e => e.id));
                setSectionSortMode('pinned', 'manual');
              }
            }
            return;
          }

          // A pinned item is just a shortcut to the real entity. Dragging it OUT of
          // the pinned section unpins it only — it must never move or reorder the
          // underlying entity in spaces/unsorted.
          if (isPinnedDrag) {
            toggleFavorite(entityId);
            return;
          }

          const moveEntityAction = useStore.getState().moveEntity;

          let newParentId: string | null = entity.parentId;

          if (overId === 'unsorted-container' || overId === 'folders-container') {
            newParentId = null;
          } else if (overEntity) {
            if (overEntity.type === 'folder' && edge === null) {
              newParentId = overEntity.id;
            } else {
              newParentId = overEntity.parentId;
            }
          }

          // Enforce depth constraint: only allow outdenting by at most 1 level per drag within the same folder tree
          if (newParentId) {
            const getRootAncestorId = (id: string): string => {
              let cur = entities.find(e => e.id === id);
              while (cur && cur.parentId) {
                const pId = cur.parentId;
                const parent = entities.find(p => p.id === pId);
                if (!parent) break;
                cur = parent;
              }
              return cur ? cur.id : id;
            };

            const dragRootId = getRootAncestorId(entityId);
            const targetRootId = getRootAncestorId(newParentId);

            if (dragRootId === targetRootId) {
              const getEntityDepth = (entId: string | null): number => {
                if (!entId) return 0;
                let d = 0;
                let cur = entities.find(e => e.id === entId);
                while (cur && cur.parentId) {
                  d++;
                  const pId = cur.parentId;
                  cur = entities.find(e => e.id === pId);
                }
                return d;
              };

              const dragDepth = getEntityDepth(entity.parentId) + 1;
              const newDepth = getEntityDepth(newParentId) + 1;

              if (newDepth < dragDepth - 1) {
                const getAncestorAtDepth = (entId: string, targetD: number): string => {
                  let cur = entities.find(e => e.id === entId);
                  const path: string[] = [];
                  while (cur) {
                    path.unshift(cur.id);
                    const pId = cur.parentId;
                    cur = pId ? entities.find(e => e.id === pId) : undefined;
                  }
                  return path[targetD] || entId;
                };
                newParentId = getAncestorAtDepth(entityId, dragDepth - 2);
              }
            }
          }

          const normParent = (id: string | null | undefined) => id || null;
          if (normParent(newParentId) === normParent(entity.parentId) && edge === null && !isInsertInsideBottom) {
            return; // No-op: dropped inside its current parent container
          }

          if (newParentId === entityId) return;
          const descendantIds = getDescendantIds(entities, entityId);
          if (newParentId && descendantIds.includes(newParentId)) return;

          if (newParentId !== entity.parentId) {
            moveEntityAction(entityId, newParentId);
          }

          const freshEntities = useStore.getState().entities;
          const movedEntity = freshEntities.find(e => e.id === entityId);

          // Retrieve visual siblings sorted according to current section/active settings
          const visualSiblings = getSortedSiblings(movedEntity || entity);

          const fromIdx = visualSiblings.findIndex(e => e.id === entityId);
          let toIdx = visualSiblings.findIndex(e => e.id === overId);
          if (toIdx === -1) {
            toIdx = visualSiblings.length;
          } else if (edge === 'bottom') {
            toIdx += 1;
          }

          if (fromIdx !== -1 && toIdx !== -1 && fromIdx !== toIdx) {
            // When dragging downwards, removing the source shifts elements left by 1
            const insertAt = fromIdx < toIdx ? toIdx - 1 : toIdx;
            if (fromIdx !== insertAt) {
              const reordered = arrayMove(visualSiblings, fromIdx, insertAt);
              reorderEntities(reordered.map(e => e.id));

              if (favoriteIds.includes(entityId)) {
                setSectionSortMode('pinned', 'manual');
              } else if (isRootFolder(entity)) {
                setSectionSortMode('folders', 'manual');
              } else {
                setSectionSortMode('unsorted', 'manual');
              }
            }
          }
        } finally {
          // Safari latches :hover onto whichever element lands under the stationary
          // cursor after a drop reorders the DOM — clear it by briefly disabling
          // pointer-events so the browser recalculates. (No-op in Chrome.)
          const sb = sidebarRef.current;
          if (sb) {
            sb.style.pointerEvents = 'none';
            requestAnimationFrame(() => {
              requestAnimationFrame(() => { sb.style.pointerEvents = ''; });
            });
          }
        }
      }
    });
  }, [entities, favoriteIds, favoriteEntitiesBase, toggleFavorite, reorderEntities, setSectionSortMode]);

  const navItemClass = (isActive: boolean) => cn(
    "sidebar-item-row flex items-center w-full cursor-pointer select-none text-sm group",
    "px-3 py-[3px] rounded-[8px] ",
    isActive
      ? "bg-[var(--app-dark)] text-[var(--bone-100)]"
      : "bg-transparent text-[var(--bone-90)] hover:text-[var(--bone-100)] hover:bg-[var(--bone-6)]"
  );

  const getSmallIcon = (type: EntityType, entity?: Entity, noMargin: boolean = false) => {
    const isDashboard = sidebarFocusedId === 'dashboard';
    const isActive = sidebarFocusedId === entity?.id && !isDashboard;
    const cls = cn("w-[18px] h-[18px] shrink-0 ", isActive ? "text-[var(--bone-100)]" : "text-[var(--bone-90)] group-hover:text-[var(--bone-100)]");

    const renderIcon = () => {
      if (type === 'folder' && entity?.icon) {
        const CustomIcon = getEntityIcon(entity.icon);
        return <CustomIcon strokeWidth={2} className={cls} />;
      }
      switch (type) {
        case 'canvas': return <Frame strokeWidth={2} className={cls} />;
        case 'page': return <MousePointerClick strokeWidth={2} className={cls} style={{ color: '#ffc46b' }} />;
        case 'note': return <FileText strokeWidth={2} className={cls} />;
        case 'folder': return <Folder strokeWidth={2} className={cls} />;
        default: return <Frame strokeWidth={2} className={cls} />;
      }
    };

    if (noMargin) return renderIcon();
    return <div className="flex items-center justify-center w-[16px] shrink-0">{renderIcon()}</div>;
  };

  // Compact rail pieces — shared by the normal compact mode and the drag morph overlay so the
  // crossfade lands on exactly the same layout.
  const compactTopRail = (
          <div className="flex flex-col items-center gap-1 w-full px-3 mt-1 mb-0.5 flex-none">
            {(() => {
              const eff = storeHydrated ? activeEntityId : inferredEntityId;
              const onChat = eff === 'chat' || eff === 'brain' || eff === 'routines';
              const onTracker = eff === 'tracker';
              return (
                <>
                  {/* 1. Main tabs */}
                  <RailButton label="Home" icon={Home} active={eff === 'dashboard'} onClick={() => { selectSidebarMainPage('dashboard'); clearSelectedSidebarIds(); }} />
                  {chatNavVisible && (
                    <RailButton label="Chat" icon={MessageCircle} active={onChat && chatSurface !== 'code'} onClick={() => { clearSelectedSidebarIds(); const st = useStore.getState(); const cs = useChatStore.getState(); st.setSidebarTab('chat'); if (!(st.activeEntityId === 'chat' && cs.surface === 'chat')) { cs.newChat('chat'); st.setActiveEntityId('chat', { keepTabs: true }); } }} />
                  )}
                  {chatNavVisible && (
                    <RailButton label="Code" icon={Code2} active={onChat && chatSurface === 'code'} onClick={() => { clearSelectedSidebarIds(); const st = useStore.getState(); const cs = useChatStore.getState(); st.setSidebarTab('code'); if (!(st.activeEntityId === 'chat' && cs.surface === 'code')) { selectSidebarNewChat('code'); } }} />
                  )}
                  <RailDivider />
                  {/* 2. Main actions of the selected tab */}
                  {onChat ? (
                    <>
                      <RailButton label="New chat" icon={Plus} onClick={() => { clearSelectedSidebarIds(); startNewChat(); }} />
                      <RailButton label="Memory" icon={LibraryBig} active={eff === 'brain'} onClick={() => { selectSidebarMainPage('brain'); clearSelectedSidebarIds(); }} />
                      <RailButton label="Routines" icon={Clock} active={eff === 'routines'} onClick={() => { selectSidebarMainPage('routines'); clearSelectedSidebarIds(); }} />
                    </>
                  ) : onTracker && false ? (
                    <>
                      <RailButton
                        label="New task"
                        icon={CheckSquare}
                        onClick={() => openTaskPanel(generateTaskId(), {
                          entityId: trackerFilterEntityIds[0] || undefined,
                          tag: trackerFilterTags.length === 1 ? trackerFilterTags[0] : undefined,
                        })}
                      />
                      <RailButton
                        label="All tasks"
                        icon={ListTodo}
                        active={trackerFilterEntityIds.length === 0 && trackerFilterTags.length === 0}
                        onClick={() => { clearTrackerFilterEntityIds(); clearTrackerFilterTags(); selectSidebarMainPage('tracker'); clearSelectedSidebarIds(); }}
                      />
                    </>
                  ) : (
                    <>
                      <RailButton
                        label="New page"
                        icon={Pen}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setNewPagePopupPos({ x: rect.right + 8, y: Math.min(rect.top, window.innerHeight - 160) });
                        }}
                      />
                      <RailButton label="Dashboard" icon={LayoutDashboard} active={eff === 'dashboard'} onClick={() => { selectSidebarMainPage('dashboard'); clearSelectedSidebarIds(); }} />
                    </>
                  )}
                  <RailDivider />
                  {/* 3. Expand sidebar */}
                  <RailButton label="Expand sidebar" icon={PanelLeftOpen} onClick={() => toggleSidebar()} />
                </>
              );
            })()}
          </div>
  );

  const createInteractivePage = async () => {
    const pageId = await createEmptyInteractivePage();
    if (!pageId) return;
    try {
      let st = useStore.getState();
      st.addTab(pageId);
      st.setActiveEntityId('chat', { keepTabs: true });
      st = useStore.getState();
      if (!st.splitViewActive) {
        st.toggleSplitView();
        st = useStore.getState();
      }
      if (st.splitViewLeftId === 'chat') st.setColumnEntity('right', pageId);
      else if (st.splitViewRightId === 'chat') st.setColumnEntity('left', pageId);
      else {
        st.setColumnEntity('left', pageId);
        useStore.getState().setColumnEntity('right', 'chat');
      }
      const after = useStore.getState();
      const col: 'left' | 'right' = after.splitViewLeftId === pageId ? 'left' : 'right';
      after.setSplitActiveColumn(col);
      after.setActiveEntityId(pageId);
    } catch {
      /* ignore wiring errors — the page was created in the vault */
    }
  };

  const renderChatRow = (conv: (typeof chatConversations)[number]) => {
                                  const isSelected = selectedSidebarIds.includes(conv.id);
                                  return (
                                    <div
                                      key={conv.id}
                                      className={cn(
                                        "sidebar-item-row group flex items-center w-full cursor-pointer select-none rounded-[8px] pl-[10px] pr-[3px] h-8 border border-transparent",
                                        isSelected
                                          ? "bg-[var(--bone-10)] text-[var(--bone-100)]"
                                          : (chatSurfaceActive && activeChatId === conv.id && !isTempChat && !pendingNewChat)
                                            ? "bg-[var(--bone-10)] text-[var(--bone-100)]"
                                            : "text-[var(--bone-90)] hover:text-[var(--bone-100)] [&:hover:not(:has(.sidebar-actions:hover))]:bg-[var(--bone-6)]"
                                      )}
                                      onClick={(e) => {
                                        if (e.shiftKey || e.metaKey || e.ctrlKey) {
                                          e.preventDefault();
                                          handleShiftClick(conv.id);
                                          return;
                                        }
                                        clearSelectedSidebarIds();
                                        loadConversation(conv.id);
                                      }}
                                      onAuxClick={(e) => {
                                        if (e.button === 1) {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          clearSelectedSidebarIds();
                                          openChatInNewTab(conv.id);
                                        }
                                      }}
                                      onMouseDown={(e) => {
                                        if (e.button === 1) e.preventDefault();
                                      }}
                                      onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        if (!selectedSidebarIds.includes(conv.id)) clearSelectedSidebarIds();
                                        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                        setChatMenuPos({ x: Math.min(e.clientX, rect.right + 4), y: e.clientY });
                                        setChatMenuOpenId(conv.id);
                                      }}
                                    >
                                      {chatEditingId === conv.id ? (
                                        <div className="flex-1 text-[15px] tracking-wide truncate flex items-center gap-[6px]">
                                          <input
                                            ref={chatEditInputRef}
                                            value={chatEditTitle}
                                            onChange={e => setChatEditTitle(e.target.value)}
                                            onBlur={() => handleChatRenameSubmit(conv.id)}
                                            onKeyDown={e => {
                                              if (e.key === 'Enter') handleChatRenameSubmit(conv.id);
                                              if (e.key === 'Escape') setChatEditingId(null);
                                            }}
                                            onClick={e => e.stopPropagation()}
                                            className="flex-1 min-w-0 bg-transparent outline-none text-[var(--bone-100)] border-none p-0 text-[15px] truncate w-full"
                                          />
                                        </div>
                                      ) : (
                                        <span className="flex-1 text-[15px] tracking-wide truncate flex items-center gap-[6px]">
                                          {(() => {
                                            const sess = chatSessions[conv.id];
                                            const interrupted = interruptedChatIds.has(conv.id);
                                            const needsInput = conv.needs_input;
                                            const errorPending = conv.error_pending;
                                            const errorLabel = 'Error — open chat to retry or dismiss';
                                            if (!sess) {
                                              if (errorPending) {
                                                return (
                                                  <Tooltip content={errorLabel} delay={400}>
                                                    <span aria-label={errorLabel} className="relative -top-[0.25px] ml-[2px] mr-[7px] h-[6px] w-[6px] shrink-0 rounded-full bg-danger" />
                                                  </Tooltip>
                                                );
                                              }
                                              if (interrupted) {
                                                return (
                                                  <Tooltip content="Interrupted reply — open chat to resume or discard" delay={400}>
                                                    <span aria-label="Interrupted reply — open chat to resume or discard" className="relative -top-[0.25px] ml-[2px] mr-[7px] h-[6px] w-[6px] shrink-0 rounded-full bg-amber-500" />
                                                  </Tooltip>
                                                );
                                              }
                                              if (needsInput) {
                                                return (
                                                  <Tooltip content="Needs your input — open chat to respond" delay={400}>
                                                    <span aria-label="Needs your input — open chat to respond" className="relative -top-[0.25px] ml-[2px] mr-[7px] h-[6px] w-[6px] shrink-0 rounded-full bg-amber-500" />
                                                  </Tooltip>
                                                );
                                              }
                                              return null;
                                            }
                                            const dot = sess.error
                                              ? { cls: 'bg-danger', label: sess.error.title || 'Needs attention' }
                                              : sess.waitingApproval
                                                ? { cls: 'bg-amber-500', label: 'Waiting for your confirmation' }
                                                : sess.isStreaming
                                                  ? { cls: 'bg-[var(--brand-blue)] animate-pulse', label: sess.status || 'Working…' }
                                                  : errorPending
                                                    ? { cls: 'bg-danger', label: errorLabel }
                                                    : interrupted
                                                      ? { cls: 'bg-amber-500', label: 'Interrupted reply — open chat to resume or discard' }
                                                      : needsInput
                                                        ? { cls: 'bg-amber-500', label: 'Needs your input — open chat to respond' }
                                                        : sess.unread
                                                          ? { cls: 'bg-[var(--bone-100)]', label: 'New reply' }
                                                          : null;
                                            if (!dot) return null;
                                            return (
                                              <Tooltip content={dot.label} delay={400}>
                                                <span aria-label={dot.label} className={cn('relative -top-[0.25px] ml-[2px] mr-[7px] h-[6px] w-[6px] shrink-0 rounded-full', dot.cls)} />
                                              </Tooltip>
                                            );
                                          })()}
                                          {conv.branched ? (
                                            <Tooltip content="Branch chat" delay={400}>
                                              <GitBranch className="w-[14px] h-[14px] shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
                                            </Tooltip>
                                          ) : null}
                                          {conv.channel === 'telegram' ? (
                                            <Tooltip content="Telegram chat" delay={400}>
                                              <Send className="w-[14px] h-[14px] shrink-0 text-[var(--brand-blue)]" strokeWidth={2} aria-label="Telegram chat" />
                                            </Tooltip>
                                          ) : null}
                                          <span className="truncate">{stripHtml(conv.title)}</span>
                                        </span>
                                      )}
                                      <div className={cn(
                                        "sidebar-actions flex items-center gap-1 shrink-0",
                                        chatMenuOpenId === conv.id ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                                      )}>
                                        <button
                                          onClick={e => {
                                            e.stopPropagation();
                                            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                            setChatMenuPos({ x: rect.right + 4, y: rect.top });
                                            setChatMenuOpenId(chatMenuOpenId === conv.id ? null : conv.id);
                                          }}
                                          className={cn(
                                            "btn-sidebar-utility",
                                            chatMenuOpenId === conv.id && "!bg-[var(--bone-10)] !text-[var(--bone-100)]"
                                          )}
                                        >
                                          <MoreVertical strokeWidth={2} className="w-[18px] h-[18px]" />
                                        </button>
                                      </div>
                                    </div>
                                  );

  };

  const compactBottomRail = (
        <div className="flex w-full flex-col items-center gap-1 px-3 pb-3 pt-1">
          <RailButton
            label="Switch vault"
            iconNode={(() => {
              const VaultIcon = getEntityIcon();
              return <VaultIcon strokeWidth={2} className="h-[18px] w-[18px]" />;
            })()}
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              openContextMenu(null, rect.left, rect.top, 'vault');
            }}
          />
          <RailButton
            label="Settings"
            icon={Settings2}
            onClick={() => {
              openModal({ kind: 'settings' });
              clearSelectedSidebarIds();
            }}
          />
        </div>
  );

  return (
    <aside
      ref={sidebarRef}
      className={cn(
        "sidebar-root h-full bg-sidebar flex flex-col overflow-hidden flex-shrink-0 w-full font-normal",
        activeDragId && "is-dragging",
        morphing && "sidebar-resizing"
      )}
    >
      {isDesktopEnv && <div className="shrink-0 [-webkit-app-region:drag]" style={{ height: 12 }} />}

      {!isDesktopEnv && (
        <div
          className={cn(
            "flex items-center px-[10px] pt-4 pb-2 shrink-0",
            effectiveCollapsed ? "justify-center border-b border-[var(--bone-6)]" : "justify-between"
          )}
        >
          {effectiveCollapsed ? null : (
            <>
              <img
                src="/Main brand icons/Logo-header.svg"
                alt="Flowr"
                className="h-[38px] w-auto object-contain select-none pointer-events-none pl-[2px]"
              />
              {!isDesktopEnv && (
                <div className="flex items-center gap-1 pr-[2px]">
                  <button
                    onClick={() => toggleCommandPalette()}
                    className="w-7 h-8 flex items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-70 hover:opacity-100 hover:bg-[var(--bone-6)] transition-all"
                  >
                    <Search className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    onClick={toggleSidebar}
                    className="w-7 h-8 flex items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-70 hover:opacity-100 hover:bg-[var(--bone-6)] transition-all"
                  >
                    <PanelLeftClose className="w-[18px] h-[18px]" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      <div className="sidebar-expanded-chunk sidebar-expanded-main flex-1 flex flex-col overflow-hidden min-h-0">

        {effectiveCollapsed ? compactTopRail : (
          <div className={cn("px-[10px] mb-0 flex-none", isDesktopEnv ? "pt-0" : (isTabsHeaderVisible ? "pt-3" : "pt-1"))}>
            <div
            data-sidebar-slider=""
            className={cn(
              "relative flex items-center p-[3px] rounded-[10px] no-drag w-full bg-[var(--bone-6)]",
              chatNavVisible ? "sidebar-tabs-3" : "sidebar-tabs-1"
            )}
          >
              {/* Sliding Pill — width is a pure % of the strip (no transition), the active pill
                  slides with transform only, so resizing never lags/shrinks the highlight. */}
              {(() => {
                const numTabs = chatNavVisible ? 3 : 1;
                // Pill index must mirror the tab rendering below: Home (0, Tasks lives
                // inside it), Chat (1), and Code (2).
                const getTabForId = (id: string | null) => {
                  if (chatNavVisible && id === 'code') return 2;
                  if (chatNavVisible && (id === 'chat' || id === 'brain' || id === 'routines')) return 1;
                  return 0;
                };
                // Exactly one pill: mirror the tab render logic (main/left column wins, chat only as fallback).
                const primaryIdx = getTabForId(sidebarCtxId);
                const pillW = `calc((100% - 6px) / ${numTabs})`;
                return (
                  <>
                    <div
                      className="sidebar-tab-pill pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] rounded-[8px] bg-[var(--slider-pill)]"
                      style={{
                        width: pillW,
                        transform: `translateX(${primaryIdx * 100}%)`,
                        boxShadow: 'var(--slider-pill-shadow)',
                      }}
                    />
                  </>
                );
              })()}
              {(chatNavVisible ? [
                { id: 'dashboard', label: 'Home', icon: Home },
                { id: 'chat', label: 'Chat', icon: MessageCircle },
                { id: 'code', label: 'Code', icon: Code2 },
              ] : [
                { id: 'dashboard', label: 'Home', icon: Home },
              ]).map(tab => {
                const isActive = (() => {
                  if (splitViewActive) {
                    if (tab.id === 'code') return sidebarCtxId === 'code';
                    if (tab.id === 'chat') return sidebarCtxId === 'chat';
                    return sidebarCtxId === 'dashboard';
                  }
                  return sidebarTab === (tab.id === 'code' ? 'code' : tab.id === 'chat' ? 'chat' : 'home');
                })();
                return (
                  <SidebarMainTab
                    key={tab.id}
                    tab={tab}
                    isActive={isActive}
                    onClick={() => {
                      if (splitViewActive) {
                        const st = useStore.getState();
                        // Chat is ONLY the actual chat column — Memory (brain) and file previews
                        // are workspace content and must never be mistaken for chat.
                        const chatCol: 'left' | 'right' | null =
                          st.splitViewLeftId === 'chat'
                            ? 'left'
                            : st.splitViewRightId === 'chat'
                              ? 'right'
                              : null;
                        if (tab.id === 'chat' || tab.id === 'code') {
                          const target = chatCol ?? (st.splitChatSide === 'left' ? 'left' : 'right');
                          useStore.getState().setSplitActiveColumn(target);
                          if (tab.id === 'code' && useChatStore.getState().mode === 'new') {
                            useChatStore.getState().setDraftSurface('code');
                          }
                        } else {
                          const target =
                            chatCol === 'left' ? 'right' : chatCol === 'right' ? 'left' : st.splitActiveColumn;
                          useStore.getState().setSplitActiveColumn(target);
                        }
                        clearSelectedSidebarIds();
                        return;
                      }
                      // Fullscreen experiment: sidebar tabs only switch the sidebar section;
                      // they do not change the focused header tab (and vice versa).
                      const nextTab = tab.id === 'chat' ? 'chat' : tab.id === 'code' ? 'code' : 'home';
                      useStore.getState().setSidebarTab(nextTab);
                      // If the main view is already a chat surface, Chat/Code tabs switch the
                      // visible surface (draft when the current session belongs to the other one).
                      // From Home the slider only switches the sidebar section, as before.
                      const stNow = useStore.getState();
                      const csNow = useChatStore.getState();
                      if (stNow.activeEntityId === 'chat' && (tab.id === 'chat' || tab.id === 'code')) {
                        const want = tab.id === 'code' ? 'code' : 'chat';
                        if (csNow.surface !== want) csNow.newChat(want);
                      } else if (stNow.activeEntityId === 'chat' && csNow.mode === 'new') {
                        csNow.setDraftSurface(tab.id === 'code' ? 'code' : 'chat');
                      }
                      clearSelectedSidebarIds();
                    }}
                  />
                );
              })}
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 relative flex flex-col">
          {(!isMounted || !storeHydrated) ? (
            (inferredEntityId === 'chat' && !effectiveCollapsed && !splitViewActive)
              ? <ChatHistorySkeleton />
              : <SidebarSkeleton collapsed={effectiveCollapsed} inferredEntityId={inferredEntityId} />
          ) : effectiveCollapsed ? (
            // Compact strip: navigation lives in the icon column above; no lists or pinned rows here.
            <div className="flex-1 min-h-0" />
          ) : (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {(sidebarCtxId === 'chat' || sidebarCtxId === 'code') ? (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <div className="flex flex-col gap-[1px] px-[10px] pt-1.5 pb-0 shrink-0">
                    {(() => {
                      // Chat flags (pendingNewChat / isTempChat / activeChatId) stay
                      // set while viewing Memory so returning to Chat restores the last
                      // surface — but only highlight chat rows when chat is active.
                      const newChatActive = chatSurfaceActive && pendingNewChat;
                      return (
                        <>
                    <button
                      onClick={() => {
                        clearSelectedSidebarIds();
                        if (isCodeSidebar) startNewCodeChat();
                        else startNewChat();
                      }}
                      className={cn(
                        "sidebar-item-row flex items-center w-full cursor-pointer select-none rounded-[8px] pl-[10px] pr-[4px] h-8 group border border-transparent",
                        newChatActive
                          ? "bg-[var(--bone-10)] text-[var(--bone-100)]"
                          : "text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]"
                      )}
                    >
                      <div className="w-[16px] shrink-0 flex items-center justify-center">
                        {isCodeSidebar ? (
                          <Code2 strokeWidth={2} className="w-[18px] h-[18px]" />
                        ) : (
                          <Plus strokeWidth={2} className="w-[18px] h-[18px]" />
                        )}
                      </div>
                      <span className="ml-[7px] flex-1 text-left text-[15px] tracking-wide">
                        {isCodeSidebar ? 'New Session' : 'New Chat'}
                      </span>
                    </button>
                    {isCodeSidebar && (
                      <div className={cn("mt-[10px] mb-0 h-px w-full bg-[var(--bone-6)] transition-opacity duration-200 ease-out", scrolledLists.code ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                    )}
                    {!isCodeSidebar && (<>
                    <button
                      data-tour-id="brain-toggle"
                      onClick={() => {
                        clearSelectedSidebarIds();
                        // Keep chat flags so the last chat surface is restored when returning.
                        selectSidebarMainPage('brain');
                      }}
                      className={cn(
                        "sidebar-item-row flex items-center w-full cursor-pointer select-none rounded-[8px] pl-[10px] pr-[4px] h-8 group border border-transparent",
                        activeEntityId === 'brain'
                          ? "bg-[var(--bone-10)] text-[var(--bone-100)]"
                          : "text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]"
                      )}
                    >
                      <LibraryBig strokeWidth={2} className="w-[18px] h-[18px]" />
                      <span className="ml-[7px] flex flex-1 items-center justify-between gap-[6px] text-left text-[15px] tracking-wide">
                        Memory
                        {pendingMemoryCount > 0 ? (
                          <Tooltip
                            content={`${pendingMemoryCount} pending ${pendingMemoryCount === 1 ? 'memory needs' : 'memories need'} review`}
                            delay={400}
                          >
                            <span
                              aria-label={`${pendingMemoryCount} pending ${pendingMemoryCount === 1 ? 'memory needs' : 'memories need'} review`}
                              className="relative -top-[0.25px] mr-[8px] h-[6px] w-[6px] shrink-0 rounded-full bg-[var(--brand-blue)]"
                            />
                          </Tooltip>
                        ) : null}
                      </span>
                    </button>
                    <button
                      data-tour-id="routines-toggle"
                      onClick={() => {
                        clearSelectedSidebarIds();
                        selectSidebarMainPage('routines');
                      }}
                      className={cn(
                        "sidebar-item-row flex items-center w-full cursor-pointer select-none rounded-[8px] pl-[10px] pr-[4px] h-8 group border border-transparent",
                        activeEntityId === 'routines'
                          ? "bg-[var(--bone-10)] text-[var(--bone-100)]"
                          : "text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]"
                      )}
                    >
                      <Clock strokeWidth={2} className="w-[18px] h-[18px]" />
                      <span className="ml-[7px] flex flex-1 items-center justify-between gap-[6px] text-left text-[15px] tracking-wide">
                        Routines
                      </span>
                    </button>
                    </>)}
                        </>
                      );
                    })()}
                    {!isCodeSidebar && (
                      <div className={cn("mt-[10px] mb-0 h-px w-full bg-[var(--bone-6)] transition-opacity duration-200 ease-out", scrolledLists.chat ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                    )}
                  </div>

                  {chatConfirmDeleteId && (
                    <Popup
                      tone="danger"
                      icon={<Trash2 className="text-[#CC3925]" strokeWidth={1.75} />}
                      title={`Delete "${chatConversations.find(c => c.id === chatConfirmDeleteId)?.title || 'Chat'}"?`}
                      description="This chat and all its messages move to your computer’s Recycle Bin / Trash. You can restore them from there."
                      onClose={() => setChatConfirmDeleteId(null)}
                      width={440}
                      actions={
                        <>
                          <PopupButton variant="secondary" onClick={() => setChatConfirmDeleteId(null)}>
                            Cancel
                          </PopupButton>
                          <PopupButton
                            variant="danger"
                            onClick={() => {
                              deleteChatConversation(chatConfirmDeleteId);
                              setChatConfirmDeleteId(null);
                            }}
                          >
                            Delete
                          </PopupButton>
                        </>
                      }
                    />
                  )}

                  {isGated ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-4 text-center my-auto">
                      <div className="w-10 h-10 rounded-full bg-[var(--app-dark)] border border-[var(--bone-10)] flex items-center justify-center mb-3">
                        <img
                          src="/Main brand icons/Ai star.svg"
                          alt=""
                          className="w-5 h-5 object-contain opacity-90"
                        />
                      </div>
                      <h3 className="text-[14px] font-semibold text-[var(--bone-100)] mb-1">
                        {activeEntityId === 'brain' ? "Memory is part of Pro" : activeEntityId === 'routines' ? "Routines is part of Pro" : "Flowr AI is part of Pro"}
                      </h3>
                      <p className="text-[11.5px] text-[var(--bone-90)] leading-relaxed mb-4 max-w-[190px]">
                        Upgrade to bring AI capabilities into your workspace.
                      </p>
                      <a
                        href="https://flowr.website/pricing"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 py-1.5 px-4 rounded-[10px] bg-[#2A78D6] hover:bg-[#2368bd] text-white text-[14px] transition-all hover:brightness-110 active:scale-[0.98] shadow-sm"
                      >
                        <span>See plans</span>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12h13M13 6l6 6-6 6" />
                        </svg>
                      </a>
                    </div>
                  ) : (
                    <>
                    {/* Both lists stay mounted; the inactive one is display:none so switching
                        Chat <-> Code never unmounts/remounts a heavy list (no loading flash). */}
                    <div
                      className="flex-1 min-h-0 flex flex-col overflow-hidden"
                      style={{ display: isCodeSidebar ? undefined : 'none' }}
                    >
                      <ScrollArea innerRef={codeScrollRef} onScroll={onScroll} className="px-[10px] pt-2 pb-4 flex flex-col gap-[1px]">
                        <div
                          onClick={(e) => {
                            if ((e.target as HTMLElement).closest('.sidebar-item-row') === null && selectedSidebarIds.length > 0) {
                              clearSelectedSidebarIds();
                            }
                          }}
                          className="flex-1 flex flex-col gap-[1px]"
                        >
                          {isChatHistoryLoading ? (
                            <div className="space-y-2 mt-2">
                              <Skeleton className="h-2 w-12 rounded-sm bg-[var(--bone-5)] mb-4 ml-3" />
                              {[1, 2, 3, 4, 5].map(i => (
                                <div key={i} className="flex items-center gap-3 py-1 px-2">
                                  <Skeleton className="h-4 flex-1 rounded-md bg-[var(--bone-5)]" />
                                  <Skeleton className="w-[18px] h-[18px] rounded-md bg-[var(--bone-5)] shrink-0" />
                                </div>
                              ))}
                            </div>
                          ) : codeProjectGroups.projects.length === 0 && codeProjectGroups.unsorted.length === 0 ? (
                            <p className="text-xs text-muted-foreground/60 text-center pt-8">No code sessions yet</p>
                          ) : null}
                          {codeProjectGroups.projects.map((proj) => {
                            const collapsed = resolveCollapsed(proj.root, codeFoldDefaults, codeCollapsed);
                            return (
                              <div key={proj.root} className="flex flex-col gap-[1px]">
                                <div
                                  onClick={() => setCodeCollapsed(prev => toggleCollapsed(proj.root, codeFoldDefaults, prev))}
                                  title={proj.root}
                                  className="pl-[10px] pr-[4px] py-0 flex items-center justify-between group cursor-pointer select-none rounded-[8px] h-8 text-[var(--bone-30)]"
                                >
                                  <div className="flex items-center gap-[6px] min-w-0 group/header-label">
                                    <FolderOpen strokeWidth={2} className="w-[14px] h-[14px] shrink-0 text-[var(--bone-35)]" />
                                    <span className="truncate text-[12px] font-ui-label font-medium tracking-wide text-[var(--bone-45)] group-hover/header-label:text-[var(--bone-100)] transition-colors duration-75">{proj.name}</span>
                                    <span className="shrink-0 font-mono text-[10.5px] leading-none text-[var(--bone-30)]">{proj.convs.length}</span>
                                    <ChevronDown
                                      strokeWidth={2}
                                      className={cn(
                                        "w-[16px] h-[16px] text-[var(--bone-30)] opacity-0 group-hover:opacity-100 transition-opacity duration-75",
                                        collapsed ? "-rotate-90" : "rotate-0"
                                      )}
                                    />
                                  </div>
                                </div>
                                <div className={cn("grid transition-all duration-100 ease-out", !collapsed ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
                                  <div className="overflow-hidden flex flex-col gap-[1px]">
                                    {proj.convs.map(conv => renderChatRow(conv))}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                          {codeProjectGroups.unsorted.length > 0 && (() => {
                            const key = '__unsorted__';
                            const collapsed = resolveCollapsed(key, codeFoldDefaults, codeCollapsed);
                            return (
                              <div className="flex flex-col gap-[1px]">
                                <div
                                  onClick={() => setCodeCollapsed(prev => toggleCollapsed(key, codeFoldDefaults, prev))}
                                  className="pl-[10px] pr-[4px] py-0 flex items-center justify-between group cursor-pointer select-none rounded-[8px] h-8 text-[var(--bone-30)]"
                                >
                                  <div className="flex items-center gap-[6px] min-w-0 group/header-label">
                                    <span className="text-[12px] font-ui-label font-medium tracking-wide text-[var(--bone-45)] group-hover/header-label:text-[var(--bone-100)] transition-colors duration-75">Unsorted</span>
                                    <span className="shrink-0 font-mono text-[10.5px] leading-none text-[var(--bone-30)]">{codeProjectGroups.unsorted.length}</span>
                                    <ChevronDown
                                      strokeWidth={2}
                                      className={cn(
                                        "w-[16px] h-[16px] text-[var(--bone-30)] opacity-0 group-hover:opacity-100 transition-opacity duration-75",
                                        collapsed ? "-rotate-90" : "rotate-0"
                                      )}
                                    />
                                  </div>
                                </div>
                                <div className={cn("grid transition-all duration-100 ease-out", !collapsed ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
                                  <div className="overflow-hidden flex flex-col gap-[1px]">
                                    {codeProjectGroups.unsorted.map(conv => renderChatRow(conv))}
                                  </div>
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      </ScrollArea>
                    </div>
                    <div
                      className="flex-1 min-h-0 flex flex-col overflow-hidden"
                      style={{ display: isCodeSidebar ? 'none' : undefined }}
                    >
                    <ScrollArea innerRef={chatScrollRef} onScroll={onScroll} className="px-[10px] pt-2 pb-4 flex flex-col gap-[1px]">
                    <div
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('.sidebar-item-row') === null && selectedSidebarIds.length > 0) {
                          clearSelectedSidebarIds();
                        }
                      }}
                      className="flex-1 flex flex-col gap-[1px]"
                    >
                      {pinnedChats.length > 0 && (
                        <div className="flex flex-col gap-[1px]">
                          <div
                            onClick={() => setIsChatPinnedCollapsed((v) => !v)}
                            className="pl-[10px] pr-[4px] py-0 flex items-center justify-between group cursor-pointer select-none rounded-[8px] h-8 text-[var(--bone-30)]"
                          >
                            <div className="flex items-center gap-1 group/header-label">
                              <span className="text-[12px] font-ui-label font-medium tracking-wide text-[var(--bone-30)] group-hover/header-label:text-[var(--bone-100)] transition-colors duration-75">Pinned</span>
                              <ChevronDown
                                strokeWidth={2}
                                className={cn(
                                  "w-[18px] h-[18px] text-[var(--bone-30)] group-hover/header-label:text-[var(--bone-100)] opacity-0 group-hover:opacity-100 transition-opacity duration-75",
                                  isChatPinnedCollapsed ? "-rotate-90" : "rotate-0"
                                )}
                              />
                            </div>
                          </div>
                          <div
                            className={cn(
                              "grid transition-all duration-100 ease-out",
                              !isChatPinnedCollapsed ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                            )}
                          >
                            <div className="overflow-hidden flex flex-col gap-[1px]">
                              {pinnedChats.map((conv) => renderChatRow(conv))}
                            </div>
                          </div>
                        </div>
                      )}
                      {chatPaginatedGroups.map(({ label, convs }) => (
                        <div key={label} className="flex flex-col gap-[1px]">
                          <div className="pl-[10px] pr-[4px] py-0 flex items-center justify-between select-none rounded-[8px] h-8">
                            <div className="flex items-center gap-1">
                              <span className="text-[12px] font-ui-label font-medium tracking-wide text-[var(--bone-30)]">
                                {label}
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-col gap-[1px]">
                            {convs.map(conv => renderChatRow(conv))}
                          </div>
                        </div>
                      ))}
                      {chatHiddenCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const increments = [12, 20, 30];
                            const inc = increments[chatShowMoreStep];
                            setChatVisibleCount(count => (inc === undefined ? chatTotalCount : count + inc));
                            setChatShowMoreStep(step => step + 1);
                          }}
                          className="sidebar-item-row flex items-center w-full cursor-pointer select-none rounded-[8px] pl-[10px] pr-[4px] h-8 group border border-transparent text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]"
                        >
                          <div className="w-[16px] shrink-0 flex items-center justify-center">
                            <ChevronDown strokeWidth={2} className="w-[18px] h-[18px]" />
                          </div>
                          <span className="ml-[7px] flex-1 text-left text-[15px] tracking-wide">Show more</span>
                        </button>
                      )}
                      {isChatHistoryLoading ? (
                        <div className="space-y-2 mt-2">
                          <Skeleton className="h-2 w-12 rounded-sm bg-[var(--bone-5)] mb-4 ml-3" />
                          {[1, 2, 3, 4, 5].map(i => (
                            <div key={i} className="flex items-center gap-3 py-1 px-2">
                              <Skeleton className="h-4 flex-1 rounded-md bg-[var(--bone-5)]" />
                              <Skeleton className="w-[18px] h-[18px] rounded-md bg-[var(--bone-5)] shrink-0" />
                            </div>
                          ))}
                        </div>
                      ) : chatConversationsOnly.length === 0 && (
                        <p className="text-xs text-muted-foreground/60 text-center pt-8">No conversations yet</p>
                      )}
                    </div>
                  </ScrollArea>
                    </div>
                    </>
                )}
                </div>
              ) : activeEntityId === '__never_tracker_sidebar__' ? (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <div className="flex flex-col gap-[1px] px-[10px] pt-1.5 pb-0 shrink-0">
                    <button
                      data-tour-id="new-task-button"
                      onClick={() => openTaskPanel(generateTaskId(), { 
                        entityId: trackerFilterEntityIds[0] || undefined,
                        tag: trackerFilterTags.length === 1 ? trackerFilterTags[0] : undefined
                      })}
                      className="sidebar-item-row flex items-center w-full cursor-pointer select-none rounded-[8px] pl-[10px] pr-[4px] h-8 group border border-transparent text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]"
                    >
                      <div className="w-[16px] shrink-0 flex items-center justify-center">
                        <CheckSquare strokeWidth={2} className="w-[18px] h-[18px]" />
                      </div>
                      <span className="ml-[7px] flex-1 text-left text-[15px] tracking-wide">New Task</span>
                    </button>
                    <button
                      onClick={() => {
                        clearTrackerFilterEntityIds();
                        clearTrackerFilterTags();
                      }}
                      className={cn(
                        "sidebar-item-row flex items-center w-full cursor-pointer select-none rounded-[8px] pl-[10px] pr-[4px] h-8 group border border-transparent text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]",
                        trackerFilterEntityIds.length === 0 && trackerFilterTags.length === 0 && "!bg-[var(--bone-10)] !text-[var(--bone-100)]"
                      )}
                    >
                      <div className="w-[16px] shrink-0 flex items-center justify-center">
                        <ListTodo strokeWidth={2} className="w-[18px] h-[18px]" />
                      </div>
                      <span className="ml-[7px] flex-1 text-left text-[15px] tracking-wide">All tasks</span>
                      {allTasks.filter(t => !t.completed).length > 0 && (
                        <span className="shrink-0 w-[24px] h-[24px] flex items-center justify-center rounded-[4px] bg-[var(--bone-6)] text-[13px] font-ui font-medium text-[var(--bone-90)]">
                          {allTasks.filter(t => !t.completed).length}
                        </span>
                      )}
                    </button>
                    {(() => {
                      const unsortedTasks = allTasks.filter(t => !t.completed && (!t.entityId || !foldersBase.some(ws => ws.id === t.entityId)));
                      const unsortedCount = unsortedTasks.length;
                      if (unsortedCount === 0) return null;
                      return (
                        <button
                          onClick={() => {
                            clearTrackerFilterEntityIds();
                            clearTrackerFilterTags();
                            setTrackerFilterEntityIds(['__unsorted__']);
                          }}
                          className={cn(
                            "sidebar-item-row flex items-center w-full cursor-pointer select-none rounded-[8px] pl-[10px] pr-[4px] h-8 group border border-transparent text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]",
                            trackerFilterEntityIds[0] === '__unsorted__' && trackerFilterTags.length === 0 && "!bg-[var(--bone-10)] !text-[var(--bone-100)]"
                          )}
                        >
                          <div className="w-[16px] shrink-0 flex items-center justify-center">
                            <Inbox strokeWidth={2} className="w-[18px] h-[18px]" />
                          </div>
                          <span className="ml-[7px] flex-1 text-left text-[15px] tracking-wide">Unsorted</span>
                          {unsortedCount > 0 && (
                            <span className="shrink-0 w-[24px] h-[24px] flex items-center justify-center rounded-[4px] bg-[var(--bone-6)] text-[13px] font-ui font-medium text-[var(--bone-90)]">
                              {unsortedCount}
                            </span>
                          )}
                        </button>
                      );
                    })()}
                    <div className="h-px bg-transparent -mx-[10px] mt-[10px] mb-0" />
                  </div>
                  <div
                    className="flex-1 min-h-0 overflow-y-auto scrollbar-thin px-[10px] pt-2 pb-4"
                    style={{
                      maskImage: 'linear-gradient(to bottom, transparent, black 16px, black calc(100% - 16px), transparent)',
                      WebkitMaskImage: 'linear-gradient(to bottom, transparent, black 16px, black calc(100% - 16px), transparent)'
                    }}
                  >
                    <div className="flex flex-col gap-[1px]">
                      {(() => {
                        const unsortedTasks = allTasks.filter(t => !t.completed && (!t.entityId || !foldersBase.some(ws => ws.id === t.entityId)));
                        const unsortedTags = Array.from(new Set(unsortedTasks.filter(t => t.tag && t.tag.trim()).map(t => t.tag!.trim()))).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
                        const hasUnsortedTags = unsortedTags.length > 0;
                        if (!hasUnsortedTags) return null;

                        return (
                          <div className="mb-4 flex flex-col gap-[1px]">
                            <div className="pl-[10px] pr-[4px] h-8 flex items-center justify-between group cursor-default select-none rounded-[8px] text-[var(--bone-30)]">
                              <div className="flex items-center gap-1 group/header-label">
                                <span className="text-[12px] font-ui-label font-medium tracking-wide text-[var(--bone-30)] group-hover/header-label:text-[var(--bone-100)] transition-colors duration-75">Unsorted</span>
                              </div>
                            </div>

                            <div className="relative">
                              <div className="flex flex-col gap-[1px]">
                                {unsortedTags.map((tag: string) => {
                                  const isTagActive = trackerFilterEntityIds.includes('__unsorted__') && trackerFilterTags.includes(tag);
                                  const tagCount = unsortedTasks.filter(t => t.tag?.trim() === tag).length;
                                  return (
                                    <div
                                      key={tag}
                                      onClick={(e) => {
                                        if (e.shiftKey) {
                                          e.preventDefault();
                                          if (trackerFilterEntityIds.includes('__unsorted__')) {
                                            toggleTrackerFilterTag(tag);
                                          } else {
                                            clearTrackerFilterEntityIds();
                                            clearTrackerFilterTags();
                                            setTrackerFilterEntityIds(['__unsorted__']);
                                            setTrackerFilterTags([tag]);
                                          }
                                        } else {
                                          clearTrackerFilterEntityIds();
                                          clearTrackerFilterTags();
                                          setTrackerFilterEntityIds(['__unsorted__']);
                                          setTrackerFilterTags([tag]);
                                        }
                                      }}
                                      className={cn(
                                        "sidebar-item-row group relative flex w-full select-none items-center h-8 px-3 rounded-[8px] border border-transparent cursor-pointer",
                                        isTagActive
                                          ? "!bg-[var(--bone-10)] text-[var(--bone-100)]"
                                          : "text-[var(--bone-90)] hover:text-[var(--bone-100)] [&:hover:not(:has(.sidebar-actions:hover))]:bg-[var(--bone-6)]",
                                        "text-[15px]"
                                      )}
                                      style={{ paddingLeft: '10px', paddingRight: '3px' }}
                                    >
                                      <div className={cn(
                                        "w-[16px] shrink-0 flex items-center justify-center text-[var(--bone-100)]",
                                        isTagActive ? "opacity-100" : "opacity-70 group-hover:opacity-100"
                                      )}>
                                        <Tag strokeWidth={2} className="w-[18px] h-[18px]" />
                                      </div>
                                      <span className="ml-[7px] flex-1 text-left text-[15px] truncate">{tag}</span>
                                      {tagCount > 0 && (
                                        <span className="shrink-0 w-[24px] h-[24px] flex items-center justify-center rounded-[4px] bg-[var(--bone-6)] text-[13px] font-ui font-medium text-[var(--bone-90)]">
                                          {tagCount}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                      <div
                        className={cn(
                          "pl-[10px] pr-[4px] h-8 flex items-center justify-between group cursor-default select-none rounded-[8px] ",
                          contextMenu?.entityId === 'folders'
                            ? "text-[var(--bone-100)]"
                            : "text-[var(--bone-30)]"
                        )}
                      >
                        <div className="flex items-center gap-1 group/header-label">
                          <span className="text-[12px] font-ui-label font-medium tracking-wide text-[var(--bone-30)] group-hover/header-label:text-[var(--bone-100)] transition-colors duration-75">Folders</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              openContextMenu('folders', rect.right, rect.top, 'sidebar-section');
                            }}
                            className={cn(
                              "btn-sidebar-utility opacity-30 hover:opacity-100",
                              contextMenu?.entityId === 'folders' && "!bg-[var(--bone-10)] !text-[var(--bone-100)] !opacity-100"
                            )}
                          >
                            <Settings2 strokeWidth={2} className="w-[18px] h-[18px] rotate-90" />
                          </button>
                        </div>
                      </div>
                      <DroppableZone id="tracker-folders-container" className="flex flex-col gap-[1px] mt-[1px] mb-2">
                        {foldersBase.map(ws => (
                          <TrackerFolderItem
                            key={ws.id}
                            ws={ws}
                            allTasks={allTasks}
                            collapsedTrackerFolders={collapsedTrackerFolders}
                            setCollapsedTrackerFolders={setCollapsedTrackerFolders}
                            trackerFilterEntityIds={trackerFilterEntityIds}
                            trackerFilterTags={trackerFilterTags}
                            toggleTrackerFilterEntityId={toggleTrackerFilterEntityId}
                            toggleTrackerFilterTag={toggleTrackerFilterTag}
                            clearTrackerFilterEntityIds={clearTrackerFilterEntityIds}
                            clearTrackerFilterTags={clearTrackerFilterTags}
                            setTrackerFilterEntityIds={setTrackerFilterEntityIds}
                            setTrackerFilterTags={setTrackerFilterTags}
                          />
                        ))}
                      </DroppableZone>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <div className="flex flex-col gap-[1px] px-[10px] pt-1.5 pb-0 shrink-0">
                    <button
                      data-tour-id="new-page-button"
                      onMouseEnter={(e) => {
                        keepNewPagePopup();
                        const rect = e.currentTarget.getBoundingClientRect();
                        setNewPagePopupPos({ x: rect.right + 4, y: rect.top });
                      }}
                      onMouseLeave={scheduleCloseNewPagePopup}
                      className={cn(
                        "sidebar-item-row flex items-center w-full cursor-pointer select-none rounded-[8px] pl-[10px] pr-[4px] h-8 group border border-transparent",
                        "text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]",
                        newPagePopupPos && "!bg-[var(--bone-6)] text-[var(--bone-100)]"
                      )}
                    >
                      <div className="w-[16px] shrink-0 flex items-center justify-center">
                        <Pen strokeWidth={2} className="w-[18px] h-[18px]" />
                      </div>
                      <span className="ml-[7px] flex-1 text-left text-[15px] tracking-wide">New Page</span>
                      <ChevronRight
                        strokeWidth={2}
                        className={cn(
                          "w-[18px] h-[18px] shrink-0 mr-[3px] transition-colors",
                          newPagePopupPos ? "text-[var(--bone-90)]" : "text-[var(--bone-30)] group-hover:text-[var(--bone-90)]"
                        )}
                      />
                    </button>
                    <button
                      onClick={() => {
                        selectSidebarMainPage('dashboard');
                        clearSelectedSidebarIds();
                      }}
                      className={cn(
                        "sidebar-item-row flex items-center w-full cursor-pointer select-none rounded-[8px] pl-[10px] pr-[4px] h-8 group border border-transparent text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]",
                        sidebarFocusedId === 'dashboard' && "!bg-[var(--bone-10)] !text-[var(--bone-100)]"
                      )}
                    >
                      <div className="w-[16px] shrink-0 flex items-center justify-center">
                        <LayoutDashboard strokeWidth={2} className="w-[18px] h-[18px]" />
                      </div>
                      <span className="ml-[7px] flex-1 text-left text-[15px] tracking-wide">Dashboard</span>
                    </button>
                    <button
                      onClick={() => {
                        selectSidebarMainPage('tracker');
                        clearSelectedSidebarIds();
                      }}
                      className={cn(
                        "sidebar-item-row flex items-center w-full cursor-pointer select-none rounded-[8px] pl-[10px] pr-[4px] h-8 group border border-transparent text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]",
                        sidebarFocusedId === 'tracker' && "!bg-[var(--bone-10)] !text-[var(--bone-100)]"
                      )}
                    >
                      <div className="w-[16px] shrink-0 flex items-center justify-center">
                        <ListTodo strokeWidth={2} className="w-[18px] h-[18px]" />
                      </div>
                      <span className="ml-[7px] flex-1 text-left text-[15px] tracking-wide">Tasks</span>
                    </button>
                    <div className={cn("mt-[10px] mb-0 h-px w-full bg-[var(--bone-6)] transition-opacity duration-200 ease-out", scrolledLists.main ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                  </div>

                  <ScrollArea
                    innerRef={mainScrollRef}
                    onScroll={onScroll}
                    className="px-[10px] pt-2 pb-4"
                  >
                    <div
                      className="flex flex-col min-h-full"
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('.sidebar-item-row') === null && selectedSidebarIds.length > 0) {
                          clearSelectedSidebarIds();
                        }
                      }}>
                      <>
                        {sectionOrder.map((sectionId) => {
                          if (sectionId === 'favorites') {
                            if (displayFavorites.length === 0) return null;
                            return (
                              <div key="favorites" className="flex flex-col gap-[1px]">
                                <div
                                  onClick={() => setHomeFoldOverrides((prev) => toggleCollapsed('favorites', homeFoldDefaults, prev))}
                                  className={cn(
                                    "pl-[10px] pr-[4px] py-0 flex items-center justify-between group cursor-pointer select-none rounded-[8px] h-8",
                                    contextMenu?.entityId === 'pinned'
                                      ? "text-[var(--bone-100)]"
                                      : "text-[var(--bone-30)]"
                                  )}
                                >
                                  <div className="flex items-center gap-1 group/header-label">
                                    <span className="text-[12px] font-ui-label font-medium tracking-wide text-[var(--bone-30)] group-hover/header-label:text-[var(--bone-100)] transition-colors duration-75">Pinned</span>
                                    <ChevronDown
                                      strokeWidth={2}
                                      className={cn(
                                        "w-[18px] h-[18px] text-[var(--bone-30)] group-hover/header-label:text-[var(--bone-100)] opacity-0 group-hover:opacity-100 transition-opacity duration-75",
                                        isFavoritesCollapsed ? "-rotate-90" : "rotate-0"
                                      )}
                                    />
                                  </div>
                                  <div className="flex items-center gap-0.5">
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        openContextMenu('pinned', rect.right, rect.top, 'sidebar-section');
                                      }}
                                      className={cn(
                                        "btn-sidebar-utility text-[var(--bone-100)] opacity-30 hover:opacity-100",
                                        contextMenu?.entityId === 'pinned' && "!bg-[var(--bone-10)] !opacity-100"
                                      )}
                                    >
                                      <Settings2 strokeWidth={2} className="w-[18px] h-[18px] rotate-90" />
                                    </button>
                                  </div>
                                </div>
                                <div
                                  className={cn(
                                    "grid transition-all duration-100 ease-out",
                                    !isFavoritesCollapsed ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                                  )}
                                >
                                  <div className="overflow-hidden">
                                    <div
                                      ref={pinnedScrollRef}
                                      className=""
                                    >
                                      <DroppableZone id="pinned-container" className="flex flex-col gap-[1px] mt-[1px] sidebar-list mb-2">
                                        {displayFavorites.map(entity => (
                                          <TreeItem
                                            key={`pinned-${entity.id}`}
                                            entity={entity}
                                            depth={0}
                                            idOverride={`pinned-${entity.id}`}
                                            disableNesting={true}
                                            isMultiSelected={selectedSidebarIds.includes(entity.id)}
                                            onShiftClick={handleShiftClick}
                                          />
                                        ))}
                                      </DroppableZone>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          }

                          if (sectionId === 'unsorted') {
                            if (displayUnsorted.length === 0) return null;
                            return (
                              <div key="unsorted" className="flex flex-col gap-[1px]">
                                <div
                                  onClick={() => setHomeFoldOverrides((prev) => toggleCollapsed('unsorted', homeFoldDefaults, prev))}
                                  className={cn(
                                    "pl-[10px] pr-[4px] h-8 flex items-center justify-between group cursor-pointer select-none rounded-[8px] ",
                                    contextMenu?.entityId === 'unsorted'
                                      ? "text-[var(--bone-100)]"
                                      : "text-[var(--bone-30)]"
                                  )}
                                >
                                  <div className="flex items-center gap-1 group/header-label">
                                    <span className="text-[12px] font-ui-label font-medium tracking-wide text-[var(--bone-30)] group-hover/header-label:text-[var(--bone-100)] transition-colors duration-75">Unsorted</span>
                                    <ChevronDown
                                      strokeWidth={2}
                                      className={cn(
                                        "w-[18px] h-[18px] text-[var(--bone-30)] group-hover/header-label:text-[var(--bone-100)] opacity-0 group-hover:opacity-100 transition-opacity duration-75",
                                        isUnsortedCollapsed ? "-rotate-90" : "rotate-0"
                                      )}
                                    />
                                  </div>
                                  <div className="flex items-center gap-1">
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        openContextMenu('unsorted', rect.right, rect.top, 'sidebar-section');
                                      }}
                                      className={cn(
                                        "btn-sidebar-utility opacity-30 hover:opacity-100",
                                        contextMenu?.entityId === 'unsorted' && "!bg-[var(--bone-10)] !text-[var(--bone-100)] !opacity-100"
                                      )}
                                    >
                                      <Settings2 strokeWidth={2} className="w-[18px] h-[18px] rotate-90" />
                                    </button>
                                  </div>
                                </div>
                                <div
                                  className={cn(
                                    "grid transition-all duration-100 ease-out",
                                    !isUnsortedCollapsed ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                                  )}
                                >
                                  <div className="overflow-hidden">
                                    <div
                                      className=""
                                    >
                                      <DroppableZone id="unsorted-container" className="flex flex-col gap-[1px] mt-[1px] sidebar-list mb-2">
                                        {displayUnsorted.map(entity => (
                                          <TreeItem key={entity.id} entity={entity} depth={0} disableNesting={true} isMultiSelected={selectedSidebarIds.includes(entity.id)} onShiftClick={handleShiftClick} />
                                        ))}
                                      </DroppableZone>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          }

                          if (sectionId === 'folders') {
                            return (
                              <div key="folders" className="flex flex-col gap-[1px]">
                                <div
                                  className={cn(
                                    "pl-[10px] pr-[4px] h-8 flex items-center justify-between group cursor-pointer select-none rounded-[8px] ",
                                    contextMenu?.entityId === 'folders'
                                      ? "text-[var(--bone-100)]"
                                      : "text-[var(--bone-30)]"
                                  )}
                                  onClick={() => setHomeFoldOverrides((prev) => toggleCollapsed('folders', homeFoldDefaults, prev))}
                                >
                                  <div className="flex items-center gap-1 group/header-label">
                                    <span className="text-[12px] font-ui-label font-medium tracking-wide text-[var(--bone-30)] group-hover/header-label:text-[var(--bone-100)] transition-colors duration-75">Folders</span>
                                    <ChevronDown
                                      strokeWidth={2}
                                      className={cn(
                                        "w-[18px] h-[18px] text-[var(--bone-30)] group-hover/header-label:text-[var(--bone-100)] opacity-0 group-hover:opacity-100 transition-opacity duration-75",
                                        isFoldersCollapsed ? "-rotate-90" : "rotate-0"
                                      )}
                                    />
                                  </div>
                                  <div className="flex items-center gap-1">
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const baseName = 'Untitled';
                                        let finalName = baseName;
                                        let counter = 1;
                                        while (entities.some(e => e.type === 'folder' && !e.parentId && e.title === finalName)) {
                                          counter++;
                                          finalName = `${baseName} ${counter}`;
                                        }
                                        const newId = generateId();
                                        addEntity({
                                          id: newId,
                                          title: finalName,
                                          type: 'folder',
                                          parentId: null,
                                          lastModified: Date.now()
                                        });
                                        // Wait a tick for the UI to render the new TreeItem before focusing it
                                        setTimeout(() => {
                                          setEditingEntityId(newId, 'sidebar');
                                        }, 50);
                                      }}
                                      className="btn-sidebar-utility opacity-30 hover:opacity-100"
                                    >
                                      <Plus strokeWidth={2} className="w-[18px] h-[18px]" />
                                    </button>
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        openContextMenu('folders', rect.right, rect.top, 'sidebar-section');
                                      }}
                                      className={cn(
                                        "btn-sidebar-utility opacity-30 hover:opacity-100",
                                        contextMenu?.entityId === 'folders' && "!bg-[var(--bone-10)] !text-[var(--bone-100)] !opacity-100"
                                      )}
                                    >
                                      <Settings2 strokeWidth={2} className="w-[18px] h-[18px] rotate-90" />
                                    </button>
                                  </div>
                                </div>
                                <div
                                  className={cn(
                                    "grid transition-all duration-100 ease-out",
                                    !isFoldersCollapsed ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                                  )}
                                >
                                  <div className="overflow-hidden">
                                    <div
                                      className=""
                                    >
                                      <DroppableZone id="folders-container" className="flex flex-col gap-[1px] mt-[1px] mb-2">
                                        {displayFolders.map(folder => (
                                          <TreeItem key={folder.id} entity={folder} depth={0} isMultiSelected={selectedSidebarIds.includes(folder.id)} onShiftClick={handleShiftClick} />
                                        ))}
                                        {(() => {
                                          const lastFolder = displayFolders[displayFolders.length - 1];
                                          if (!lastFolder) return null;
                                          const hasChildren = entities.some(e => e.parentId === lastFolder.id);
                                          const isExpanded = !collapsedIds.includes(lastFolder.id);
                                          if (!hasChildren || !isExpanded) return null;
                                          return <AfterFolderSpacer folderId={lastFolder.id} depth={0} />;
                                        })()}
                                      </DroppableZone>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          }
                          return null;
                        })}
                      </>
                      {(() => {
                        const lastFolder = displayFolders[displayFolders.length - 1];
                        if (!lastFolder) return null;
                        return <AfterFolderSpacer folderId={lastFolder.id} depth={0} fillRemainingSpace />;
                      })()}
                    </div>
                  </ScrollArea>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="sidebar-expanded-chunk sidebar-expanded-dock relative shrink-0">
        {!effectiveCollapsed && sidebarCtxId !== 'chat' && <ActivityIsland />}
        {!effectiveCollapsed && <UpdateBanner />}
        <SidebarUtilityLinks collapsed={effectiveCollapsed} />
      <div
        onClick={(e) => {
          if (effectiveCollapsed) {
            openModal({ kind: 'settings' });
            clearSelectedSidebarIds();
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          setProfilePopupPos({ x: rect.left, bottom: window.innerHeight - rect.top + 8, width: rect.width });
        }}
        className={cn(
          "select-none transition-all duration-200 flex items-center mt-auto",
          effectiveCollapsed
            ? "hidden"
            : "mx-[10px] mb-3 rounded-[9px] bg-[var(--app-panel)] border border-[var(--bone-3)] hover:border-[var(--bone-15)] pl-[3px] pr-[3px] py-[3px] gap-[3px] justify-between cursor-pointer hover:bg-[var(--slider-pill)]",
          (!effectiveCollapsed && profilePopupPos) && "bg-[var(--slider-pill)]"
        )}
      >
        {effectiveCollapsed ? (
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[var(--bone-15)] to-[var(--bone-6)] flex items-center justify-center shrink-0 overflow-hidden relative">
            <span className="text-[10px] font-bold text-[var(--bone-90)] tracking-wide">{sidebarInitial}</span>
            {sidebarAvatarUrl && (
              <img
                src={sidebarAvatarUrl}
                alt=""
                className="absolute inset-0 w-full h-full object-cover"
                onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
              />
            )}
          </div>
        ) : (
          <>
            <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center text-[var(--bone-90)]">
              {(() => {
                const VaultIcon = getEntityIcon();
                return <VaultIcon strokeWidth={2} className="w-[18px] h-[18px] translate-y-[0.7px]" />;
              })()}
            </span>
            <span className="min-w-0 flex-1 truncate text-left text-[15px] tracking-wide text-[var(--bone-90)]">
              Home
            </span>
          </>
        )}
        <div className={cn("flex items-center gap-0.5 shrink-0", effectiveCollapsed && "flex-col gap-2 py-4 h-auto")}>
          {effectiveCollapsed ? <InstallButton collapsed /> : null}
          <Tooltip content="Switch vault">
            <button
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                openContextMenu(null, rect.left, rect.top, 'vault');
              }}
              className={cn(
                effectiveCollapsed
                  ? "w-10 h-10 flex items-center justify-center rounded-[var(--radius-8)] text-[var(--bone-100)] opacity-70 hover:opacity-100 hover:bg-[var(--bone-6)] transition-colors border border-transparent"
                  : cn(
                      "flex h-[26px] w-[26px] items-center justify-center rounded-[8px] text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)] transition-colors duration-200",
                      contextMenu?.source === 'vault' && "bg-[var(--hover-bg)] text-[var(--bone-100)]"
                    )
              )}
            >
              <ChevronsUpDown strokeWidth={2} className="w-[18px] h-[18px] translate-y-[0.7px]" />
            </button>
          </Tooltip>
        </div>
      </div>
      </div>

      {effectiveCollapsed && compactBottomRail}


      {chatMenuPresence.mounted && chatMenuPresence.value && (
        <>
          {chatMenuOpenId && <div className="fixed inset-0 z-[299]" onClick={() => setChatMenuOpenId(null)} />}
          <div
            className="fixed z-[300] flowr-menu min-w-[160px]"
            data-popup-state={chatMenuPresence.state}
            data-popup-motion="right"
            style={{ left: chatMenuPresence.value.x, top: chatMenuPresence.value.y }}
          >
            <button
              onClick={() => {
                if (chatMenuOpenId) {
                  // Manual "Open in new tab": in split mode this adds to the chat column header.
                  openChatInNewTab(chatMenuOpenId);
                }
                setChatMenuOpenId(null);
              }}
              className="popup-item"
            >
              <ExternalLink strokeWidth={2} className="w-[18px] h-[18px] shrink-0" />
              Open in new tab
            </button>
            <button
              onClick={() => {
                if (chatMenuOpenId) {
                  const conv = chatConversations.find(c => c.id === chatMenuOpenId);
                  if (conv) {
                    toggleFavoriteChatConversation(chatMenuOpenId, !conv.is_favorite);
                  }
                }
                setChatMenuOpenId(null);
              }}
              className="popup-item"
            >
              <Star strokeWidth={2} className="w-[18px] h-[18px] shrink-0" />
              {chatConversations.find(c => c.id === chatMenuOpenId)?.is_favorite ? 'Unpin' : 'Pin to sidebar'}
            </button>
            {(chatConversations.find(c => c.id === chatMenuOpenId)?.session_mode === 'code') && (
              <button
                onClick={() => {
                  if (chatMenuOpenId) setProjectPickerConvId(chatMenuOpenId);
                  setChatMenuOpenId(null);
                }}
                className="popup-item"
              >
                <FolderInput strokeWidth={2} className="w-[18px] h-[18px] shrink-0" />
                Move to project…
              </button>
            )}
            <button
              onClick={() => { if (chatMenuOpenId) { setChatEditingId(chatMenuOpenId); setChatEditTitle(chatConversations.find(c => c.id === chatMenuOpenId)?.title ?? ''); } setChatMenuOpenId(null); }}
              className="popup-item"
            >
              <Pencil strokeWidth={2} className="w-[18px] h-[18px] shrink-0" />
              Rename
              <span className="ml-auto pl-3 text-[11px] leading-none text-[var(--bone-35)]">R</span>
            </button>
            <button
              onClick={() => { if (chatMenuOpenId && !requestDeleteChat(chatMenuOpenId)) setChatConfirmDeleteId(chatMenuOpenId); setChatMenuOpenId(null); }}
              className="popup-item-danger"
            >
              <Trash2 strokeWidth={2} className="w-[18px] h-[18px] shrink-0" />
              Delete
              <span className="ml-auto pl-3 text-[11px] leading-none text-[var(--bone-35)]">Backspace</span>
            </button>
            {chatMenuOpenId && selectedSidebarIds.length > 1 && selectedSidebarIds.includes(chatMenuOpenId) && (
              <button
                onClick={() => {
                  requestDelete({ entityIds: [...selectedSidebarIds], isChat: true });
                  setChatMenuOpenId(null);
                }}
                className="popup-item-danger"
              >
                <Trash2 strokeWidth={2} className="w-[18px] h-[18px] shrink-0" />
                Delete All ({selectedSidebarIds.length})
              </button>
            )}
          </div>
        </>
      )}
      <ProjectPickerModal
        open={!!projectPickerConvId}
        currentRoot={chatConversations.find(c => c.id === projectPickerConvId)?.project_root ?? null}
        currentName={chatConversations.find(c => c.id === projectPickerConvId)?.project_name ?? null}
        onClose={() => setProjectPickerConvId(null)}
        onApply={applyProjectFromPicker}
      />
      {newPagePresence.mounted && newPagePresence.value && (
        <div
          className="fixed z-[300] flowr-menu min-w-[196px]"
          data-popup-state={newPagePresence.state}
          data-popup-motion="right"
          style={{ left: newPagePresence.value.x, top: newPagePresence.value.y }}
          onMouseEnter={keepNewPagePopup}
          onMouseLeave={scheduleCloseNewPagePopup}
        >
            {NEW_PAGE_KINDS.map(kind => (
              <NewPageKindRow
                key={kind.type}
                kind={kind}
                onPick={(type) => {
                  setNewPagePopupPos(null);
                  if (type === 'interactive') {
                    void createInteractivePage();
                    return;
                  }
                  const newId = generateId();
                  addEntity({
                    id: newId,
                    title: `Untitled ${type === 'note' ? 'Note' : 'Design page'}`,
                    type,
                    parentId: null,
                    lastModified: Date.now()
                  });
                  setActiveEntityId(newId);
                }}
              />
            ))}
        </div>
      )}
      {profilePresence.mounted && profilePresence.value && (
        <>
          {profilePopupPos && <div className="fixed inset-0 z-[299]" onClick={() => setProfilePopupPos(null)} />}
          <div
            className="fixed z-[300] flowr-menu"
            data-popup-state={profilePresence.state}
            data-popup-motion="up-left"
            style={{ left: profilePresence.value.x, bottom: profilePresence.value.bottom, width: profilePresence.value.width }}
          >
            {user?.email && (
              <div className="px-3 pt-1 pb-1 text-[12px] font-medium text-[var(--bone-30)] select-none truncate">
                {user.email}
              </div>
            )}

            <button
              onClick={() => {
                openModal({ kind: 'settings' });
                clearSelectedSidebarIds();
                setProfilePopupPos(null);
              }}
              className="popup-item group"
            >
              <Settings strokeWidth={2} className="w-[18px] h-[18px] shrink-0 text-[var(--bone-100)] opacity-70 group-hover:opacity-100" />
              <span className="flex-1 text-left tracking-wide">Settings</span>
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleTheme();
              }}
              className="popup-item group"
            >
              {theme === 'dark' ? (
                <>
                  <Sun strokeWidth={2} className="w-[18px] h-[18px] shrink-0 text-[var(--bone-100)] opacity-70 group-hover:opacity-100" />
                  <span className="flex-1 text-left tracking-wide">Light Mode</span>
                </>
              ) : (
                <>
                  <Moon strokeWidth={2} className="w-[18px] h-[18px] shrink-0 text-[var(--bone-100)] opacity-70 group-hover:opacity-100" />
                  <span className="flex-1 text-left tracking-wide">Dark Mode</span>
                </>
              )}
            </button>

            <div className="h-px bg-[var(--bone-6)] my-[3px]" />

            {isDesktop() && (
              <>
                <button
                  onClick={() => {
                    setProfilePopupPos(null);
                    window.dispatchEvent(new CustomEvent('flowr:check-updates'));
                  }}
                  className="popup-item group"
                >
                  <RefreshCw strokeWidth={2} className="w-[18px] h-[18px] shrink-0 text-[var(--bone-100)] opacity-70 group-hover:opacity-100" />
                  <span className="flex-1 text-left tracking-wide">Check for Updates</span>
                </button>
              </>
            )}

          </div>
        </>
      )}

      {/* Drag morph overlay: compact rail cross-fades in over the frozen expanded layer */}
      {morphing && (
        <div className="sidebar-morph-compact pointer-events-none absolute inset-y-0 -left-px z-30 flex w-16 flex-col">
          <div className="shrink-0" style={{ height: 12 }} />
          {compactTopRail}
          <div className="flex-1 min-h-0" />
          <SidebarUtilityLinks collapsed />
          {compactBottomRail}
        </div>
      )}
    </aside>
  );
});