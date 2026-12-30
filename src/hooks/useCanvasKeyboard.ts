import { useEffect, useRef } from 'react';
import { EditorBlock } from '@/data/store';
import { getCanvasEngine } from '@/lib/canvas/engine/registry';
import type { CanvasTool } from '@/components/canvas/CanvasToolbar';

export interface UseCanvasKeyboardArgs {
  entityId: string;
  selectedIds: Set<string>;
  activeTool: CanvasTool;
  editingBlockId: string | null;
  spaceHeldRef: React.RefObject<boolean>;
  history: { push: (blocks: EditorBlock[]) => void };
  setEditingBlockId: (id: string | null) => void;
  setSelectedPointIndex: (i: number | null) => void;
  setActiveTool: (tool: CanvasTool) => void;
  setSelectedIds: (updater: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
  updateCanvasBlocks: (updates: { id: string; updates: Partial<EditorBlock> }[]) => void;
  scheduleNudgeHistoryPush: () => void;
  deleteCanvasBlock: (id: string) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  handleGroup: () => void;
  handleUngroup: () => void;
  handleDuplicateSelection: () => void;
  /** S6: z-order — Ctrl+] forward / Ctrl+Shift+] front, Ctrl+[ backward / Ctrl+Shift+[ back. */
  onLayerOrder?: (direction: 'front' | 'forward' | 'backward' | 'back') => void;
  /** Sticky notes: Tab / Shift+Tab jumps to a new note beside the selected one. Return false to let Tab through. */
  onStickyTab?: (dir: 1 | -1) => boolean;
  /** Flowchart keyboard (S4): Ctrl+Arrow spawns a connected node ('extend'), Alt+Arrow hops to the connected node in that direction ('navigate'). Return true when handled. */
  onFlowchartArrow?: (key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight', mode: 'extend' | 'navigate') => boolean;
  /** Text v2 (S5): W / Alt+W toggles fixed-width on the selected text. Return true when handled. */
  onToggleTextWidth?: () => boolean;
  /** Text v2 (S5): Ctrl+K opens the link editor for the selected text. Return true when handled. */
  onLinkEdit?: () => boolean;
  /** Editing UX (S6): Ctrl+A / Ctrl+C / Ctrl+X / Ctrl+V. Return true when handled. */
  onSelectAll?: () => boolean;
  onCopy?: () => boolean;
  onCut?: () => boolean;
  onPaste?: () => boolean;
  /** S6: Shift+1 fit all, Shift+2 fit selection. */
  onZoomToFit?: (mode: 'all' | 'selection') => boolean;
  /** S6: Ctrl+' toggles grid snapping. */
  onToggleGridSnap?: () => boolean;
  /** S6: Q toggles tool lock (keep the active tool after drawing). */
  onToggleToolLock?: () => boolean;
  /** S7: Ctrl+F opens find-in-canvas. */
  onFind?: () => boolean;
  /** S7: '?' opens the keyboard shortcuts sheet. */
  onShortcuts?: () => boolean;
}

// All window-level keydown/keyup handling for the canvas: undo/redo, group/ungroup,
// duplicate, the Escape chain, arrow-key nudge, tool shortcuts, space-to-pan, and
// delete/backspace. Extracted verbatim from CanvasPage — the effect body and its
// dependency array (with the original eslint-disable) are unchanged so re-subscription
// timing stays identical to before the extraction.
export function useCanvasKeyboard({
  entityId,
  selectedIds,
  activeTool,
  editingBlockId,
  spaceHeldRef,
  history,
  setEditingBlockId,
  setSelectedPointIndex,
  setActiveTool,
  setSelectedIds,
  updateCanvasBlocks,
  scheduleNudgeHistoryPush,
  deleteCanvasBlock,
  handleUndo,
  handleRedo,
  handleGroup,
  handleUngroup,
  handleDuplicateSelection,
  onLayerOrder,
  onStickyTab,
  onFlowchartArrow,
  onToggleTextWidth,
  onLinkEdit,
  onSelectAll,
  onCopy,
  onCut,
  onPaste,
  onZoomToFit,
  onToggleGridSnap,
  onToggleToolLock,
  onFind,
  onShortcuts,
}: UseCanvasKeyboardArgs) {
  const onStickyTabRef = useRef(onStickyTab);
  onStickyTabRef.current = onStickyTab;
  const onFlowchartArrowRef = useRef(onFlowchartArrow);
  onFlowchartArrowRef.current = onFlowchartArrow;
  const onToggleTextWidthRef = useRef(onToggleTextWidth);
  onToggleTextWidthRef.current = onToggleTextWidth;
  const onLinkEditRef = useRef(onLinkEdit);
  onLinkEditRef.current = onLinkEdit;
  const s6Ref = useRef({ onSelectAll, onCopy, onCut, onPaste, onZoomToFit, onToggleGridSnap, onToggleToolLock, onFind, onShortcuts, onLayerOrder });
  s6Ref.current = { onSelectAll, onCopy, onCut, onPaste, onZoomToFit, onToggleGridSnap, onToggleToolLock, onFind, onShortcuts, onLayerOrder };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;

      // Editing UX (S6): select all, clipboard, grid snap, zoom-to-fit, tool lock.
      {
        const k = e.key.toLowerCase();
        const mod = e.ctrlKey || e.metaKey;
        if (mod && !e.altKey && !e.shiftKey) {
          if (k === 'a' && s6Ref.current.onSelectAll?.()) { e.preventDefault(); return; }
          if (k === 'c' && s6Ref.current.onCopy?.()) { e.preventDefault(); return; }
          if (k === 'x' && s6Ref.current.onCut?.()) { e.preventDefault(); return; }
          if (k === 'v' && s6Ref.current.onPaste?.()) { e.preventDefault(); return; }
          if (k === 'f' && s6Ref.current.onFind?.()) { e.preventDefault(); return; }
        }
        if (mod && (e.key === "'" || e.code === 'Quote')) {
          if (s6Ref.current.onToggleGridSnap?.()) { e.preventDefault(); return; }
        }
        if (e.shiftKey && !mod && !e.altKey && (e.code === 'Digit1' || e.code === 'Digit2')) {
          if (s6Ref.current.onZoomToFit?.(e.code === 'Digit1' ? 'all' : 'selection')) { e.preventDefault(); return; }
        }
        if (k === 'q' && !mod && !e.shiftKey && !e.altKey) {
          if (s6Ref.current.onToggleToolLock?.()) { e.preventDefault(); return; }
        }
        if (k === '?' && !mod && !e.altKey && s6Ref.current.onShortcuts?.()) { e.preventDefault(); return; }
      }

      // Text v2 (S5): Ctrl/Cmd+K opens the hyperlink editor for the selected text block.
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey) && !e.altKey) {
        if (onLinkEditRef.current?.()) { e.preventDefault(); return; }
      }

