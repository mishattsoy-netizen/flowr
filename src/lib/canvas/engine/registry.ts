import { createCanvasEngine, type CanvasEngineStore } from './store';
import type { CanvasDocument } from './records';

/**
 * Registry of live canvas engines, one per opened canvas entity (split view can show
 * two canvases at once). `vaultSync` hydrates documents here and subscribes to changes
 * to schedule vault flushes; `CanvasPage` reads its engine from here.
 */

const engines = new Map<string, CanvasEngineStore>();
const unsubscribers = new Map<string, () => void>();
type ChangeListener = (canvasId: string) => void;
const listeners = new Set<ChangeListener>();

export function getCanvasEngine(canvasId: string): CanvasEngineStore {
  let engine = engines.get(canvasId);
  if (!engine) {
    engine = createCanvasEngine({ id: canvasId });
    engines.set(canvasId, engine);
    unsubscribers.set(canvasId, engine.subscribe(() => {
      for (const listener of listeners) listener(canvasId);
    }));
  }
  return engine;
}

export function peekCanvasEngine(canvasId: string): CanvasEngineStore | undefined {
  return engines.get(canvasId);
}

/** Ids of every engine currently in the registry. */
export function canvasEngineIds(): string[] {
  return [...engines.keys()];
}

/**
 * Re-key an engine when its entity id changed (legacy `e…` id → vault `c_…` id).
 * Shapes are re-stamped with the new canvasId so the document stays consistent.
 */
export function remapCanvasEngine(oldId: string, newId: string): void {
  const engine = engines.get(oldId);
  if (!engine || oldId === newId) return;
  unsubscribers.get(oldId)?.();
  unsubscribers.delete(oldId);
  engines.delete(oldId);
  engines.set(newId, engine);
  unsubscribers.set(newId, engine.subscribe(() => {
    for (const listener of listeners) listener(newId);
  }));
  engine.setState((s) => {
    const pages = s.pages.map((p) => ({ ...p, shapes: p.shapes.map((shape) => ({ ...shape, canvasId: newId })) }));
    return {
      id: newId,
      pages,
      blocks: pages.find((p) => p.id === s.activePageId)?.shapes ?? pages[0].shapes,
      revision: s.revision + 1,
    };
  });
}

export function hydrateCanvasEngine(doc: CanvasDocument): CanvasEngineStore {
  const engine = getCanvasEngine(doc.id);
  engine.getState().hydrate(doc);
  return engine;
}

export function removeCanvasEngine(canvasId: string): void {
  unsubscribers.get(canvasId)?.();
  unsubscribers.delete(canvasId);
  engines.delete(canvasId);
}

/** Subscribe to any change in any canvas engine. Returns an unsubscribe function. */
export function onCanvasEngineChange(listener: ChangeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Drop every engine (tests / vault switch). */
export function resetCanvasEngines(): void {
  for (const unsub of unsubscribers.values()) unsub();
  unsubscribers.clear();
  engines.clear();
  listeners.clear();
}

export { createCanvasEngine };
export type { CanvasEngineStore };
