'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { ChevronLeft, ChevronRight, Layers, Maximize2, Minimize2, PanelRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip } from '@/components/layout/Tooltip';
import { useCanvasEditorApi, useEditor } from './CanvasEditorContext';
import { railPlacement, shellModeForWidth, shouldAutoCollapse, type ShellMode } from '@/lib/canvas/shellLayout';

/**
 * Canvas shell (S2) — the docked workspace around a board.
 *
 *   ┌ top bar: pages chip · status/actions · focus toggle ────────┐
 *   │ Layers rail │            stage (canvas)            │ Inspector │
 *   └──────────────┴──────────────────────────────────────┴───────────┘
 *
 * Rails are docked columns (they never cover the artboard while closed or docked); collapsed
 * rails shrink to a 40px strip; in narrow containers an opened rail floats over the stage.
 * Sizing is driven by the shell's own width via ResizeObserver (container query), so a canvas
 * tab in a 600px column behaves like a narrow window. Rail widths/collapse/focus live in the
 * per-canvas editor store.
 */

interface CanvasShellProps {
  /** Expands in the left rail (Layers panel, embedded variant). */
  layers: ReactNode;
  /** Expands in the right rail (Inspector panel, embedded variant). */
  inspector: ReactNode;
  /** Top bar, left cluster (pages chip). */
  topLeft?: ReactNode;
  /** Top bar, right cluster before the focus toggle (save state, snapping, export, copy). */
  topRight?: ReactNode;
  /** In-flow notice above the top bar (remote-changed banner) — never covers the canvas. */
  banner?: ReactNode;
  /** The stage: the canvas surface + its in-stage overlays/toolbar. */
  children: ReactNode;
}

/** Shared style for 28px icon buttons in the canvas top bar. */
export function canvasTopbarBtn(active?: boolean, extra?: string): string {
  return cn(
    'flex h-7 w-7 items-center justify-center rounded-[var(--radius-small)] transition-colors duration-150 cursor-pointer',
    active ? 'bg-[var(--bone-6)] text-[var(--bone-100)]' : 'text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
    extra,
  );
}

const RAIL_HEADER = 'flex h-9 shrink-0 items-center justify-between gap-1 border-b border-[var(--rule-10)] pl-3 pr-1.5 text-[11px] font-medium tracking-[0.02em] text-[var(--bone-70)] select-none';

