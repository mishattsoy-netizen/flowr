"use client";

import { useStore, AppTask, generateId } from '@/data/store';
import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Plus, LayoutGrid, Inbox, Check, ChevronDown, ArrowUpDown, ListFilter, GripVertical, Sparkles, Clock, ArrowDownAZ, Flag, SignalHigh, SignalMedium, SignalLow } from 'lucide-react';
import { createPortal } from 'react-dom';
import { SearchField } from '@/components/ui/search-field';
import { getEntityIcon } from '@/data/icons';
import { cn } from '@/lib/utils';
import { MenuSection, useEscapeClose, usePopupLayer, usePopupPresence } from '@/components/ui/menu';
import { monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { preventUnhandled } from '@atlaskit/pragmatic-drag-and-drop/prevent-unhandled';
import { KanbanColumn } from './KanbanColumn';
import { TaskContextMenu } from './TaskContextMenu';
import {
  findContainer,
  computeFinalColumns,
  indexFromPointer,
  columnIdFromX,
  getTaskImplicitPosition,
  positionForDrop,
  type ColumnItems,
  type CardRect,
  type ColumnRect,
} from './dragLogic';

const COLUMN_KEYS = ['todo', 'inProgress', 'today', 'overdue', 'completed'] as const;

// Toolbar chip styling: filter buttons are quiet pills and turn blue while toggled on.
const CHIP = 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[8px] px-2.5 text-[13px] whitespace-nowrap transition-colors';
const CHIP_ON = 'bg-[var(--brand-blue)] text-white';
const CHIP_OFF = 'bg-[var(--bone-6)] text-[var(--bone-70)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]';

type SortMode = 'manual' | 'automatic' | 'recently_added' | 'priority' | 'alphabetical';
const SORT_MODES: Array<{ id: SortMode; label: string; icon: typeof Flag }> = [
  { id: 'manual', label: 'Manual', icon: GripVertical },
  { id: 'automatic', label: 'Smart', icon: Sparkles },
  { id: 'recently_added', label: 'Recently added', icon: Clock },
  { id: 'priority', label: 'Priority', icon: Flag },
  { id: 'alphabetical', label: 'A to Z', icon: ArrowDownAZ },
];
const PRIORITY_OPTIONS: Array<{ id: 'high' | 'medium' | 'low'; label: string; icon: typeof Flag }> = [
  { id: 'high', label: 'High', icon: SignalHigh },
  { id: 'medium', label: 'Medium', icon: SignalMedium },
  { id: 'low', label: 'Low', icon: SignalLow },
];

function buildColumns(
  tasks: AppTask[],
  today: string,
  sortModes: Record<string, SortMode>
): ColumnItems {
  const getAutomaticTier = (t: AppTask): number => {
    if (t.dueDate) return 1;
    if (t.priority) return 2;
    if (t.color && t.color !== '') return 3;
    return 4;
  };

  const sortManual = (a: AppTask, b: AppTask) => {
    const posA = getTaskImplicitPosition(a);
    const posB = getTaskImplicitPosition(b);
    if (posA !== posB) return posA - posB;
    return a.id.localeCompare(b.id);
  };

  const sortAutomatic = (a: AppTask, b: AppTask) => {
    const tierA = getAutomaticTier(a);
    const tierB = getAutomaticTier(b);
    if (tierA !== tierB) {
      return tierA - tierB;
    }

    if (tierA === 1) {
      const dateA = a.dueDate!;
      const dateB = b.dueDate!;
      const dateCompare = dateA.localeCompare(dateB);
      if (dateCompare !== 0) return dateCompare;
    }

    const priorityVal = (p: string | null | undefined) => {
      if (p === 'high') return 3;
      if (p === 'medium') return 2;
      if (p === 'low') return 1;
      return 0;
    };
    const prioA = priorityVal(a.priority);
    const prioB = priorityVal(b.priority);
    if (prioA !== prioB) {
      return prioB - prioA;
    }

    const colorA = a.color || '';
    const colorB = b.color || '';
    const colorCompare = colorA.localeCompare(colorB);
    if (colorCompare !== 0) return colorCompare;

    const posA = getTaskImplicitPosition(a);
    const posB = getTaskImplicitPosition(b);
    if (posA !== posB) return posA - posB;
    return a.id.localeCompare(b.id);
  };

  const sortRecentlyAdded = (a: AppTask, b: AppTask) => {
    const timeA = a.completed ? (a.completedAt ?? a.createdAt ?? 0) : (a.createdAt ?? 0);
    const timeB = b.completed ? (b.completedAt ?? b.createdAt ?? 0) : (b.createdAt ?? 0);
    if (timeA !== timeB) return timeB - timeA;
    return a.id.localeCompare(b.id);
  };

  const priorityRank = (p: string | null | undefined) => {
    if (p === 'high') return 3;
    if (p === 'medium') return 2;
    if (p === 'low') return 1;
    return 0;
  };
  const sortAlphabetical = (a: AppTask, b: AppTask) => a.title.localeCompare(b.title);
  const sortPriority = (a: AppTask, b: AppTask) => {
    const diff = priorityRank(b.priority) - priorityRank(a.priority);
    if (diff !== 0) return diff;
    return sortAutomatic(a, b);
  };

  const getSorter = (colId: string) => {
    const mode = sortModes?.[colId] || 'manual';
    if (mode === 'automatic') return sortAutomatic;
    if (mode === 'recently_added') return sortRecentlyAdded;
    if (mode === 'priority') return sortPriority;
    if (mode === 'alphabetical') return sortAlphabetical;
    return sortManual;
  };

  const taskDeadline = (t: AppTask): string | null => {
    const dates = [t.dueDate, t.endDate].filter((d): d is string => !!d);
    return dates.length > 0 ? dates.sort()[0] : null;
  };

  return {
    todo:      tasks.filter(t => !t.completed && t.status !== 'in-progress' && (() => {
      const d = taskDeadline(t); return !d || d > today;
    })()).sort(getSorter('todo')),
    inProgress: tasks.filter(t => !t.completed && t.status === 'in-progress').sort(getSorter('inProgress')),
    today:     tasks.filter(t => !t.completed && t.status !== 'in-progress' && taskDeadline(t) === today).sort(getSorter('today')),
    overdue:   tasks.filter(t => !t.completed && t.status !== 'in-progress' && (() => {
      const d = taskDeadline(t); return !!d && d < today;
    })()).sort(getSorter('overdue')),
    completed: tasks.filter(t => t.completed).sort(getSorter('completed')),
  };
}

export function TrackerPage({ isLoading }: { isLoading?: boolean }) {
  const activeSpaceId = useStore(s => s.activeSpaceId);
  const trackerFilterTags = useStore(s => s.trackerFilterTags);
  const trackerFilterEntityIds = useStore(s => s.trackerFilterEntityIds);
  const setTrackerFilterEntityIds = useStore(s => s.setTrackerFilterEntityIds);
  const clearTrackerFilterEntityIds = useStore(s => s.clearTrackerFilterEntityIds);
  const setTrackerFilterTags = useStore(s => s.setTrackerFilterTags);
  const clearTrackerFilterTags = useStore(s => s.clearTrackerFilterTags);
  const openTaskPanel = useStore(s => s.openTaskPanel);
  const spaces = useStore(s => s.spaces);
  const entities = useStore(s => s.entities);
  const hiddenEntityIds = useStore(s => s.hiddenEntityIds);
  const allTasks = useStore(s => s.tasks);
  // Toolbar state: text query, priority filter, and the two anchored popups.
  const [query, setQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<Array<'high' | 'medium' | 'low'>>([]);
  const [sortOpen, setSortOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const sortPresence = usePopupPresence(sortOpen);
  const filterPresence = usePopupPresence(filterOpen);
  const sortBtnRef = useRef<HTMLButtonElement>(null);
  // Filter chips overflow like the tab strip: extras collapse into a "More" menu.
  const chipsWrapRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const [chipsAvail, setChipsAvail] = useState(0);
  const [chipWidths, setChipWidths] = useState<Record<string, number>>({});
  const [moreOpen, setMoreOpen] = useState(false);
  const morePresence = usePopupPresence(moreOpen);
  useEscapeClose(moreOpen, () => setMoreOpen(false));
  usePopupLayer(moreOpen, () => setMoreOpen(false));
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      const el = t as HTMLElement;
      if (!moreBtnRef.current?.contains(t) && !el.closest?.('[data-chips-more-menu]')) setMoreOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [moreOpen]);
  const filterBtnRef = useRef<HTMLButtonElement>(null);
  useEscapeClose(sortOpen, () => setSortOpen(false));
  useEscapeClose(filterOpen, () => setFilterOpen(false));
  usePopupLayer(sortOpen, () => setSortOpen(false));
  usePopupLayer(filterOpen, () => setFilterOpen(false));
  useEffect(() => {
    if (!sortOpen && !filterOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      const el = t as HTMLElement;
      if (sortOpen && !sortBtnRef.current?.contains(t) && !el.closest?.('[data-tracker-sort-menu]')) setSortOpen(false);
      if (filterOpen && !filterBtnRef.current?.contains(t) && !el.closest?.('[data-tracker-filter-menu]')) setFilterOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [sortOpen, filterOpen]);
  const tasks = useMemo(() => {
    // 1. Filter by global space (activeSpaceId)
    // If a task doesn't have a spaceId, or its spaceId no longer exists, show it in the current space.
    let rawTasks = allTasks.filter(t => {
      if (!t.spaceId) return true;
      return t.spaceId === activeSpaceId;
    });

    // 2. Filter by Workspace Entity (trackerFilterEntityIds)
    if (trackerFilterEntityIds.length > 0) {
      if (trackerFilterEntityIds.includes('__unsorted__')) {
        const state = useStore.getState();
        const entities = state.entities;
        const hiddenEntityIds = state.hiddenEntityIds;
        const spacesBaseIds = entities
          .filter(e => e.type === 'folder' && !e.parentId && (e.spaceId || 'ws-personal') === activeSpaceId && !hiddenEntityIds.includes(e.id))
          .map(e => e.id);
        rawTasks = rawTasks.filter(t => !t.entityId || !spacesBaseIds.includes(t.entityId));
      } else {
        rawTasks = rawTasks.filter(t => t.entityId && trackerFilterEntityIds.includes(t.entityId));
      }
    }

    // 3. Filter by Tags
    if (trackerFilterTags.length > 0) {
      rawTasks = rawTasks.filter(t => t.tag && trackerFilterTags.includes(t.tag));
    }

    // 4. Text query (title / description / tag)
    const q = query.trim().toLowerCase();
    if (q) {
      rawTasks = rawTasks.filter(t =>
        (t.title || '').toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q) ||
        (t.tag || '').toLowerCase().includes(q)
      );
    }

    // 5. Priority multi-select
    if (priorityFilter.length > 0) {
      rawTasks = rawTasks.filter(t => !!t.priority && priorityFilter.includes(t.priority));
    }

    // Defensive check: filter out null/undefined, tasks without a valid ID, and duplicates by ID
    const seen = new Set<string>();
    return rawTasks.filter((t): t is AppTask => {
      if (!t || typeof t !== 'object') return false;
      if (!t.id) return false;
      if (seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    });
  }, [allTasks, activeSpaceId, trackerFilterEntityIds, trackerFilterTags, query, priorityFilter]);
  const today = useMemo(() => new Date().toISOString().split('T')[0], []);

  const trackerColumnSortModes = useStore(s => s.trackerColumnSortModes);
  const setTrackerColumnSortMode = useStore(s => s.setTrackerColumnSortMode);

  // Derived columns from store — stable when tasks don't change
  const storeColumns = useMemo(
    () => buildColumns(tasks, today, trackerColumnSortModes),
    [tasks, today, trackerColumnSortModes]
  );

  type Drag = {
    taskId: string;
    height: number;
    // The destination column the cursor is currently over.
    destColumn: string | null;
    // Insertion index in the destination (against storeColumns before removal;
    // -1 = append). Used to commit on drop, incl. when dropping on the gap.
    destIndex: number;
    // The full-size moving gap is rendered AFTER this card id (null = before the
    // first card). The dragged card's own DOM node stays mounted but invisible
    // in its origin slot, so pragmatic-dnd never loses it (no remount).
    placeholderAfterTaskId: string | null;
    // Dedupe key so we only setState when the resolved destination changes.
    signature: string;
  };
  const [drag, setDrag] = useState<Drag | null>(null);
  // The task that just landed + a monotonic nonce. The nonce bumps every drop so
  // the settle animation restarts even on a rapid re-drop of the same card; it
  // clears after the animation so it doesn't replay on later re-renders.
  const [justDropped, setJustDropped] = useState<{ taskIds: string[]; nonce: number } | null>(null);
  const dropNonceRef = useRef(0);
  const dropAnimTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The board root, used to clear Safari's stuck `:hover` after a drop (below).
  const boardRef = useRef<HTMLDivElement>(null);
  // Board side offset: try 30px first (minimal) so the five columns still fit without a
  // horizontal scroll; if they scroll even at 30px, keep the roomier 40px.
  const boardScrollRef = useRef<HTMLDivElement>(null);
  const [boardOffset, setBoardOffset] = useState(40);
  // The dragged card's gap height is captured once on dragStart and cached
  // here so move handlers don't read 0 from the hidden element.
  const heightRef = useRef(0);
  // Where inside the card it was grabbed + the card's size, captured at
  // dragStart. Used to turn the cursor position into the dragged preview's
  // CENTER, so the gap follows where the card sits rather than the cursor.
  const grabRef = useRef({ offsetX: 0, offsetY: 0, width: 0, height: 0 });
  // Sync ref written directly inside the move handlers (not via setDrag).
  // onDrop always reads this — never stale React state from a delayed render.
  const dropPosRef = useRef<{ destColumn: string; destIndex: number } | null>(null);
  // The card's ORIGIN slot, captured at dragStart. When the cursor goes
  // off-board the gap returns here so what's shown matches what will commit
  // (a drop off-board lands back at origin).
  const originPosRef = useRef<{ destColumn: string; destIndex: number } | null>(null);
  // Per-frame geometry cache. Pointer events fire many times per frame; reading
  // getBoundingClientRect() on every card+column each time forces a synchronous
  // layout flush (reflow) per event — the main source of drag stutter. We
  // measure at most once per animation frame and reuse within the frame. A new
  // frame (or a re-render that may have shifted the cards) invalidates it, so it
  // never goes more than ~16ms stale and still tracks the moving gap/scroll.
  const geomCacheRef = useRef<{
    frameId: number;
    columns: { rects: ColumnRect[]; top: number; bottom: number };
    cardRects: Record<string, CardRect[]>;
  } | null>(null);
  // Bumped on each rAF so the cache knows when a fresh frame has started.
  const frameIdRef = useRef(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => { frameIdRef.current += 1; raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const freshGeomCache = () => {
    const c = geomCacheRef.current;
    if (c && c.frameId === frameIdRef.current) return c;
    const next = { frameId: frameIdRef.current, columns: readColumnsRaw(), cardRects: {} as Record<string, CardRect[]> };
    geomCacheRef.current = next;
    return next;
  };
  // Render store columns directly; the dragged card is invisible in place and
  // a separate moving gap is drawn at the destination. No optimistic reordering
  // → the dragged DOM node never unmounts mid-drag.
  const columns = storeColumns;

  // The status/date changes a task needs to belong to a given column.
  const columnUpdates = (destColumn: string, task?: AppTask): Partial<AppTask> => {
    const yesterday = (() => {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      return d.toISOString().split('T')[0];
    })();
    switch (destColumn) {
      case 'todo': {
        const userDueDate = task?.userDueDate || task?.dueDate;
        const restoredDate = (userDueDate && userDueDate > today) ? userDueDate : undefined;
        return { status: 'todo', dueDate: restoredDate, completed: false };
      }
      case 'inProgress': {
        const userDueDate = task?.userDueDate || task?.dueDate;
        return { status: 'in-progress', dueDate: userDueDate || undefined, completed: false };
      }
      case 'today':      return { status: 'todo', dueDate: today, completed: false };
      case 'overdue':    return { status: 'todo', dueDate: yesterday, completed: false };
      case 'completed':  return { completed: true };
      default:           return {};
    }
  };

  // Apply a committed drop to the store (mirrors the previous handleDragEnd).
  const commitDrop = (activeItemId: string, destColumn: string, destIndex: number) => {
    // If the destination column is not sorted manually, drop toggles it to manual (unless locked)
    const isLocked = useStore.getState().trackerColumnSortLocks?.[destColumn];
    if (trackerColumnSortModes[destColumn] !== 'manual' && !isLocked) {
      useStore.getState().setTrackerColumnSortMode(destColumn, 'manual');
    }

    const srcColumn = findContainer(activeItemId, storeColumns);
    const finalCols = computeFinalColumns(storeColumns, activeItemId, destColumn, destIndex);
    if (finalCols === storeColumns && srcColumn === destColumn) return; // no-op

    // Position the moved card strictly between its neighbours' EFFECTIVE
    // positions in the final order. Using effective positions (which honour
    // createdAt for never-dragged cards) is what makes a drop land on the right
    // side of an unpositioned neighbour — the old getOrGeneratePositions only
    // anchored on the raw `position` field and mis-placed such drops.
    const destTasks = finalCols[destColumn] ?? [];
    const movedIdx = destTasks.findIndex(t => t.id === activeItemId);
    const newPosition = positionForDrop(destTasks, activeItemId, movedIdx);

    const originalTask = allTasks.find(t => t.id === activeItemId);
    if (!originalTask) return;

    let updates: Partial<AppTask> = { position: newPosition };
    const columnChanged = srcColumn !== null && srcColumn !== destColumn;
    if (columnChanged) {
      updates = { ...updates, ...columnUpdates(destColumn, originalTask) };
    }

    const nextCompleted = updates.completed !== undefined ? updates.completed : originalTask.completed;
    const completedAt = nextCompleted
      ? (originalTask.completed ? originalTask.completedAt : Date.now())
      : undefined;
    const updatedTask: AppTask = { ...originalTask, ...updates, completedAt };

    const updatedCols: ColumnItems = { ...finalCols };
    updatedCols[destColumn] = updatedCols[destColumn].map(t =>
      t.id === activeItemId ? updatedTask : t
    );

    const orderedFilteredTasks: AppTask[] = [
      ...updatedCols.todo,
      ...updatedCols.inProgress,
      ...updatedCols.today,
      ...updatedCols.overdue,
      ...updatedCols.completed,
    ];
    const visibleTaskIds = new Set(orderedFilteredTasks.map(t => t.id));
    const otherTasks = allTasks.filter(t => !visibleTaskIds.has(t.id));
    useStore.setState({ tasks: [...orderedFilteredTasks, ...otherTasks] });
    
    // Always persist task status and position changes to the DB!
    useStore.getState().updateTask(activeItemId, updates);
  };

  // ─── Context-menu / keyboard moves (no drag) ──────────────────────────────

  // Move one or more tasks to the end of `destColumn`, preserving their relative
  // order, applying the column's status/date changes. Used by the context menu's
  // "Move to →" (works on a single task or the whole selection).
  const moveTasksToColumn = (ids: string[], destColumn: string) => {
    const isLocked = useStore.getState().trackerColumnSortLocks?.[destColumn];
    if (trackerColumnSortModes[destColumn] !== 'manual' && !isLocked) {
      useStore.getState().setTrackerColumnSortMode(destColumn, 'manual');
    }

    const moving = ids
      .map(id => allTasks.find(t => t.id === id))
      .filter((t): t is AppTask => !!t)
      // Keep them in their current visual order within the move.
      .sort((a, b) => getTaskImplicitPosition(a) - getTaskImplicitPosition(b));
    if (moving.length === 0) return;

    // Base position = just past the current max in the destination column.
    const destItems = (storeColumns[destColumn] ?? []).filter(t => !ids.includes(t.id));
    const maxPos = destItems.length
      ? Math.max(...destItems.map(getTaskImplicitPosition))
      : 0;
    const base = maxPos + 1000;

    moving.forEach((task, i) => {
      const updates: Partial<AppTask> = { ...columnUpdates(destColumn, task), position: base + i * 1000 };
      useStore.getState().updateTask(task.id, updates);
    });
    // The moved cards have landed; drop the selection so they aren't left
    // highlighted and stale in their new column.
    if (moving.length > 1) useStore.getState().clearTaskSelection();
  };

  // Move a single task one row up/down within its own column by swapping its
  // effective position with the adjacent neighbour.
  const moveTaskByOne = (id: string, dir: 'up' | 'down') => {
    const col = findContainer(id, storeColumns);
    if (!col) return;

    // If the column sorting is locked, moving up/down in the same column is disabled
    if (useStore.getState().trackerColumnSortLocks?.[col]) {
      return;
    }

    if (trackerColumnSortModes[col] !== 'manual') {
      useStore.getState().setTrackerColumnSortMode(col, 'manual');
    }

    const items = storeColumns[col] ?? [];
    const idx = items.findIndex(t => t.id === id);
    if (idx === -1) return;
    const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= items.length) return; // already at an edge
    const a = items[idx];
    const b = items[swapIdx];
    const posA = getTaskImplicitPosition(a);
    const posB = getTaskImplicitPosition(b);
    useStore.getState().updateTask(a.id, { position: posB });
    useStore.getState().updateTask(b.id, { position: posA });
  };

  type Resolved = { destColumn: string; destIndex: number } | null;

  // Read the rendered (non-hidden) card rects for a column, in DOM order. The
  // dragged card is `hidden` so it has no box and is naturally excluded.
  // Cached per frame (see freshGeomCache) so repeated pointer events within one
  // frame don't each force a layout flush.
  const columnCardRects = (destColumn: string): CardRect[] => {
    const cache = freshGeomCache();
    const hit = cache.cardRects[destColumn];
    if (hit) return hit;
    const rects = readCardRectsRaw(destColumn);
    cache.cardRects[destColumn] = rects;
    return rects;
  };

  const readCardRectsRaw = (destColumn: string): CardRect[] => {
    const container =
      typeof document !== 'undefined'
        ? document.querySelector<HTMLElement>(`[data-kanban-column="${destColumn}"]`)
        : null;
    if (!container) return [];
    return Array.from(container.querySelectorAll<HTMLElement>('[data-task-id]'))
      .map(el => {
        const r = el.getBoundingClientRect();
        return { id: el.dataset.taskId as string, top: r.top, bottom: r.bottom };
      })
      // Skip zero-height boxes (the hidden dragged card, if it ever reports one).
      .filter(r => r.bottom > r.top);
  };

  // Translate a pointer Y over a column into a pre-removal insertion index.
  // indexFromPointer works against the *rendered* (dragged-excluded) cards, so
  // we map its "insert before rendered card X" result back to X's index in the
  // full storeColumns array — the convention used by the rest of the pipeline.
  const columnIndexFromPointer = (destColumn: string, clientY: number): number => {
    const rects = columnCardRects(destColumn);
    const renderedIdx = indexFromPointer(clientY, rects);
    if (renderedIdx === -1) return -1; // genuinely below the last card → append
    const beforeId = rects[renderedIdx].id;
    const colItems = storeColumns[destColumn] ?? [];
    const idx = colItems.findIndex(t => t.id === beforeId);
    return idx === -1 ? -1 : idx;
  };

  // Horizontal span + shared vertical extent of the columns, cached per frame.
  const readColumns = (): { rects: ColumnRect[]; top: number; bottom: number } =>
    freshGeomCache().columns;

  // Horizontal span + shared vertical extent of the columns, read from the DOM.
  const readColumnsRaw = (): { rects: ColumnRect[]; top: number; bottom: number } => {
    if (typeof document === 'undefined') return { rects: [], top: 0, bottom: 0 };
    const els = Array.from(document.querySelectorAll<HTMLElement>('[data-kanban-column]'));
    const rects: ColumnRect[] = [];
    let top = Infinity;
    let bottom = -Infinity;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      rects.push({ id: el.dataset.kanbanColumn as string, left: r.left, right: r.right });
      top = Math.min(top, r.top);
      bottom = Math.max(bottom, r.bottom);
    }
    return { rects, top, bottom };
  };

  // Resolve the drop position from the dragged card's CENTER, not the cursor.
  // The cursor sits wherever the card was grabbed, so a card straddling two
  // columns would otherwise drop under the cursor's column instead of the one
  // it visually overlaps most. We reconstruct the preview's center from the
  // cursor + grab geometry, pick the column by center-X, and the slot by
  // center-Y proximity. destIndex is against storeColumns BEFORE removal.
  // Off the board on EITHER axis (X past the side columns, or Y above/below the
  // columns — e.g. the header strip) → null, so the caller restores origin.
  const resolvePosition = (taskId: string, clientX: number, clientY: number): Resolved => {
    const g = grabRef.current;
    const centerX = clientX + (g.width / 2 - g.offsetX);
    const centerY = clientY + (g.height / 2 - g.offsetY);
    const { rects, top, bottom } = readColumns();
    // Above or below the columns (header / page chrome) → off-board.
    if (centerY < top || centerY > bottom) return null;
    const destColumn = columnIdFromX(centerX, rects);
    if (!destColumn) return null;

    // Check lock
    const srcColumn = findContainer(taskId, storeColumns);
    const isLocked = useStore.getState().trackerColumnSortLocks?.[destColumn];
    if (isLocked && srcColumn === destColumn) {
      return null;
    }

    return { destColumn, destIndex: columnIndexFromPointer(destColumn, centerY) };
  };

  // The full-size gap sits AFTER the returned card id (null = before first
  // card). Computed against the destination column with the dragged card
  // removed, so the gap lands exactly where the card would drop.
  const gapAfterId = (taskId: string, destColumn: string, destIndex: number): string | null => {
    const srcColumn = findContainer(taskId, storeColumns);
    const destItems = (storeColumns[destColumn] ?? []).filter(t => t.id !== taskId);
    let insertAt = destIndex === -1 ? destItems.length : destIndex;
    // Same column, moving down: removal shifted indices left by one.
    if (srcColumn === destColumn && destIndex !== -1) {
      const srcIndex = (storeColumns[destColumn] ?? []).findIndex(t => t.id === taskId);
      if (srcIndex !== -1 && srcIndex < destIndex) insertAt = destIndex - 1;
    }
    insertAt = Math.max(0, Math.min(insertAt, destItems.length));
    return insertAt === 0 ? null : destItems[insertAt - 1].id;
  };

  // Commit a resolved position to both the sync ref (read by onDrop) and the
  // gap render state. When the cursor is off-board (`resolved === null`) we fall
  // back to the card's ORIGIN slot — so the gap shown always matches where a
  // drop will actually land (off-board drops return to origin). This keeps the
  // displayed drop-box and the committed position in sync; they previously
  // diverged (gap stuck at the last column, but the drop committed at origin).
  // Shared by onDrag (every move) and onDropTargetChange.
  const applyResolved = (taskId: string, resolved: Resolved) => {
    const target = resolved ?? originPosRef.current;
    if (!target) return;
    const { destColumn, destIndex } = target;
    const height = heightRef.current;
    dropPosRef.current = target;
    const gapAfter = gapAfterId(taskId, destColumn, destIndex);
    const signature = `${destColumn}:${destIndex}`;
    setDrag(d =>
      d && d.signature === signature
        ? d
        : {
            taskId,
            height,
            destColumn,
            destIndex,
            placeholderAfterTaskId: gapAfter,
            signature,
          }
    );
  };

  useEffect(() => {
    return monitorForElements({
      canMonitor: ({ source }) => source.data.type === 'task',
      onDragStart: ({ source, location }) => {
        // Make the whole window a "handled" drop surface for this drag. Without
        // this, releasing over the sidebar / empty space leaves the native drag
        // event unhandled and the browser plays its return-to-origin snapback
        // (the slow slide-back + fade) AND lets native text/element selection
        // highlight things mid-drag. Prevented here, stopped in onDrop.
        preventUnhandled.start();
        const taskId = source.data.taskId as string;
        const rect = (source.element as HTMLElement).getBoundingClientRect();
        heightRef.current = rect.height;
        // Capture where in the card it was grabbed + its size, so move handlers
        // can reconstruct the dragged preview's center from the cursor.
        const init = location.initial.input;
        grabRef.current = {
          offsetX: init.clientX - rect.left,
          offsetY: init.clientY - rect.top,
          width: rect.width,
          height: rect.height,
        };
        // Gap starts in the card's own column, in its own slot. This origin is
        // also where the gap returns (and the drop commits) when off-board.
        const destColumn = findContainer(taskId, storeColumns);
        const ownIndex = destColumn
          ? (storeColumns[destColumn] ?? []).findIndex(t => t.id === taskId)
          : -1;
        const fallbackColumn = destColumn ?? 'todo';
        originPosRef.current = { destColumn: fallbackColumn, destIndex: ownIndex };
        setDrag({
          taskId,
          height: rect.height,
          destColumn: fallbackColumn,
          destIndex: ownIndex,
          placeholderAfterTaskId: gapAfterId(taskId, fallbackColumn, ownIndex),
          signature: `${fallbackColumn}:${ownIndex}`,
        });
        dropPosRef.current = { destColumn: fallbackColumn, destIndex: ownIndex };
      },
      // Fires on EVERY pointer move — gives continuous proximity tracking so the
      // gap follows the dragged card's center without needing precise alignment.
      onDrag: ({ source, location }) => {
        const taskId = source.data.taskId as string;
        const resolved = resolvePosition(taskId, location.current.input.clientX, location.current.input.clientY);
        applyResolved(taskId, resolved);
      },
      onDropTargetChange: ({ source, location }) => {
        const taskId = source.data.taskId as string;
        const resolved = resolvePosition(taskId, location.current.input.clientX, location.current.input.clientY);
        applyResolved(taskId, resolved);
      },
      onDrop: ({ source }) => {
        // Stop intercepting window drag events now the drag is over.
        preventUnhandled.stop();
        const taskId = source.data.taskId as string;
        // Commit whatever the continuously-updated dropPosRef holds — it is the
        // SAME position the gap was showing (set by the last onDrag, geometry-
        // based). Do NOT gate on location.dropTargets: on a fast flick-drop the
        // browser can fire `drop` with an empty dropTargets list even while the
        // cursor is over a column, which previously skipped the commit and left
        // the card at origin (the "drops in initial place, not the box" bug).
        // Off-board drops are already handled: resolvePosition returned null and
        // dropPosRef fell back to origin, so commitDrop becomes a no-op there.
        const pos = dropPosRef.current;
        // The cards that just landed — the whole group on a group drag, else the
        // single grabbed card. Captured here so the settle plays on ALL of them
        // (and before moveTasksToColumn clears the selection).
        let landedIds = [taskId];
        if (pos) {
          const selected = useStore.getState().selectedTaskIds;
          // Group drag: dragging any card that is part of a multi-selection
          // moves the WHOLE selection to the drop column together (preserving
          // their order). Otherwise just the one grabbed card moves.
          if (selected.length > 1 && selected.includes(taskId)) {
            landedIds = [...selected];
            moveTasksToColumn(selected, pos.destColumn);
          } else {
            commitDrop(taskId, pos.destColumn, pos.destIndex);
          }
        }
        // Play the settle on EVERY drop — on a landing AND on an off-board drop
        // (where the card snaps back to origin) — for consistent feedback that
        // the drop was registered. On a group drop, every moved card settles.
        // Keep the class until the 0.7s color animation finishes (+ buffer),
        // else it gets cut off mid-fade.
        dropNonceRef.current += 1;
        setJustDropped({ taskIds: landedIds, nonce: dropNonceRef.current });
        if (dropAnimTimer.current) clearTimeout(dropAnimTimer.current);
        dropAnimTimer.current = setTimeout(() => setJustDropped(null), 800);
        setDrag(null);

        // Safari latches `:hover` onto whatever card lands under the stationary
        // cursor after the drop reorders the DOM, and never clears it until the
        // next real pointer move — leaving a card stuck with the hover fill.
        // Briefly disabling pointer-events on the board removes every element
        // from hit-testing, so Safari drops the stale :hover; restoring it next
        // frame re-evaluates hover against the real cursor position. (No-op in
        // Chrome, which clears :hover correctly on its own.)
        const board = boardRef.current;
        if (board) {
          board.style.pointerEvents = 'none';
          requestAnimationFrame(() => {
            requestAnimationFrame(() => { board.style.pointerEvents = ''; });
          });
        }
      },
    });
    // Closures read storeColumns/allTasks/today/activeSpaceId, so
    // re-subscribe when those change to avoid stale reads.
  }, [storeColumns, allTasks, today, activeSpaceId]);

  // Clear any pending drop-settle timer on unmount.
  useEffect(() => () => {
    if (dropAnimTimer.current) clearTimeout(dropAnimTimer.current);
  }, []);

  // Lock document body cursor to grabbing during task drag
  useEffect(() => {
    if (drag) {
      document.body.classList.add('is-dragging');
    } else {
      document.body.classList.remove('is-dragging');
    }
    return () => {
      document.body.classList.remove('is-dragging');
    };
  }, [drag]);

  // Workspace filter chips mirror the sidebar's Spaces tree: the folder-like workspace entities
  // visible in the active space (not the space switcher itself).
  const workspaceFilters = useMemo(() => {
    const effectiveSpaceId = activeSpaceId || 'ws-personal';
    const defaultSpace = spaces.find(s => s.isDefault);
    return entities.filter(e => {
      if (e.type !== 'folder' || e.parentId || hiddenEntityIds.includes(e.id) || e.brainOnly) return false;
      const entitySpaceId = e.spaceId || 'ws-personal';
      if (entitySpaceId === 'ws-personal') {
        return defaultSpace ? effectiveSpaceId === defaultSpace.id : effectiveSpaceId === 'ws-personal';
      }
      return entitySpaceId === effectiveSpaceId;
    });
  }, [entities, hiddenEntityIds, activeSpaceId, spaces]);

  useEffect(() => {
    const el = boardScrollRef.current;
    if (!el) return;
    const BOARD_COLS = 5 * 300 + 4 * 12; // column widths + gaps (KanbanColumn w-[300px], gap-3)
    const measure = () => setBoardOffset(el.clientWidth >= BOARD_COLS + 2 * 25 ? 25 : 40);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const CHIP_GAP = 6;
  type ChipItem = { key: string; label: string; icon?: typeof Flag; active: boolean; onClick: () => void; tag?: string };
  const chipItems: ChipItem[] = [];
  chipItems.push({
    key: '__all__', label: 'All', icon: LayoutGrid,
    active: trackerFilterEntityIds.length === 0 && trackerFilterTags.length === 0,
    onClick: () => { clearTrackerFilterEntityIds(); clearTrackerFilterTags(); },
  });
  if (workspaceFilters.length > 0) {
    for (const ws of [{ id: '__unsorted__', title: 'Unsorted', icon: undefined as string | undefined }, ...workspaceFilters]) {
      const active = trackerFilterEntityIds.length === 1 && trackerFilterEntityIds[0] === ws.id && trackerFilterTags.length === 0;
      chipItems.push({
        key: ws.id, label: ws.title,
        icon: ws.id === '__unsorted__' ? Inbox : getEntityIcon((ws as any).icon),
        active,
        onClick: () => {
          if (active) { clearTrackerFilterEntityIds(); clearTrackerFilterTags(); }
          else { clearTrackerFilterTags(); setTrackerFilterEntityIds([ws.id]); }
        },
      });
    }
  }
  for (const tag of trackerFilterTags) {
    chipItems.push({ key: `tag:${tag}`, label: tag, active: true, tag, onClick: () => setTrackerFilterTags(trackerFilterTags.filter(t => t !== tag)) });
  }

  useEffect(() => {
    const el = chipsWrapRef.current;
    if (!el) return;
    const measure = () => setChipsAvail(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = chipsWrapRef.current;
    if (!el) return;
    const next: Record<string, number> = {};
    el.querySelectorAll<HTMLElement>('[data-chip-measure]').forEach(n => {
      const key = n.getAttribute('data-chip-measure');
      if (key) next[key] = n.getBoundingClientRect().width;
    });
    setChipWidths(prev => {
      const pk = Object.keys(prev);
      const nk = Object.keys(next);
      if (pk.length === nk.length && pk.every(k => Math.abs((prev[k] ?? 0) - (next[k] ?? 0)) < 0.5)) return prev;
      return next;
    });
  });

  // Greedy fit: keep whole chips until they run out, then reserve space for the "More" chip.
  const MORE_W = 92;
  let visibleChipCount = chipItems.length;
  if (chipsAvail > 0 && chipItems.every(it => (chipWidths[it.key] ?? 0) > 0)) {
    const widths = chipItems.map(it => chipWidths[it.key] ?? 0);
    const total = widths.reduce((a, b) => a + b, 0) + CHIP_GAP * Math.max(0, chipItems.length - 1);
    if (total > chipsAvail) {
      const budget = Math.max(0, chipsAvail - MORE_W - CHIP_GAP);
      let used = 0;
      let count = 0;
      for (let i = 0; i < chipItems.length; i++) {
        const add = (count === 0 ? 0 : CHIP_GAP) + widths[i];
        if (used + add > budget) break;
        used += add;
        count += 1;
      }
      visibleChipCount = count; // 0 is fine: the More chip alone carries every filter
    }
  }
  const visibleChips = chipItems.slice(0, visibleChipCount);
  const hiddenChips = chipItems.slice(visibleChipCount);
  const renderChip = (it: ChipItem, measuring: boolean) => {
    const Icon = it.icon;
    const measureAttr = measuring ? { 'data-chip-measure': it.key } : {};
    if (it.tag) {
      return (
        <span key={it.key} {...measureAttr} className={cn(CHIP, CHIP_ON, 'gap-0.5 pl-2.5 pr-1')}>
          <span className="opacity-70">#</span>
          <span>{it.tag}</span>
          {!measuring && (
            <button
              type="button"
              aria-label={`Clear tag filter ${it.tag}`}
              onClick={it.onClick}
              className="chip-btn !text-white/80 hover:!bg-white/20 hover:!text-white"
            >
              <X className="block h-3.5 w-3.5" strokeWidth={2.5} />
            </button>
          )}
        </span>
      );
    }
    return (
      <button key={it.key} {...measureAttr} type="button" onClick={measuring ? undefined : it.onClick} className={cn(CHIP, it.active ? CHIP_ON : CHIP_OFF)}>
        {Icon ? <Icon className="h-3.5 w-3.5" strokeWidth={2} /> : null}
        {it.label}
      </button>
    );
  };

  // Tags present on the current board, for the Filters popup.
  const tagOptions = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) { const tag = t.tag?.trim(); if (tag) set.add(tag); }
    return [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [tasks]);

  // The Done column has its own default (recently added), so the toolbar's label reflects the
  // four active columns — they are what you look at while sorting.
  const activeSortModes = COLUMN_KEYS.filter(k => k !== 'completed').map(k => trackerColumnSortModes?.[k] || 'manual');
  const globalSort: SortMode | 'mixed' = activeSortModes.every(m => m === activeSortModes[0])
    ? (activeSortModes[0] as SortMode)
    : 'mixed';
  const applySortAll = (mode: SortMode) => {
    for (const key of COLUMN_KEYS) setTrackerColumnSortMode(key, mode);
  };
  const togglePriorityFilter = (p: 'high' | 'medium' | 'low') => {
    setPriorityFilter(prev => (prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p]));
  };
  const filterCount = priorityFilter.length + trackerFilterTags.length;

  return (
    <div
      ref={boardRef}
      className="flex-1 flex flex-col min-h-0 bg-[var(--color-background)] h-full overflow-hidden relative pt-6 pb-6"
      onClick={(e) => {
        // Click on empty board space (not on a card) clears the selection.
        if (
          useStore.getState().selectedTaskIds.length > 0 &&
          !(e.target as HTMLElement).closest('[data-task-id]')
        ) {
          useStore.getState().clearTaskSelection();
        }
      }}
    >
      {/* Page header — same pattern as Memory / Plugins: display title + one-line subtitle, blue primary on the right */}
      <header className="flex flex-wrap items-end justify-between gap-4 px-10 pb-4 shrink-0">
        <div className="min-w-0">
          <h1 className="font-display text-[30px] leading-[1.1] tracking-[-0.01em] text-[var(--bone-100)]">Tasks</h1>
          <p className="mt-1.5 text-[13.5px] leading-[1.5] text-[var(--bone-60)]">
            Everything on your plate — drag cards across columns to keep them moving.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openTaskPanel(generateId(), { entityId: trackerFilterEntityIds[0] && trackerFilterEntityIds[0] !== '__unsorted__' ? trackerFilterEntityIds[0] : undefined })}
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 btn-pop rounded-[8px] bg-[var(--brand-blue)] px-3 text-[13px] font-medium leading-none text-white transition-[background-color,filter] duration-150 ease-out hover:brightness-110"
        >
          <Plus className="h-4 w-4" strokeWidth={2} />
          New task
        </button>
      </header>

      {/* Toolbar: search · workspace filter chips · sort · filters */}
      <div className="flex items-center gap-2 px-10 pb-4 shrink-0 min-w-0">
        <SearchField
          size="sm"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search tasks…"
          aria-label="Search tasks"
          className="min-w-[92px] max-w-[220px] flex-1 shrink"
        />
        <div ref={chipsWrapRef} className="relative flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          {/* Offscreen copies give every chip its real width for the fit calculation. */}
          <div aria-hidden className="pointer-events-none invisible absolute left-0 top-0 flex h-0 gap-1.5 overflow-hidden whitespace-nowrap">
            {chipItems.map(it => renderChip(it, true))}
          </div>
          {visibleChips.map(it => renderChip(it, false))}
          {hiddenChips.length > 0 && (
            <button
              ref={moreBtnRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen(v => !v)}
              className={cn(CHIP, moreOpen ? CHIP_ON : CHIP_OFF)}
            >
              <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
              More
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--bone-10)] px-1 text-[11px] font-semibold leading-none">{hiddenChips.length}</span>
            </button>
          )}
        </div>
        <div className="ml-auto flex items-center gap-1.5 shrink-0">
          <button
            ref={sortBtnRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={sortOpen}
            onClick={() => setSortOpen(v => !v)}
            className={cn(CHIP, sortOpen ? CHIP_ON : CHIP_OFF)}
          >
            <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={2} />
            {globalSort === 'mixed' ? 'Sort: mixed' : `Sort: ${SORT_MODES.find(m => m.id === globalSort)?.label ?? 'Manual'}`}
            <ChevronDown className="h-3.5 w-3.5 opacity-70" strokeWidth={2} />
          </button>
          <button
            ref={filterBtnRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={filterOpen}
            onClick={() => setFilterOpen(v => !v)}
            className={cn(CHIP, filterOpen || filterCount > 0 ? CHIP_ON : CHIP_OFF)}
          >
            <ListFilter className="h-3.5 w-3.5" strokeWidth={2} />
            Filters
            {filterCount > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-white/25 px-1 text-[11px] font-semibold leading-none">{filterCount}</span>
            )}
            <ChevronDown className="h-3.5 w-3.5 opacity-70" strokeWidth={2} />
          </button>
        </div>
      </div>

      {/* Hidden filter chips popup ("More" in the tab strip's style) */}
      {morePresence.mounted && typeof document !== 'undefined' && createPortal(
        <div
          data-chips-more-menu
          data-popup-state={morePresence.state}
          data-popup-motion="drop"
          className="fixed flowr-menu z-[9999] w-[228px]"
          style={{
            top: (moreBtnRef.current?.getBoundingClientRect().bottom ?? 0) + 6,
            left: Math.max(8, (moreBtnRef.current?.getBoundingClientRect().left ?? 0)),
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <MenuSection>More filters</MenuSection>
          {hiddenChips.map(it => {
            const Icon = it.icon;
            const on = it.active;
            return (
              <button
                key={it.key}
                type="button"
                className="flowr-menu-item"
                onClick={() => { it.onClick(); setMoreOpen(false); }}
              >
                {Icon ? <Icon strokeWidth={2} /> : <span className="text-[var(--bone-50)]">#</span>}
                <span className="flex-1 truncate">{it.label}</span>
                {on && <Check className="flowr-menu-check" strokeWidth={2.4} />}
              </button>
            );
          })}
        </div>,
        document.body
      )}

      {/* Sort-all popup */}
      {sortPresence.mounted && typeof document !== 'undefined' && createPortal(
        <div
          data-tracker-sort-menu
          data-popup-state={sortPresence.state}
          data-popup-motion="drop"
          className="fixed flowr-menu z-[9999] w-[228px]"
          style={{
            top: (sortBtnRef.current?.getBoundingClientRect().bottom ?? 0) + 6,
            left: Math.max(8, (sortBtnRef.current?.getBoundingClientRect().right ?? 0) - 228),
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <MenuSection>Sort all columns</MenuSection>
          {SORT_MODES.map(m => {
            const Icon = m.icon;
            const on = globalSort === m.id;
            return (
              <button key={m.id} type="button" className="flowr-menu-item" onClick={() => { applySortAll(m.id); setSortOpen(false); }}>
                <Icon strokeWidth={2} />
                <span className="flex-1">{m.label}</span>
                {on && <Check className="flowr-menu-check" strokeWidth={2.4} />}
              </button>
            );
          })}
          <div className="flowr-menu-divider" />
          <div className="px-2.5 pb-1.5 text-[12px] leading-snug text-[var(--bone-50)]">
            A column header’s sort icon overrides just that column.
          </div>
        </div>,
        document.body
      )}

      {/* Filters popup: priority + tags */}
      {filterPresence.mounted && typeof document !== 'undefined' && createPortal(
        <div
          data-tracker-filter-menu
          data-popup-state={filterPresence.state}
          data-popup-motion="drop"
          className="fixed flowr-menu z-[9999] w-[232px]"
          style={{
            top: (filterBtnRef.current?.getBoundingClientRect().bottom ?? 0) + 6,
            left: Math.max(8, (filterBtnRef.current?.getBoundingClientRect().right ?? 0) - 232),
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <MenuSection>Priority</MenuSection>
          {PRIORITY_OPTIONS.map(p => {
            const Icon = p.icon;
            const on = priorityFilter.includes(p.id);
            return (
              <button key={p.id} type="button" className="flowr-menu-item" onClick={() => togglePriorityFilter(p.id)}>
                <Icon strokeWidth={2} />
                <span className="flex-1">{p.label}</span>
                {on && <Check className="flowr-menu-check" strokeWidth={2.4} />}
              </button>
            );
          })}
          <div className="flowr-menu-divider" />
          <MenuSection>Tag</MenuSection>
          {tagOptions.length === 0 ? (
            <div className="px-2.5 pb-1.5 text-[12px] leading-snug text-[var(--bone-50)]">No tags on this board yet.</div>
          ) : tagOptions.map(tag => {
            const on = trackerFilterTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                className="flowr-menu-item"
                onClick={() => setTrackerFilterTags(on ? trackerFilterTags.filter(t => t !== tag) : [...trackerFilterTags, tag])}
              >
                <span className="text-[var(--bone-50)]">#</span>
                <span className="flex-1 truncate">{tag}</span>
                {on && <Check className="flowr-menu-check" strokeWidth={2.4} />}
              </button>
            );
          })}
          {filterCount > 0 && (
            <>
              <div className="flowr-menu-divider" />
              <button type="button" className="flowr-menu-item" onClick={() => { setPriorityFilter([]); clearTrackerFilterTags(); }}>
                <X strokeWidth={2} />
                <span className="flex-1">Clear filters</span>
              </button>
            </>
          )}
        </div>,
        document.body
      )}
      <div ref={boardScrollRef} className="flex-1 overflow-x-auto min-h-0 pb-0">
        <div className="flex gap-3 h-full min-w-max">
            <div className="shrink-0" style={{ width: boardOffset - 12 }} />
            {COLUMN_KEYS.map((id) => {
              let title = '';
              switch (id) {
                case 'todo': title = 'To do'; break;
                case 'inProgress': title = 'In progress'; break;
                case 'today': title = 'Today'; break;
                case 'overdue': title = 'Overdue'; break;
                case 'completed': title = 'Done'; break;
                default: title = (id as string).charAt(0).toUpperCase() + (id as string).slice(1);
              }
              // The moving gap is drawn in whichever column the cursor is over.
              const gap = drag && drag.destColumn === id
                ? { afterTaskId: drag.placeholderAfterTaskId, height: drag.height }
                : null;
              return (
                <KanbanColumn
                  key={id}
                  id={id}
                  title={title}
                  tasks={columns[id]}
                  gap={gap}
                  activeDragId={drag?.taskId ?? null}
                  justDropped={justDropped}
                  isLoading={isLoading}
                />
              );
            })}
            <div className="shrink-0" style={{ width: boardOffset - 12 }} />
          </div>
        </div>
      <TaskContextMenu onMoveToColumn={moveTasksToColumn} onMoveByOne={moveTaskByOne} />
    </div>
  );
}
