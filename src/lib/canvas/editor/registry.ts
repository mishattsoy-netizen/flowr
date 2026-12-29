import { createCanvasEditorStore, type CanvasEditorStore } from './editorStore';
import { getCanvasEngine } from '../engine/registry';

/**
 * Registry of live canvas editor UI stores (S2) — one per opened canvas entity, created on
 * first use next to its engine. Holds only UI state (selection, hover, editing, rail sizes,
 * focus mode); the document stays in the engine store.
 */

const stores = new Map<string, CanvasEditorStore>();

export function getCanvasEditorStore(canvasId: string): CanvasEditorStore {
  let store = stores.get(canvasId);
  if (!store) {
    store = createCanvasEditorStore(getCanvasEngine(canvasId));
    stores.set(canvasId, store);
  }
  return store;
}

export function peekCanvasEditorStore(canvasId: string): CanvasEditorStore | undefined {
  return stores.get(canvasId);
}

export function removeCanvasEditorStore(canvasId: string): void {
  const store = stores.get(canvasId);
  if (store) {
    store.getState().dispose();
    stores.delete(canvasId);
  }
}

/** Drop every editor store (tests / vault switch). */
export function resetCanvasEditorStores(): void {
  for (const store of stores.values()) store.getState().dispose();
  stores.clear();
}
