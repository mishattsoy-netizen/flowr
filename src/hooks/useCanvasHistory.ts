import { useCallback } from 'react';
import { useStore as useZustandStore } from 'zustand';
import type { EditorBlock } from '@/data/store';
import type { CanvasEngineStore } from '@/lib/canvas/engine/store';

/**
 * Canvas undo/redo hook — thin wrapper over the engine's shape-level history marks
 * (whiteboard S1). `push()` records a mark (diff since the previous mark); `undo()`
 * and `redo()` apply the entry to the engine store themselves, so callers no longer
 * restore a blocks array. The optional blocks argument is ignored (kept for call-site
 * compatibility while the tools move into the engine).
 */
export function useCanvasHistory(engine: CanvasEngineStore, _initialBlocks?: EditorBlock[]) {
  const canUndo = useZustandStore(engine, (s) => s.canUndo);
  const canRedo = useZustandStore(engine, (s) => s.canRedo);

  const push = useCallback((_blocks?: EditorBlock[]) => {
    engine.getState().mark();
  }, [engine]);

  const undo = useCallback((): EditorBlock[] | null => {
    engine.getState().undo();
    return null;
  }, [engine]);

  const redo = useCallback((): EditorBlock[] | null => {
    engine.getState().redo();
    return null;
  }, [engine]);

  return { push, undo, redo, canUndo, canRedo };
}
