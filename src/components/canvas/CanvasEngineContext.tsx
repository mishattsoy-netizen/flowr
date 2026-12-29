'use client';

import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import { getCanvasEngine, type CanvasEngineStore } from '@/lib/canvas/engine/registry';
import type { CanvasEngineState } from '@/lib/canvas/engine/store';

/**
 * Canvas engine context (whiteboard S1). CanvasPage provides the canvas entity id;
 * every canvas child component reads its blocks/actions from the per-canvas engine
 * store through `useCanvasStore`, instead of the old global zustand canvas slice.
 */

export const CanvasEngineContext = createContext<string | null>(null);
CanvasEngineContext.displayName = 'CanvasEngineContext';

function useCanvasIdOrThrow(): string {
  const canvasId = useContext(CanvasEngineContext);
  if (!canvasId) throw new Error('useCanvasStore must be used inside <CanvasEngineContext.Provider> (CanvasPage)');
  return canvasId;
}

/** The canvas entity id of the nearest canvas page (for sibling contexts like the editor store). */
export function useCanvasId(): string {
  return useCanvasIdOrThrow();
}

/** Subscribe to a slice of the active canvas engine state. */
export function useCanvasStore<T>(selector: (state: CanvasEngineState) => T): T {
  const canvasId = useCanvasIdOrThrow();
  return useStore(getCanvasEngine(canvasId), selector);
}

/** The active canvas engine store (getState / setState / subscribe) for callbacks. */
export function useCanvasEngineApi(): CanvasEngineStore {
  const canvasId = useCanvasIdOrThrow();
  return getCanvasEngine(canvasId);
}
