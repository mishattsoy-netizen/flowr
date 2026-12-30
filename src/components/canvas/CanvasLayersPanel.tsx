"use client";

import { getBlockLabel } from '@/lib/canvas/blockLabel';

import React, { useMemo, useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { usePopupLayer, usePresenceValue } from '@/components/ui/menu';
import { useCanvasStore, useCanvasEngineApi } from './CanvasEngineContext';
import { useCanvasEditorApi, useEditor } from './CanvasEditorContext';
import { ancestorFrameIds, rangeLayerRowIds, type LayerRowRef } from '@/lib/canvas/layerTree';
import { EditorBlock } from '@/data/store.types';
import { cn } from '@/lib/utils';
import { moveSelectionInZOrder } from '@/lib/canvas/zOrder';
import {
  Square,
  Circle,
  Diamond,
  MoveUpRight,
  Minus,
  Type,
  Image as ImageIcon,
  MessageSquarePlus,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Pencil,
  Layers,
  Folder,
  Frame,
  ChevronRight,
  ChevronDown,
  Copy,
  Trash2,
  FolderPlus,
  FolderMinus,
  ArrowUpToLine,
  ArrowDownToLine,
  ArrowUp,
  ArrowDown,
  Edit2,
  StickyNote,
} from 'lucide-react';
import { GeoIcon } from './GeoIcon';
import { isGeoShapeKind } from '@/lib/canvas/geoShapes';

interface Props {
  canvasId: string;
  selectedIds: Set<string>;
  onSelect: (id: string, addToSelection: boolean, opts?: { deep?: boolean }) => void;
  /** Replace the selection with an explicit id list (Shift-click ranges in the tree, S5). */
  onSelectRange?: (ids: string[]) => void;
  /** Embedded in the docked shell rail: fills the rail, no floating-card chrome, no internal header. */
  embedded?: boolean;
}

interface ContextMenuState {
  x: number;
  y: number;
  blockId: string | null;
  groupId: string | null;
}

interface DragTargetState {
  targetId: string;
  position: 'above' | 'below' | 'inside' | 'inside-top';
}

function getBlockIcon(b: EditorBlock) {
  if (b.type === 'frame') return <Frame className="w-3.5 h-3.5 stroke-[2]" />;
  if (b.type === 'shape') {
    if (b.shapeKind === 'sticky') return <StickyNote className="w-3.5 h-3.5" />;
    if (b.shapeKind === 'arrow') return <MoveUpRight className="w-3.5 h-3.5" />;
    if (b.shapeKind === 'line') return <Minus className="w-3.5 h-3.5" />;
    if (b.shapeKind === 'freedraw') return <Pencil className="w-3.5 h-3.5" />;
    if (isGeoShapeKind(b.shapeKind)) return <GeoIcon kind={b.shapeKind} className="w-3.5 h-3.5" />;
    return <Square className="w-3.5 h-3.5" />;
  }
  if (b.type === 'text') return <Type className="w-3.5 h-3.5 font-bold" />;
  if (b.type === 'image') return <ImageIcon className="w-3.5 h-3.5" />;
  if ((b.type as string) === 'comment') return <MessageSquarePlus className="w-3.5 h-3.5" />;
  return <Square className="w-3.5 h-3.5" />;
}

// Tree Item entry for unified hierarchical rendering
type TreeItemEntry =
  | { id: string; kind: 'frame'; block: EditorBlock; zIndex: number; order?: number }
  | { id: string; kind: 'group'; groupId: string; members: EditorBlock[]; zIndex: number; order?: number }
  | { id: string; kind: 'block'; block: EditorBlock; zIndex: number; order?: number };

/**
 * Sort for a Figma/Photoshop-style layer list: frontmost at the top.
 *
 * The zIndex tie-break is what actually does the work today. Blocks are never assigned a zIndex
 * on creation, so every one of them is 0 and comparing them alone is a no-op — leaving a stable
 * sort to fall back on array order, which is PAINT order, i.e. back-to-front. That put the
 * backmost element at the top of the list, the exact opposite of the intent. Comparing paint
 * order descending fixes it without having to backfill zIndex onto existing data.
 */
function frontmostFirst(a: TreeItemEntry, b: TreeItemEntry): number {
  return (b.zIndex - a.zIndex) || ((b.order ?? 0) - (a.order ?? 0));
}

// Helper to calculate all descendant block IDs of a root block to prevent cyclic frame nesting
function getDescendantBlockIds(blocks: EditorBlock[], rootId: string): Set<string> {
  const descendants = new Set<string>();
  const queue = [rootId];
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const children = blocks.filter(b => b.parentId === currentId);
    for (const child of children) {
      descendants.add(child.id);
      if (child.type === 'frame') {
        queue.push(child.id);
      }
    }
  }
  return descendants;
}

// Helper to get structured child items of a parent
function getChildItems(parentId: string | null | undefined, blocks: EditorBlock[]): TreeItemEntry[] {
  const paintOrder = new Map(blocks.map((b, i) => [b.id, i]));
  const directChildren = blocks.filter(b => (b.parentId ?? null) === (parentId ?? null));
  const childItems: TreeItemEntry[] = [];
  const processedGroupIds = new Set<string>();

  for (const b of directChildren) {
    if (b.type === 'frame') {
      childItems.push({ id: b.id, kind: 'frame', block: b, zIndex: b.zIndex ?? 0, order: paintOrder.get(b.id) ?? 0 });
    } else if (b.groupId) {
      if (!processedGroupIds.has(b.groupId)) {
        processedGroupIds.add(b.groupId);
        const members = directChildren
          .filter(m => m.groupId === b.groupId)
          .sort((x, y) => (y.zIndex ?? 0) - (x.zIndex ?? 0));
        const maxZ = Math.max(...members.map(m => m.zIndex ?? 0), 0);
        const maxOrder = Math.max(...members.map(m => paintOrder.get(m.id) ?? 0), 0);
        childItems.push({ id: `group-${b.groupId}`, kind: 'group', groupId: b.groupId, members, zIndex: maxZ, order: maxOrder });
      }
    } else {
      childItems.push({ id: b.id, kind: 'block', block: b, zIndex: b.zIndex ?? 0, order: paintOrder.get(b.id) ?? 0 });
    }
  }
  return childItems.sort(frontmostFirst);
}

const dragCursor = { x: 0, y: 0, ready: false };

if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', (e) => {
    dragCursor.x = e.clientX;
    dragCursor.y = e.clientY;
    dragCursor.ready = true;
  }, { passive: true });
}

