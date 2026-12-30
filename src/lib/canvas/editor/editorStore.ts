import { createStore, type StoreApi } from 'zustand/vanilla';
import type { CanvasEngineStore } from '../engine/store';

/**
 * Canvas editor UI store (S1b) — the per-document state that is NOT the document:
 * selection, hover, inline editing, rail widths and focus mode.
 *
 * One editor store per open canvas, created next to the engine and wired to it: whenever
 * the engine's blocks or active page change (undo/redo, agent edits, remote merge) the
 * selection is reconciled by id, so nothing can point at a block that no longer exists.
 * Viewport/zoom is NOT here and never enters history.
 */

export interface EditorUiState {
  /** Selected block ids, in selection order (block-id set; members of a group are ids too). */
  selection: string[];
  /** Block under the pointer (hover outline); null when nothing is hovered. */
  hoverId: string | null;
  /** Block whose text is being edited inline (at most one). */
  editingId: string | null;
  /** Focus mode (⌘.): both rails hidden, canvas only. */
  focusMode: boolean;
  layersWidth: number;
  layersCollapsed: boolean;
  /** Layers tree keys (frame ids / group ids) the user collapsed. Absent = expanded (S5). */
  treeCollapsed: string[];
  inspectorWidth: number;
  inspectorCollapsed: boolean;
}

/** Docked rail sizes (px). Collapsed rails shrink to a 40px icon strip. */
export const RAILS = {
  layers: { min: 200, max: 340, default: 240 },
  inspector: { min: 220, max: 360, default: 280 },
  strip: 40,
} as const;

export const DEFAULT_EDITOR_UI: EditorUiState = {
  selection: [],
  hoverId: null,
  editingId: null,
  focusMode: false,
  layersWidth: RAILS.layers.default,
  layersCollapsed: false,
  treeCollapsed: [],
  inspectorWidth: RAILS.inspector.default,
  inspectorCollapsed: false,
};

export interface CanvasEditorState extends EditorUiState {
  setSelection(ids: string[]): void;
  select(id: string, additive?: boolean): void;
  toggleSelection(id: string): void;
  clearSelection(): void;
  setHover(id: string | null): void;
  /** Enter inline text editing for a block (also selects it). Returns false if the block is gone. */
  beginEditing(id: string): boolean;
  endEditing(): void;
  setFocusMode(on: boolean): void;
  toggleFocusMode(): void;
  setLayersWidth(px: number): void;
  setInspectorWidth(px: number): void;
  toggleLayersCollapsed(collapsed?: boolean): void;
  toggleInspectorCollapsed(collapsed?: boolean): void;
  /** Collapse/expand one Layers tree node (frame or group key). */
  toggleTreeCollapsed(key: string): void;
  /** Re-open the given tree keys (selection reveal from the canvas). */
  expandTreeKeys(keys: string[]): void;
  /** Drop selection/hover/editing ids that no longer exist (or after a page switch). */
  reconcile(): void;
  /** Engine `run(label, fn)` as ONE labelled undo step + reconcile. */
  runLabeled<T>(label: string, fn: () => T): T;
  reset(): void;
  dispose(): void;
}

export type CanvasEditorStore = StoreApi<CanvasEditorState>;

const clampWidth = (px: number, min: number, max: number, fallback: number): number =>
  Number.isFinite(px) ? Math.max(min, Math.min(max, Math.round(px))) : fallback;

export function createCanvasEditorStore(engine: CanvasEngineStore): CanvasEditorStore {
  let lastPageId = engine.getState().activePageId;
  let pageSwitched = false;
  let unsub: () => void = () => {};

  const store = createStore<CanvasEditorState>((set, get) => ({
    ...DEFAULT_EDITOR_UI,

    setSelection(ids) {
      const live = new Set(engine.getState().blocks.map((b) => b.id));
      const seen = new Set<string>();
      const next: string[] = [];
      for (const id of ids) {
        if (!seen.has(id) && live.has(id)) {
          seen.add(id);
          next.push(id);
        }
      }
      const cur = get().selection;
      const editingId = get().editingId && !seen.has(get().editingId!) ? null : get().editingId;
      if (cur.length === next.length && cur.every((id, i) => id === next[i]) && editingId === get().editingId) return;
      set({ selection: next, editingId });
    },

    select(id, additive = false) {
      if (additive) get().toggleSelection(id);
      else get().setSelection([id]);
    },

    toggleSelection(id) {
      const s = get().selection;
      get().setSelection(s.includes(id) ? s.filter((x) => x !== id) : [...s, id]);
    },

    clearSelection() {
      if (get().selection.length || get().editingId) set({ selection: [], editingId: null });
    },

    setHover(id) {
      if (get().hoverId !== id) set({ hoverId: id });
    },

    beginEditing(id) {
      if (get().editingId === id) return true;
      if (!engine.getState().blocks.some((b) => b.id === id)) return false;
      const sel = get().selection;
      set({ editingId: id, selection: sel.includes(id) ? sel : [id] });
      return true;
    },

    endEditing() {
      if (get().editingId) set({ editingId: null });
    },

    setFocusMode(on) {
      if (get().focusMode !== on) set({ focusMode: on });
    },

    toggleFocusMode() {
      set({ focusMode: !get().focusMode });
    },

    setLayersWidth(px) {
      set({ layersWidth: clampWidth(px, RAILS.layers.min, RAILS.layers.max, RAILS.layers.default) });
    },

    setInspectorWidth(px) {
      set({ inspectorWidth: clampWidth(px, RAILS.inspector.min, RAILS.inspector.max, RAILS.inspector.default) });
    },

    toggleLayersCollapsed(collapsed) {
      set({ layersCollapsed: collapsed ?? !get().layersCollapsed });
    },

    toggleInspectorCollapsed(collapsed) {
      set({ inspectorCollapsed: collapsed ?? !get().inspectorCollapsed });
    },

    toggleTreeCollapsed(key) {
      const cur = get().treeCollapsed;
      set({ treeCollapsed: cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key] });
    },

    expandTreeKeys(keys) {
      if (keys.length === 0) return;
      const cur = get().treeCollapsed;
      const next = cur.filter((k) => !keys.includes(k));
      if (next.length !== cur.length) set({ treeCollapsed: next });
    },

    reconcile() {
      const es = engine.getState();
      if (es.activePageId !== lastPageId) {
        lastPageId = es.activePageId;
        pageSwitched = true;
      }
      const live = new Set(es.blocks.map((b) => b.id));
      const s = get();
      const selection = pageSwitched ? [] : s.selection.filter((id) => live.has(id));
      const editingId = pageSwitched || (s.editingId !== null && !live.has(s.editingId)) ? null : s.editingId;
      const hoverId = s.hoverId !== null && !live.has(s.hoverId) ? null : s.hoverId;
      pageSwitched = false;
      const sameSel = selection.length === s.selection.length && selection.every((id, i) => id === s.selection[i]);
      if (sameSel && editingId === s.editingId && hoverId === s.hoverId) return;
      set({ selection, editingId, hoverId });
    },

    runLabeled(label, fn) {
      const result = engine.getState().run(label, fn);
      get().reconcile();
      return result;
    },

    reset() {
      pageSwitched = false;
      lastPageId = engine.getState().activePageId;
      set({ ...DEFAULT_EDITOR_UI });
    },

    dispose() {
      unsub();
    },
  }));

  unsub = engine.subscribe((state, prev) => {
    if (state.blocks !== prev.blocks || state.activePageId !== prev.activePageId) store.getState().reconcile();
  });

  return store;
}
