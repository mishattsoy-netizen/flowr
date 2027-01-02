"use client";

import { useStore, generateId, generateTaskId } from '@/data/store';
import { Sidebar } from './Sidebar';
import { isDesktop } from '@/lib/env';
import { useAppReady } from '@/hooks/useAppReady';
import { HeaderBar } from './HeaderBar';
import { ContextMenu } from './ContextMenu';
import { VaultDialog } from '../modals/VaultDialog';
import { SettingsModal } from '../settings/SettingsModal';
import { DeleteConfirmModal } from '../modals/DeleteConfirmModal';
import { DeleteAllDataModal } from '../modals/DeleteAllDataModal';
import { DeleteVaultModal } from '../modals/DeleteVaultModal';
import { MoveToModal } from '../modals/MoveToModal';
import { RenameModal } from '../modals/RenameModal';
import { MediaViewerModal } from '../modals/MediaViewerModal';
import { SummaryPreviewModal } from '../modals/SummaryPreviewModal';
import { PdfExportModal } from '../modals/PdfExportModal';
import { PageShareModal } from '../modals/PageShareModal';
import { SplitViewLayout } from './SplitViewLayout';
import { useChatStore } from '@/data/chatStore';
import { hydrateFromVault } from '@/data/vaultSync';
import { parseDeepLink } from '@/lib/share/deepLink';
import { ErrorBoundary } from '../ui/ErrorBoundary';


import { TaskInspectorPanel } from '../tracker/TaskInspectorPanel';
import { CommandPalette } from './CommandPalette';
import { TabVisibilityGuard } from './TabVisibilityGuard';
import { isMainPageId } from '@/lib/headerTabs';
import { matchesShortcut } from '@/lib/shortcuts';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { SmoothScroll } from './SmoothScroll';
import { TooltipOverlayProvider } from './TooltipOverlayContext';
import { Tooltip } from './Tooltip';

// Left sidebar sizing: expanded mode is resizable; compact mode is a fixed icon strip.
const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 360;
const SIDEBAR_COMPACT_W = 64;
const clampSidebarWidth = (w: number) => Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w));
/** Width where the expanded layer is fully transparent and the compact rail fully visible. */
const SIDEBAR_MORPH_ZERO = SIDEBAR_COMPACT_W + (SIDEBAR_MIN - SIDEBAR_COMPACT_W) / 2; // 132
/** The card border eats 2px: the aside's real layout width is --sidebar-w − 2. */
const SIDEBAR_BORDER = 2;
/**
 * Write the drag/morph CSS variables: width, frozen expanded width (so the expanded layout never
 * reflows while collapsing) and the cross-fade opacities of the two layers.
 */
function writeSidebarCssVars(w: number) {
  const root = document.documentElement;
  root.style.setProperty('--sidebar-w', `${w}px`);
  root.style.setProperty('--sb-frozen-w', `${Math.max(SIDEBAR_MIN, w) - SIDEBAR_BORDER}px`);
  const t = Math.min(1, Math.max(0, (w - SIDEBAR_MORPH_ZERO) / (SIDEBAR_MIN - SIDEBAR_MORPH_ZERO)));
  root.style.setProperty('--sb-expanded-opacity', t.toFixed(3));
  root.style.setProperty('--sb-compact-opacity', (1 - t).toFixed(3));
}