export function CanvasLayersPanel({ canvasId, selectedIds, onSelect, onSelectRange, embedded = false }: Props) {
  const blocks = useCanvasStore(s => s.blocks);
  const updateCanvasBlock = useCanvasStore(s => s.updateCanvasBlock);
  const updateCanvasBlocks = useCanvasStore(s => s.updateCanvasBlocks);
  const deleteCanvasBlock = useCanvasStore(s => s.deleteCanvasBlock);
  const duplicateBlocks = useCanvasStore(s => s.duplicateBlocks);
  const groupBlocks = useCanvasStore(s => s.groupBlocks);
  const ungroupBlocks = useCanvasStore(s => s.ungroupBlocks);

  const engineApi = useCanvasEngineApi();
  const editorApi = useCanvasEditorApi();
  const collapsedTreeKeys = useEditor((s) => s.treeCollapsed);
  // Tree expansion lives in the per-document editor store (S5): default expanded; a key in
  // treeCollapsed is closed. The `.has()` shape keeps the tree/drop logic below unchanged.
  const expanded = useMemo(() => ({ has: (key: string) => !collapsedTreeKeys.includes(key) }), [collapsedTreeKeys]);
  const contentRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string>('');
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const contextPresence = usePresenceValue(contextMenu);
  usePopupLayer(contextMenu !== null, () => setContextMenu(null));
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragTarget, setDragTarget] = useState<DragTargetState | null>(null);

  /** One labelled, coalesced undo step for a Layers-rail edit (S5). */
  const markLayers = useCallback((label: string, ids?: string[], suffix?: string) => {
    try {
      const sel = ids && ids.length > 0 ? ids : [...selectedIds];
      engineApi.getState().mark({
        label,
        key: `layers:${label}:${[...sel].sort().join(',')}${suffix ? ':' + suffix : ''}`,
        windowMs: 700,
      });
    } catch {
      /* history unavailable in isolated renders */
    }
  }, [engineApi, selectedIds]);


  // Filter blocks for current canvas
  const pageBlocks = useMemo(() => {
    // QA fix: bound labels are text children of their shape — listing them as top-level rows
    // made them look like "invisible containers" whose deletion removed the shape's text.
    // They stay editable by double-clicking the shape; Layers lists real objects only.
    return blocks.filter(b => b.canvasId === canvasId && !(b.type === 'text' && b.containerId));
  }, [blocks, canvasId]);

  // Unified top-level items sorted strictly descending by zIndex (Top = frontmost, Bottom = backmost)
  const topLevelItems = useMemo(() => {
    const items: TreeItemEntry[] = [];
    const processedGroupIds = new Set<string>();
    const paintOrder = new Map(pageBlocks.map((b, i) => [b.id, i]));

    const rootBlocks = pageBlocks.filter(b => !b.parentId);

    for (const b of rootBlocks) {
      if (b.type === 'frame') {
        items.push({ id: b.id, kind: 'frame', block: b, zIndex: b.zIndex ?? 0, order: paintOrder.get(b.id) ?? 0 });
      } else if (b.groupId) {
        if (!processedGroupIds.has(b.groupId)) {
          processedGroupIds.add(b.groupId);
          const members = pageBlocks
            .filter(m => m.groupId === b.groupId && !m.parentId)
            .sort((x, y) => (y.zIndex ?? 0) - (x.zIndex ?? 0));
          const maxZ = Math.max(...members.map(m => m.zIndex ?? 0), 0);
          const maxOrder = Math.max(...members.map(m => paintOrder.get(m.id) ?? 0), 0);
          items.push({ id: `group-${b.groupId}`, kind: 'group', groupId: b.groupId, members, zIndex: maxZ, order: maxOrder });
        }
      } else {
        items.push({ id: b.id, kind: 'block', block: b, zIndex: b.zIndex ?? 0, order: paintOrder.get(b.id) ?? 0 });
      }
    }

    return items.sort(frontmostFirst);
  }, [pageBlocks]);

  // Group Map for index calculation
  const groupMap = useMemo(() => {
    const map = new Map<string, EditorBlock[]>();
    pageBlocks.forEach(b => {
      if (b.groupId && !b.parentId) {
        if (!map.has(b.groupId)) map.set(b.groupId, []);
        map.get(b.groupId)!.push(b);
      }
    });
    return map;
  }, [pageBlocks]);

  // Reveal selection in the tree when it comes from the canvas (S5): open ancestor frames (never
  // group rows — clicking a collapsed group in the tree must not pop it open) and scroll the
  // first selected row into view.
  useEffect(() => {
    if (selectedIds.size === 0) return;
    const parents = new Set<string>();
    selectedIds.forEach((id) => ancestorFrameIds(id, pageBlocks).forEach((p) => parents.add(p)));
    const collapsed = editorApi.getState().treeCollapsed;
    const reopen = [...parents].filter((p) => collapsed.includes(p));
    if (reopen.length > 0) editorApi.getState().expandTreeKeys(reopen);
    const raf = requestAnimationFrame(() => {
      const root = contentRef.current;
      if (!root) return;
      for (const id of selectedIds) {
        const own = root.querySelector<HTMLElement>(`[data-layer-row="${id}"]`);
        if (own) { own.scrollIntoView({ block: 'nearest' }); return; }
        const b = pageBlocks.find((x) => x.id === id);
        if (b?.groupId) {
          const groupRow = root.querySelector<HTMLElement>(`[data-layer-row="group-${b.groupId}"]`);
          if (groupRow) { groupRow.scrollIntoView({ block: 'nearest' }); return; }
        }
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedIds, pageBlocks, editorApi]);

  // Close context menu on outside click or escape
  useEffect(() => {
    if (!contextMenu) return;
    const handleDown = (e: MouseEvent | KeyboardEvent) => {
      if ('key' in e && e.key === 'Escape') {
        setContextMenu(null);
      } else if ('clientX' in e) {
        setContextMenu(null);
      }
    };
    window.addEventListener('pointerdown', handleDown);
    window.addEventListener('keydown', handleDown);
    return () => {
      window.removeEventListener('pointerdown', handleDown);
      window.removeEventListener('keydown', handleDown);
    };
  }, [contextMenu]);

  const toggleExpand = useCallback((id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    editorApi.getState().toggleTreeCollapsed(id);
  }, [editorApi]);

  const toggleVisibility = useCallback((block: EditorBlock, e: React.MouseEvent) => {
    e.stopPropagation();
    const isHidden = (block.canvasStyleExt?.opacity ?? 1) === 0;
    updateCanvasBlock(block.id, {
      canvasStyleExt: { ...block.canvasStyleExt, opacity: isHidden ? 1 : 0 },
    });
    markLayers(isHidden ? 'Show layer' : 'Hide layer', [block.id]);
  }, [updateCanvasBlock, markLayers]);

  const toggleLock = useCallback((block: EditorBlock, e: React.MouseEvent) => {
    e.stopPropagation();
    const isLocked = block.canvasStyleExt?.locked ?? false;
    updateCanvasBlock(block.id, {
      canvasStyleExt: { ...block.canvasStyleExt, locked: !isLocked },
    });
    markLayers(isLocked ? 'Unlock layer' : 'Lock layer', [block.id]);
  }, [updateCanvasBlock, markLayers]);

  // Inline renaming
  const startRename = useCallback((id: string, currentLabel: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setEditingId(id);
    setEditingName(currentLabel);
  }, []);

  const commitRename = useCallback(() => {
    if (!editingId) return;
    const trimmed = editingName.trim();
    const targetBlock = pageBlocks.find(b => b.id === editingId);
    if (targetBlock) {
      updateCanvasBlock(editingId, {
        canvasStyleExt: { ...targetBlock.canvasStyleExt, name: trimmed || undefined },
      });
      markLayers('Rename layer', [editingId]);
    }
    setEditingId(null);
  }, [editingId, editingName, pageBlocks, updateCanvasBlock, markLayers]);

  // Context Menu handlers
  const handleContextMenu = useCallback((e: React.MouseEvent, blockId: string | null = null, groupId: string | null = null) => {
    e.preventDefault();
    e.stopPropagation();
    if (blockId && !selectedIds.has(blockId)) {
      // Right-clicking a row selects exactly that layer (never its whole group).
      onSelect(blockId, e.shiftKey, { deep: true });
    }
    setContextMenu({ x: e.clientX, y: e.clientY, blockId, groupId });
  }, [selectedIds, onSelect]);

  const handleContextAction = useCallback((action: string) => {
    if (!contextMenu) return;
    const { blockId, groupId } = contextMenu;
    const selectedList = Array.from(selectedIds);
    const activeIds = selectedList.length > 0 ? selectedList : (blockId ? [blockId] : []);

    switch (action) {
      case 'rename':
        if (blockId) {
          const b = pageBlocks.find(x => x.id === blockId);
          if (b) startRename(b.id, getBlockLabel(b));
        }
        break;
      case 'duplicate':
        if (activeIds.length > 0) {
          duplicateBlocks(activeIds, { dx: 20, dy: 20 });
          markLayers('Duplicate layers', activeIds);
        }
        break;
      case 'delete':
        activeIds.forEach(id => deleteCanvasBlock(id));
        markLayers('Delete layers', activeIds);
        break;
      case 'group':
        if (activeIds.length > 0) {
          groupBlocks(activeIds);
          markLayers('Group layers', activeIds);
        }
        break;
      case 'ungroup':
        if (groupId) {
          ungroupBlocks(groupId);
        } else if (activeIds.length > 0) {
          activeIds.forEach(id => {
            const b = pageBlocks.find(x => x.id === id);
            if (b?.groupId) ungroupBlocks(b.groupId);
          });
        }
        markLayers('Ungroup layers', activeIds.length ? activeIds : undefined, groupId ?? undefined);
        break;
      case 'bring-front': {
        const maxZ = Math.max(...pageBlocks.map(b => b.zIndex ?? 0), 0);
        updateCanvasBlocks(activeIds.map((id, idx) => ({ id, updates: { zIndex: maxZ + 1 + idx } })));
        markLayers('Bring to front', activeIds);
        break;
      }
      case 'send-back': {
        const minZ = Math.min(...pageBlocks.map(b => b.zIndex ?? 0), 0);
        updateCanvasBlocks(activeIds.map((id, idx) => ({ id, updates: { zIndex: minZ - 1 - idx } })));
        markLayers('Send to back', activeIds);
        break;
      }
      case 'bring-forward':
      case 'send-backward': {
        // Swap zIndex with whichever sibling is adjacent in sorted z-order, not +1 on the raw
        // value — drag-reorder spaces siblings by 10 (see the drop handlers below), so a bare
        // +1 can land between two real values without ever crossing the intended neighbour.
        // The whole selection is resolved in one pass: pageBlocks is a render-time memo that
        // does not see writes from earlier iterations, so a per-id loop would move later
        // selected blocks the wrong way.
        const updates = moveSelectionInZOrder(pageBlocks, activeIds, action === 'bring-forward' ? 'forward' : 'backward');
        if (updates.length > 0) {
          updateCanvasBlocks(updates.map(u => ({ id: u.id, updates: { zIndex: u.zIndex } })));
          markLayers(action === 'bring-forward' ? 'Bring forward' : 'Send backward', activeIds);
        }
        break;
      }
      case 'toggle-lock': {
        const anyUnlocked = activeIds.some(id => !pageBlocks.find(x => x.id === id)?.canvasStyleExt?.locked);
        updateCanvasBlocks(activeIds.map(id => {
          const b = pageBlocks.find(x => x.id === id);
          return { id, updates: { canvasStyleExt: { ...(b?.canvasStyleExt ?? {}), locked: anyUnlocked } } };
        }));
        markLayers(anyUnlocked ? 'Lock layers' : 'Unlock layers', activeIds);
        break;
      }
      case 'toggle-hide': {
        const anyVisible = activeIds.some(id => (pageBlocks.find(x => x.id === id)?.canvasStyleExt?.opacity ?? 1) > 0);
        updateCanvasBlocks(activeIds.map(id => {
          const b = pageBlocks.find(x => x.id === id);
          return { id, updates: { canvasStyleExt: { ...(b?.canvasStyleExt ?? {}), opacity: anyVisible ? 0 : 1 } } };
        }));
        markLayers(anyVisible ? 'Hide layers' : 'Show layers', activeIds);
        break;
      }
    }
    setContextMenu(null);
  }, [contextMenu, selectedIds, pageBlocks, duplicateBlocks, deleteCanvasBlock, groupBlocks, ungroupBlocks, updateCanvasBlocks, startRename, markLayers]);

  // Adaptive Context Menu Capabilities
  const selectedList = useMemo(() => Array.from(selectedIds), [selectedIds]);
  const activeIds = contextMenu ? (selectedList.length > 0 ? selectedList : (contextMenu.blockId ? [contextMenu.blockId] : [])) : [];

  const canGroup = activeIds.length >= 2;
  const canUngroup = Boolean(
    contextMenu?.groupId ||
    activeIds.some(id => {
      const b = pageBlocks.find(x => x.id === id);
      return b && b.groupId;
    })
  );

  // Drag & Drop reordering logic (copied math & nesting logic from TreeItem.tsx)
  const handleDragStart = useCallback((e: React.DragEvent, id: string) => {
    if (editingId) {
      e.preventDefault();
      return;
    }
    
    // Create a 1x1 empty canvas to perfectly hide the native drag preview cross-browser
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    e.dataTransfer.setDragImage(canvas, 0, 0);

    setDraggedId(id);
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.dropEffect = 'move';
    document.body.style.cursor = 'grabbing';
  }, [editingId]);

  useEffect(() => {
    if (draggedId) {
      // Animation frame for custom cursor portal
      let reqId: number;
      const update = () => {
        const node = document.getElementById('canvas-drag-preview-portal');
        if (node && dragCursor.ready) {
          node.style.transform = `translate(${dragCursor.x}px, ${dragCursor.y}px)`;
        }
        reqId = requestAnimationFrame(update);
      };
      reqId = requestAnimationFrame(update);
      
      // Global dragover to prevent cursor flashing ANYWHERE on screen
      const handleGlobalDragOver = (e: DragEvent) => {
        e.preventDefault();
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = 'move';
        }
      };
      // Use document with capture: true to intercept all events before React
      document.addEventListener('dragover', handleGlobalDragOver, { capture: true });
      document.addEventListener('dragenter', handleGlobalDragOver, { capture: true });
      
      // Force grabbing cursor globally (HTML5 native drag ignores this on most OSes, but added for completeness)
      const style = document.createElement('style');
      style.innerHTML = `* { cursor: grabbing !important; }`;
      document.head.appendChild(style);
      
      return () => {
        cancelAnimationFrame(reqId);
        document.removeEventListener('dragover', handleGlobalDragOver, { capture: true });
        document.removeEventListener('dragenter', handleGlobalDragOver, { capture: true });
        if (style.parentNode) {
          style.parentNode.removeChild(style);
        }
      };
    }
  }, [draggedId, dragCursor]);

  const handleDragOver = useCallback((e: React.DragEvent, targetItem: TreeItemEntry) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (!draggedId) return;

    const cleanDragId = draggedId.replace('group-', '');
    const targetBlockId = targetItem.kind === 'group' ? `group-${targetItem.groupId}` : targetItem.id;

    // Condition 1: Hovering over self
    if (cleanDragId === targetBlockId.replace('group-', '')) {
      setDragTarget(null);
      return;
    }

    // Condition 2: Hovering over a descendant block
    if (!draggedId.startsWith('group-')) {
      const descendants = getDescendantBlockIds(pageBlocks, cleanDragId);
      if (targetItem.kind !== 'group' && descendants.has(targetItem.id)) {
        setDragTarget(null);
        return;
      }
      if (targetItem.kind === 'group' && targetItem.members.some(m => descendants.has(m.id))) {
        setDragTarget(null);
        return;
      }
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    const height = rect.height;

    let position: 'above' | 'below' | 'inside' | 'inside-top' = 'above';
    const canNestInside = targetItem.kind === 'frame' || targetItem.kind === 'group';

    if (canNestInside) {
      const threshold = height * 0.3;
      if (offsetY < threshold) {
        position = 'above';
      } else if (offsetY > height - threshold) {
        const isExpanded = targetItem.kind === 'group' ? expanded.has(targetItem.groupId) : expanded.has(targetBlockId);
        if (isExpanded) {
          position = 'inside-top';
        } else {
          position = 'below';
        }
      } else {
        position = 'inside';
      }
    } else {
      position = offsetY < height * 0.5 ? 'above' : 'below';
    }

    // Condition 3: Hovering inside current parent
    let draggedParentId: string | null = null;
    let draggedGroupId: string | null = null;

    if (draggedId.startsWith('group-')) {
      const gId = draggedId.replace('group-', '');
      const member = pageBlocks.find(b => b.groupId === gId);
      if (member) {
        draggedParentId = member.parentId ?? null;
        draggedGroupId = gId;
      }
    } else {
      const draggedBlock = pageBlocks.find(b => b.id === cleanDragId);
      draggedParentId = draggedBlock?.parentId ?? null;
      draggedGroupId = draggedBlock?.groupId ?? null;
    }

    const targetParentId = targetItem.kind === 'group' ? (targetItem.members[0]?.parentId ?? null) : (targetItem.block.parentId ?? null);
    const targetGroupId = targetItem.kind === 'group' ? targetItem.groupId : (targetItem.block.groupId ?? null);

    if (position === 'inside' || position === 'inside-top') {
      if (targetItem.kind === 'frame' && draggedParentId === targetItem.id && draggedGroupId == null) {
        if (position === 'inside') {
          setDragTarget(null);
          return;
        }
      }
      if (targetItem.kind === 'group' && draggedGroupId === targetItem.groupId) {
        if (position === 'inside') {
          setDragTarget(null);
          return;
        }
      }
    }

    // Condition 4: Adjacent sibling no-ops
    const sameParent = (draggedParentId ?? null) === (targetParentId ?? null);
    if (sameParent && (draggedGroupId ?? null) === (targetGroupId ?? null) && position !== 'inside' && position !== 'inside-top') {
      const siblings = getChildItems(targetParentId, pageBlocks);
      const dragIdx = siblings.findIndex(b => b.id === draggedId);
      const targetIdx = siblings.findIndex(b => b.id === targetBlockId);

      if (dragIdx !== -1 && targetIdx !== -1) {
        if (targetIdx === dragIdx - 1 && position === 'below') {
          setDragTarget(null);
          return;
        }
        if (targetIdx === dragIdx + 1 && position === 'above') {
          setDragTarget(null);
          return;
        }
      }
    }

    setDragTarget({ targetId: targetBlockId, position });
  }, [draggedId, pageBlocks]);

  const handleDrop = useCallback((e: React.DragEvent, targetItem: TreeItemEntry) => {
    e.preventDefault();
    e.stopPropagation();
    document.body.style.cursor = '';
    if (!draggedId || !dragTarget) {
      setDraggedId(null);
      setDragTarget(null);
      return;
    }

    const { position } = dragTarget;

    // Gather all block IDs to be moved
    let activeDragIds: string[] = [];
    if (draggedId.startsWith('group-')) {
      const gId = draggedId.replace('group-', '');
      activeDragIds = pageBlocks.filter(b => b.groupId === gId).map(b => b.id);
    } else if (selectedIds.has(draggedId) && selectedIds.size > 1) {
      activeDragIds = Array.from(selectedIds);
    } else {
      activeDragIds = [draggedId];
    }

    // Block cyclic drop
    if (targetItem.kind !== 'group' && activeDragIds.includes(targetItem.id)) {
      setDraggedId(null);
      setDragTarget(null);
      return;
    }
    if (targetItem.kind === 'group' && targetItem.members.some(m => activeDragIds.includes(m.id))) {
      setDraggedId(null);
      setDragTarget(null);
      return;
    }

    const activeSet = new Set(activeDragIds);
    const draggedBlocks = activeDragIds.map(id => pageBlocks.find(b => b.id === id)!).filter(Boolean);
    const blocksWithoutDragged = pageBlocks.filter(b => !activeSet.has(b.id));

    if (position === 'inside' || position === 'inside-top') {
      if (targetItem.kind === 'frame') {
        const childItems = getChildItems(targetItem.id, blocksWithoutDragged);
        // Dragged items go at the top (start) of the frame's children
        const newSiblings = [
          ...draggedBlocks,
          ...childItems.flatMap(item => item.kind === 'group' ? item.members : [item.block])
        ];

        updateCanvasBlocks(
          newSiblings.map((b, idx) => {
            const isDragged = activeSet.has(b.id);
            return {
              id: b.id,
              updates: {
                parentId: targetItem.id,
                groupId: isDragged ? (draggedId.startsWith('group-') ? b.groupId : undefined) : (b.groupId ?? undefined),
                zIndex: (newSiblings.length - idx) * 10,
              },
            };
          })
        );
      } else if (targetItem.kind === 'group') {
        const targetParentId = targetItem.members[0]?.parentId ?? null;
        const targetGroupId = targetItem.groupId;

        const siblings = getChildItems(targetParentId, blocksWithoutDragged);
        const groupItem = siblings.find(s => s.id === `group-${targetGroupId}`);
        
        if (groupItem && groupItem.kind === 'group') {
          // Add to top of group
          const newGroupMembers = [...draggedBlocks, ...groupItem.members];
          // Replace group in siblings
          const newSiblings = siblings.flatMap(item => {
             if (item.id === `group-${targetGroupId}`) {
                return newGroupMembers;
             }
             return item.kind === 'group' ? item.members : [item.block];
          });
          updateCanvasBlocks(
            newSiblings.map((b, idx) => ({
              id: b.id,
              updates: {
                parentId: targetParentId ?? undefined,
                groupId: newGroupMembers.some(m => m.id === b.id) ? (targetGroupId ?? undefined) : (b.groupId ?? undefined),
                zIndex: (newSiblings.length - idx) * 10,
              },
            }))
          );
        }
      }
    } else {
      const targetParentId = targetItem.kind === 'group' ? (targetItem.members[0]?.parentId ?? null) : (targetItem.block.parentId ?? null);
      
      const targetGroupId = targetItem.kind === 'block' && targetItem.block.groupId ? targetItem.block.groupId : null;
      // If target is a group, we insert adjacent to the whole group, so we shouldn't join it. targetGroupId remains null.
      // If target is a block with a groupId, we insert inside that group, adjacent to the block.

      if (targetGroupId) {
         // Target is a block INSIDE a group. We insert inside the same group.
         const siblings = getChildItems(targetParentId, blocksWithoutDragged);
         const groupItem = siblings.find(s => s.id === `group-${targetGroupId}`);
         if (groupItem && groupItem.kind === 'group') {
           const members = groupItem.members;
           const targetIdx = members.findIndex(m => m.id === targetItem.id);
           const insertIdx = position === 'above' ? (targetIdx !== -1 ? targetIdx : 0) : (targetIdx !== -1 ? targetIdx + 1 : members.length);
           
           const newGroupMembers = [
             ...members.slice(0, insertIdx),
             ...draggedBlocks,
             ...members.slice(insertIdx)
           ];

           const newSiblings = siblings.flatMap(item => {
             if (item.id === `group-${targetGroupId}`) return newGroupMembers;
             return item.kind === 'group' ? item.members : [item.block];
           });

           updateCanvasBlocks(
             newSiblings.map((b, idx) => ({
               id: b.id,
               updates: {
                 parentId: targetParentId ?? undefined,
                 groupId: newGroupMembers.some(m => m.id === b.id) ? (targetGroupId ?? undefined) : (b.groupId ?? undefined),
                 zIndex: (newSiblings.length - idx) * 10,
               },
             }))
           );
         }
      } else {
         // Target is at the root/frame level (a frame, a whole group, or a loose block)
         const siblings = getChildItems(targetParentId, blocksWithoutDragged);
         const targetBlockId = targetItem.kind === 'group' ? `group-${targetItem.groupId}` : targetItem.id;
         const targetIdx = siblings.findIndex(s => s.id === targetBlockId);
         const insertIdx = position === 'above' ? (targetIdx !== -1 ? targetIdx : 0) : (targetIdx !== -1 ? targetIdx + 1 : siblings.length);

         const newSiblings = [
           ...siblings.slice(0, insertIdx),
           // Dragged items are inserted here.
           // They keep their groupId if they are a group, otherwise undefined.
           { id: 'placeholder', kind: 'dragged_placeholder' as any, blocks: draggedBlocks },
           ...siblings.slice(insertIdx)
         ];

         const flattenedSiblings = newSiblings.flatMap(item => {
           if ((item as any).kind === 'dragged_placeholder' as any) return (item as any).blocks as EditorBlock[];
           if ((item as any).kind === 'group') return (item as any).members;
           return (item as any).block;
         });

         updateCanvasBlocks(
           flattenedSiblings.map((b, idx) => {
             const isDragged = activeSet.has(b.id);
             return {
               id: b.id,
               updates: {
                 parentId: targetParentId ?? undefined,
                 groupId: isDragged ? (draggedId.startsWith('group-') ? (b.groupId ?? undefined) : undefined) : (b.groupId ?? undefined),
                 zIndex: (flattenedSiblings.length - idx) * 10,
               },
             };
           })
         );
      }
    }

    markLayers('Reorder layers', [draggedId ?? 'x', dragTarget?.targetId ?? ''], 'drop');
    setDraggedId(null);
    setDragTarget(null);
  }, [draggedId, dragTarget, pageBlocks, selectedIds, updateCanvasBlocks, markLayers]);

  /**
   * Plain click on a group row: select every member (replacing the selection). Uses the explicit
   * id list when available — calling `onSelect(member, true)` per member would now toggle the
   * whole group on/off under the S6 rules (group-aware additive) and cancel itself out.
   */
  const selectGroup = useCallback((groupId: string, members: EditorBlock[], e: React.MouseEvent) => {
    e.stopPropagation();
    if (members.length === 0) return;
    if (onSelectRange) {
      onSelectRange(members.map((m) => m.id));
      return;
    }
    onSelect(members[0].id, e.shiftKey);
  }, [onSelect, onSelectRange]);

  /** Visible rows in DOM order (selectable block ids per row) — the reference for Shift ranges. */
  const visibleRowRefs = useCallback((): LayerRowRef[] => {
    const root = contentRef.current;
    if (!root) return [];
    return [...root.querySelectorAll<HTMLElement>('[data-layer-row]')].map((el) => ({
      key: el.dataset.layerRow ?? '',
      ids: (el.dataset.rowIds ?? '').split(',').filter(Boolean),
    }));
  }, []);

  /**
   * Tree click model (S5, Figma-like): click selects the row's own layer (deep — clicking a
   * member row inside an expanded group selects just that layer, never the whole group; group
   * rows keep their own handler), ⌘/Ctrl-click toggles one row, Shift-click selects the range
   * of visible rows between the last clicked row and this one (group rows expand to their
   * members). Without an onSelectRange hook Shift keeps the old additive toggle.
   */
  const handleBlockRowClick = useCallback((e: React.MouseEvent, blockId: string) => {
    if (e.shiftKey && anchorRef.current && onSelectRange) {
      const ids = rangeLayerRowIds(visibleRowRefs(), anchorRef.current, blockId);
      if (ids.length > 0) { onSelectRange(ids); return; }
    }
    const deep = { deep: true };
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey) {
      onSelect(blockId, true, deep);
      anchorRef.current = blockId;
      return;
    }
    onSelect(blockId, e.shiftKey, deep);
    anchorRef.current = blockId;
  }, [onSelect, onSelectRange, visibleRowRefs]);

  const handleGroupRowClick = useCallback((e: React.MouseEvent, groupId: string, members: EditorBlock[]) => {
    if (members.length === 0) return;
    e.stopPropagation();
    const rowKey = `group-${groupId}`;
    if (e.shiftKey && anchorRef.current && onSelectRange) {
      const ids = rangeLayerRowIds(visibleRowRefs(), anchorRef.current, rowKey);
      if (ids.length > 0) { onSelectRange(ids); return; }
    }
    if (e.shiftKey && !anchorRef.current) {
      // First Shift-click in the tree: toggle the whole group in/out of the current selection.
      const memberIds = members.map((m) => m.id);
      const allSelected = memberIds.every((id) => selectedIds.has(id));
      if (onSelectRange) {
        onSelectRange(allSelected
          ? [...selectedIds].filter((id) => !memberIds.includes(id))
          : [...new Set([...selectedIds, ...memberIds])]);
      } else {
        onSelect(members[0].id, true);
      }
      anchorRef.current = rowKey;
      return;
    }
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey) {
      const allSelected = members.every((m) => selectedIds.has(m.id));
      if (onSelectRange) {
        const memberIds = new Set(members.map((m) => m.id));
        const base = allSelected
          ? [...selectedIds].filter((id) => !memberIds.has(id))
          : [...selectedIds, ...members.filter((m) => !selectedIds.has(m.id)).map((m) => m.id)];
        onSelectRange(base);
      } else {
        onSelect(members[0].id, true);
      }
      anchorRef.current = rowKey;
      return;
    }
    selectGroup(groupId, members, e);
    anchorRef.current = rowKey;
  }, [onSelect, onSelectRange, selectedIds, selectGroup, visibleRowRefs]);

  // Multi-nesting Layer Row Renderer (Recursive for nested frames & groups inside frames)
  const renderLayerRow = (block: EditorBlock, depth: number = 0, isDragOverlay = false) => {
    const isSelected = selectedIds.has(block.id);
    const isHidden = (block.canvasStyleExt?.opacity ?? 1) === 0;
    const isLocked = block.canvasStyleExt?.locked ?? false;
    const isBeingEdited = editingId === block.id;
    const isDraggingThis = draggedId === block.id || (draggedId && selectedIds.has(draggedId) && isSelected);

    const isDropTargetAbove = dragTarget?.targetId === block.id && dragTarget.position === 'above' && !isDragOverlay;
    const isDropTargetBelow = dragTarget?.targetId === block.id && dragTarget.position === 'below' && !isDragOverlay;
    const isDropTargetInside = dragTarget?.targetId === block.id && dragTarget.position === 'inside' && !isDragOverlay;
    const isDropTargetInsideTop = dragTarget?.targetId === block.id && dragTarget.position === 'inside-top' && !isDragOverlay;

    const isExpanded = expanded.has(block.id);

    // Multi-nesting: calculate hierarchical children inside this frame (frames, groups, loose blocks)
    const directChildren = pageBlocks.filter(b => b.parentId === block.id);
    const childItems: TreeItemEntry[] = [];
    if (block.type === 'frame') {
      const processedGroupIds = new Set<string>();
      for (const b of directChildren) {
        if (b.type === 'frame') {
          childItems.push({ id: b.id, kind: 'frame', block: b, zIndex: b.zIndex ?? 0 });
        } else if (b.groupId) {
          if (!processedGroupIds.has(b.groupId)) {
            processedGroupIds.add(b.groupId);
            const members = directChildren
              .filter(m => m.groupId === b.groupId)
              .sort((x, y) => (y.zIndex ?? 0) - (x.zIndex ?? 0));
            const maxZ = Math.max(...members.map(m => m.zIndex ?? 0), 0);
            childItems.push({ id: `group-${b.groupId}`, kind: 'group', groupId: b.groupId, members, zIndex: maxZ });
          }
        } else {
          childItems.push({ id: b.id, kind: 'block', block: b, zIndex: b.zIndex ?? 0 });
        }
      }
      childItems.sort((a, b) => b.zIndex - a.zIndex);
    }

    return (
      <div key={block.id} className="relative">
        <div className="relative">
          {/* Top Drop Indicator Line (1px, indented to match row nesting depth) */}
          {isDropTargetAbove && (
            <div
              className="absolute right-1 top-[-1px] h-[1px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-150 animate-in fade-in"
              style={{ left: 8 + depth * 14 }}
            />
          )}

          <div
            id={block.id} data-layer-row={block.id} data-row-ids={block.id} draggable={!isBeingEdited}
            onDragStart={(e) => handleDragStart(e, block.id)}
            onDrag={(e) => {
              if (e.clientX !== 0 || e.clientY !== 0) {
                dragCursor.x = e.clientX;
                dragCursor.y = e.clientY;
                dragCursor.ready = true;
              }
            }}
            onDragOver={(e) => handleDragOver(e, { id: block.id, kind: block.type === 'frame' ? 'frame' : 'block', block, zIndex: block.zIndex ?? 0 })}
            onDrop={(e) => handleDrop(e, { id: block.id, kind: block.type === 'frame' ? 'frame' : 'block', block, zIndex: block.zIndex ?? 0 })}
            onDragEnd={() => { setDraggedId(null); setDragTarget(null); }}
            onContextMenu={(e) => handleContextMenu(e, block.id)}
            onClick={(e) => handleBlockRowClick(e, block.id)}
            onDoubleClick={(e) => startRename(block.id, getBlockLabel(block), e)}
            className={cn(
              "group relative h-7 flex items-center gap-1.5 px-2 mx-1 rounded-[var(--radius-small)] cursor-grab active:cursor-grabbing select-none border border-transparent transition-all duration-150 ease-in-out text-[var(--bone-100)]",
              isDraggingThis && !isDragOverlay
              ? "opacity-20"
              : isDragOverlay
                ? "bg-[var(--app-dark)] shadow-md border border-[var(--bone-10)] !mx-0 w-[240px]"
                : isSelected
                  ? "bg-[var(--tone-blue-soft)] font-medium"
                  : "opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]",
              isDropTargetInside && "bg-[var(--tone-blue-soft)] border border-[var(--brand-blue)]"
            )}
            style={{ paddingLeft: 8 + depth * 14 }}
          >
            {/* Collapse/Expand Arrow (hidden if frame is empty) */}
            {block.type === 'frame' && childItems.length > 0 ? (
              <button
                onClick={(e) => toggleExpand(block.id, e)}
                className={cn(
                  "w-4 h-4 flex items-center justify-center rounded-[var(--radius-small)] text-[var(--bone-100)] hover:bg-[var(--bone-10)] transition-colors flex-shrink-0 cursor-pointer",
                  isSelected ? "opacity-100" : "opacity-40 group-hover:opacity-90"
                )}
              >
                {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              </button>
            ) : (
              <div className="w-4 flex-shrink-0" />
            )}

            {/* Type Icon (solid color + opacity fix for crisp stroke) */}
            <div className={cn("w-4 h-4 flex items-center justify-center flex-shrink-0 text-[var(--bone-100)]", isSelected ? "opacity-100" : "opacity-60", isHidden && "opacity-35")}>
              {getBlockIcon(block)}
            </div>

            {/* Label or Inline Edit */}
            <div className="flex-1 min-w-0 pr-1">
              {isBeingEdited ? (
                <input
                  autoFocus
                  className="w-full h-5 bg-[var(--sys-color)] text-[var(--bone-100)] text-[11px] px-1.5 rounded-[var(--radius-small)] border border-[var(--brand-blue)] outline-none font-normal"
                  value={editingName}
                  onChange={(e) => setEditingName(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') setEditingId(null);
                  }}
                  onClick={(e) => e.stopPropagation()}
                />
              ) : (
                <span className={cn("text-[11px] truncate block font-normal", isHidden && "opacity-35")}>
                  {getBlockLabel(block)}
                </span>
              )}
            </div>

            {/* Eye and Lock Action Buttons */}
            <div className="flex items-center gap-0.5 flex-shrink-0">
              {(isLocked || isHidden) ? (
                <div className="flex items-center gap-0.5">
                  {isLocked && (
                    <button type="button" aria-label={isLocked ? 'Unlock' : 'Lock'} title={isLocked ? 'Unlock' : 'Lock'} onClick={(e) => toggleLock(block, e)} className="p-0.5 rounded-[var(--radius-small)] hover:bg-[var(--bone-10)] text-[var(--bone-100)] opacity-60">
                      <Lock className="w-3 h-3" />
                    </button>
                  )}
                  {isHidden && (
                    <button type="button" aria-label={isHidden ? 'Show' : 'Hide'} title={isHidden ? 'Show' : 'Hide'} onClick={(e) => toggleVisibility(block, e)} className="p-0.5 rounded-[var(--radius-small)] hover:bg-[var(--bone-10)] text-[var(--bone-100)] opacity-40">
                      <EyeOff className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity text-[var(--bone-100)]">
                  <button type="button" aria-label={isLocked ? 'Unlock' : 'Lock'} title={isLocked ? 'Unlock' : 'Lock'} onClick={(e) => toggleLock(block, e)} className="p-0.5 rounded-[var(--radius-small)] hover:bg-[var(--bone-10)] opacity-60 hover:opacity-100">
                    <Unlock className="w-3 h-3" />
                  </button>
                  <button type="button" aria-label={isHidden ? 'Show' : 'Hide'} title={isHidden ? 'Show' : 'Hide'} onClick={(e) => toggleVisibility(block, e)} className="p-0.5 rounded-[var(--radius-small)] hover:bg-[var(--bone-10)] opacity-60 hover:opacity-100">
                    <Eye className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Drop Indicator Line (1px, indented to match row nesting depth) */}
          {isDropTargetBelow && (
            <div
              className="absolute right-1 bottom-[-1px] h-[1px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-150 animate-in fade-in"
              style={{ left: 8 + depth * 14 }}
            />
          )}
          
          {/* Bottom Drop Indicator Line (first child) */}
          {isDropTargetInsideTop && (
            <div
              className="absolute right-1 bottom-[-1px] h-[1px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-150 animate-in fade-in"
              style={{ left: 8 + (depth + 1) * 14 }}
            />
          )}
        </div>

        {/* Render Nested Frame Children Recursively */}
        {!isDragOverlay && block.type === 'frame' && isExpanded && childItems.length > 0 && (
          <div className="relative flex flex-col gap-[1px] mt-[1px]">
            {childItems.map(item => {
              if (item.kind === 'frame' || item.kind === 'block') {
                return renderLayerRow(item.block, depth + 1, isDragOverlay);
              }
              const groupIndex = Array.from(groupMap.keys()).indexOf(item.groupId);
              return renderGroupRow(item.groupId, item.members, Math.max(0, groupIndex), depth + 1, isDragOverlay);
            })}
          </div>
        )}
      </div>
    );
  };

  // Group Row Renderer with depth parameter for multi-nesting support
  const renderGroupRow = (groupId: string, members: EditorBlock[], groupIndex: number, depth: number = 0, isDragOverlay = false) => {
    const isGroupSelected = members.some(m => selectedIds.has(m.id));
    const isExpanded = expanded.has(groupId);
    const groupName = `Group ${groupIndex + 1}`;
    const groupDragId = `group-${groupId}`;
    const isDraggingGroup = draggedId === groupDragId;

    const isDropTargetAbove = dragTarget?.targetId === groupDragId && dragTarget.position === 'above' && !isDragOverlay;
    const isDropTargetBelow = dragTarget?.targetId === groupDragId && dragTarget.position === 'below' && !isDragOverlay;
    const isDropTargetInside = dragTarget?.targetId === groupDragId && dragTarget.position === 'inside' && !isDragOverlay;
    const isDropTargetInsideTop = dragTarget?.targetId === groupDragId && dragTarget.position === 'inside-top' && !isDragOverlay;

    return (
      <div key={groupId} className="relative">
        <div className="relative">
          {/* Top Drop Indicator Line */}
          {isDropTargetAbove && (
            <div
              className="absolute right-1 top-[-1px] h-[1px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-150 animate-in fade-in"
              style={{ left: 8 + depth * 14 }}
            />
          )}

          <div
            id={groupDragId}
            data-layer-row={groupDragId}
            data-row-ids={members.map(m => m.id).join(',')}
            draggable
            onDragStart={(e) => handleDragStart(e, groupDragId)}
            onDrag={(e) => {
              if (e.clientX !== 0 || e.clientY !== 0) {
                dragCursor.x = e.clientX;
                dragCursor.y = e.clientY;
                dragCursor.ready = true;
              }
            }}
            onDragOver={(e) => handleDragOver(e, { id: groupDragId, kind: 'group', groupId, members, zIndex: Math.max(...members.map(m => m.zIndex ?? 0), 0) })}
            onDrop={(e) => handleDrop(e, { id: groupDragId, kind: 'group', groupId, members, zIndex: Math.max(...members.map(m => m.zIndex ?? 0), 0) })}
            onDragEnd={() => { setDraggedId(null); setDragTarget(null); }}
            onContextMenu={(e) => handleContextMenu(e, null, groupId)}
            onClick={(e) => handleGroupRowClick(e, groupId, members)}
            className={cn(
              "group relative h-7 flex items-center gap-1.5 px-2 mx-1 rounded-[var(--radius-small)] cursor-grab active:cursor-grabbing select-none border border-transparent transition-all duration-150 ease-in-out text-[var(--bone-100)]",
              isDraggingGroup && !isDragOverlay
              ? "opacity-20"
              : isDragOverlay
                ? "bg-[var(--app-dark)] shadow-md border border-[var(--bone-10)] !mx-0 w-[240px]"
                : isGroupSelected
                  ? "bg-[var(--tone-blue-soft)] font-medium"
                  : "opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]",
              isDropTargetInside && "bg-[var(--tone-blue-soft)] border border-[var(--brand-blue)]"
            )}
            style={{ paddingLeft: 8 + depth * 14 }}
          >
            {/* Collapse/Expand Arrow (hidden if group is empty) */}
            {members.length > 0 ? (
              <button
                onClick={(e) => toggleExpand(groupId, e)}
                className="w-4 h-4 flex items-center justify-center rounded-[var(--radius-small)] text-[var(--bone-100)] opacity-40 group-hover:opacity-90 hover:bg-[var(--bone-10)] transition-colors flex-shrink-0 cursor-pointer"
              >
                {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              </button>
            ) : (
              <div className="w-4 flex-shrink-0" />
            )}

            <div className="w-4 h-4 flex items-center justify-center text-[var(--bone-100)] opacity-60 group-hover:opacity-100 flex-shrink-0">
              <Folder className="w-3.5 h-3.5" />
            </div>
            <div className="flex-1 text-[11px] truncate font-normal">
              {groupName}
              <span className="ml-1.5 text-[10px] opacity-40 font-normal">({members.length})</span>
            </div>
          </div>

          {/* Bottom Drop Indicator Line */}
          {isDropTargetBelow && (
            <div
              className="absolute right-1 bottom-[-1px] h-[1px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-150 animate-in fade-in"
              style={{ left: 8 + depth * 14 }}
            />
          )}
          
          {/* Bottom Drop Indicator Line (first child) */}
          {isDropTargetInsideTop && (
            <div
              className="absolute right-1 bottom-[-1px] h-[1px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-150 animate-in fade-in"
              style={{ left: 8 + (depth + 1) * 14 }}
            />
          )}
        </div>

        {/* Render Group Members */}
        {!isDragOverlay && isExpanded && members.length > 0 && (
          <div className="flex flex-col gap-[1px] mt-[1px]">
            {members.map(m => renderLayerRow(m, depth + 1, isDragOverlay))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={embedded
        ? 'flex h-full w-full flex-col overflow-hidden select-none'
        : 'w-[240px] flex flex-col overflow-hidden select-none shadow-[0_4px_12px_rgba(0,0,0,0.12)] canvas-floating-panel'}
      style={embedded ? undefined : {
        background: 'var(--app-panel)',
        border: '1px solid var(--bone-12)',
        borderRadius: 12,
      }}
    >
      {/* Header — Layers only (Assets tab removed with the Design pages direction); the shell rail has its own header when embedded */}
      {!embedded && (
        <div className="h-10 flex items-center gap-1.5 px-3 border-b border-[var(--bone-10)] flex-shrink-0 text-[10px] font-semibold text-[var(--bone-100)]">
          <Layers className="w-3 h-3 opacity-80" />
          Layers
        </div>
      )}

      {/* Main Panel Content */}
      <div 
        ref={contentRef}
        className={`flex-1 min-h-0 overflow-y-auto py-1 scrollbar-thin scrollbar-thumb-[rgba(233,233,226,0.1)] flex flex-col gap-[1px] ${embedded ? '' : 'max-h-[460px]'}`}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (e.target === e.currentTarget) setDragTarget(null);
        }}
      >
            {/* Unified Top-Level Items (Sorted strictly by zIndex descending: top of list = frontmost) */}
            {topLevelItems.map(item => {
              if (item.kind === 'frame' || item.kind === 'block') {
                return renderLayerRow(item.block, 0);
              }
              const groupIndex = Array.from(groupMap.keys()).indexOf(item.groupId);
              return renderGroupRow(item.groupId, item.members, Math.max(0, groupIndex), 0);
            })}

            {/* Empty state */}
            {pageBlocks.length === 0 && (
              <div className="flex flex-col items-center justify-center py-10 text-center px-4">
                <Layers className="w-6 h-6 text-[var(--bone-100)] opacity-30 mb-2 stroke-[1.5]" />
                <span className="text-[11px] text-[var(--bone-100)] opacity-40 font-medium">No layers yet</span>
                <span className="text-[10px] text-[var(--bone-100)] opacity-30 mt-0.5">Draw a shape or drop text to begin</span>
              </div>
            )}
      </div>

      {/* Custom Context Menu Portal matching App Default Context Menu */}
      {contextPresence.mounted && contextPresence.value && createPortal(
        <div
          className="fixed z-[99999] flowr-menu min-w-[170px] select-none"
          data-popup-state={contextPresence.state}
          data-popup-motion="down-left"
          style={{
            left: contextPresence.value.x,
            top: contextPresence.value.y,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => handleContextAction('rename')}
            className="popup-item flex items-center gap-2.5"
          >
            <Edit2 className="w-3.5 h-3.5 opacity-70" /> Rename
          </button>
          <button
            onClick={() => handleContextAction('duplicate')}
            className="popup-item flex items-center gap-2.5"
          >
            <Copy className="w-3.5 h-3.5 opacity-70" /> Duplicate
          </button>

          {/* Adaptive Group / Ungroup Options */}
          {(canGroup || canUngroup) && (
            <>
              <div className="popup-divider" />
              {canGroup && (
                <button
                  onClick={() => handleContextAction('group')}
                  className="popup-item flex items-center gap-2.5"
                >
                  <FolderPlus className="w-3.5 h-3.5 opacity-70" /> Group Selection
                </button>
              )}
              {canUngroup && (
                <button
                  onClick={() => handleContextAction('ungroup')}
                  className="popup-item flex items-center gap-2.5"
                >
                  <FolderMinus className="w-3.5 h-3.5 opacity-70" /> Ungroup
                </button>
              )}
            </>
          )}

          <div className="popup-divider" />

          <button
            onClick={() => handleContextAction('bring-front')}
            className="popup-item flex items-center gap-2.5"
          >
            <ArrowUpToLine className="w-3.5 h-3.5 opacity-70" /> Bring to Front
          </button>
          <button
            onClick={() => handleContextAction('bring-forward')}
            className="popup-item flex items-center gap-2.5"
          >
            <ArrowUp className="w-3.5 h-3.5 opacity-70" /> Bring Forward
          </button>
          <button
            onClick={() => handleContextAction('send-backward')}
            className="popup-item flex items-center gap-2.5"
          >
            <ArrowDown className="w-3.5 h-3.5 opacity-70" /> Send Backward
          </button>
          <button
            onClick={() => handleContextAction('send-back')}
            className="popup-item flex items-center gap-2.5"
          >
            <ArrowDownToLine className="w-3.5 h-3.5 opacity-70" /> Send to Back
          </button>

          <div className="popup-divider" />

          <button
            onClick={() => handleContextAction('toggle-lock')}
            className="popup-item flex items-center gap-2.5"
          >
            <Lock className="w-3.5 h-3.5 opacity-70" /> Lock / Unlock
          </button>
          <button
            onClick={() => handleContextAction('toggle-hide')}
            className="popup-item flex items-center gap-2.5"
          >
            <Eye className="w-3.5 h-3.5 opacity-70" /> Show / Hide
          </button>

          <div className="popup-divider" />

          <button
            onClick={() => handleContextAction('delete')}
            className="popup-item-danger flex items-center gap-2.5"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
        </div>,
        document.body
      )}

      {/* Custom Drag Preview Portal matching TreeItem */}
      {draggedId && createPortal(
        <div
          id="canvas-drag-preview-portal"
          className="fixed top-0 left-0 z-[10000] pointer-events-none"
          style={{ transform: 'translate(-9999px, -9999px)' }}
        >
          <div className="-translate-x-1/2 -translate-y-1/2 opacity-90 rounded-[var(--radius-small)] overflow-hidden">
            {(() => {
              if (draggedId.startsWith('group-')) {
                const groupId = draggedId.replace('group-', '');
                const members = pageBlocks.filter(b => b.groupId === groupId);
                return renderGroupRow(groupId, members, 0, 0, true);
              } else {
                const block = pageBlocks.find(b => b.id === draggedId);
                return block ? renderLayerRow(block, 0, true) : null;
              }
            })()}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
