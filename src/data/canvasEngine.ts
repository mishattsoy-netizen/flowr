'use client';

import { useStore } from 'zustand';
import { getCanvasEngine } from '@/lib/canvas/engine/registry';
import type { CanvasEngineState } from '@/lib/canvas/engine/store';

/** Subscribe to a slice of a canvas engine store by id (used by CanvasPage itself). */
export function useCanvasEngine<T>(canvasId: string, selector: (state: CanvasEngineState) => T): T {
  return useStore(getCanvasEngine(canvasId), selector);
}