export function Shell({ children, initialEntityId }: { children: React.ReactNode, initialEntityId?: string }) {
  const theme = useStore(state => state.theme);

  const modal = useStore(state => state.modal);
  const isSidebarCollapsed = useStore(state => state.isSidebarCollapsed);
  const isTabsHeaderVisible = useStore(state => state.isTabsHeaderVisible);
  const isSidebarPinned = useStore(state => state.isSidebarPinned);
  const toggleSidebar = useStore(state => state.toggleSidebar);
  const activeEntityId = useStore(state => state.activeEntityId);
  // Same hydration-safe resolution WorkspaceRouter uses (Round 1 Task 1) —
  // before hydration, activeEntityId is the store's un-hydrated default
  // ('dashboard'), not the real page, so HeaderBar's tab highlight needs this
  // too or it shows Home selected during every load regardless of real page.
  // NOTE: destructured as `shellStoreHydrated`, not `storeHydrated` — this
  // file already has an unrelated, unused local `const [storeHydrated, ...]
  // = useState(false)` a few lines below (harmless dead code, not part of
  // this task, do not touch it) and reusing the name would shadow/collide.
  const { storeHydrated: shellStoreHydrated } = useAppReady();
  const setActiveEntityId = useStore(state => state.setActiveEntityId);
  const setNavigationState = useStore(state => state.setNavigationState);
  const navigationHistory = useStore(state => state.navigationHistory);
  const historyIndex = useStore(state => state.historyIndex);
  const goBack = useStore(state => state.goBack);
  const goForward = useStore(state => state.goForward);
  const isTaskPanelOpen = useStore(state => state.isTaskPanelOpen);
  const toggleCommandPalette = useStore(state => state.toggleCommandPalette);
  const isInternalNavRef = useRef(false);
  const [isMounted, setIsMounted] = useState(false);
  const [storeHydrated, setStoreHydrated] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Strip ?guest from URL after guest entry bypass
  useEffect(() => {
    if (window.location.search.includes('guest=1')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // flowr:// deep links ("Open in Flowr" on a shared web page): import the shared page
  // into this vault as a new interactive page and open it in a tab.
  useEffect(() => {
    const api = (window as { flowrDesktop?: { onDeepLink?: (cb: (url: string) => void) => () => void } }).flowrDesktop;
    if (!api?.onDeepLink) return;
    const off = api.onDeepLink((raw) => {
      const link = parseDeepLink(raw);
      if (!link) return;
      void (async () => {
        try {
          const res = await fetch('/api/share/import', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ url: link.url }),
          });
          const j = (await res.json()) as { id?: string; error?: string };
          if (!res.ok || !j.id) throw new Error(j.error || 'Import failed');
          await hydrateFromVault().catch(() => {});
          const st = useStore.getState();
          st.addTab(j.id);
          st.setActiveEntityId(j.id, { keepTabs: true });
        } catch (err) {
          console.warn('[deep-link] import failed', err);
        }
      })();
    });
    return () => {
      try {
        off?.();
      } catch {
        /* ignore */
      }
    };
  }, []);

  // 1. Initial Hydration
  const { isReady: hasHydrated } = useAppReady();
  const [allowTransitions, setAllowTransitions] = useState(false);

  useEffect(() => {
    if (hasHydrated) {
      const timer = setTimeout(() => {
        setAllowTransitions(true);
        document.documentElement.classList.remove('preload');
      }, 200);
      return () => clearTimeout(timer);
    }
  }, [hasHydrated]);

  const modalKey = useMemo(() => {
    if (!modal) return 'none';
    const kind = modal.kind;
    const entityId = 'entityId' in modal ? modal.entityId : undefined;
    if (entityId) return `${kind}-${entityId}`;
    return kind;
  }, [modal]);



  // Global Keyboard Shortcuts for Navigation
  useEffect(() => {
    const handleNavigationShortcuts = (e: KeyboardEvent) => {
        if (e.altKey && e.key === 'ArrowLeft') {
          e.preventDefault();
          window.history.back();
        } else if (e.altKey && e.key === 'ArrowRight') {
          e.preventDefault();
          window.history.forward();
        } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'r') {
          e.preventDefault();
          window.location.reload();
        } else if (matchesShortcut(e, 'commandPalette')) {
          // Command palette (default Ctrl+Space on Windows/Linux, ⌘+Space on macOS — editable in Settings → Shortcuts).
          e.preventDefault();
          toggleCommandPalette();
        } else if (matchesShortcut(e, 'toggleSidebar')) {
          // Expanded ↔ compact sidebar (default Mod+\ — editable in Settings → Shortcuts).
          e.preventDefault();
          toggleSidebar();
        } else if (matchesShortcut(e, 'search')) {
          // Search = command palette in search mode.
          e.preventDefault();
          useStore.getState().setCommandPaletteOpen(true);
        } else if (matchesShortcut(e, 'settings')) {
          // Open settings (default Mod+Shift+, — same as Claude).
          e.preventDefault();
          useStore.getState().openModal({ kind: 'settings' });
        } else if (matchesShortcut(e, 'newNote') || matchesShortcut(e, 'newCanvas')) {
          e.preventDefault();
          const st = useStore.getState();
          const type = matchesShortcut(e, 'newNote') ? 'note' : 'canvas';
          const id = generateId();
          st.addEntity({
            id,
            title: `Untitled ${type === 'note' ? 'Note' : 'Design page'}`,
            type,
            parentId: null,
            lastModified: Date.now(),
          });
          st.setActiveEntityId(id);
        } else if (matchesShortcut(e, 'newTask')) {
          e.preventDefault();
          useStore.getState().openTaskPanel(generateTaskId());
        } else if (matchesShortcut(e, 'splitView')) {
          e.preventDefault();
          useStore.getState().toggleSplitView();
        } else if (matchesShortcut(e, 'aiChat')) {
          e.preventDefault();
          const st = useStore.getState();
          if (st.splitViewActive) st.exitSplitView();
          st.setActiveEntityId('chat');
        }
      };
    window.addEventListener('keydown', handleNavigationShortcuts);
    return () => window.removeEventListener('keydown', handleNavigationShortcuts);
  }, [toggleCommandPalette]);

  // Global Copy Event Interceptor: Enforces plain text copying to prevent custom styling and background colors from leaking
  useEffect(() => {
    const handleGlobalCopy = (e: ClipboardEvent) => {
      const selection = window.getSelection();
      if (selection && selection.toString()) {
        e.clipboardData?.setData('text/plain', selection.toString());
        e.preventDefault();
      }
    };
    document.addEventListener('copy', handleGlobalCopy);
    return () => document.removeEventListener('copy', handleGlobalCopy);
  }, []);

  // 2. Initial State & History Alignment
  useEffect(() => {
    if (!hasHydrated) return;

    const state = window.history.state;
    // Ensure the current active entity is pushed to history state so popstate works,
    // but do NOT read from it to override activeEntityId because Next.js might mess with it,
    // and we want to preserve the exact tab the user was on (from localStorage).
    if (!state || state.entityId !== activeEntityId) {
      window.history.replaceState({ ...state, entityId: activeEntityId, index: Date.now() }, '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasHydrated]);

  // 3. Browser Back/Forward (popstate)
  useEffect(() => {
    if (!hasHydrated) return;

    const onPopState = (e: PopStateEvent) => {
      const entityId = e.state?.entityId;
      if (entityId) {
        isInternalNavRef.current = true;
        setActiveEntityId(entityId);
        // Reset flag shortly after
        setTimeout(() => { isInternalNavRef.current = false; }, 50);
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [hasHydrated, setActiveEntityId]);

  // 4. Update History on App Navigation
  useEffect(() => {
    if (!hasHydrated) return;

    const currentState = window.history.state;
    if (activeEntityId && !isInternalNavRef.current && activeEntityId !== currentState?.entityId) {
      window.history.pushState({ entityId: activeEntityId, index: Date.now() }, '');
    }
  }, [activeEntityId, hasHydrated]);

  // Auto-collapse sidebar on mobile when activeEntityId changes
  useEffect(() => {
    if (isMobile && !isSidebarCollapsed) {
      toggleSidebar();
    }
  }, [activeEntityId, isMobile]);

  const sidebarWidth = useStore(state => state.sidebarWidth);
  const setSidebarWidth = useStore(state => state.setSidebarWidth);
  const taskPanelWidth = useStore(state => state.taskPanelWidth);
  const setTaskPanelWidth = useStore(state => state.setTaskPanelWidth);

  const splitViewActive = useStore(state => state.splitViewActive);
  // Chat settings (incl. the Chat/Code skin) load with the model label; do it in the shell so the
  // Code-mode docks are correct on any page right after a reload (ChatPage may not be mounted).
  useEffect(() => {
    void useChatStore.getState().loadModelLabel().catch(() => {});
  }, [])
  useEffect(() => {
    if (!hasHydrated) return;
    const st = useStore.getState();
    // Main pages / split-only pseudo entities never live in openTabIds.
    const cleaned = st.openTabIds.filter((id) => !isMainPageId(id) && id !== 'launcher');
    if (cleaned.length !== st.openTabIds.length) useStore.setState({ openTabIds: cleaned });
    if (splitViewActive) return;

    const eid = st.activeEntityId;
    const valid =
      !!eid &&
      (eid === 'dashboard' ||
        eid === 'chat' ||
        eid === 'tracker' ||
        eid === 'plugins' ||
        eid === 'brain' ||
        eid === 'routines' ||
        st.entities.some((e) => e.id === eid && (e.type === 'note' || e.type === 'canvas' || e.type === 'page')));
    if (valid) return;

    // Never leave fullscreen in the old "Select an item from the sidebar" state: fall back to
    // Dashboard (or the last document for split-only surfaces like browser/launcher).
    const docFallback = [...cleaned].reverse().find((id) =>
      st.entities.some((e) => e.id === id && (e.type === 'note' || e.type === 'canvas' || e.type === 'page')),
    );
    const fallback = eid === 'browser' || eid === 'launcher' ? (docFallback ?? 'dashboard') : 'dashboard';
    useStore.setState({
      activeEntityId: fallback,
      activeTabId: cleaned.includes(fallback) ? fallback : null,
    });
  }, [hasHydrated, splitViewActive, activeEntityId]);

  // Sync --sidebar-w CSS var on <html> when sidebar width/collapse changes
  useLayoutEffect(() => {
    const existing = document.documentElement.style.getPropertyValue('--sidebar-w');
    if (existing && !hasHydrated) return;

    let w: number;
    if (hasHydrated) {
      // Expanded = resizable width; compact = fixed icon strip (64px) on every platform.
      w = isSidebarCollapsed ? SIDEBAR_COMPACT_W : clampSidebarWidth(sidebarWidth);
    } else {
      // Fallback: read localStorage directly when script didn't set it
      try {
        const str = localStorage.getItem('flowr-storage');
        if (str) {
          const state = JSON.parse(str).state;
          if (state.isSidebarCollapsed) w = 0;
          else if (state.sidebarWidth != null) w = clampSidebarWidth(state.sidebarWidth);
          else w = 280;
        } else {
          w = 280;
        }
      } catch { w = 280; }
    }
    document.documentElement.style.setProperty('--sidebar-w', w + 'px');
  }, [isSidebarCollapsed, sidebarWidth, hasHydrated]);

  const isResizingLeftRef = useRef(false);
  const isResizingRightRef = useRef(false);
  const [isResizingLeft, setIsResizingLeft] = useState(false);
  const [isResizingRight, setIsResizingRight] = useState(false);
  const [isLeftHovered, setIsLeftHovered] = useState(false);
  const [isRightHovered, setIsRightHovered] = useState(false);
  const leftHoverTimer = useRef<NodeJS.Timeout | null>(null);
  const rightHoverTimer = useRef<NodeJS.Timeout | null>(null);
  /** Width being dragged (committed to the store on mouseup — not per mousemove). */
  const pendingLeftWidthRef = useRef<number | null>(null);
  const lastLeftDragWidthRef = useRef<number>(SIDEBAR_MIN);
  const morphSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** True while dragging + settling + toggle animation: Sidebar renders both layers. */
  const [isSidebarMorphing, setIsSidebarMorphing] = useState(false);
  const prevCollapsedRef = useRef(useStore.getState().isSidebarCollapsed);
  /** Set when the drag settle commits the collapsed state itself (skip the toggle animation). */
  const skipToggleMorphRef = useRef(false);

  // Toggle-driven collapse/expand (button, shortcut, command palette) replays exactly the same
  // morph the drag uses: expanded layer fades/slides while the compact rail fades/scales in.
  useLayoutEffect(() => {
    const prev = prevCollapsedRef.current;
    prevCollapsedRef.current = isSidebarCollapsed;
    if (prev === isSidebarCollapsed) return;
    if (isResizingLeftRef.current || skipToggleMorphRef.current) {
      skipToggleMorphRef.current = false;
      return;
    }
    const root = document.documentElement;
    if (morphSettleTimerRef.current) {
      clearTimeout(morphSettleTimerRef.current);
      morphSettleTimerRef.current = null;
    }
    root.classList.remove('sidebar-settling');
    const targetCollapsed = isSidebarCollapsed;
    const st = useStore.getState();
    const targetW = targetCollapsed ? SIDEBAR_COMPACT_W : clampSidebarWidth(st.sidebarWidth);
    const settle = () => {
      if (!targetCollapsed) root.style.setProperty('--sb-frozen-w', `${targetW - SIDEBAR_BORDER}px`);
      root.style.setProperty('--sidebar-w', `${targetW}px`);
      root.style.setProperty('--sb-expanded-opacity', targetCollapsed ? '0' : '1');
      root.style.setProperty('--sb-compact-opacity', targetCollapsed ? '1' : '0');
      root.classList.add('sidebar-settling');
      if (morphSettleTimerRef.current) clearTimeout(morphSettleTimerRef.current);
      morphSettleTimerRef.current = setTimeout(() => {
        morphSettleTimerRef.current = null;
        root.classList.remove('sidebar-settling');
        setIsSidebarMorphing(false);
      }, 260);
    };
    if (isSidebarMorphing) {
      // Reversal mid-animation: just glide to the new target.
      settle();
      return;
    }
    // Begin from the previous visual state, then transition to the target on a later frame.
    const startW = prev ? SIDEBAR_COMPACT_W : clampSidebarWidth(st.sidebarWidth);
    writeSidebarCssVars(startW);
    root.style.setProperty('--sidebar-w', `${startW}px`);
    setIsSidebarMorphing(true);
    // Let the start values commit, then glide to the target.
    setTimeout(settle, 20);
  }, [isSidebarCollapsed, isSidebarMorphing]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      // Update directly (no rAF gate): React/zustand coalesce updates, and rAF is paused
      // in hidden/occluded windows, which would freeze resizing.
      if (isResizingLeftRef.current) {
        // Continuous drag: width follows the cursor from the compact strip (64) up to 460.
        // Between 132 and 200 the expanded layer fades out while the compact rail fades in —
        // the store mode is only committed on release (after a short settle animation).
        const w = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_COMPACT_W, e.clientX - 8));
        lastLeftDragWidthRef.current = w;
        writeSidebarCssVars(w);
      }
      if (isResizingRightRef.current) {
        setTaskPanelWidth(Math.min(Math.max(window.innerWidth - e.clientX, 400), 500));
      }
    };

    const stopResize = () => {
      const wasLeft = isResizingLeftRef.current;
      const wasRight = isResizingRightRef.current;
      if (!wasLeft && !wasRight) return;
      isResizingLeftRef.current = false;
      isResizingRightRef.current = false;
      setIsResizingLeft(false);
      setIsResizingRight(false);
      document.documentElement.classList.remove('flowr-pane-resizing');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      if (wasLeft) {
        const w = lastLeftDragWidthRef.current;
        const targetCollapsed = w < SIDEBAR_MORPH_ZERO;
        const targetW = targetCollapsed ? SIDEBAR_COMPACT_W : clampSidebarWidth(w);
        skipToggleMorphRef.current = true;
        useStore.setState({ isSidebarCollapsed: targetCollapsed });
        if (!targetCollapsed) setSidebarWidth(clampSidebarWidth(w));
        // Settle: width, layer opacity and layer transforms all animate via CSS transitions
        // (html.sidebar-settling rule) while the morph overlay stays mounted, then we hand over
        // to the normal expanded/compact render.
        const root = document.documentElement;
        if (!targetCollapsed) root.style.setProperty('--sb-frozen-w', `${targetW - SIDEBAR_BORDER}px`);
        root.style.setProperty('--sidebar-w', `${targetW}px`);
        root.style.setProperty('--sb-expanded-opacity', targetCollapsed ? '0' : '1');
        root.style.setProperty('--sb-compact-opacity', targetCollapsed ? '1' : '0');
        root.classList.add('sidebar-settling');
        if (morphSettleTimerRef.current) clearTimeout(morphSettleTimerRef.current);
        morphSettleTimerRef.current = setTimeout(() => {
          morphSettleTimerRef.current = null;
          root.classList.remove('sidebar-settling');
          setIsSidebarMorphing(false);
        }, 250);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', stopResize);
    window.addEventListener('mouseleave', stopResize);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', stopResize);
      window.removeEventListener('mouseleave', stopResize);
      if (leftHoverTimer.current) clearTimeout(leftHoverTimer.current);
      if (rightHoverTimer.current) clearTimeout(rightHoverTimer.current);
      if (morphSettleTimerRef.current) clearTimeout(morphSettleTimerRef.current);
    };
  }, [setSidebarWidth, setTaskPanelWidth]);

  const shellClass = "h-screen w-full overflow-hidden bg-background text-foreground";

  const currentAiSidebarWidth = hasHydrated ? Math.min(taskPanelWidth, 500) : 400;
  const isTaskPanelVisible = !isMobile && isTaskPanelOpen && !splitViewActive;
  // Task panel and AI panel share the same width ΓÇö no jump when switching
  const currentRightPanelWidth = currentAiSidebarWidth;
  const currentSidebarCollapsed = isSidebarCollapsed;

  const leftWidth = currentSidebarCollapsed ? SIDEBAR_COMPACT_W : clampSidebarWidth(sidebarWidth);
  const rightWidth = isTaskPanelVisible ? currentRightPanelWidth : 0;

  // Keep panel content visible for the full duration of the slide-out animation.
  // Without this, visibility:hidden fires instantly on close while max-width is still animating.
  const [isTaskPanelContentVisible, setIsTaskPanelContentVisible] = useState(false);
  const taskPanelCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (isTaskPanelVisible) {
      if (taskPanelCloseTimer.current) clearTimeout(taskPanelCloseTimer.current);
      setIsTaskPanelContentVisible(true);
    } else {
      taskPanelCloseTimer.current = setTimeout(() => setIsTaskPanelContentVisible(false), 310);
    }
    return () => { if (taskPanelCloseTimer.current) clearTimeout(taskPanelCloseTimer.current); };
  }, [isTaskPanelVisible]);

  return (
    <TooltipOverlayProvider>
      <div
        className={cn(
          shellClass,
          "shell-container",
          "flex flex-col",
          !allowTransitions && "preload",
          currentSidebarCollapsed ? "sidebar-collapsed" : "sidebar-expanded",
          (isResizingLeft || isResizingRight) && "resizing-active"
        )}
        style={{
          transition: 'none'
        } as React.CSSProperties}
      >
        <SmoothScroll />
        {/* Mobile Sidebar Backdrop */}
        {!currentSidebarCollapsed && (
          <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40 md:hidden cursor-pointer" onClick={toggleSidebar} />
        )}

        {/* Global Desktop Header */}
        {isDesktop() && (
          <HeaderBar leftWidth={leftWidth} rightWidth={rightWidth} resolvedEntityId={shellStoreHydrated ? (activeEntityId ?? 'dashboard') : (initialEntityId ?? 'dashboard')} />
        )}

        {/* Middle Layout (Sidebar + Main + AI Sidebar) */}
        <div className={cn(
          "flex-1 flex flex-row overflow-hidden relative w-full min-h-0",
          isDesktop() && "px-2 pb-2 gap-2 bg-[var(--app-dark)]"
        )}>
          {/* 1. Left Sidebar Section */}
          <div
            data-sidebar-shell
            className={cn(
              "h-full min-w-0 min-h-0 shrink-0 flex flex-row relative",
              (!currentSidebarCollapsed || !isTabsHeaderVisible) && !isDesktop() && "border-r border-[var(--bone-10)]",
              isMobile
                ? (currentSidebarCollapsed ? "hidden" : "fixed inset-y-0 left-0 z-50")
                : "flex"
            )}
            style={isMobile ? undefined : {
              width: 'var(--sidebar-w, 280px)',
              maxWidth: (currentSidebarCollapsed && !isSidebarMorphing) ? `${SIDEBAR_COMPACT_W}px` : 'var(--sidebar-w, 280px)',
              transition: isResizingLeft ? 'none' : 'width 200ms cubic-bezier(.2,.75,.25,1), max-width 200ms cubic-bezier(.2,.75,.25,1)',
            }}
          >
            <div className={cn(
              "relative h-full w-full overflow-hidden",
              isDesktop() && "bg-sidebar border border-[var(--bone-10)] rounded-2xl shadow-sm"
            )}>
              <div className="h-full">
                <ErrorBoundary label="sidebar" resetKey={activeEntityId ?? 'dashboard'}>
                  <Sidebar initialEntityId={initialEntityId} resizing={isSidebarMorphing} />
                </ErrorBoundary>
              </div>
            </div>

            {/* Left Resizer Handle — drag to resize; drag in to snap into the compact strip, drag out to expand */}
            {!isMobile && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize sidebar"
                aria-valuenow={leftWidth}
                aria-valuemin={SIDEBAR_MIN}
                aria-valuemax={SIDEBAR_MAX}
                onMouseDown={(e) => {
                  e.preventDefault();
                  const root = document.documentElement;
                  if (morphSettleTimerRef.current) {
                    clearTimeout(morphSettleTimerRef.current);
                    morphSettleTimerRef.current = null;
                  }
                  root.classList.remove('sidebar-settling');
                  const st = useStore.getState();
                  const startW = st.isSidebarCollapsed ? SIDEBAR_COMPACT_W : clampSidebarWidth(st.sidebarWidth);
                  lastLeftDragWidthRef.current = startW;
                  writeSidebarCssVars(startW);
                  setIsSidebarMorphing(true);
                  isResizingLeftRef.current = true;
                  setIsResizingLeft(true);
                  document.documentElement.classList.add('flowr-pane-resizing');
                  document.body.style.cursor = 'col-resize';
                  document.body.style.userSelect = 'none';
                }}
                onPointerEnter={() => {
                  leftHoverTimer.current = setTimeout(() => setIsLeftHovered(true), 380);
                }}
                onPointerLeave={() => {
                  if (leftHoverTimer.current) clearTimeout(leftHoverTimer.current);
                  setIsLeftHovered(false);
                }}
                className={cn(
                  "group/resizer hidden md:block w-2.5 h-full absolute -right-[9px] top-0 z-50",
                  (isLeftHovered || isResizingLeft) && "cursor-col-resize"
                )}
              >
                <div
                  className="flowr-resizer-line"
                  data-state={isResizingLeft ? "drag" : isLeftHovered ? "hover" : "idle"}
                />
              </div>
            )}
          </div>

          {/* 2. Main Content + Right AI Sidebar Wrapper */}
          <div className={cn("flex-1 flex flex-row overflow-hidden relative min-w-0 h-full", isDesktop() && "gap-2")}>
            {/* Workspace column: the workspace cell (chat/columns/page) on top, dock rows beneath it
                (Plan & Tasks directly under the cell, Terminal at the very bottom) — Code mode only. */}
            <div className="flex-1 flex flex-col min-h-0 min-w-0 h-full">
            {/* Workspace cell */}
            <div className={cn(
              "flex-1 flex flex-col min-h-0 overflow-hidden relative min-w-0",
              isDesktop() && !splitViewActive && "bg-[var(--app-background)] border border-[var(--bone-10)] rounded-2xl shadow-sm"
            )}>
              {splitViewActive ? (
                <ErrorBoundary label="split view" resetKey={activeEntityId ?? 'dashboard'}>
                  <SplitViewLayout />
                </ErrorBoundary>
              ) : (
                <>
                  {!isDesktop() && <HeaderBar resolvedEntityId={shellStoreHydrated ? (activeEntityId ?? 'dashboard') : (initialEntityId ?? 'dashboard')} />}
                  <main className="flex-1 flex flex-col overflow-hidden relative min-h-0">
                    <ErrorBoundary label="page" resetKey={activeEntityId ?? 'dashboard'}>
                      {children}
                    </ErrorBoundary>
                  </main>
                </>
              )}
            </div>
            </div>

            {/* Right Resizer Handle */}
            {!isMobile && isTaskPanelVisible && (
              <div
                onMouseDown={() => {
                  isResizingRightRef.current = true;
                  setIsResizingRight(true);
                  document.documentElement.classList.add('flowr-pane-resizing');
                  document.body.style.cursor = 'col-resize';
                  document.body.style.userSelect = 'none';
                }}
                onPointerEnter={() => {
                  rightHoverTimer.current = setTimeout(() => setIsRightHovered(true), 380);
                }}
                onPointerLeave={() => {
                  if (rightHoverTimer.current) clearTimeout(rightHoverTimer.current);
                  setIsRightHovered(false);
                }}
                className={cn(
                  "w-2 h-full absolute left-0 z-50 transition-colors duration-200",
                  (isRightHovered || isResizingRight) && "cursor-col-resize"
                )}
                style={{
                  // 8px gap between the main card and the right panel: handle (w-2) left edge sits
                  // at the gap start so its centred line is exactly in the middle of the gap.
                  left: `calc(100% - ${currentRightPanelWidth}px - 8px)`,
                  pointerEvents: 'auto'
                }}
              >
                <div
                  className="flowr-resizer-line"
                  data-state={isResizingRight ? "drag" : isRightHovered ? "hover" : "idle"}
                />
              </div>
            )}

            {/* Right Panel ΓÇö single flex shrink-0 element, max-width animated.
                overflow-hidden clips content as the panel opens/closes so the
                left edge and content always move as one unit. */}
            <div
              className={cn(
                isMobile
                  ? (isTaskPanelVisible ? "fixed inset-y-0 right-0 z-50 w-[85vw] max-w-[400px] flex flex-col bg-sidebar" : "hidden")
                  : "h-full shrink-0 overflow-hidden"
              )}
              style={!isMobile ? {
                width: isTaskPanelVisible ? `${currentRightPanelWidth}px` : '0px',
                transition: (isResizingRight || isResizingLeft) ? 'none' : 'width 300ms cubic-bezier(0.4, 0, 0.2, 1)',
              } : undefined}
            >
              <div className={cn(
                "h-full",
                !isDesktop() && isTaskPanelVisible && "bg-sidebar border-l border-[var(--bone-10)]",
                isDesktop() && "bg-sidebar border border-[var(--bone-10)] rounded-2xl shadow-sm overflow-hidden"
              )} style={{ width: `${currentRightPanelWidth}px` }}>
                <div className="relative h-full w-full">
                  <div className="absolute inset-0" style={{ visibility: isTaskPanelContentVisible ? 'visible' : 'hidden' }}>
                    <TaskInspectorPanel />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div> {/* End Middle Layout */}

        {/* Global overlays */}
        <ContextMenu />
        <DeleteConfirmModal key={modal?.kind === 'deleteConfirm' ? modalKey : 'delete-none'} />
        <DeleteAllDataModal key={modal?.kind === 'deleteAllDataConfirm' ? modalKey : 'delete-all-none'} />
        <DeleteVaultModal key={modal?.kind === 'deleteVaultConfirm' ? modalKey : 'delete-vault-none'} />
        <MoveToModal key={modal?.kind === 'moveTo' ? modalKey : 'move-none'} />
        <RenameModal key={modal?.kind === 'rename' ? modalKey : 'rename-none'} />
        {modal?.kind === 'pdfExport' && <PdfExportModal key={modalKey} />}
        {modal?.kind === 'pageShare' && <PageShareModal key={modalKey} />}
        <MediaViewerModal key="media-viewer" />
        <VaultDialog key={modal?.kind === 'newVault' || modal?.kind === 'addVault' ? modalKey : 'vault-none'} />
        <SettingsModal key={modal?.kind === 'settings' ? `settings-${modal.tab ?? ''}` : 'settings-none'} />
        <SummaryPreviewModal key="summary-preview" />
        <CommandPalette key="command-palette" />
        <TabVisibilityGuard />





      </div>
    </TooltipOverlayProvider>
  );
}


