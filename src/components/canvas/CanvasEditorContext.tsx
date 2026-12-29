'use client';

import { useStore } from 'zustand';
import { useCanvasId } from './CanvasEngineContext';
import { getCanvasEditorStore } from '@/lib/canvas/editor/registry';
import type { CanvasEditorState, CanvasEditorStore } from '@/lib/canvas/editor/editorStore';

/**
 * Canvas editor UI store hook (S2) — same provider pattern as CanvasEngineContext: children of
 * a canvas read the per-canvas editor store (selection, hover, editing, rail sizes, focus mode)
 * through the canvas id the page provides.
 */

export function useCanvasEditorApi(): CanvasEditorStore {
  const canvasId = useCanvasId();
  return getCanvasEditorStore(canvasId);
}

export function useEditor<T>(selector: (state: CanvasEditorState) => T): T {
  return useStore(useCanvasEditorApi(), selector);
}