export function CanvasShell({ layers, inspector, topLeft, topRight, banner, children }: CanvasShellProps) {
  const editor = useCanvasEditorApi();
  const layersWidth = useEditor((s) => s.layersWidth);
  const layersCollapsed = useEditor((s) => s.layersCollapsed);
  const inspectorWidth = useEditor((s) => s.inspectorWidth);
  const inspectorCollapsed = useEditor((s) => s.inspectorCollapsed);
  const focusMode = useEditor((s) => s.focusMode);

  const rootRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const modeRef = useRef<ShellMode | null>(null);
  const mode: ShellMode = shellModeForWidth(width);

  // Container queries, not window media queries: measure the shell itself.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Shrinking across a breakpoint auto-collapses both rails (protect the canvas); growing never pops them open.
  // First measurement counts as shrinking when the shell starts narrow/medium: a board opened in a
  // 600px column must not launch with two drawers covering the artboard.
  useEffect(() => {
    if (width === 0) return;
    const prev = modeRef.current;
    modeRef.current = mode;
    if (prev ? shouldAutoCollapse(prev, mode) : mode !== 'wide') {
      editor.getState().toggleLayersCollapsed(true);
      editor.getState().toggleInspectorCollapsed(true);
    }
  }, [mode, width, editor]);

  // Focus mode (⌘. / Ctrl+.) and Esc to leave it — never while typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key === '.') {
        e.preventDefault();
        editor.getState().toggleFocusMode();
      } else if (e.key === 'Escape' && editor.getState().focusMode && !typing) {
        editor.getState().setFocusMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor]);

  const startResize = useCallback(
    (side: 'layers' | 'inspector') => (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startW = side === 'layers' ? editor.getState().layersWidth : editor.getState().inspectorWidth;
      const el = e.currentTarget;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* pointer capture is best-effort */
      }
      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        if (side === 'layers') editor.getState().setLayersWidth(startW + dx);
        else editor.getState().setInspectorWidth(startW - dx);
      };
      const onUp = () => {
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
      };
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
    },
    [editor],
  );

  const renderRail = (side: 'layers' | 'inspector', placement: { visible: boolean; overlay: boolean; width: number }, content: ReactNode) => {
    if (!placement.visible) return null;
    const isLayers = side === 'layers';
    const collapsed = isLayers ? layersCollapsed : inspectorCollapsed;
    const toggle = () => {
      const s = editor.getState();
      // Narrow containers: an opened rail is a drawer, so opening one closes the other (never two drawers at once).
      if (collapsed && mode === 'narrow') {
        if (isLayers) s.toggleInspectorCollapsed(true);
        else s.toggleLayersCollapsed(true);
      }
      if (isLayers) s.toggleLayersCollapsed();
      else s.toggleInspectorCollapsed();
    };
    const Icon = isLayers ? Layers : PanelRight;
    const label = isLayers ? 'Layers' : 'Inspector';
    return (
      <aside
        key={side}
        aria-label={`${label} rail`}
        data-canvas-rail={side}
        data-collapsed={collapsed ? 'true' : undefined}
        data-overlay={placement.overlay ? 'true' : undefined}
        className={cn(
          'flex h-full min-h-0 flex-col select-none bg-[var(--app-panel)]',
          isLayers ? 'border-r border-[var(--rule-12)]' : 'border-l border-[var(--rule-12)]',
          placement.overlay
            ? cn('absolute inset-y-0 z-40 shadow-[0_12px_32px_rgba(0,0,0,0.35)]', isLayers ? 'left-0' : 'right-0')
            : 'relative z-10 shrink-0',
        )}
        style={{ width: placement.width }}
      >
        {collapsed ? (
          <div className="flex flex-1 flex-col items-center gap-1 py-2">
            <Tooltip content={`Show ${label.toLowerCase()}`} position={isLayers ? 'right' : 'left'} delay={300}>
              <button
                type="button"
                onClick={toggle}
                aria-label={`Show ${label.toLowerCase()}`}
                aria-expanded={false}
                className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-small)] text-[var(--bone-60)] transition-colors duration-150 hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] cursor-pointer"
              >
                <Icon className="w-4 h-4" />
              </button>
            </Tooltip>
          </div>
        ) : (
          <>
            <div className={RAIL_HEADER}>
              <span className="truncate">{label}</span>
              <Tooltip content={`Hide ${label.toLowerCase()}`} position={isLayers ? 'right' : 'left'} delay={300}>
                <button
                  type="button"
                  onClick={toggle}
                  aria-label={`Hide ${label.toLowerCase()}`}
                  aria-expanded={true}
                  className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-small)] text-[var(--bone-60)] transition-colors duration-150 hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] cursor-pointer"
                >
                  {isLayers ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
              </Tooltip>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">{content}</div>
          </>
        )}
        {!collapsed && !placement.overlay && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={`Resize ${label.toLowerCase()} rail`}
            onPointerDown={startResize(side)}
            className={cn(
              'absolute inset-y-0 z-20 w-[5px] cursor-col-resize touch-none transition-colors duration-150 hover:bg-[var(--brand-blue)]',
              isLayers ? '-right-[3px]' : '-left-[3px]',
            )}
          />
        )}
      </aside>
    );
  };

  const layersR = railPlacement(mode, layersCollapsed, layersWidth, focusMode);
  const inspR = railPlacement(mode, inspectorCollapsed, inspectorWidth, focusMode);

  return (
    <div
      ref={rootRef}
      data-canvas-shell
      data-shell-mode={mode}
      className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--app-background)]"
    >
      {banner}
      <header
        data-canvas-topbar
        className="flex h-9 shrink-0 items-center gap-2 border-b border-[var(--rule-10)] bg-[var(--surface)] px-2 select-none"
      >
        <div className="flex min-w-0 items-center gap-1.5">{topLeft}</div>
        <div className="ml-auto flex items-center gap-0.5">
          {topRight}
          <Tooltip content={focusMode ? 'Exit focus mode (Esc)' : 'Focus mode (⌘.)'} position="bottom" delay={300}>
            <button
              type="button"
              aria-label={focusMode ? 'Exit focus mode' : 'Focus mode'}
              aria-pressed={focusMode}
              onClick={() => editor.getState().toggleFocusMode()}
              className={canvasTopbarBtn(focusMode)}
            >
              {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </Tooltip>
        </div>
      </header>
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {renderRail('layers', layersR, layers)}
        <main data-canvas-stage className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
          {children}
        </main>
        {renderRail('inspector', inspR, inspector)}
      </div>
    </div>
  );
}
