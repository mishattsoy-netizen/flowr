import { RAILS } from './editor/editorStore';

/**
 * Canvas shell layout rules (S2) — pure, so the breakpoints and rail placement are testable
 * without a DOM. Breakpoints are keyed to the **canvas column width** (ResizeObserver on the
 * shell), NOT the window: a 600px canvas column inside a 1728px window is the real case.
 *
 *   wide   (>= 1100px)  rails docked beside the stage
 *   medium (800–1099)   rails docked; shrinking into this range auto-collapses them to strips
 *   narrow (< 800px)    closed rails = 40px strips; opened rails float OVER the stage (drawers)
 */

export type ShellMode = 'wide' | 'medium' | 'narrow';

export const SHELL_BREAKPOINTS = { wide: 1100, medium: 800 } as const;

export function shellModeForWidth(width: number): ShellMode {
  if (width >= SHELL_BREAKPOINTS.wide) return 'wide';
  if (width >= SHELL_BREAKPOINTS.medium) return 'medium';
  return 'narrow';
}

export interface RailPlacement {
  /** Rail is on screen at all (false = focus mode, canvas only). */
  visible: boolean;
  /** Rail floats over the stage (narrow container, opened rail) instead of pushing it. */
  overlay: boolean;
  /** Width in px (RAILS.strip when collapsed). */
  width: number;
}

export function railPlacement(
  mode: ShellMode,
  collapsed: boolean,
  expandedWidth: number,
  focusMode: boolean,
): RailPlacement {
  if (focusMode) return { visible: false, overlay: false, width: 0 };
  if (collapsed) return { visible: true, overlay: false, width: RAILS.strip };
  const width = Number.isFinite(expandedWidth) ? Math.max(RAILS.layers.min, Math.round(expandedWidth)) : RAILS.layers.default;
  return { visible: true, overlay: mode === 'narrow', width };
}

const MODE_RANK: Record<ShellMode, number> = { narrow: 0, medium: 1, wide: 2 };

/** Shrinking across a breakpoint auto-collapses both rails to protect the canvas; growing never pops them open. */
export function shouldAutoCollapse(prev: ShellMode, next: ShellMode): boolean {
  return MODE_RANK[next] < MODE_RANK[prev];
}
