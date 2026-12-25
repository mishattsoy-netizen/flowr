"use client";

import { useRef, useState, useEffect, useCallback } from 'react';
import { cn } from '@/lib/utils';
import { useStore } from '@/data/store';
import { isPaneSurfaceId } from '@/data/paneStore';
import { EntityPageRenderer } from '@/components/EntityPageRenderer';
import { ColumnHeader } from './ColumnHeader';
import { ColumnPlaceholder } from './ColumnPlaceholder';
import { RightPane } from '@/components/pane/RightPane';
import { SurfaceProvider } from '@/components/layout/SurfaceContext';
import { OverlayScrollbar } from '@/components/tracker/OverlayScrollbar';
import { dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { isDesktop } from '@/lib/env';
const HIDE_THRESHOLD_PCT = 25;
const MIN_COLUMN_PCT = 30;
const MAX_COLUMN_PCT = 70;
// Main pages (Memory, Dashboard, Plugins, Tasks) need a wider workspace column in split view:
// 50% minimum, and the red hide zone starts at 40%. Chat and Browser keep the normal minimum.
const WIDE_MAIN_PAGE_IDS = new Set(['brain', 'dashboard', 'plugins', 'tracker']);
const WIDE_MAIN_PAGE_MIN_PCT = 50;
const WIDE_MAIN_PAGE_HIDE_THRESHOLD_PCT = 40;
const WIDTH_TRANSITION = 'width 240ms cubic-bezier(0.22, 1, 0.36, 1)';

export function SplitViewLayout() {
  const splitViewLeftId = useStore(s => s.splitViewLeftId);
  const splitViewRightId = useStore(s => s.splitViewRightId);
  const entities = useStore(s => s.entities);
  const leftEntity = splitViewLeftId ? entities.find((e) => e.id === splitViewLeftId) : undefined;
  const leftRenderable =
    !!splitViewLeftId &&
    splitViewLeftId !== 'launcher' &&
    (isPaneSurfaceId(splitViewLeftId) ||
      (!!leftEntity && (leftEntity.type === 'note' || leftEntity.type === 'canvas')));
  const splitViewLocked = useStore(s => s.splitViewLocked);
  // A wide main page (Memory, Dashboard, Plugins, Tasks) needs at least 50% of the split,
  // whichever column it sits in; shrinking that column into the red hide zone starts at 40%.
  // The persisted position is untouched, so returning to a note / browser / preview tab
  // animates back to the remembered size.
  const leftIsWideMainPage = !!splitViewLeftId && WIDE_MAIN_PAGE_IDS.has(splitViewLeftId);
  const rightIsWideMainPage = !!splitViewRightId && WIDE_MAIN_PAGE_IDS.has(splitViewRightId);
  const minLeftPct = leftIsWideMainPage ? WIDE_MAIN_PAGE_MIN_PCT : MIN_COLUMN_PCT;
  const maxLeftPct = rightIsWideMainPage ? 100 - WIDE_MAIN_PAGE_MIN_PCT : MAX_COLUMN_PCT;
  const leftHideThresholdPct = leftIsWideMainPage ? WIDE_MAIN_PAGE_HIDE_THRESHOLD_PCT : HIDE_THRESHOLD_PCT;
  const rightHideThresholdPct = rightIsWideMainPage ? WIDE_MAIN_PAGE_HIDE_THRESHOLD_PCT : HIDE_THRESHOLD_PCT;
  const clampLeftPct = (pct: number) => Math.max(minLeftPct, Math.min(Math.max(minLeftPct, maxLeftPct), pct));
  // Locked column indicator: a subtle blue stroke around the whole column (no bottom fade).
  const LOCKED_RING = 'inset 0 0 0 1px color-mix(in srgb, var(--brand-blue) 50%, transparent)';

  const splitViewPosition = useStore(s => s.splitViewPosition);
  const setSplitViewPosition = useStore(s => s.setSplitViewPosition);
  const setColumnEntity = useStore(s => s.setColumnEntity);
  const toggleSplitView = useStore(s => s.toggleSplitView);

  const isDesktopEnv = isDesktop();

  const containerRef = useRef<HTMLDivElement>(null);
  const leftColRef = useRef<HTMLDivElement>(null);
  const rightColRef = useRef<HTMLDivElement>(null);
  const isResizingRef = useRef(false);
  const [isResizing, setIsResizing] = useState(false);
  const [isDividerHovered, setIsDividerHovered] = useState(false);
  const dividerHoverTimer = useRef<NodeJS.Timeout | null>(null);
  /** Live drag position (0–100%) — may leave the 33/67 range to reach the hide zone. */
  const [dragPct, setDragPct] = useState<number | null>(null);
  /** Column that would be hidden if the divider is dropped now (red "Hide" zone). */
  const [hideSide, setHideSide] = useState<'left' | 'right' | null>(null);
  const dragPctRef = useRef<number | null>(null);
  const hideSideRef = useRef<'left' | 'right' | null>(null);
  
  const columnDragOver = useStore(s => s.columnDragOver);
  const setColumnDragOver = useStore(s => s.setColumnDragOver);

  // ── Drop targets for sidebar drag-and-drop ──
  useEffect(() => {
    const leftEl = leftColRef.current;
    const rightEl = rightColRef.current;
    if (!leftEl || !rightEl) return;

    const cleanupLeft = dropTargetForElements({
      element: leftEl,
      getData: () => ({ column: 'left' as const }),
      canDrop: ({ source }) => {
        const entityType = source.data.entityType as string | undefined;
        const id = source.data.id as string | undefined;
        return entityType === 'note' || entityType === 'canvas' || entityType === 'workspace' || entityType === 'folder' || entityType === 'main_page';
      },
      onDragEnter: () => setColumnDragOver('left'),
      onDragLeave: () => setColumnDragOver(null),
      onDrop: ({ source }) => {
        setColumnDragOver(null);
        const entityId = source.data.id as string;
        if (entityId) setColumnEntity('left', entityId);
      },
    });

    const cleanupRight = dropTargetForElements({
      element: rightEl,
      getData: () => ({ column: 'right' as const }),
      canDrop: ({ source }) => {
        const entityType = source.data.entityType as string | undefined;
        const id = source.data.id as string | undefined;
        return entityType === 'note' || entityType === 'canvas' || entityType === 'workspace' || entityType === 'folder' || entityType === 'main_page';
      },
      onDragEnter: () => setColumnDragOver('right'),
      onDragLeave: () => setColumnDragOver(null),
      onDrop: ({ source }) => {
        setColumnDragOver(null);
        const entityId = source.data.id as string;
        if (entityId) setColumnEntity('right', entityId);
      },
    });

    return () => {
      cleanupLeft();
      cleanupRight();
    };
  }, [setColumnEntity]);

  // ── Resize logic ──
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isResizingRef.current = true;
    setIsResizing(true);
    document.documentElement.classList.add('flowr-pane-resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizingRef.current) return;
      if (!containerRef.current) return;

      // No rAF gate: React/zustand batch per event, and rAF is paused when the window is
      // occluded/hidden (which would freeze the drag).
      const rect = containerRef.current.getBoundingClientRect();
      const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
      const pct = Math.max(0, Math.min(100, rawPct));
      const side: 'left' | 'right' | null =
        pct < leftHideThresholdPct
          ? 'left'
          : 100 - pct < rightHideThresholdPct
            ? 'right'
            : null;
      dragPctRef.current = pct;
      hideSideRef.current = side;
      setDragPct(pct);
      setHideSide(side);
      // Store keeps a valid persisted position for other consumers; the red hide zone and
      // release-to-fullscreen are driven by dragPct/hideSide above.
      setSplitViewPosition(Math.max(MIN_COLUMN_PCT, Math.min(MAX_COLUMN_PCT, pct)));
    };

    const stopResize = () => {
      if (!isResizingRef.current) return;

      const side = hideSideRef.current;
      const pct = dragPctRef.current;
      isResizingRef.current = false;
      dragPctRef.current = null;
      hideSideRef.current = null;
      setDragPct(null);
      setHideSide(null);
      setIsResizing(false);
      document.documentElement.classList.remove('flowr-pane-resizing');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      if (side) {
        // Dropped in the red "Hide" zone: hide that column and give the survivor full screen.
        const st = useStore.getState();
        st.setSplitActiveColumn(side === 'left' ? 'right' : 'left');
        toggleSplitView();
        return;
      }
      if (pct != null) {
        setSplitViewPosition(Math.max(MIN_COLUMN_PCT, Math.min(MAX_COLUMN_PCT, pct)));
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', stopResize);
    window.addEventListener('mouseleave', stopResize);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', stopResize);
      window.removeEventListener('mouseleave', stopResize);
    };
  }, [setSplitViewPosition, splitViewPosition, toggleSplitView, leftHideThresholdPct, rightHideThresholdPct, minLeftPct, maxLeftPct]);

  const clampedPosition = dragPct != null
    ? (hideSide ? dragPct : clampLeftPct(dragPct))
    : clampLeftPct(splitViewPosition);

  // Split view always renders both columns: a column without an entity shows the
  // placeholder (New Note / New Canvas + search + recents + drop hint) so you
  // can create or pick something for it, or drag a tree item straight onto it.
  return (
    <SurfaceProvider id="left">
    <div
      ref={containerRef}
      className={cn(
        "flex-1 flex flex-row relative min-h-0",
        isResizing && "select-none"
      )}
    >
      {/* ── Left Column ── */}
      <div
        ref={leftColRef}
        onMouseDownCapture={() => useStore.getState().setSplitActiveColumn('left')}
        className={cn(
          "flex flex-col h-full min-h-0 transition-colors duration-150 overflow-hidden relative",
          isDesktopEnv ? cn(
            "bg-[var(--app-background)] border rounded-2xl shadow-sm",
            columnDragOver === 'left' ? "border-[var(--bone-15)]" : "border-[var(--bone-10)]"
          ) : "bg-[var(--app-background)]"
        )}
        style={{
          width: `calc(${clampedPosition}% - ${isDesktopEnv ? '4px' : '0px'})`,
          // Smooth grow/shrink when the column switches between a wide main page and content.
          transition: isResizing ? 'none' : WIDTH_TRANSITION,
          ...(splitViewLocked === 'left' ? { boxShadow: LOCKED_RING } : null),
        }}
      >
        {columnDragOver === 'left' && (
          <div 
            className="absolute inset-x-0 bottom-0 bg-[var(--bone-5)] pointer-events-none z-50"
            style={{ top: isDesktopEnv ? 0 : 42 }}
          />
        )}
        {hideSide === 'left' && (
          <div
            className={cn("pointer-events-none absolute inset-0 z-40", isDesktopEnv && "rounded-2xl")}
            style={{
              background: 'color-mix(in srgb, var(--color-danger) 18%, transparent)',
              boxShadow: 'inset 0 0 0 1px var(--color-danger)',
            }}
          />
        )}
        {!isDesktopEnv && <ColumnHeader column="left" entityId={splitViewLeftId} />}
        {leftRenderable ? (
          splitViewLeftId === 'chat' || splitViewLeftId === 'browser' ? (
            <div className="flex-1 min-h-0 flex">
              <EntityPageRenderer entityId={splitViewLeftId} />
            </div>
          ) : (
            <OverlayScrollbar className="flex-1 min-h-0" thumbOffsetRight={0} thumbRightClass="right-0">
              <EntityPageRenderer entityId={splitViewLeftId} />
            </OverlayScrollbar>
          )
        ) : (
          <ColumnPlaceholder
            column="left"
            onOpenEntity={(entityId) => setColumnEntity('left', entityId)}
          />
        )}
      </div>

      {/* ── Divider ── */}
      <div
        onMouseDown={handleMouseDown}
        onPointerEnter={() => {
          dividerHoverTimer.current = setTimeout(() => setIsDividerHovered(true), 380);
        }}
        onPointerLeave={() => {
          if (dividerHoverTimer.current) clearTimeout(dividerHoverTimer.current);
          setIsDividerHovered(false);
        }}
        className={cn(
          "z-50 flex items-center justify-center transition-colors duration-200",
          (isDividerHovered || isResizing) && "cursor-col-resize",
          isDesktopEnv 
            ? "relative shrink-0 h-full w-2 bg-transparent" 
            : "absolute h-[calc(100%-42px)] bottom-0 w-[6px] bg-transparent"
        )}
        style={!isDesktopEnv ? { left: `calc(${clampedPosition}% - 3px)` } : undefined}
      >
        <div
          className="flowr-resizer-line"
          data-state={hideSide ? "danger" : isResizing ? "drag" : isDividerHovered || !isDesktopEnv ? "hover" : "idle"}
        />
        {hideSide && (
          <div
            className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-50 whitespace-nowrap rounded-full px-2 py-[3px] text-[11px] font-semibold leading-none text-white shadow-sm"
            style={{ background: 'var(--color-danger)' }}
          >
            Hide
          </div>
        )}
      </div>

      {/* ── Right Column ── */}
      <div
        ref={rightColRef}
        onMouseDownCapture={() => useStore.getState().setSplitActiveColumn('right')}
        className={cn(
          "flex flex-col h-full min-h-0 flex-1 transition-colors duration-150 overflow-hidden relative",
          isDesktopEnv ? cn(
            "bg-[var(--app-background)] border rounded-2xl shadow-sm",
            columnDragOver === 'right' ? "border-[var(--bone-15)]" : "border-[var(--bone-10)]"
          ) : "bg-[var(--app-background)]"
        )}
        style={splitViewLocked === 'right' ? { boxShadow: LOCKED_RING } : undefined}
      >
        {columnDragOver === 'right' && (
          <div 
            className="absolute inset-x-0 bottom-0 bg-[var(--bone-5)] pointer-events-none z-50"
            style={{ top: isDesktopEnv ? 0 : 42 }}
          />
        )}
        {hideSide === 'right' && (
          <div
            className={cn("pointer-events-none absolute inset-0 z-40", isDesktopEnv && "rounded-2xl")}
            style={{
              background: 'color-mix(in srgb, var(--color-danger) 18%, transparent)',
              boxShadow: 'inset 0 0 0 1px var(--color-danger)',
            }}
          />
        )}
        {!isDesktopEnv && <ColumnHeader column="right" entityId={splitViewRightId} />}
        <RightPane />
      </div>
    </div>
    </SurfaceProvider>
  );
}

export default SplitViewLayout;