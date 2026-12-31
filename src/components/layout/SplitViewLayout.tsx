"use client";

import { useRef, useState, useEffect, useCallback } from 'react';
import { cn } from '@/lib/utils';
import { useStore } from '@/data/store';
import { isPaneSurfaceId } from '@/data/paneStore';
import { EntityPageRenderer } from '@/components/EntityPageRenderer';
import { ColumnHeader } from './ColumnHeader';
import { ColumnPlaceholder } from './ColumnPlaceholder';
import { RightPane } from '@/components/pane/RightPane';
import { WorkspaceDock } from '@/components/pane/RightDock';
import { useChatStore } from '@/data/chatStore';
import { SurfaceProvider } from '@/components/layout/SurfaceContext';
import { OverlayScrollbar } from '@/components/tracker/OverlayScrollbar';
import { dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { isDesktop } from '@/lib/env';
import { splitLeftRange, SPLIT_MIN_PCT, SPLIT_MAX_PCT, clampSplitLeftPct } from '@/lib/splitLayout';
import { useSplitDragStore } from '@/data/splitDragStore';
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
      (!!leftEntity && (leftEntity.type === 'note' || leftEntity.type === 'canvas' || leftEntity.type === 'page')));
  // A wide main page (Memory, Dashboard, Plugins, Tasks) needs at least 50% of the split,
  // whichever column it sits in; shrinking that column into the red hide zone starts at 40%.
  // The persisted position is untouched, so returning to a note / browser / preview tab
  // animates back to the remembered size.
  const { min: minLeftPct, max: maxLeftPct, leftHideThreshold: leftHideThresholdPct, rightHideThreshold: rightHideThresholdPct } =
    splitLeftRange(splitViewLeftId, splitViewRightId);
  const clampLeftPct = (pct: number) => clampSplitLeftPct(pct, splitViewLeftId, splitViewRightId);
  // Locked column indicator: a subtle blue stroke around the whole column (no bottom fade).

  const splitViewPosition = useStore(s => s.splitViewPosition);
  const setSplitViewPosition = useStore(s => s.setSplitViewPosition);
  const setColumnEntity = useStore(s => s.setColumnEntity);
  const toggleSplitView = useStore(s => s.toggleSplitView);

  const isDesktopEnv = isDesktop();
  // Code-mode docks stack under the workspace (non-chat) column only — nothing in fullscreen.
  // Code docks follow the open session (Code tab/draft), never the legacy display setting.
  const codeMode = useChatStore(s => s.surface === 'code');
  const workspaceSide: 'left' | 'right' =
    splitViewLeftId === 'chat' ? 'right' : splitViewRightId === 'chat' ? 'left' : 'right';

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
        return entityType === 'note' || entityType === 'canvas' || entityType === 'folder' || entityType === 'main_page';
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
        return entityType === 'note' || entityType === 'canvas' || entityType === 'folder' || entityType === 'main_page';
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
    useSplitDragStore.getState().begin();
    document.documentElement.classList.add('flowr-pane-resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  // If the layout unmounts mid-drag (column hidden / split closed), never leave the drag store
  // stuck in "resizing" — headers would keep `transition: none`.
  useEffect(() => () => useSplitDragStore.getState().end(), []);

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
      // HeaderBar reads the same live position so the column headers move with the columns.
      useSplitDragStore.getState().move(pct, side);
      // Store keeps a valid persisted position for other consumers; the red hide zone and
      // release-to-fullscreen are driven by dragPct/hideSide above.
      setSplitViewPosition(Math.max(SPLIT_MIN_PCT, Math.min(SPLIT_MAX_PCT, pct)));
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
      useSplitDragStore.getState().end();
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
        setSplitViewPosition(Math.max(SPLIT_MIN_PCT, Math.min(SPLIT_MAX_PCT, pct)));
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
    <div className="flex-1 flex flex-col min-h-0 min-w-0">
    <div
      ref={containerRef}
      className={cn(
        "flex-1 flex flex-row relative min-h-0",
        isResizing && "select-none"
      )}
    >
      {/* ── Left Column wrapper (width + optional Plan dock under the workspace side) ── */}
      <div
        className="flex flex-col min-h-0 min-w-0"
        style={{
          width: `calc(${clampedPosition}% - ${isDesktopEnv ? '4px' : '0px'})`,
          // Smooth grow/shrink when the column switches between a wide main page and content.
          transition: isResizing ? 'none' : WIDTH_TRANSITION,
        }}
      >
      <div
        ref={leftColRef}
        onMouseDownCapture={(e) => { if ((e.target as HTMLElement).closest('[data-chat-history-trigger]')) return; useStore.getState().setSplitActiveColumn('left') }}
        className={cn(
          "flex flex-col flex-1 min-h-0 transition-colors duration-150 overflow-hidden relative",
          isDesktopEnv ? cn(
            "bg-[var(--app-background)] border rounded-2xl shadow-sm",
            columnDragOver === 'left' ? "border-[var(--bone-15)]" : "border-[var(--bone-10)]"
          ) : "bg-[var(--app-background)]"
        )}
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
      {codeMode && workspaceSide === 'left' ? <WorkspaceDock /> : null}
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

      {/* ── Right Column wrapper (flex-1 + optional Plan dock under the workspace side) ── */}
      <div className="flex flex-col flex-1 min-h-0 min-w-0">
      <div
        ref={rightColRef}
        onMouseDownCapture={(e) => { if ((e.target as HTMLElement).closest('[data-chat-history-trigger]')) return; useStore.getState().setSplitActiveColumn('right') }}
        className={cn(
          "flex flex-col flex-1 min-h-0 transition-colors duration-150 overflow-hidden relative",
          isDesktopEnv ? cn(
            "bg-[var(--app-background)] border rounded-2xl shadow-sm",
            columnDragOver === 'right' ? "border-[var(--bone-15)]" : "border-[var(--bone-10)]"
          ) : "bg-[var(--app-background)]"
        )}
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
      {codeMode && workspaceSide === 'right' ? <WorkspaceDock /> : null}
      </div>
    </div>
    </div>
    </SurfaceProvider>
  );
}

export default SplitViewLayout;