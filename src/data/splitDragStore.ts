import { create } from 'zustand';

/**
 * Transient state of the split-column divider drag.
 *
 * SplitViewLayout owns the drag (columns follow the pointer with `transition: none`), HeaderBar
 * derives the column-header widths from the same position — before this store the headers only
 * saw the persisted `splitViewPosition` re-rendered through the main store and animated with a
 * 240ms width transition, so they lagged behind the columns while resizing. Kept in its own
 * tiny store (not the persisted main store) so a drag never writes localStorage per mousemove.
 */
export interface SplitDragState {
  /** True while the divider is being dragged. */
  resizing: boolean;
  /** Live divider position (%) while dragging; null when idle. */
  pct: number | null;
  /** Column the pointer is over the red "hide" zone for, if any. */
  hideSide: 'left' | 'right' | null;
  begin: () => void;
  move: (pct: number, hideSide: 'left' | 'right' | null) => void;
  end: () => void;
}

export const useSplitDragStore = create<SplitDragState>((set) => ({
  resizing: false,
  pct: null,
  hideSide: null,
  begin: () => set({ resizing: true }),
  move: (pct, hideSide) => set({ pct, hideSide }),
  end: () => set({ resizing: false, pct: null, hideSide: null }),
}));