      // Sticky notes: Tab / Shift+Tab spawns the next note beside the selected one (tldraw-style).
      if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (onStickyTabRef.current?.(e.shiftKey ? -1 : 1)) { e.preventDefault(); return; }
      }

      if (e.ctrlKey || e.metaKey) {
        // Z-order (S6): use e.code so Shift+] ('}') still reads as the bracket key.
        if (e.code === 'BracketRight' || e.code === 'BracketLeft') {
          e.preventDefault();
          const dir = e.code === 'BracketRight'
            ? (e.shiftKey ? 'front' : 'forward')
            : (e.shiftKey ? 'back' : 'backward');
          s6Ref.current.onLayerOrder?.(dir);
          return;
        }
        if (e.key === 'z' && !e.shiftKey) { e.preventDefault(); handleUndo(); return; }
        if (e.key === 'y' || (e.shiftKey && e.key === 'z')) { e.preventDefault(); handleRedo(); return; }
        if (e.key === 'g') {
          e.preventDefault();
          e.shiftKey ? handleUngroup() : handleGroup();
          return;
        }
        if (e.key === 'd') {
          e.preventDefault();
          handleDuplicateSelection();
          return;
        }
      }

      // Escape chain: text/label editing is handled at the input level (CanvasTextElement /
      // the label <input> both stopPropagation on Escape and blur themselves), so by the time
      // Escape reaches this window-level handler, editing is never text/label. Remaining steps,
      // in priority order: exit waypoint-edit → back to select tool → clear selection.
      if (e.key === 'Escape') {
        e.preventDefault();
        if (editingBlockId) {
          setEditingBlockId(null);
          setSelectedPointIndex(null);
        } else if (activeTool !== 'select' && activeTool !== 'move') {
          setActiveTool('select');
        } else if (selectedIds.size > 0) {
          setSelectedIds(new Set());
        }
        return;
      }

      // Flowchart keyboard (S4): Ctrl+Arrow adds a connected node, Alt+Arrow hops between
      // connected nodes. Runs before nudge so the modifier keys don't just move the selection.
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && (e.ctrlKey || e.metaKey || e.altKey)) {
        const mode = e.altKey ? 'navigate' : 'extend';
        const handled = onFlowchartArrowRef.current?.(e.key as 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight', mode) === true;
        // Swallow the combo whenever something is selected — even with no connected node —
        // so Alt+Arrow never triggers the browser's back/forward history.
        if (handled || selectedIds.size > 0) {
          e.preventDefault();
          return;
        }
      }

      // Arrow-key nudge: 1px, or 10px with Shift. Skipped entirely if nothing is selected.
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && selectedIds.size > 0) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const updates = getCanvasEngine(entityId).getState().blocks
          .filter(b => selectedIds.has(b.id))
          .map(b => {
            const isLinear = b.type === 'shape' && ['arrow', 'line', 'freedraw'].includes(b.shapeKind ?? '');
            return isLinear
              ? { id: b.id, updates: { points: (b.points ?? []).map(([px, py]) => [px + dx, py + dy] as [number, number]) } }
              : { id: b.id, updates: { x: (b.x ?? 0) + dx, y: (b.y ?? 0) + dy } };
          });
        updateCanvasBlocks(updates);
        scheduleNudgeHistoryPush();
        return;
      }

      // Text v2 (S5): W / Alt+W toggles auto ↔ fixed width on the selected text.
      if (e.key.toLowerCase() === 'w' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (onToggleTextWidthRef.current?.()) { e.preventDefault(); return; }
      }

      switch (e.key.toLowerCase()) {
        case 'v':
          setActiveTool('select');
          break;
        case 'h': setActiveTool('move'); break;
        case 'k': setActiveTool('scale'); break;
        case 'r': setActiveTool('rect'); break;
        case 'o': setActiveTool('ellipse'); break;
        case 'd': setActiveTool('diamond'); break;
        case 'a': setActiveTool('arrow'); break;
        case 'l': setActiveTool('line'); break;
        case 'p': setActiveTool('freedraw'); break;
        case 'n': setActiveTool('note'); break;
        case 't': setActiveTool('text'); break;
        case 'i': setActiveTool('image'); break;
        case 'f': setActiveTool('frame'); break;
        case 'e': setActiveTool('eraser'); break;
        case ' ':
          spaceHeldRef.current = true;
          e.preventDefault();
          break;
        case 'delete': case 'backspace':
          selectedIds.forEach(id => deleteCanvasBlock(id));
          setSelectedIds(new Set());
          history.push(getCanvasEngine(entityId).getState().blocks.filter(b => b.canvasId === entityId));
          break;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') spaceHeldRef.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [selectedIds, activeTool, editingBlockId]); // eslint-disable-line react-hooks/exhaustive-deps
}
