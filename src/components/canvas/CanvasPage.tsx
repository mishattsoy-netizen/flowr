"use client";

import { Entity, useStore, generateId, EditorBlock, CanvasStyleExt } from '@/data/store';
import { Copy, ArrowUp, ArrowDown, Trash2, PanelRight, Layers, Magnet, Download, Check } from 'lucide-react';
import { computeGroupBounds } from '@/lib/frameLayout';
import { CanvasBlock } from './CanvasBlock';
import { CanvasToolbar, CanvasTool } from './CanvasToolbar';
import { CanvasContextBar } from './CanvasContextBar';
import { ScreenLayer, LinkEditPopover } from './canvasChrome';
import { CanvasPagesMenu, type CanvasPageInfo } from './CanvasPagesMenu';
import { CanvasFindBar } from './CanvasFindBar';
import { CanvasShortcutsSheet } from './CanvasShortcutsSheet';
import { CanvasBgMenu, type BgMenuItem } from './CanvasBgMenu';
import { setCanvasCommands, clearCanvasCommands } from '@/lib/canvas/canvasCommands';
import { labelColorForFill } from '@/lib/canvas/labelColor';
import { setAskCanvasContext } from '@/data/askContext';
import { reloadCanvasFromVault } from '@/data/vaultSync';
import { getCanvasClipboard, setCanvasClipboard, collectBlocksForClipboard, pasteOffsetFor } from '@/lib/canvas/clipboard';
import { CanvasLayersPanel } from './CanvasLayersPanel';
import { CanvasStylePanel } from './CanvasStylePanel';
import { CanvasConnections } from './CanvasConnections';
import { CanvasShapeLayer } from './CanvasShapeLayer';
import { MultiSelectionBox } from './MultiSelectionBox';
import { MediaUploadPopover } from './MediaUploadPopover';
import { useCanvasHistory } from '@/hooks/useCanvasHistory';
import { useCanvasViewport, MIN_ZOOM, MAX_ZOOM, ZOOM_STEP } from '@/hooks/useCanvasViewport';
import { useCanvasKeyboard } from '@/hooks/useCanvasKeyboard';
import { useBindingDrag } from '@/hooks/useBindingDrag';
import { useCanvasSnap } from '@/hooks/useCanvasSnap';
import { useCanvasMultiSelect } from '@/hooks/useCanvasMultiSelect';
import { useDrag } from '@/hooks/useDrag';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useFlowState } from '@/hooks/useFlowState';
import { useEraser } from '@/hooks/useEraser';
import { FlowPreview } from './FlowPreview';
import { buildArrowBlock } from '@/lib/canvas/arrowCreate';
import { resolveArrowStroke, constrainToAngle, buildArrowCreationFields } from '@/lib/canvas/arrowDraw';
import { exportCanvasToPng, copyCanvasToClipboard } from '@/lib/canvasExport';
import { getCanvasEngine } from '@/lib/canvas/engine/registry';
import { useCanvasEngine } from '@/data/canvasEngine';
import { CanvasEngineContext } from './CanvasEngineContext';
// Cloud sharing / canvas sync / Supabase were removed in the fork; local stubs
// keep the legacy custom canvas page compiling until it is replaced (Slice 3.3).
import { resolvePoints } from '@/lib/geometry/resolvePoints';
import { calculateSplineBounds } from '@/lib/geometry/splines';
import { getCornerRadius, getDiamondSvgPath } from '@/lib/geometry/outline';
import { computeBlocksBoundingBox, computeCenteredViewport } from '@/lib/canvas/canvasBounds';
import { Tooltip } from '@/components/layout/Tooltip';
import { useDragState, activeDragOffsets } from '@/lib/canvasDragState';
import { resolvePointerUpCoords, capturePointer, releasePointer, type PointerTrack } from '@/lib/canvas/pointer';
const supabase: any = null;
import { cn } from '@/lib/utils';
import type { HandlePosition } from './ResizeHandle';
import { classifyBindingAt, findBindableBlockAt, sideCenterBinding, nearestBindDotSide, rectOf, resolveBindingAt } from '@/lib/canvas/classifyBinding';
import { blockOutlineKind } from '@/lib/geometry/binding';
import { nearestPointOnOutline } from '@/lib/geometry/outline';
import { getBoundText } from '@/lib/canvas/boundText';
import type { ArrowBinding, GeoShapeKind } from '@/data/store.types';
import { GEO_DEFAULT_SIZE, STICKY_DEFAULT_SIZE, STICKY_FONT_SIZE, STICKY_STYLE, geoOverlayPaths, geoPathData, isGeoShapeKind } from '@/lib/canvas/geoShapes';

export function CanvasPage({ entity, isLoading }: { entity: Entity; isLoading?: boolean }) {
  const [activeTool, setActiveTool] = useState<CanvasTool>('select');
  const [showLayers, setShowLayers] = useState(true);
  const [showStylePanel, setShowStylePanel] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [linkEditId, setLinkEditId] = useState<string | null>(null);
  const [gridSnap, setGridSnap] = useState(false);
  const [toolLock, setToolLock] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIndex, setFindIndex] = useState(-1);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [viewOnly, setViewOnly] = useState(false);
  // S8.3: an external write (agent tools) hit this board while local edits were unsaved.
  const [remoteDirty, setRemoteDirty] = useState(false);
  const viewOnlyRef = useRef(viewOnly);
  viewOnlyRef.current = viewOnly;
  const [bgMenu, setBgMenu] = useState<{ x: number; y: number } | null>(null);
  const toolLockRef = useRef(toolLock);
  toolLockRef.current = toolLock;
  const textDragStartRef = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null);
  const [selectedPointIndex, setSelectedPointIndex] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [hoveredFrameId, setHoveredFrameId] = useState<string | null>(null);
  const hoveredFrameRef = useRef<string | null>(null);
  const updateEntityMeta = useStore(s => s.updateEntityMeta);

  const [shapeTool, setShapeTool] = useState<GeoShapeKind>('rect');
  useEffect(() => {
    if (isGeoShapeKind(activeTool)) setShapeTool(activeTool);
  }, [activeTool]);
  const [canvasBgColor, setCanvasBgColorState] = useState<string>(entity?.canvasBgColor || 'default');
  const [canvasBgOpacity, setCanvasBgOpacityState] = useState<number>(entity?.canvasBgOpacity ?? 1);
  const [canvasPattern, setCanvasPatternState] = useState<'none' | 'grid' | 'dots'>(entity?.canvasPattern || 'grid');
  const [canvasPatternOpacity, setCanvasPatternOpacityState] = useState<number>(entity?.canvasPatternOpacity ?? 0.03);
  const [canvasPatternColor, setCanvasPatternColorState] = useState<string>(entity?.canvasPatternColor || 'default');

  useEffect(() => {
    setCanvasBgColorState(entity?.canvasBgColor || 'default');
    setCanvasBgOpacityState(entity?.canvasBgOpacity ?? 1);
    setCanvasPatternState(entity?.canvasPattern || 'grid');
    setCanvasPatternOpacityState(entity?.canvasPatternOpacity ?? 0.03);
    setCanvasPatternColorState(entity?.canvasPatternColor || 'default');
  }, [entity?.id, entity?.canvasBgColor, entity?.canvasBgOpacity, entity?.canvasPattern, entity?.canvasPatternOpacity, entity?.canvasPatternColor]);

  const handleCanvasBgColorChange = useCallback((color: string) => {
    setCanvasBgColorState(color || 'default');
    updateEntityMeta(entity.id, { canvasBgColor: color || 'default' });
  }, [entity.id, updateEntityMeta]);

  const handleCanvasBgOpacityChange = useCallback((opacity: number) => {
    setCanvasBgOpacityState(opacity);
    updateEntityMeta(entity.id, { canvasBgOpacity: opacity });
  }, [entity.id, updateEntityMeta]);

  const handleCanvasPatternChange = useCallback((pattern: 'none' | 'grid' | 'dots') => {
    setCanvasPatternState(pattern || 'grid');
    updateEntityMeta(entity.id, { canvasPattern: pattern || 'grid' });
  }, [entity.id, updateEntityMeta]);

  const handleCanvasPatternOpacityChange = useCallback((opacity: number) => {
    setCanvasPatternOpacityState(opacity);
    updateEntityMeta(entity.id, { canvasPatternOpacity: opacity });
  }, [entity.id, updateEntityMeta]);

  const handleCanvasPatternColorChange = useCallback((color: string) => {
    setCanvasPatternColorState(color || 'default');
    updateEntityMeta(entity.id, { canvasPatternColor: color || 'default' });
  }, [entity.id, updateEntityMeta]);
  const [captureBg, setCaptureBg] = useState(true);
  const [captureRatio, setCaptureRatio] = useState<'screen' | '16:9' | '4:3' | '1:1'>('screen');
  const [captureOrientation, setCaptureOrientation] = useState<'horizontal' | 'vertical'>('horizontal');
  const [captureScale, setCaptureScale] = useState(2);
  const [exportFormat, setExportFormat] = useState<'png' | 'jpg' | 'svg'>('png');
  const [exportFileName, setExportFileName] = useState('canvas-export');
  const [exportSuccess, setExportSuccess] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [hoverBindTargetId, setHoverBindTargetId] = useState<string | null>(null);
  const [hoverBindDotSide, setHoverBindDotSide] = useState<'top' | 'right' | 'bottom' | 'left' | null>(null);
  // True while an endpoint/waypoint drag currently claims a bind target. The canvas-bg
  // pointermove handler clears the hover highlight whenever the tool isn't arrow/line — which
  // is exactly the select tool mid endpoint-drag — so without this guard it would wipe the
  // highlight the drag handlers just set, on every single mouse move.
  const activeBindDragRef = useRef(false);
  const setHoverBindTargetIdFromDrag = useCallback((id: string | null, target?: EditorBlock | null, point?: [number, number]) => {
    activeBindDragRef.current = id !== null;
    setHoverBindTargetId(id);
    if (id !== null && target && point) {
      const side = nearestBindDotSide(point, target);
      setHoverBindDotSide(side);
    } else {
      setHoverBindDotSide(null);
    }
  }, []);
  const pendingStartBindingRef = useRef<ArrowBinding | null>(null);
  const pendingEndBindingRef = useRef<ArrowBinding | null>(null);

  // Clear the bind-hover highlight the instant the tool changes away from arrow/line,
  // rather than waiting for the next pointermove to catch up.
  useEffect(() => {
    if (activeTool !== 'arrow' && activeTool !== 'line') {
      setHoverBindTargetId(null);
      setHoverBindDotSide(null);
    }
  }, [activeTool]);

  const resolvedBgColor = useMemo(() => {
    const color = canvasBgColor || 'default';
    if (color === 'default') return 'var(--app-background)';
    if (typeof color === 'string' && color.startsWith('#')) {
      const r = parseInt(color.slice(1, 3), 16) || 0;
      const g = parseInt(color.slice(3, 5), 16) || 0;
      const b = parseInt(color.slice(5, 7), 16) || 0;
      const op = canvasBgOpacity ?? 1;
      return `rgba(${r},${g},${b},${op})`;
    }
    return color;
  }, [canvasBgColor, canvasBgOpacity]);

  const [drawingShape, setDrawingShape] = useState<{
    kind: string; startX: number; startY: number; x: number; y: number; w: number; h: number;
    points: [number, number][];
  } | null>(null);
  const [activeStyle, setActiveStyle] = useState<CanvasStyleExt>({
    stroke: 'transparent',
    strokeWidth: 0,
    strokeStyle: 'solid',
    fill: '#e8e8e1',
    fillOpacity: 1.0,
    opacity: 1.0,
    locked: false,
    roundCorners: true,
  });
  const [mediaPopover, setMediaPopover] = useState<{
    x: number; y: number; canvasX: number; canvasY: number;
  } | null>(null);
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const { viewport, setViewport, viewportRef } = useCanvasViewport(canvasContainerRef);
  const [remoteCursors, setRemoteCursors] = useState<{ userId: string; name: string; x: number; y: number; color: string }[]>([]);

  const cloudSyncEnabled = entity.syncMode !== 'local-only';

  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0, vx: 0, vy: 0 });
  const spaceHeldRef = useRef(false);
  const lastCursorBroadcastRef = useRef(0);

  // Group resize state
  interface GroupResizeSnapshot {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    points: [number, number][] | null;
  }
  const groupResizeRef = useRef<{
    initBox: { x: number; y: number; w: number; h: number };
    snapshots: GroupResizeSnapshot[];
    handle: HandlePosition;
  } | null>(null);

  // Whiteboard S1: canvas shapes live in this canvas's engine store (per-canvas, undo marks,
  // v2 persistence), no longer in the global zustand blocks array.
  const engine = getCanvasEngine(entity.id);
  const blocks = useCanvasEngine(entity.id, s => s.blocks);
  const saved = useCanvasEngine(entity.id, s => s.hydrated && s.revision === s.savedRevision);
  const enginePages = useCanvasEngine(entity.id, s => s.pages);
  const engineActivePageId = useCanvasEngine(entity.id, s => s.activePageId);
  const addCanvasBlock = useCanvasEngine(entity.id, s => s.addCanvasBlock);
  const updateCanvasBlock = useCanvasEngine(entity.id, s => s.updateCanvasBlock);
  const updateCanvasBlocks = useCanvasEngine(entity.id, s => s.updateCanvasBlocks);
  const deleteCanvasBlock = useCanvasEngine(entity.id, s => s.deleteCanvasBlock);
  const duplicateBlocks = useCanvasEngine(entity.id, s => s.duplicateBlocks);

  useEffect(() => {
    const onRemoteDirty = (ev: Event) => {
      const detail = (ev as CustomEvent<{ id?: string }>).detail;
      if (!detail || detail.id === entity.id) setRemoteDirty(true);
    };
    window.addEventListener('flowr:canvas-remote-dirty', onRemoteDirty as EventListener);
    return () => window.removeEventListener('flowr:canvas-remote-dirty', onRemoteDirty as EventListener);
  }, [entity.id]);

  const pageBlocks = useMemo(
    () => blocks.filter(b => b.canvasId === entity.id).sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0)),
    [blocks, entity.id]
  );

  // Compute groups from pageBlocks for group overlay hit areas
  const groupOverlays = useMemo(() => {
    const groupMap = new Map<string, EditorBlock[]>();
    for (const b of pageBlocks) {
      if (b.groupId) {
        if (!groupMap.has(b.groupId)) groupMap.set(b.groupId, []);
        groupMap.get(b.groupId)!.push(b);
      }
    }
    const overlays: { groupId: string; members: EditorBlock[]; bounds: { x: number; y: number; width: number; height: number } }[] = [];
    for (const [groupId, members] of groupMap) {
      if (members.length > 0) {
        overlays.push({ groupId, members, bounds: computeGroupBounds(members) });
      }
    }
    return overlays;
  }, [pageBlocks]);

  const history = useCanvasHistory(engine);

  // Arrow-key nudge: many keydowns move the selection by 1-10px each, but they should collapse
  // into a single undo step per "burst" rather than one step per keypress. Debounce the history
  // push 500ms after the last nudge in the burst.
  const nudgeHistoryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleNudgeHistoryPush = useCallback(() => {
    if (nudgeHistoryTimerRef.current) clearTimeout(nudgeHistoryTimerRef.current);
    nudgeHistoryTimerRef.current = setTimeout(() => {
      nudgeHistoryTimerRef.current = null;
      history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
    }, 500);
  }, [history, entity.id]);
  useEffect(() => () => {
    if (nudgeHistoryTimerRef.current) clearTimeout(nudgeHistoryTimerRef.current);
  }, []);

  const { snapWithObjects, snapForResize } = useCanvasSnap(snapEnabled, pageBlocks, viewport.scale, gridSnap);
  const multiSelect = useCanvasMultiSelect(pageBlocks);
  const { markedIds: eraserMarkedIds, handleEraserDown } = useEraser({
    canvasId: entity.id,
    onCommit: () => history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id)),
  });

  // Sections (frames), used to render each one's members inside a clipped wrapper layer.
  const frameBlocks = useMemo(() => pageBlocks.filter(b => b.type === 'frame'), [pageBlocks]);

  // Reactively track which frame-member ids are currently mid-drag, so they can escape the
  // clipped layer into the unclipped top-level layer and stay visible while being dragged out.
  // Scoped to member ids only (not all drag offsets) to avoid re-rendering this list on every
  // unrelated drag (e.g. dragging a non-member shape around the canvas).
  const [draggingMemberIds, setDraggingMemberIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    const memberIds = new Set(pageBlocks.filter(b => b.parentId).map(b => b.id));
    const unsub = useDragState.subscribe((state) => {
      const active = new Set<string>();
      for (const id of Object.keys(state.offsets)) {
        if (memberIds.has(id)) active.add(id);
      }
      setDraggingMemberIds(prev => {
        if (prev.size === active.size && [...prev].every(id => active.has(id))) return prev;
        return active;
      });
    });
    return unsub;
  }, [pageBlocks]);

  const handleDragCommit = useCallback(() => {
    // Reset frame drag-over highlight
    hoveredFrameRef.current = null;
    setHoveredFrameId(null);

    const currentBlocks = engine.getState().blocks;
    const canvasBlocks = currentBlocks.filter(x => x.canvasId === entity.id);

    // Drop-into-frame: fully-inside containment test, no nesting (frames can't join frames).
    const batch: { id: string; updates: Partial<EditorBlock> }[] = [];
    const frames = canvasBlocks.filter(b => b.type === 'frame');
    for (const id of selectedIds) {
      const block = canvasBlocks.find(b => b.id === id);
      if (!block) continue;
      if (block.type === 'frame') continue; // no nesting

      const bx = block.x ?? 0, by = block.y ?? 0, bw = block.width ?? 0, bh = block.height ?? 0;
      let containedBy: string | undefined;
      for (const f of frames) {
        const fx = f.x ?? 0, fy = f.y ?? 0, fw = f.width ?? 0, fh = f.height ?? 0;
        if (bx >= fx && by >= fy && bx + bw <= fx + fw && by + bh <= fy + fh) {
          containedBy = f.id;
          break;
        }
      }

      if (containedBy !== block.parentId) {
        batch.push({ id: block.id, updates: { parentId: containedBy } });
      }
    }

    if (batch.length > 0) {
      engine.getState().updateCanvasBlocks(batch);
    }

    const updatedBlocks = engine.getState().blocks;
    history.push(updatedBlocks.filter(x => x.canvasId === entity.id));
  }, [selectedIds, entity.id, history]);

  // Drag-over detection for frame drop target highlighting — fully-inside test on the
  // dragged block's live (in-progress) bounds, mirroring handleDragCommit's containment rule.
  // No nesting, so first match wins (no innermost-area scan needed).
  const handleDragMove = useCallback((dx: number, dy: number, _e: PointerEvent) => {
    const currentHovered = hoveredFrameRef.current;
    const allBlocks = engine.getState().blocks;
    const frames = allBlocks.filter(b => b.canvasId === entity.id && b.type === 'frame');

    let found: string | null = null;
    for (const id of selectedIds) {
      const block = allBlocks.find(b => b.id === id);
      if (!block || block.type === 'frame') continue;
      const bx = (block.x ?? 0) + dx, by = (block.y ?? 0) + dy;
      const bw = block.width ?? 0, bh = block.height ?? 0;
      for (const f of frames) {
        const fx = f.x ?? 0, fy = f.y ?? 0, fw = f.width ?? 0, fh = f.height ?? 0;
        if (bx >= fx && by >= fy && bx + bw <= fx + fw && by + bh <= fy + fh) {
          found = f.id;
          break;
        }
      }
      if (found) break;
    }

    if (found !== currentHovered) {
      hoveredFrameRef.current = found;
      setHoveredFrameId(found);
    }
  }, [entity.id, selectedIds]);

  // Alt+drag duplicate: leave a stationary copy of the dragged blocks behind (offset 0 —
  // it sits exactly under the originals) and keep selection + the actual drag on the
  // originals, which is what useDrag's cached-DOM-node transform trick requires (see its
  // onAltDuplicate doc comment). Net visual effect matches "drag creates a copy": one set
  // stays put, the other moves under the pointer.
  //
  // Duplicates the IDS USE DRAG IS ACTUALLY DRAGGING (its `dragIds`), not the component's
  // `selectedIds` state — those can diverge: (1) the group-overlay path calls
  // `setSelectedIds(...)` then `startDrag(e, ...)` synchronously in the same handler, so this
  // callback's closed-over `selectedIds` would still be the PREVIOUS selection until React
  // re-renders; (2) dragging an unselected arrow via `handleArrowDrag` doesn't touch selection
  // at all, so `selectedIds` could be unrelated to what's being dragged.
  const handleAltDuplicate = useCallback((draggedIds: string[]) => {
    if (draggedIds.length === 0) return;
    duplicateBlocks(draggedIds, { dx: 0, dy: 0 });
  }, [duplicateBlocks]);

  const { startDrag } = useDrag({
    canvasId: entity.id,
    viewportRef,
    blocks: pageBlocks,
    selectedIds,
    snapWithObjects,
    updateCanvasBlocks,
    onCommit: handleDragCommit,
    onDragMove: handleDragMove,
    onDragEnd: () => {
      hoveredFrameRef.current = null;
      setHoveredFrameId(null);
    },
    onAltDuplicate: handleAltDuplicate,
  });

  const handleArrowDrag = useCallback((e: React.PointerEvent, block: EditorBlock) => {
    if (e.button !== 0) return;
    startDrag(e, block);
  }, [startDrag]);

  const flowState = useFlowState();

  const commitFlowConnection = useCallback(() => {
    const { currentPath, isDrawing, clear } = useFlowState.getState();
    if (!isDrawing || currentPath.length < 2) { clear(); return; }

    const tool = activeTool === 'arrow' || activeTool === 'line' ? activeTool : 'arrow';
    const first = currentPath[0], last = currentPath[currentPath.length - 1];
    const liveBlocks = engine.getState().blocks.filter(b => b.canvasId === entity.id);

    // Pending side-dot bindings (mode 1) captured on dot click win over free-point classification.
    const pendingStart = pendingStartBindingRef.current;
    const pendingEnd = pendingEndBindingRef.current;
    pendingStartBindingRef.current = null;
    pendingEndBindingRef.current = null;

    const startTarget = pendingStart ?? (() => {
      const b = findBindableBlockAt(first, liveBlocks);
      return b ? classifyBindingAt(first, b) : null;
    })();
    const endTarget = pendingEnd ?? (() => {
      const b = findBindableBlockAt(last, liveBlocks);
      return b ? classifyBindingAt(last, b) : null;
    })();

    const creationFields = buildArrowBlock({
      activeStyle,
      tool,
      points: currentPath,
      startBinding: startTarget,
      endBinding: endTarget,
    });
    addCanvasBlock({
      id: generateId(), type: 'shape', content: '', canvasId: entity.id,
      x: 0, y: 0, width: 0, height: 0,
      ...creationFields,
    });
    clear();
    setHoverBindTargetIdFromDrag(null);
    history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
  }, [activeTool, activeStyle, addCanvasBlock, entity.id, history, setHoverBindTargetIdFromDrag]);

  // Switching tools away from arrow/line mid-stroke commits what's been drawn so far,
  // rather than leaving it silently discarded — one of several "finish the stroke" triggers
  // alongside Enter/Escape/right-click/click-outside-canvas (see handleGlobalKey above and
  // the document-level pointerdown listener below).
  const prevToolRef = useRef(activeTool);
  useEffect(() => {
    const prevTool = prevToolRef.current;
    prevToolRef.current = activeTool;
    const wasDrawingTool = prevTool === 'arrow' || prevTool === 'line';
    const stillDrawingTool = activeTool === 'arrow' || activeTool === 'line';
    if (wasDrawingTool && !stillDrawingTool && useFlowState.getState().isDrawing) {
      commitFlowConnection();
    }
  }, [activeTool, commitFlowConnection]);

  const { handleBindingDrag } = useBindingDrag({
    entityId: entity.id,
    canvasContainerRef,
    viewportRef,
    history,
    setHoverBindTargetId: setHoverBindTargetIdFromDrag,
  });

  const handleDoubleClickBlock = useCallback((blockId: string, altKey?: boolean) => {
    const block = engine.getState().blocks.find(b => b.id === blockId);
    if (!block) return;
    if (block.shapeKind === 'arrow' || block.shapeKind === 'line' || block.shapeKind === 'freedraw') {
      // Alt+double-click (or freedraw, which has no meaningful label position) is the
      // power-user path into waypoint editing; a plain double-click labels the arrow —
      // matches Excalidraw's double-click-to-label convention for connectors.
      if (altKey || block.shapeKind === 'freedraw') {
        useFlowState.getState().clear();
        setSelectedPointIndex(null);
        setEditingBlockId(blockId);
        setActiveTool('select');
        return;
      }
      const existing = getBoundText(blockId, engine.getState().blocks);
      if (existing) { setEditingTextId(existing.id); return; }
      const id = generateId();
      addCanvasBlock({
        id, type: 'text', content: '', canvasId: block.canvasId, containerId: blockId,
        x: 0, y: 0, width: 20, height: 26, fontSize: 16, textAlign: 'center',
        canvasStyleExt: { stroke: 'var(--bone-100)' },
      });
      setEditingTextId(id);
      history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
    }
  }, [addCanvasBlock, entity.id, history]);

  // Shared by text-tool click and double-click-on-empty-canvas: create a transparent,
  // auto-sizing (Excalidraw-style) text block at the given canvas coords and immediately
  // enter edit mode so the caret is ready for typing.
  const createTextAt = useCallback((x: number, y: number, fixedWidthPx?: number) => {
    const id = generateId();
    addCanvasBlock({
      id, type: 'text', content: '', canvasId: entity.id,
      x, y: y - 12, width: fixedWidthPx ?? 20, height: 26,
      fontSize: 20, textAlign: 'left',
      ...(fixedWidthPx ? { fixedWidth: true } : {}),
      canvasStyleExt: { stroke: 'var(--bone-90)' },
    });
    setSelectedIds(new Set([id]));
    setEditingTextId(id);
    if (!toolLockRef.current) setActiveTool('select');
    history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
  }, [addCanvasBlock, entity.id, history]);

  const selectedBlocks = useMemo(
    () => pageBlocks.filter(b => selectedIds.has(b.id)),
    [pageBlocks, selectedIds]
  );

  const centerViewOnContent = useCallback(() => {
    if (pageBlocks.length === 0) return false;
    const container = canvasContainerRef.current;
    const rect = container?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return false;

    const centered = computeCenteredViewport(pageBlocks, pageBlocks, rect.width, rect.height, viewportRef.current.scale);
    if (centered) {
      setViewport(prev => ({ ...prev, x: centered.x, y: centered.y }));
      return true;
    }
    return false;
  }, [pageBlocks, setViewport, viewportRef]);

  const hasCenteredCanvasIdRef = useRef<string | null>(null);
  const hasBlocks = pageBlocks.length > 0;

  // Auto-center ONLY ONCE when opening the canvas page for this entity.
  // Retries with rAF until the container has real dimensions so the centering
  // isn't computed against window.innerWidth/Height (which produces wrong offsets
  // when the sidebar/panels haven't laid out yet).
  useEffect(() => {
    if (!hasBlocks || hasCenteredCanvasIdRef.current === entity.id) return;

    let cancelled = false;
    let attempts = 0;
    const MAX_ATTEMPTS = 20; // ~20 frames ≈ 330ms at 60fps

    const tryCenter = () => {
      if (cancelled) return;
      attempts++;
      const container = canvasContainerRef.current;
      const rect = container?.getBoundingClientRect();
      // Wait for the container to have real layout dimensions
      if (!rect || rect.width === 0 || rect.height === 0) {
        if (attempts < MAX_ATTEMPTS) {
          requestAnimationFrame(tryCenter);
        }
        return;
      }
      const ok = centerViewOnContent();
      if (ok) {
        hasCenteredCanvasIdRef.current = entity.id;
      } else if (attempts < MAX_ATTEMPTS) {
        requestAnimationFrame(tryCenter);
      }
    };

    // Kick off after the current paint so layout is committed
    requestAnimationFrame(tryCenter);

    return () => { cancelled = true; };
  }, [entity.id, hasBlocks, centerViewOnContent]);

  const selectionBoundingBox = useMemo(() => {
    return computeBlocksBoundingBox(selectedBlocks, pageBlocks);
  }, [selectedBlocks, pageBlocks]);

  const handleDuplicateSelection = useCallback(() => {
    if (selectedBlocks.length === 0) return;
    const newIds = duplicateBlocks(selectedBlocks.map(b => b.id), { dx: 20, dy: 20 });
    setSelectedIds(new Set(newIds));
    history.push(engine.getState().blocks.filter(x => x.canvasId === entity.id));
  }, [selectedBlocks, duplicateBlocks, entity.id, history]);

  const handleLayerOrder = useCallback((direction: 'front' | 'back') => {
    if (selectedBlocks.length === 0) return;
    const canvasBlocks = pageBlocks;
    const zIndexes = canvasBlocks.map(b => b.zIndex ?? 0);
    const maxZ = Math.max(...zIndexes, 0);
    const minZ = Math.min(...zIndexes, 0);

    const batchUpdates: { id: string; updates: Partial<EditorBlock> }[] = [];
    selectedBlocks.forEach((b, idx) => {
      const newZ = direction === 'front' ? maxZ + 1 + idx : minZ - 1 - (selectedBlocks.length - 1 - idx);
      batchUpdates.push({ id: b.id, updates: { zIndex: newZ } });
    });

    updateCanvasBlocks(batchUpdates);
    history.push(engine.getState().blocks.filter(x => x.canvasId === entity.id));
  }, [selectedBlocks, pageBlocks, updateCanvasBlocks, entity.id, history]);

  const handleQuickColor = useCallback((fillColor: string, opacity: number) => {
    if (selectedBlocks.length === 0) return;
    const batchUpdates: { id: string; updates: Partial<EditorBlock> }[] = [];
    selectedBlocks.forEach(b => {
      batchUpdates.push({
        id: b.id,
        updates: {
          canvasStyleExt: {
            ...(b.canvasStyleExt ?? {}),
            fill: fillColor,
            fillOpacity: opacity,
          }
        }
      });
    });
    updateCanvasBlocks(batchUpdates);
    history.push(engine.getState().blocks.filter(x => x.canvasId === entity.id));
  }, [selectedBlocks, updateCanvasBlocks, entity.id, history]);

  const applyStrokeWidth = useCallback((width: number) => {
    setActiveStyle(prev => ({ ...prev, strokeWidth: width }));
    if (selectedBlocks.length === 0) return;
    updateCanvasBlocks(selectedBlocks.map(b => ({
      id: b.id,
      updates: { canvasStyleExt: { ...(b.canvasStyleExt ?? {}), strokeWidth: width } },
    })));
    history.push(engine.getState().blocks);
  }, [selectedBlocks, updateCanvasBlocks, history, engine]);

  const applyFontSize = useCallback((size: number) => {
    const texts = selectedBlocks.filter(b => b.type === 'text');
    if (texts.length === 0) return;
    texts.forEach(b => updateCanvasBlock(b.id, { fontSize: size }));
    history.push(engine.getState().blocks);
  }, [selectedBlocks, updateCanvasBlock, history, engine]);

  const handleContextStroke = useCallback((color: string) => {
    if (selectedBlocks.length === 0) return;
    updateCanvasBlocks(selectedBlocks.map(b => ({
      id: b.id,
      updates: { canvasStyleExt: { ...(b.canvasStyleExt ?? {}), stroke: color } },
    })));
    setActiveStyle(prev => ({ ...prev, stroke: color }));
    history.push(engine.getState().blocks);
  }, [selectedBlocks, updateCanvasBlocks, history, engine]);

  const handleToggleLock = useCallback(() => {
    if (selectedBlocks.length === 0) return;
    const lock = !selectedBlocks.every(b => b.canvasStyleExt?.locked);
    updateCanvasBlocks(selectedBlocks.map(b => ({
      id: b.id,
      updates: { canvasStyleExt: { ...(b.canvasStyleExt ?? {}), locked: lock } },
    })));
    history.push(engine.getState().blocks);
  }, [selectedBlocks, updateCanvasBlocks, history, engine]);

  /** Sticky note = 'sticky' shape + an empty bound label that starts in edit mode. */
  const createStickyAt = useCallback((x: number, y: number, w: number, h: number) => {
    const stickyId = generateId();
    const labelId = generateId();
    addCanvasBlock({
      id: stickyId, type: 'shape', shapeKind: 'sticky', content: '', canvasId: entity.id,
      x, y, width: w, height: h,
      canvasStyleExt: { ...activeStyle, ...STICKY_STYLE },
    });
    addCanvasBlock({
      id: labelId, type: 'text', content: '', canvasId: entity.id, containerId: stickyId,
      x: x + w / 2, y: y + h / 2, width: 20, height: 26,
      fontSize: STICKY_FONT_SIZE, textAlign: 'center',
      canvasStyleExt: { stroke: labelColorForFill(STICKY_STYLE.fill, STICKY_STYLE.fillOpacity) },
    });
    setSelectedIds(new Set([stickyId]));
    history.push(engine.getState().blocks);
    setEditingTextId(labelId);
    if (!toolLockRef.current) setActiveTool('select');
  }, [addCanvasBlock, entity.id, activeStyle, history, engine]);

  /** Tab / Shift+Tab with a sticky selected: drops a new note beside it and starts typing. */
  const handleStickyTab = useCallback((dir: 1 | -1): boolean => {
    if (selectedBlocks.length !== 1) return false;
    const cur = selectedBlocks[0];
    if (cur.type !== 'shape' || cur.shapeKind !== 'sticky') return false;
    const w = cur.width ?? STICKY_DEFAULT_SIZE.w;
    const h = cur.height ?? STICKY_DEFAULT_SIZE.h;
    createStickyAt((cur.x ?? 0) + dir * (w + 16), cur.y ?? 0, w, h);
    return true;
  }, [selectedBlocks, createStickyAt]);

  /** Context bar shape-type menu: switch geo kind keeping size, label and bindings. */
  const handleShapeKindChange = useCallback((kind: GeoShapeKind) => {
    const targets = selectedBlocks.filter(b => b.type === 'shape' && isGeoShapeKind(b.shapeKind));
    if (targets.length === 0) return;
    targets.forEach(b => updateCanvasBlock(b.id, { shapeKind: kind }));
    setShapeTool(kind);
    history.push(engine.getState().blocks);
  }, [selectedBlocks, updateCanvasBlock, history, engine]);

  /** Flowchart keyboard (S4): Ctrl+Arrow adds a connected node, Alt+Arrow hops to a connected one. */
  const handleFlowchartArrow = useCallback((key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight', mode: 'extend' | 'navigate'): boolean => {
    if (selectedBlocks.length !== 1) return false;
    const cur = selectedBlocks[0];
    if (cur.type === 'shape' && ['arrow', 'line', 'freedraw'].includes(cur.shapeKind ?? '')) return false;
    const dir = key === 'ArrowRight' ? { dx: 1, dy: 0, from: 'right' as const, to: 'left' as const }
      : key === 'ArrowLeft' ? { dx: -1, dy: 0, from: 'left' as const, to: 'right' as const }
      : key === 'ArrowDown' ? { dx: 0, dy: 1, from: 'bottom' as const, to: 'top' as const }
      : { dx: 0, dy: -1, from: 'top' as const, to: 'bottom' as const };
    const cw = cur.width ?? 160, ch = cur.height ?? 100;
    const cx = (cur.x ?? 0) + cw / 2, cy = (cur.y ?? 0) + ch / 2;
    const all = engine.getState().blocks.filter(b => b.canvasId === entity.id);

    if (mode === 'navigate') {
      const targets: EditorBlock[] = [];
      for (const b of all) {
        if (b.type !== 'shape' || !['arrow', 'line'].includes(b.shapeKind ?? '')) continue;
        const otherId = b.startBinding?.blockId === cur.id ? b.endBinding?.blockId
          : b.endBinding?.blockId === cur.id ? b.startBinding?.blockId : undefined;
        if (!otherId || otherId === cur.id) continue;
        const target = all.find(x => x.id === otherId);
        if (target) targets.push(target);
      }
      let best: EditorBlock | null = null, bestScore = -Infinity;
      for (const target of targets) {
        const tx = (target.x ?? 0) + (target.width ?? 160) / 2 - cx;
        const ty = (target.y ?? 0) + (target.height ?? 100) / 2 - cy;
        const along = tx * dir.dx + ty * dir.dy;
        const across = Math.abs(tx * dir.dy - ty * dir.dx);
        if (along <= 0) continue;
        const score = along - across * 1.5;
        if (score > bestScore) { bestScore = score; best = target; }
      }
      if (!best) return false;
      setSelectedIds(new Set([best.id]));
      setActiveTool('select');
      return true;
    }

    // extend: a new 160×100 node 72px away in that direction, joined by a side-pinned elbow arrow.
    const NW = 160, NH = 100, GAP = 72;
    const nx = cx + dir.dx * (cw / 2 + GAP + NW / 2) - NW / 2;
    const ny = cy + dir.dy * (ch / 2 + GAP + NH / 2) - NH / 2;
    const nodeId = generateId();
    const nodeStyle = {
      ...activeStyle,
      fill: activeStyle.fill && activeStyle.fill !== 'transparent' ? activeStyle.fill : '#e8e8e1',
      fillOpacity: activeStyle.fillOpacity ?? 1,
      stroke: activeStyle.stroke && activeStyle.stroke !== 'transparent' ? activeStyle.stroke : '#2a2a28',
      strokeWidth: activeStyle.strokeWidth || 2,
      strokeStyle: activeStyle.strokeStyle ?? 'solid',
      roundCorners: true,
      opacity: 1,
    };
    const created: EditorBlock = {
      id: nodeId, type: 'shape', shapeKind: 'rect', content: '', canvasId: entity.id,
      x: nx, y: ny, width: NW, height: NH, canvasStyleExt: nodeStyle,
    };
    const arrowFields = buildArrowCreationFields({ ...activeStyle, pathMode: 'elbow' }, 'arrow');
    addCanvasBlock(created);
    addCanvasBlock({
      id: generateId(), type: 'shape', content: '', canvasId: entity.id, shapeKind: 'arrow',
      x: 0, y: 0, width: 0, height: 0, points: [],
      startBinding: sideCenterBinding(cur, dir.from),
      endBinding: sideCenterBinding(created, dir.to),
      ...arrowFields,
    });
    setSelectedIds(new Set([nodeId]));
    setActiveTool('select');
    history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
    return true;
  }, [selectedBlocks, engine, entity.id, activeStyle, addCanvasBlock, history]);

  /** Text v2 (S5): W / Alt+W — auto width ↔ fixed width on the selected text block. */
  const handleToggleTextWidth = useCallback((): boolean => {
    if (selectedBlocks.length !== 1) return false;
    const b = selectedBlocks[0];
    if (b.type !== 'text' || b.containerId) return false;
    if (b.fixedWidth) {
      updateCanvasBlock(b.id, { fixedWidth: false });
    } else {
      updateCanvasBlock(b.id, { fixedWidth: true, width: Math.max(b.width ?? 0, 140) });
    }
    history.push(engine.getState().blocks);
    return true;
  }, [selectedBlocks, updateCanvasBlock, history, engine]);

  /** Text v2 (S5): Ctrl+K — open the link editor for the selected text block. */
  const handleLinkEdit = useCallback((): boolean => {
    if (selectedBlocks.length !== 1) return false;
    const b = selectedBlocks[0];
    if (b.type !== 'text' || b.containerId) return false;
    setLinkEditId(b.id);
    return true;
  }, [selectedBlocks]);

  /** S6: Ctrl+A — select every unlocked top-level block on the page. */
  const handleSelectAll = useCallback((): boolean => {
    const ids = new Set(
      engine.getState().blocks
        .filter(b => b.canvasId === entity.id && !b.containerId && !b.canvasStyleExt?.locked)
        .map(b => b.id),
    );
    setSelectedIds(ids);
    return true;
  }, [engine, entity.id]);

  /** S6: Shift+1 fit all / Shift+2 fit selection. */
  const handleZoomToFit = useCallback((mode: 'all' | 'selection'): boolean => {
    const rect = canvasContainerRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 10 || rect.height < 10) return false;
    const target = mode === 'selection' && selectedBlocks.length > 0 ? selectedBlocks : pageBlocks;
    const box = computeBlocksBoundingBox(target, pageBlocks);
    if (!box) return false;
    const pad = 48;
    const availW = Math.max(rect.width - pad * 2, 50);
    const availH = Math.max(rect.height - pad * 2, 50);
    const scale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.min(availW / Math.max(box.w, 1), availH / Math.max(box.h, 1))));
    setViewport({
      scale,
      x: rect.width / 2 - (box.x + box.w / 2) * scale,
      y: rect.height / 2 - (box.y + box.h / 2) * scale,
    });
    return true;
  }, [selectedBlocks, pageBlocks, setViewport]);

  /** S6: Ctrl+C — snapshot the selection (plus labels / frame children) into the internal clipboard. */
  const handleCopy = useCallback((): boolean => {
    if (selectedIds.size === 0) return false;
    const live = engine.getState().blocks.filter(b => b.canvasId === entity.id);
    const collected = collectBlocksForClipboard(new Set(selectedIds), live);
    if (collected.length === 0) return false;
    setCanvasClipboard(collected);
    return true;
  }, [selectedIds, engine, entity.id]);

  /** S6: Ctrl+X — copy, then delete the copied set (labels included). */
  const handleCut = useCallback((): boolean => {
    if (selectedIds.size === 0) return false;
    const live = engine.getState().blocks.filter(b => b.canvasId === entity.id);
    const collected = collectBlocksForClipboard(new Set(selectedIds), live);
    if (collected.length === 0) return false;
    setCanvasClipboard(collected);
    collected.forEach(b => deleteCanvasBlock(b.id));
    history.push(engine.getState().blocks);
    setSelectedIds(new Set());
    return true;
  }, [selectedIds, engine, entity.id, deleteCanvasBlock, history]);

  /** Paste snapshots into this canvas at (x, y) — defaults to the viewport centre. */
  const pasteAt = useCallback((snapshots: EditorBlock[], at?: { x: number; y: number }): boolean => {
    const rect = canvasContainerRef.current?.getBoundingClientRect();
    const scale = viewport.scale;
    const cx = at?.x ?? ((rect ? rect.width / 2 : 400) - viewport.x) / scale;
    const cy = at?.y ?? ((rect ? rect.height / 2 : 300) - viewport.y) / scale;
    const { dx, dy } = pasteOffsetFor(snapshots, cx, cy);
    const newIds = engine.getState().pasteBlocks(snapshots, { dx, dy });
    if (newIds.length === 0) return false;
    const live = engine.getState().blocks;
    const topLevel = newIds.filter(id => {
      const b = live.find(x => x.id === id);
      return !!b && !b.containerId && !(b.type === 'text' && b.containerId);
    });
    setSelectedIds(new Set(topLevel.length > 0 ? topLevel : newIds));
    setActiveTool('select');
    history.push(engine.getState().blocks);
    return true;
  }, [engine, viewport, history]);

  /** S6: Ctrl+V — internal clipboard first (any canvas), else the system clipboard as plain text. */
  const handlePaste = useCallback((): boolean => {
    const internal = getCanvasClipboard();
    if (internal && internal.length > 0) return pasteAt(internal);
    const rect = canvasContainerRef.current?.getBoundingClientRect();
    const scale = viewport.scale;
    const px = ((rect ? rect.width / 2 : 400) - viewport.x) / scale;
    const py = ((rect ? rect.height / 2 : 300) - viewport.y) / scale;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      navigator.clipboard.readText().then((text) => {
        if (!text || !text.trim()) return;
        const id = generateId();
        addCanvasBlock({
          id, type: 'text', content: text, canvasId: entity.id,
          x: px, y: py, width: 20, height: 26,
          fontSize: 20, textAlign: 'left',
          canvasStyleExt: { stroke: 'var(--bone-90)' },
        });
        setSelectedIds(new Set([id]));
        setActiveTool('select');
        history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
      }).catch(() => { /* clipboard permission denied */ });
    }
    return true;
  }, [pasteAt, entity.id, viewport, addCanvasBlock, history]);

  // ── S7: pages, find, shortcuts, view-only, canvas context menu ─────────────
  const pageInfos = useMemo<CanvasPageInfo[]>(
    () => enginePages.map(p => ({ id: p.id, name: p.name, shapeCount: (p.shapes ?? []).length })),
    [enginePages],
  );
  const handleSwitchPage = useCallback((id: string) => { engine.getState().setActivePage(id); }, [engine]);
  const handleAddPage = useCallback(() => { engine.getState().addPage(); }, [engine]);
  const handleRenamePage = useCallback((id: string, name: string) => { engine.getState().renamePage(id, name); }, [engine]);
  const handleDuplicatePage = useCallback((id: string) => { engine.getState().duplicatePage(id); }, [engine]);
  const handleRemovePage = useCallback((id: string) => { engine.getState().removePage(id); }, [engine]);

  // Switching pages drops canvas-local UI state (selection, editing, popovers, in-flight strokes).
  const prevPageRef = useRef(engineActivePageId);
  useEffect(() => {
    if (prevPageRef.current === engineActivePageId) return;
    prevPageRef.current = engineActivePageId;
    setSelectedIds(new Set());
    setEditingTextId(null);
    setEditingBlockId(null);
    setLinkEditId(null);
    setSelectedPointIndex(null);
    setHoverBindTargetIdFromDrag(null);
    setFindOpen(false);
    setFindQuery('');
    setFindIndex(-1);
    if (useFlowState.getState().isDrawing) useFlowState.getState().clear();
  }, [engineActivePageId, setHoverBindTargetIdFromDrag]);

  /** S7 find: blocks whose content (or bound label text) matches the query → their target ids. */
  const findMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return [] as string[];
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const b of pageBlocks) {
      if (!(b.content ?? '').toLowerCase().includes(q)) continue;
      const targetId = b.containerId ?? b.id;
      if (seen.has(targetId)) continue;
      if (!pageBlocks.some(x => x.id === targetId)) continue;
      seen.add(targetId);
      ids.push(targetId);
    }
    return ids;
  }, [findQuery, pageBlocks]);

  const focusFindMatch = useCallback((idx: number) => {
    if (findMatches.length === 0) return;
    const n = ((idx % findMatches.length) + findMatches.length) % findMatches.length;
    setFindIndex(n);
    const id = findMatches[n];
    const b = engine.getState().blocks.find(x => x.id === id);
    if (!b) return;
    setSelectedIds(new Set([id]));
    const rect = canvasContainerRef.current?.getBoundingClientRect();
    const box = computeBlocksBoundingBox([b], pageBlocks);
    if (rect && box) {
      const scale = viewportRef.current.scale;
      setViewport(v => ({
        ...v,
        x: rect.width / 2 - (box.x + box.w / 2) * scale,
        y: rect.height / 2 - (box.y + box.h / 2) * scale,
      }));
    }
  }, [findMatches, engine, pageBlocks, setViewport]);

  const handleOpenFind = useCallback((): boolean => {
    if (viewOnlyRef.current) return true;
    setFindOpen(true);
    return true;
  }, []);

  const handleCloseFind = useCallback(() => {
    setFindOpen(false);
    setFindQuery('');
    setFindIndex(-1);
  }, []);

  /** S7 view-only: drop selection / edits and block canvas shortcuts until Esc. */
  useEffect(() => {
    if (!viewOnly) return;
    setSelectedIds(new Set());
    setEditingTextId(null);
    setEditingBlockId(null);
    setBgMenu(null);
    if (useFlowState.getState().isDrawing) useFlowState.getState().clear();
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable === true);
      if (e.key === 'Escape') {
        if (!typing) { setViewOnly(false); e.preventDefault(); e.stopImmediatePropagation(); }
        return;
      }
      if (typing) return;
      if (e.ctrlKey || e.metaKey || e.altKey) {
        // keep reload/devtools-ish combos out of the canvas but stop canvas shortcuts
        if (!['r', 'w', 't', 'i', 'j'].includes(e.key.toLowerCase())) { e.stopImmediatePropagation(); e.preventDefault(); }
        return;
      }
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [viewOnly]);

  const handleCanvasContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    if (viewOnlyRef.current) return;
    setBgMenu({ x: e.clientX, y: e.clientY });
  }, []);

  const bgMenuItems = useMemo<BgMenuItem[]>(() => [
    { key: 'select-all', label: 'Select all', shortcut: 'Ctrl+A', run: () => { handleSelectAll(); } },
    { key: 'paste', label: 'Paste', shortcut: 'Ctrl+V', run: () => { handlePaste(); } },
    { key: 'fit', label: 'Zoom to fit', shortcut: 'Shift+1', run: () => { handleZoomToFit('all'); } },
    { key: 'find', label: 'Find on page…', shortcut: 'Ctrl+F', run: () => { handleOpenFind(); } },
    { key: 'add-page', label: 'Add page', run: () => { engine.getState().addPage(); } },
    { key: 'grid', label: 'Toggle grid snap', shortcut: "Ctrl+'", run: () => setGridSnap(v => !v) },
    { key: 'viewonly', label: viewOnly ? 'Exit view-only' : 'View only', run: () => setViewOnly(v => !v) },
    { key: 'shortcuts', label: 'Keyboard shortcuts', shortcut: '?', run: () => setShortcutsOpen(true) },
  ], [handleSelectAll, handlePaste, handleZoomToFit, handleOpenFind, engine, viewOnly]);

  const handleToggleViewOnly = useCallback((): boolean => { setViewOnly(v => !v); return true; }, []);

  // S7: register canvas actions in the command palette (`/` commands, e.g. `/zoom fit`).
  useEffect(() => {
    setCanvasCommands([
      { key: 'zoom-fit', label: 'Design: Zoom to fit', shortcut: '/zoom-fit', run: () => { handleZoomToFit('all'); } },
      { key: 'zoom-in', label: 'Design: Zoom in', run: () => setViewport(p => ({ ...p, scale: Math.min(MAX_ZOOM, p.scale + ZOOM_STEP) })) },
      { key: 'zoom-out', label: 'Design: Zoom out', run: () => setViewport(p => ({ ...p, scale: Math.max(MIN_ZOOM, p.scale - ZOOM_STEP) })) },
      { key: 'zoom-100', label: 'Design: Reset zoom to 100%', run: () => setViewport(p => ({ ...p, scale: 1 })) },
      { key: 'select-all', label: 'Design: Select all', run: () => { handleSelectAll(); } },
      { key: 'undo', label: 'Design: Undo', run: () => { handleUndo(); } },
      { key: 'redo', label: 'Design: Redo', run: () => { handleRedo(); } },
      { key: 'find', label: 'Design: Find on page', run: () => { handleOpenFind(); } },
      { key: 'shortcuts', label: 'Design: Keyboard shortcuts', run: () => setShortcutsOpen(true) },
      { key: 'grid-snap', label: 'Design: Toggle grid snap', run: () => setGridSnap(v => !v) },
      { key: 'view-only', label: 'Design: Toggle view-only mode', run: () => setViewOnly(v => !v) },
      { key: 'add-page', label: 'Design: Add page', run: () => { engine.getState().addPage(); } },
      { key: 'paste', label: 'Design: Paste', run: () => { handlePaste(); } },
      { key: 'sticky', label: 'Design: Sticky note tool', run: () => setActiveTool('note') },
    ]);
    return () => clearCanvasCommands();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handleZoomToFit, handleSelectAll, handleOpenFind, handlePaste, engine]);

  const handleDeleteSelection = useCallback(() => {
    if (selectedIds.size === 0) return;
    selectedIds.forEach(id => deleteCanvasBlock(id));
    setSelectedIds(new Set());
    history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
  }, [selectedIds, deleteCanvasBlock, entity.id, history]);

  // Template literal for history push reused in group resize
  const commitHistory = useCallback(() => {
    history.push(engine.getState().blocks.filter(x => x.canvasId === entity.id));
  }, [history, entity.id]);

  const handleGroupResizeStart = useCallback((handle: HandlePosition, e: React.PointerEvent) => {
    if (selectedBlocks.length < 2 || !selectionBoundingBox) return;
    e.stopPropagation();
    e.preventDefault();

    const box = selectionBoundingBox;
    const scale = viewport.scale;

    // Capture initial state of all selected blocks
    const snapshots: GroupResizeSnapshot[] = selectedBlocks.map(b => ({
      id: b.id,
      x: b.x ?? 0,
      y: b.y ?? 0,
      w: b.width ?? 0,
      h: b.height ?? 0,
      points: b.points ? JSON.parse(JSON.stringify(b.points)) : null,
    }));

    groupResizeRef.current = { initBox: { ...box }, snapshots, handle };

    const startX = e.clientX;
    const startY = e.clientY;

    // Cache DOM elements for direct manipulation during move
    const domCache: { id: string; htmlEl: HTMLElement | null; svgEl: SVGElement | null }[] = [];
    selectedBlocks.forEach(b => {
      const els = document.querySelectorAll(`[id="${b.id}"]`);
      let htmlEl: HTMLElement | null = null;
      let svgEl: SVGElement | null = null;
      els.forEach(el => {
        if (el instanceof SVGElement) svgEl = el;
        else if (el instanceof HTMLElement) htmlEl = el;
      });
      if (htmlEl || svgEl) domCache.push({ id: b.id, htmlEl, svgEl });
    });

    // RAF throttle for smooth updates
    let rafId: number | null = null;

    const handleMove = (moveEvent: PointerEvent) => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;

        const snap = groupResizeRef.current;
        if (!snap) return;

        let dx = (moveEvent.clientX - startX) / scale;
        let dy = (moveEvent.clientY - startY) / scale;
        const isAltPressed = moveEvent.altKey;

        if (isAltPressed) {
          dx *= 2;
          dy *= 2;
        }

        const { initBox, snapshots: snaps } = snap;

        // Compute new bounding box
        let newX = initBox.x, newY = initBox.y;
        let newW = initBox.w, newH = initBox.h;

        if (handle.includes('w')) { newX = initBox.x + dx; newW = initBox.w - dx; }
        if (handle.includes('e')) { newW = initBox.w + dx; }
        if (handle.includes('n')) { newY = initBox.y + dy; newH = initBox.h - dy; }
        if (handle.includes('s')) { newH = initBox.h + dy; }

        if (newW < 60) { newW = 60; }
        if (newH < 40) { newH = 40; }

        if (isAltPressed) {
          newX = initBox.x + initBox.w / 2 - newW / 2;
          newY = initBox.y + initBox.h / 2 - newH / 2;
        }

        const scaleX = newW / initBox.w;
        const scaleY = newH / initBox.h;

        // Update multi-selection box border in DOM
        const boxEl = document.getElementById('multi-selection-box');
        if (boxEl) {
          boxEl.style.left = `${newX}px`;
          boxEl.style.top = `${newY}px`;
          boxEl.style.width = `${newW}px`;
          boxEl.style.height = `${newH}px`;
        }

        // Update each block's DOM directly
        domCache.forEach(({ id, htmlEl, svgEl }) => {
          const s = snaps.find(x => x.id === id);
          if (!s) return;

          if (s.points) {
            // Arrows: scale points relative to box — just store active offset for VectorPath to pick up
            activeDragOffsets.set(id, { dx: 0, dy: 0, startPoints: s.points });
            // SVG path elements get updated in real-time by the VectorPath component reading activeDragOffsets
          } else {
            // Regular blocks: scale position and size
            const bx = newX + (s.x - initBox.x) * scaleX;
            const by = newY + (s.y - initBox.y) * scaleY;
            const bw = Math.max(s.w * scaleX, 10);
            const bh = Math.max(s.h * scaleY, 10);

            if (htmlEl) {
              htmlEl.style.left = `${bx}px`;
              htmlEl.style.top = `${by}px`;
              htmlEl.style.width = `${bw}px`;
              htmlEl.style.height = `${bh}px`;
              
              // Also update the dimension label text directly in DOM if present
              const labelEl = htmlEl.querySelector('.dimension-label');
              if (labelEl) {
                labelEl.textContent = `${Math.round(bw)} × ${Math.round(bh)}`;
              }
            }

            if (svgEl) {
              // SVG shapes: update child element attributes
              const rectEl = svgEl.querySelector('rect');
              if (rectEl) {
                rectEl.setAttribute('x', String(bx));
                rectEl.setAttribute('y', String(by));
                rectEl.setAttribute('width', String(bw));
                rectEl.setAttribute('height', String(bh));
                const blockObj = selectedBlocks.find(b => b.id === id);
                if (blockObj?.canvasStyleExt?.roundCorners) {
                  const r = getCornerRadius(blockObj.canvasStyleExt.roundCorners, bw, bh);
                  rectEl.setAttribute('rx', String(r));
                  rectEl.setAttribute('ry', String(r));
                }
              }
              const ellipseEl = svgEl.querySelector('ellipse');
              if (ellipseEl) {
                ellipseEl.setAttribute('cx', String(bx + bw / 2));
                ellipseEl.setAttribute('cy', String(by + bh / 2));
                ellipseEl.setAttribute('rx', String(bw / 2));
                ellipseEl.setAttribute('ry', String(bh / 2));
              }
              const polygonEl = svgEl.querySelector('polygon');
              if (polygonEl) {
                polygonEl.setAttribute('points',
                  `${bx + bw / 2},${by} ${bx + bw},${by + bh / 2} ${bx + bw / 2},${by + bh} ${bx},${by + bh / 2}`
                );
              }
              const pathEls = svgEl.querySelectorAll('path');
              if (pathEls.length > 0) {
                const blockObj = selectedBlocks.find(b => b.id === id);
                if (blockObj?.shapeKind === 'diamond') {
                  const r = getCornerRadius(blockObj.canvasStyleExt?.roundCorners, bw, bh);
                  const dPath = getDiamondSvgPath(bx, by, bw, bh, r);
                  pathEls.forEach(p => p.setAttribute('d', dPath));
                }
              }
            }
          }
        });
      });
    };

    const handleUp = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;

      const snap = groupResizeRef.current;
      if (!snap) return;
      groupResizeRef.current = null;

      // Read final bounding box position from DOM
      const boxEl = document.getElementById('multi-selection-box');
      if (!boxEl) return;

      const finalLeft = parseFloat(boxEl.style.left);
      const finalTop = parseFloat(boxEl.style.top);
      const finalW = parseFloat(boxEl.style.width);
      const finalH = parseFloat(boxEl.style.height);
      if (isNaN(finalLeft) || isNaN(finalTop) || isNaN(finalW) || isNaN(finalH) || finalW === 0 || finalH === 0) return;

      // Clear active drag offsets for arrows
      snap.snapshots.forEach(s => {
        if (s.points) activeDragOffsets.delete(s.id);
      });

      const { initBox, snapshots: snaps } = snap;
      const scaleX = finalW / initBox.w;
      const scaleY = finalH / initBox.h;

      // Build batch commit from final DOM state
      const batch: { id: string; updates: Partial<EditorBlock> }[] = [];
      snaps.forEach(s => {
        if (s.points) {
          const newPoints = s.points.map(p => [
            finalLeft + (p[0] - initBox.x) * scaleX,
            finalTop + (p[1] - initBox.y) * scaleY,
          ] as [number, number]);
          batch.push({ id: s.id, updates: { points: newPoints } });
        } else {
          const bx = finalLeft + (s.x - initBox.x) * scaleX;
          const by = finalTop + (s.y - initBox.y) * scaleY;
          const bw = Math.max(s.w * scaleX, 10);
          const bh = Math.max(s.h * scaleY, 10);
          batch.push({ id: s.id, updates: { x: bx, y: by, width: bw, height: bh } });
        }
      });

      if (batch.length > 0) {
        updateCanvasBlocks(batch);
      }

      commitHistory();
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
    };

    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp);
  }, [selectedBlocks, selectionBoundingBox, viewport, updateCanvasBlocks, commitHistory]);

  const handleGroupRotateStart = useCallback((e: React.PointerEvent) => {
    if (selectedBlocks.length < 2 || !selectionBoundingBox) return;
    e.stopPropagation();
    e.preventDefault();

    const box = selectionBoundingBox;
    const scale = viewport.scale;
    const vx = viewport.x;
    const vy = viewport.y;

    // Group center in canvas space
    const groupCx = box.x + box.w / 2;
    const groupCy = box.y + box.h / 2;

    // Capture each block's initial state and its offset from group center
    const snapshots: {
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      rotation: number;
      relCx: number; // center X relative to group center
      relCy: number; // center Y relative to group center
    }[] = selectedBlocks.map(b => {
      const bx = b.x ?? 0, by = b.y ?? 0;
      const bw = b.width ?? 0, bh = b.height ?? 0;
      return {
        id: b.id,
        x: bx, y: by, w: bw, h: bh,
        rotation: b.canvasStyleExt?.rotation ?? 0,
        relCx: bx + bw / 2 - groupCx,
        relCy: by + bh / 2 - groupCy,
      };
    });

    // Screen-space center of group for angle calculation
    const screenCx = groupCx * scale + vx;
    const screenCy = groupCy * scale + vy;
    const startAngle = Math.atan2(e.clientY - screenCy, e.clientX - screenCx) + Math.PI / 2;

    // Cache DOM elements for direct manipulation — SVG <g> (shape) AND HTML <div> (tooltips/content)
    const domCache: { id: string; el: HTMLElement | SVGElement }[] = [];
    selectedBlocks.forEach(b => {
      const all = document.querySelectorAll(`[id="${b.id}"]`);
      all.forEach(el => {
        if (el instanceof HTMLElement || el instanceof SVGElement) {
          domCache.push({ id: b.id, el });
        }
      });
    });

    let rafId: number | null = null;
    const finalDeltaRef = { deg: 0 };

    const handleMove = (moveEvent: PointerEvent) => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;

        const currentAngle = Math.atan2(moveEvent.clientY - screenCy, moveEvent.clientX - screenCx) + Math.PI / 2;
        let deltaDeg = ((currentAngle - startAngle) * 180) / Math.PI;
        if (moveEvent.shiftKey) deltaDeg = Math.round(deltaDeg / 22.5) * 22.5;
        finalDeltaRef.deg = deltaDeg;

        // Pre-compute trig once per frame (not per block)
        const rad = (deltaDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);

        // Update each block's DOM element — use single transform to avoid layout thrashing
        domCache.forEach(({ id, el }) => {
          const snap = snapshots.find(s => s.id === id);
          if (!snap) return;

          // Rotate block center around group center
          const newRelCx = snap.relCx * cos - snap.relCy * sin;
          const newRelCy = snap.relCx * sin + snap.relCy * cos;

          // New position and rotation for this block
          const newX = groupCx + newRelCx - snap.w / 2;
          const newY = groupCy + newRelCy - snap.h / 2;
          let newRotation = (snap.rotation + deltaDeg) % 360;

          // Combine translation and rotation in one transform (avoids layout thrashing)
          const dx = newX - snap.x;
          const dy = newY - snap.y;
          el.style.transform = `translate(${dx}px, ${dy}px) rotate(${newRotation}deg)`;

          // Update activeDragOffsets so the style panel shows live rotation
          if (el instanceof HTMLElement) {
            activeDragOffsets.set(id, { dx: 0, dy: 0, rotation: newRotation });
          }
        });

        // Update rotation label tooltips and multi-selection box transform
        const boxEl = document.getElementById('multi-selection-box');
        if (boxEl) {
          boxEl.style.transform = `rotate(${deltaDeg}deg)`;
        }

        // Update rotation labels in the HTML block containers
        domCache.forEach(({ id, el }) => {
          const snap = snapshots.find(s => s.id === id);
          if (!snap) return;
          if (el instanceof HTMLElement && el.tagName === 'DIV') {
            const label = el.querySelector('.rotation-label');
            if (label) {
              const newRotation = (snap.rotation + deltaDeg) % 360;
              label.textContent = `${Math.round(((newRotation % 360) + 360) % 360)}°`;
            }
          }
        });
      });
    };

    const handleUp = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;

      // Pre-compute trig once
      const rad = (finalDeltaRef.deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);

      // Build batch commit with both position and rotation
      const batch: { id: string; updates: Partial<EditorBlock> }[] = [];
      snapshots.forEach(s => {
        const newRelCx = s.relCx * cos - s.relCy * sin;
        const newRelCy = s.relCx * sin + s.relCy * cos;
        const newX = groupCx + newRelCx - s.w / 2;
        const newY = groupCy + newRelCy - s.h / 2;
        let newRotation = ((s.rotation + finalDeltaRef.deg) % 360 + 360) % 360;
        if (newRotation > 180) newRotation -= 360;

        const block = selectedBlocks.find(b => b.id === s.id);
        batch.push({
          id: s.id,
          updates: {
            x: newX,
            y: newY,
            canvasStyleExt: {
              ...(block?.canvasStyleExt ?? {}),
              rotation: newRotation,
            },
          },
        });
      });

      if (batch.length > 0) updateCanvasBlocks(batch);
      commitHistory();

      // Clean up activeDragOffsets set during move
      snapshots.forEach(s => activeDragOffsets.delete(s.id));

      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
    };

    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp);
  }, [selectedBlocks, selectionBoundingBox, viewport, updateCanvasBlocks, commitHistory]);

  useEffect(() => {
    const isShapeTool = isGeoShapeKind(activeTool) || ['freedraw', 'line', 'arrow', 'note'].includes(activeTool);
    if (selectedIds.size > 0 || isShapeTool) {
      setShowStylePanel(true);
    }
  }, [selectedIds, activeTool]);

  useCanvasKeyboard({
    entityId: entity.id,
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
    onStickyTab: handleStickyTab,
    onFlowchartArrow: handleFlowchartArrow,
    onToggleTextWidth: handleToggleTextWidth,
    onLinkEdit: handleLinkEdit,
    onSelectAll: handleSelectAll,
    onCopy: handleCopy,
    onCut: handleCut,
    onPaste: handlePaste,
    onZoomToFit: handleZoomToFit,
    onToggleGridSnap: () => { setGridSnap(v => !v); return true; },
    onToggleToolLock: () => { setToolLock(v => !v); return true; },
    onFind: handleOpenFind,
    onShortcuts: () => { setShortcutsOpen(true); return true; },
  });

  // S6: image paste + drag-and-drop files onto the canvas (images → image blocks, text files → text blocks).
  useEffect(() => {
    const pointFromClient = (clientX: number, clientY: number): [number, number] => {
      const c = canvasContainerRef.current?.getBoundingClientRect();
      const v = viewportRef.current;
      return [(clientX - (c?.left ?? 0) - v.x) / v.scale, (clientY - (c?.top ?? 0) - v.y) / v.scale];
    };
    const insertImageFile = (file: File, cx: number, cy: number) => {
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result || '');
        if (!url) return;
        const [px, py] = pointFromClient(cx, cy);
        const id = generateId();
        addCanvasBlock({ id, type: 'image', content: '', canvasId: entity.id, x: px - 160, y: py - 110, width: 320, height: 220, mediaUrl: url });
        setSelectedIds(new Set([id]));
        history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
      };
      reader.readAsDataURL(file);
    };
    const insertTextFile = (text: string, cx: number, cy: number) => {
      const [px, py] = pointFromClient(cx, cy);
      const id = generateId();
      addCanvasBlock({ id, type: 'text', content: text.slice(0, 20000), canvasId: entity.id, x: px, y: py, width: 20, height: 26, fontSize: 20, textAlign: 'left', canvasStyleExt: { stroke: 'var(--bone-90)' } });
      setSelectedIds(new Set([id]));
      history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
    };
    const isTypingTarget = (t: EventTarget | null): boolean => {
      const el = t as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable === true);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const items = e.clipboardData?.items ?? [];
      for (const it of items) {
        if (it.kind === 'file' && it.type.startsWith('image/')) {
          const f = it.getAsFile();
          if (f) {
            const rect = canvasContainerRef.current?.getBoundingClientRect();
            insertImageFile(f, (rect?.left ?? 0) + (rect?.width ?? 800) / 2, (rect?.top ?? 0) + (rect?.height ?? 600) / 2);
            e.preventDefault();
            return;
          }
        }
      }
    };
    const onDragOver = (e: DragEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.dataTransfer?.types?.includes('Files') && t?.closest?.('#canvas-bg')) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest?.('#canvas-bg')) return;
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      e.preventDefault();
      let offset = 0;
      for (const f of Array.from(files)) {
        const cx = e.clientX + offset, cy = e.clientY + offset;
        offset += 24;
        if (f.type.startsWith('image/')) insertImageFile(f, cx, cy);
        else if (f.type.startsWith('text/') || /\.(txt|md|markdown)$/i.test(f.name)) {
          f.text().then(txt => insertTextFile(txt, cx, cy)).catch(() => {});
        }
      }
    };
    document.addEventListener('paste', onPaste);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('drop', onDrop);
    };
  }, [addCanvasBlock, entity.id, engine, history]);

  // Active Click-and-Flow dynamic path engine tracker
  useEffect(() => {
    const handleGlobalMove = (e: MouseEvent) => {
      if (!useFlowState.getState().isDrawing) return;
      const { x, y } = screenToCanvas(e.clientX, e.clientY);
      const liveBlocks = engine.getState().blocks.filter(b => b.canvasId === entity.id);
      const target = findBindableBlockAt([x, y], liveBlocks);

      if (target) {
        setHoverBindTargetIdFromDrag(target.id, target, [x, y]);
        // Binding wins over shift-constrain: the snapped point is where the arrow will
        // actually attach, so constraining it would preview a position that isn't the
        // one committed on release.
        const snappedPt = resolveBindingAt([x, y], target).previewPt;
        useFlowState.getState().updateMouse({ x: snappedPt[0], y: snappedPt[1] });
      } else {
        setHoverBindTargetIdFromDrag(null);
        // Shift constrains the live segment to 45 degree increments from the last committed
        // point — the same affordance rect/ellipse drawing already has.
        const path = useFlowState.getState().currentPath;
        const anchor = path.length > 0 ? path[path.length - 1] : null;
        const [cx, cy] = e.shiftKey && anchor ? constrainToAngle(anchor, [x, y]) : [x, y];
        useFlowState.getState().updateMouse({ x: cx, y: cy });
      }
    };

    const handleGlobalKey = (e: KeyboardEvent) => {
      if (!useFlowState.getState().isDrawing) return;
      // Escape commits the in-progress arrow rather than discarding it — matches every
      // other exit-drawing trigger (right-click, tool switch, click-outside-canvas), so
      // there's one consistent "finish what you've drawn so far" behavior instead of a
      // special case that throws work away.
      if (e.key === 'Enter' || e.key === 'Escape') {
        commitFlowConnection();
      }
    };

    const handleGlobalContextMenu = (e: MouseEvent) => {
      if (useFlowState.getState().isDrawing) {
        e.preventDefault();
        e.stopPropagation();
        commitFlowConnection();
      }
    };

    // Clicking anything outside the canvas itself (sidebar, toolbar buttons, panels, modals)
    // commits the in-progress stroke instead of leaving it stranded mid-draw — the click still
    // reaches its own target normally since this only reads state, it never calls
    // preventDefault/stopPropagation.
    const handleGlobalPointerDown = (e: PointerEvent) => {
      if (!useFlowState.getState().isDrawing) return;
      const target = e.target as HTMLElement;
      if (!target.closest('#canvas-bg')) {
        commitFlowConnection();
      }
    };

    document.addEventListener('mousemove', handleGlobalMove);
    document.addEventListener('keydown', handleGlobalKey);
    document.addEventListener('contextmenu', handleGlobalContextMenu, true);
    document.addEventListener('pointerdown', handleGlobalPointerDown, true);

    return () => {
      document.removeEventListener('mousemove', handleGlobalMove);
      document.removeEventListener('keydown', handleGlobalKey);
      document.removeEventListener('contextmenu', handleGlobalContextMenu, true);
      document.removeEventListener('pointerdown', handleGlobalPointerDown, true);
    };
  }, [commitFlowConnection]);

  const screenToCanvas = useCallback((clientX: number, clientY: number) => {
    const rect = canvasContainerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - viewportRef.current.x) / viewportRef.current.scale,
      y: (clientY - rect.top - viewportRef.current.y) / viewportRef.current.scale,
    };
  }, []);

  // Live cursors: subscribe to broadcast cursor events from other users
  useEffect(() => {
    if (!cloudSyncEnabled || !supabase) return;

    const COLORS = ['#2A78D6', '#8B5CF6', '#22C55E', '#CC3925', '#D9A441', '#ec4899'];
    const colorMap = new Map<string, string>();

    const channel = supabase.channel(`cursors:${entity.id}`, {
      config: { presence: { key: 'me' } },
    })
      .on('broadcast', { event: 'cursor' }, ({ payload }: { payload: { userId?: string; name?: string; x: number; y: number } }) => {
        const uid = payload.userId ?? 'unknown';
        if (!colorMap.has(uid)) colorMap.set(uid, COLORS[colorMap.size % COLORS.length]);
        setRemoteCursors(prev => {
          const filtered = prev.filter(c => c.userId !== uid);
          return [...filtered, { userId: uid, name: payload.name ?? 'User', x: payload.x, y: payload.y, color: colorMap.get(uid)! }];
        });
      })
      .subscribe();

    return () => {
      channel.unsubscribe();
      supabase.removeChannel(channel);
    };
  }, [entity.id, cloudSyncEnabled]);

  // Subscribe to activeDragOffsets for live multi-selection bounding box movement during drag
  // Uses direct DOM manipulation (no React state updates) matching the existing drag pattern
  // On drag end, NEVER clear transform here — React's re-render will fire, and
  // MultiSelectionBox's useLayoutEffect cleans up the stale transform before paint.
  // This avoids a teleport flicker from clearing the transform before the re-render.
  useEffect(() => {
    const unsub = useDragState.subscribe((state) => {
      const keys = Object.keys(state.offsets);
      const boxEl = document.getElementById('multi-selection-box');
      if (!boxEl || keys.length === 0) return;

      // All dragged items share the same dx/dy — read from the first one
      const offset = state.offsets[keys[0]];
      const dx = offset.dx || 0;
      const dy = offset.dy || 0;
      boxEl.style.transform = (dx || dy) ? `translate3d(${dx}px, ${dy}px, 0px)` : '';
    });
    return unsub;
  }, []);

  function handleUndo() {
    history.undo();
  }

  function handleRedo() {
    history.redo();
  }

  function handleGroup() {
    if (selectedIds.size < 2) return;
    const groupId = generateId();
    selectedIds.forEach(id => updateCanvasBlock(id, { groupId }));
    history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
  }

  function handleUngroup() {
    selectedIds.forEach(id => {
      const b = blocks.find(x => x.id === id);
      if (b?.groupId) updateCanvasBlock(id, { groupId: undefined });
    });
    history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
  }

  function alignBlocks(axis: 'left' | 'centerH' | 'right' | 'top' | 'centerV' | 'bottom') {
    const sel = pageBlocks.filter(b => selectedIds.has(b.id));
    if (sel.length < 2) return;
    const xs = sel.map(b => b.x ?? 0), ys = sel.map(b => b.y ?? 0);
    const rights = sel.map(b => (b.x ?? 0) + (b.width ?? 0));
    const bottoms = sel.map(b => (b.y ?? 0) + (b.height ?? 0));
    const minX = Math.min(...xs), maxRight = Math.max(...rights);
    const minY = Math.min(...ys), maxBottom = Math.max(...bottoms);
    sel.forEach(b => {
      switch (axis) {
        case 'left': updateCanvasBlock(b.id, { x: minX }); break;
        case 'centerH': updateCanvasBlock(b.id, { x: (minX + maxRight) / 2 - (b.width ?? 0) / 2 }); break;
        case 'right': updateCanvasBlock(b.id, { x: maxRight - (b.width ?? 0) }); break;
        case 'top': updateCanvasBlock(b.id, { y: minY }); break;
        case 'centerV': updateCanvasBlock(b.id, { y: (minY + maxBottom) / 2 - (b.height ?? 0) / 2 }); break;
        case 'bottom': updateCanvasBlock(b.id, { y: maxBottom - (b.height ?? 0) }); break;
      }
    });
    history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
  }

  function distributeBlocks(axis: 'horizontal' | 'vertical') {
    const sel = pageBlocks.filter(b => selectedIds.has(b.id));
    if (sel.length < 2) return;

    const batch: { id: string; updates: Partial<EditorBlock> }[] = [];

    if (axis === 'horizontal') {
      const sorted = [...sel].sort((a, b) => (a.x ?? 0) - (b.x ?? 0));
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const minX = first.x ?? 0;
      const maxX = (last.x ?? 0) + (last.width ?? 0);
      const sumWidth = sorted.reduce((acc, b) => acc + (b.width ?? 0), 0);
      const totalGap = maxX - minX - sumWidth;
      const gap = totalGap / Math.max(1, sorted.length - 1);

      let cursor = minX;
      sorted.forEach((b, i) => {
        if (i > 0 && i < sorted.length - 1) {
          if ((b.x ?? 0) !== Math.round(cursor)) {
            batch.push({ id: b.id, updates: { x: Math.round(cursor) } });
          }
        }
        cursor += (b.width ?? 0) + gap;
      });
    } else {
      const sorted = [...sel].sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const minY = first.y ?? 0;
      const maxY = (last.y ?? 0) + (last.height ?? 0);
      const sumHeight = sorted.reduce((acc, b) => acc + (b.height ?? 0), 0);
      const totalGap = maxY - minY - sumHeight;
      const gap = totalGap / Math.max(1, sorted.length - 1);

      let cursor = minY;
      sorted.forEach((b, i) => {
        if (i > 0 && i < sorted.length - 1) {
          if ((b.y ?? 0) !== Math.round(cursor)) {
            batch.push({ id: b.id, updates: { y: Math.round(cursor) } });
          }
        }
        cursor += (b.height ?? 0) + gap;
      });
    }

    if (batch.length > 0) {
      updateCanvasBlocks(batch);
      history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
    }
  }

  const handleBgPointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (target.id !== 'canvas-bg' && !target.closest('#canvas-bg')) return;

    if (editingBlockId && e.target === e.currentTarget) {
      setEditingBlockId(null);
      setSelectedPointIndex(null);
    }

    if (mediaPopover) { setMediaPopover(null); return; }

    // Ignore background click handler if clicking a block (only in selection/move mode)
    const isSelectionTool = activeTool === 'select' || activeTool === 'move';
    if (
      target.closest('.ResizeHandle') ||
      (isSelectionTool && target.closest('[id]') && pageBlocks.some(b => b.id === target.closest('[id]')?.id))
    ) {
      return;
    }

    const shouldPan = spaceHeldRef.current || activeTool === 'move' || e.button === 1;
    if (shouldPan) {
      e.preventDefault();
      isPanningRef.current = true;
      panStartRef.current = { x: e.clientX, y: e.clientY, vx: viewport.x, vy: viewport.y };
      const onMove = (ev: PointerEvent) => {
        if (!isPanningRef.current) return;
        setViewport(prev => ({
          ...prev,
          x: panStartRef.current.vx + (ev.clientX - panStartRef.current.x),
          y: panStartRef.current.vy + (ev.clientY - panStartRef.current.y),
        }));
      };
      const onUp = () => {
        isPanningRef.current = false;
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      return;
    }

    if (activeTool === 'eraser' && e.button === 0) {
      const toCanvas = (ev: PointerEvent): [number, number] => {
        const { x, y } = screenToCanvas(ev.clientX, ev.clientY);
        return [x, y];
      };
      handleEraserDown(toCanvas, e.nativeEvent);
      return;
    }

    if (activeTool === 'select' && e.button === 0) {
      setSelectedIds(new Set());
      const { x, y } = screenToCanvas(e.clientX, e.clientY);
      multiSelect.startSelection(x, y);

      const onMove = (ev: PointerEvent) => {
        const { x: cx, y: cy } = screenToCanvas(ev.clientX, ev.clientY);
        multiSelect.updateSelection(cx, cy);
        // LIVE SYNC: Realtime visual feedback during drag selection
        setSelectedIds(new Set(multiSelect.getLatestSelectedIds()));
      };
      const onUp = () => {
        setSelectedIds(new Set(multiSelect.getLatestSelectedIds()));
        multiSelect.endSelection();
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      return;
    }

    // CLICK AND FLOW SYSTEM: Sequential Multi-segment Spline Drawing
    if ((activeTool === 'arrow' || activeTool === 'line') && e.button === 0) {
      // Starting a new connection drops any existing selection — leftover selection boxes
      // on other blocks are pure noise while drawing (Excalidraw does the same).
      setSelectedIds(prev => (prev.size > 0 ? new Set() : prev));
      const { x, y } = screenToCanvas(e.clientX, e.clientY);
      const { isDrawing, addPoint, setDrawing } = useFlowState.getState();

      if (!isDrawing) {
        // Fresh stroke started from empty canvas — clear any stale pending binding left
        // over from a previous stroke that was abandoned (Escape / double-click-to-edit)
        // without going through commitFlowConnection's own reset.
        pendingStartBindingRef.current = null;
        pendingEndBindingRef.current = null;
        setDrawing(true);
        const liveBlocks = engine.getState().blocks.filter(b => b.canvasId === entity.id);
        const target = findBindableBlockAt([x, y], liveBlocks);
        let startPt: [number, number] = [x, y];
        if (target) {
          // Record the resolved point AND its binding together. Snapping to the outline first
          // and classifying afterwards (what this used to do) made an interior fixedPoint
          // impossible at creation: the recorded point was always already on the perimeter.
          const r = resolveBindingAt([x, y], target);
          startPt = r.previewPt;
          pendingStartBindingRef.current = r.binding;
        }
        addPoint(startPt);
        useFlowState.getState().updateMouse({ x: startPt[0], y: startPt[1] });
        if (activeTool === 'arrow') {
          // Two-point drag: releasing after >6px finishes the arrow. A no-move release leaves
          // the stroke waiting for its second click (click-click), same arrow either way.
          const downX = e.clientX, downY = e.clientY;
          const onUp = (ev: PointerEvent) => {
            if (!useFlowState.getState().isDrawing) return;
            if (Math.hypot(ev.clientX - downX, ev.clientY - downY) < 6) return;
            const { x: ux, y: uy } = screenToCanvas(ev.clientX, ev.clientY);
            const blocks = engine.getState().blocks.filter(b => b.canvasId === entity.id);
            const target = findBindableBlockAt([ux, uy], blocks);
            if (target) {
              const r = resolveBindingAt([ux, uy], target);
              pendingEndBindingRef.current = r.binding;
              useFlowState.getState().addPoint(r.previewPt);
            } else {
              useFlowState.getState().addPoint([ux, uy]);
            }
            commitFlowConnection();
          };
          document.addEventListener('pointerup', onUp, { once: true });
        }
      } else {
        // Clicking on top of the just-placed point (effectively a double-click on it, since
        // the first click already dropped a point there) finishes the stroke instead of
        // adding a zero-length duplicate segment.
        const lastPt = useFlowState.getState().currentPath.at(-1);
        if (lastPt && Math.hypot(x - lastPt[0], y - lastPt[1]) < 4) {
          commitFlowConnection();
          return;
        }
        // Auto-finish: clicking inside a bindable block's bind zone (inside or near its
        // outline) ends the stroke there, classified via the same 3-mode logic as any
        // other free-point release.
        const liveBlocks = engine.getState().blocks.filter(b => b.canvasId === entity.id);
        const target = findBindableBlockAt([x, y], liveBlocks);
        if (target) {
          const r = resolveBindingAt([x, y], target);
          const endPt = r.previewPt;
          pendingEndBindingRef.current = r.binding;
          addPoint(endPt);
          useFlowState.getState().updateMouse({ x: endPt[0], y: endPt[1] });
          commitFlowConnection();
          setHoverBindTargetIdFromDrag(null);
          return;
        }
        addPoint([x, y]);
        useFlowState.getState().updateMouse({ x, y });
        // Arrow: the second click completes the 2-point arrow (click-click). Lines keep the
        // Click-and-Flow multi-point stroke (Enter / double-click / click on a shape finishes).
        if (activeTool === 'arrow') commitFlowConnection();
      }
      return;
    }

    if (activeTool === 'text' && e.button === 0) {
      // Remember where the press started so the click handler (pointer-up) can tell a drag
      // (fixed-width text box, S5) from a click (auto-width text).
      const { x, y } = screenToCanvas(e.clientX, e.clientY);
      textDragStartRef.current = { sx: e.clientX, sy: e.clientY, x, y };
      return;
    }

    const DRAW_TOOLS: string[] = [...Object.keys(GEO_DEFAULT_SIZE), 'freedraw', 'frame', 'note'];
    if (DRAW_TOOLS.includes(activeTool) && e.button === 0) {
      // Starting a new shape drops any existing selection, same as starting an arrow.
      setSelectedIds(prev => (prev.size > 0 ? new Set() : prev));
      const { x, y } = screenToCanvas(e.clientX, e.clientY);
      const kind = activeTool;
      let currentShape = { kind, startX: x, startY: y, x, y, w: 0, h: 0, points: [[x, y]] as [number, number][] };
      setDrawingShape(currentShape);
      const pointerId = e.pointerId;
      const captureEl = e.currentTarget as Element | null;
      capturePointer(captureEl, pointerId);
      const pointerTrack: PointerTrack = { x: e.clientX, y: e.clientY, moved: false };
      let shapeFinished = false;

      const onMove = (ev: PointerEvent) => {
        pointerTrack.x = ev.clientX;
        pointerTrack.y = ev.clientY;
        pointerTrack.moved = true;
        const { x: cx, y: cy } = screenToCanvas(ev.clientX, ev.clientY);
        if (kind === 'freedraw') {
          currentShape = { ...currentShape, points: [...currentShape.points, [cx, cy]], w: cx - currentShape.startX, h: cy - currentShape.startY };
        } else if (kind === 'line' || kind === 'arrow') {
          currentShape = { ...currentShape, points: [currentShape.points[0], [cx, cy]], w: cx - currentShape.startX, h: cy - currentShape.startY };
        } else {
          let dx = cx - currentShape.startX;
          let dy = cy - currentShape.startY;
          if (ev.shiftKey) {
            const size = Math.max(Math.abs(dx), Math.abs(dy));
            dx = Math.sign(dx) * size;
            dy = Math.sign(dy) * size;
          }
          const nx = dx < 0 ? currentShape.startX + dx : currentShape.startX;
          const ny = dy < 0 ? currentShape.startY + dy : currentShape.startY;
          currentShape = { ...currentShape, x: nx, y: ny, w: Math.abs(dx), h: Math.abs(dy) };
        }
        setDrawingShape(currentShape);
      };

      const onUp = (ev: PointerEvent) => {
        if (shapeFinished) return;
        shapeFinished = true;
        const upPos = resolvePointerUpCoords(ev, pointerTrack);
        const { x: cx, y: cy } = screenToCanvas(upPos.x, upPos.y);

        let finalW = currentShape.w;
        let finalH = currentShape.h;
        let finalX = currentShape.x;
        let finalY = currentShape.y;

        const isLineish = kind === 'line' || kind === 'arrow' || kind === 'freedraw';

        if (!isLineish && ev.shiftKey) {
          let dx = cx - currentShape.startX;
          let dy = cy - currentShape.startY;
          const size = Math.max(Math.abs(dx), Math.abs(dy));
          dx = Math.sign(dx) * size;
          dy = Math.sign(dy) * size;
          finalX = dx < 0 ? currentShape.startX + dx : currentShape.startX;
          finalY = dy < 0 ? currentShape.startY + dy : currentShape.startY;
          finalW = Math.abs(dx);
          finalH = Math.abs(dy);
        }

        const isPoint = Math.abs(cx - currentShape.startX) < 3 && Math.abs(cy - currentShape.startY) < 3;

        if (kind === 'frame') {
          // Frame: drag to set size, or click for default
          const newBlockId = generateId();
          addCanvasBlock({
            id: newBlockId, type: 'frame', content: '', canvasId: entity.id,
            x: isPoint ? currentShape.startX : finalX,
            y: isPoint ? currentShape.startY : finalY,
            width: isPoint ? 300 : Math.max(finalW, 60),
            height: isPoint ? 200 : Math.max(finalH, 40),
            canvasStyleExt: {
              fill: undefined,
              fillOpacity: 0,
              stroke: undefined,
              strokeWidth: 2,
              cornerRadius: 0,
            },
          });
          setSelectedIds(new Set([newBlockId]));
          history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
        } else if (kind === 'note') {
          // Sticky note: click = default size centred on the cursor, drag = sized; opens its text editor.
          const dw = isPoint ? STICKY_DEFAULT_SIZE.w : Math.max(finalW, 80);
          const dh = isPoint ? STICKY_DEFAULT_SIZE.h : Math.max(finalH, 60);
          const nx = isPoint ? currentShape.startX - dw / 2 : finalX;
          const ny = isPoint ? currentShape.startY - dh / 2 : finalY;
          createStickyAt(nx, ny, dw, dh);
        } else if (!isPoint || isGeoShapeKind(kind)) {
          const newBlockId = generateId();
          // Click-to-create (no drag): any geo shape lands at its default size, centred on the click.
          let bx = finalX, by = finalY;
          let bw2 = Math.max(finalW, 20), bh2 = Math.max(finalH, 20);
          if (isPoint && isGeoShapeKind(kind)) {
            const def = GEO_DEFAULT_SIZE[kind];
            bw2 = def.w; bh2 = def.h;
            bx = currentShape.startX - bw2 / 2;
            by = currentShape.startY - bh2 / 2;
          }
          // A shape drawn fully inside a section joins it immediately (same rule as
          // handleDragCommit) — otherwise it wouldn't clip or move with the section
          // until its first drag.
          const bw = isLineish ? 0 : bw2;
          const bh = isLineish ? 0 : bh2;
          let parentId: string | undefined;
          if (!isLineish) {
            const frames = engine.getState().blocks.filter(b => b.canvasId === entity.id && b.type === 'frame');
            for (const f of frames) {
              const fx = f.x ?? 0, fy = f.y ?? 0, fw = f.width ?? 0, fh = f.height ?? 0;
              if (bx >= fx && by >= fy && bx + bw <= fx + fw && by + bh <= fy + fh) { parentId = f.id; break; }
            }
          }
          addCanvasBlock({
            id: newBlockId, type: 'shape', content: '', canvasId: entity.id,
            shapeKind: kind as any,
            x: isLineish ? 0 : bx, y: isLineish ? 0 : by,
            width: bw,
            height: bh,
            points: isLineish ? currentShape.points : undefined,
            parentId,
            editMode: isLineish ? 'simple' : undefined,
            startArrowhead: { type: 'none' },
            endArrowhead: kind === 'arrow' ? { type: 'filled-triangle' } : { type: 'none' },
            canvasStyleExt: {
              ...activeStyle,
              fill: isLineish ? 'transparent' : activeStyle.fill,
              fillOpacity: isLineish ? 0 : activeStyle.fillOpacity,
              roundCorners: isLineish ? undefined : true,
            },
          });
          setSelectedIds(new Set([newBlockId]));
          history.push(engine.getState().blocks.filter(b => b.canvasId === entity.id));
        }

        setDrawingShape(null);
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);
        releasePointer(captureEl, pointerId);
      };

      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onUp);
      return;
    }

    const { x, y } = screenToCanvas(e.clientX, e.clientY);

    if (activeTool === 'image') {
      setMediaPopover({ x: e.clientX, y: e.clientY, canvasX: x, canvasY: y });
    }
  };

  // Text creation happens on CLICK (pointer-up), not pointerdown: creating + focusing the
  // textarea during pointerdown lets the same gesture's mousedown default action blur it
  // immediately, and the empty-text-deletes-on-blur rule then destroys the block before the
  // user can type. Placing on click (like Excalidraw) means nothing steals focus afterwards.
  const handleBgClick = (e: React.MouseEvent) => {
    if (activeTool !== 'text') return;
    const target = e.target as HTMLElement;
    if (target.id !== 'canvas-bg' && !target.closest('#canvas-bg')) return;
    if (target.closest('.ResizeHandle')) return;
    if (target.closest('[id]') && pageBlocks.some(b => b.id === target.closest('[id]')?.id)) return;
    const { x, y } = screenToCanvas(e.clientX, e.clientY);
    const drag = textDragStartRef.current;
    textDragStartRef.current = null;
    if (drag && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 8) {
      // Drag → fixed-width text box (S5): the box spans from the press point to the release point.
      createTextAt(Math.min(drag.x, x), drag.y, Math.max(40, Math.abs(x - drag.x)));
      return;
    }
    createTextAt(x, y);
  };

  // Double-click on truly empty canvas (not on a block) drops a text caret, Excalidraw-style.
  // Blocks that don't already stopPropagation their own double-click (image/video/frame) would
  // otherwise bubble here, so explicitly ignore double-clicks landing on any known block element.
  const handleBgDoubleClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.id !== 'canvas-bg' && !target.closest('#canvas-bg')) return;
    if (target.closest('.ResizeHandle')) return;
    if (target.closest('[id]') && pageBlocks.some(b => b.id === target.closest('[id]')?.id)) return;
    // By the time a dblclick fires, a preceding text-tool click has already flipped
    // activeTool to 'select' (see createTextAt), so only 'select'/'move' are relevant here.
    if (activeTool !== 'select' && activeTool !== 'move') return;
    // Guard against the text-tool-click + dblclick combo: the first click of the double-click
    // already created+entered-edit a text block via createTextAt. Without this, the second
    // click of the same dblclick deselects (deleting that still-empty block) and then the
    // dblclick handler creates a fresh one — net a no-op but it churns two extra history pushes.
    if (editingTextId) return;

    const { x, y } = screenToCanvas(e.clientX, e.clientY);
    createTextAt(x, y);
  };

  function selectBlock(id: string, addToSelection: boolean) {
    const block = blocks.find(b => b.id === id);
    if (addToSelection) {
      // When shift-clicking a group member, add/toggle the entire group
      if (block?.groupId) {
        const groupMembers = blocks.filter(b => b.groupId === block.groupId);
        setSelectedIds(prev => {
          const next = new Set(prev);
          const allSelected = groupMembers.every(m => next.has(m.id));
          groupMembers.forEach(m => allSelected ? next.delete(m.id) : next.add(m.id));
          // Also toggle the clicked block
          next.has(id) ? next.delete(id) : next.add(id);
          return next;
        });
      } else {
        setSelectedIds(prev => {
          const next = new Set(prev);
          next.has(id) ? next.delete(id) : next.add(id);
          return next;
        });
      }
    } else {
      if (block?.groupId) {
        const groupMembers = blocks.filter(b => b.groupId === block.groupId);
        const allSelected = selectedIds.size > 0 && groupMembers.every(m => selectedIds.has(m.id));
        if (allSelected) {
          // Group is fully selected → clicking an individual selects just that item
          setSelectedIds(new Set([id]));
        } else {
          // Select all group members
          setSelectedIds(new Set(groupMembers.map(m => m.id)));
        }
      } else {
        setSelectedIds(new Set([id]));
      }
    }
  }

  // Group overlay: click anywhere in the group bounding box to select & drag all members
  const handleGroupOverlayPointerDown = useCallback((e: React.PointerEvent, members: EditorBlock[]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    // Select all group members immediately
    setSelectedIds(new Set(members.map(m => m.id)));
    // Start drag on the first member; fix #12 in useDrag ensures all group members are included
    startDrag(e, members[0]);
  }, [startDrag]);

  const handleBlockContextMenu = useCallback((e: React.MouseEvent, blockId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!selectedIds.has(blockId)) {
      setSelectedIds(new Set([blockId]));
    }
  }, [selectedIds]);

  // Shared render path for a single CanvasBlock — used both by the top-level layer and by
  // each section's clipped-children layer, so bound labels, selection, and drag all resolve
  // identically regardless of which DOM layer a block currently renders in.
  const renderBlock = useCallback((b: EditorBlock) => (
    <CanvasBlock
      key={b.id}
      block={b}
      activeTool={activeTool}
      viewport={viewport}
      snapWithObjects={snapWithObjects}
      snapForResize={snapForResize}
      isSelected={selectedIds.has(b.id)}
      selectedIds={selectedIds}
      onSelect={selectBlock}
      onCommit={handleDragCommit}
      onContextMenu={handleBlockContextMenu}
      hoveredFrameId={hoveredFrameId}
      onDragMove={handleDragMove}
      bindHighlight={hoverBindTargetId === b.id}
      bindHoverDotSide={hoverBindTargetId === b.id ? hoverBindDotSide : null}
      erasing={eraserMarkedIds.has(b.id)}
      forceEditing={editingTextId === b.id}
      onEditingEnded={() => setEditingTextId(null)}
      onRequestLabelEdit={(textBlockId) => setEditingTextId(textBlockId)}
      onSideDotDown={(side, x, y) => {
        if (activeTool !== 'arrow' && activeTool !== 'line') return;

        const binding = sideCenterBinding(b, side);
        const { isDrawing, addPoint, setDrawing, updateMouse } = useFlowState.getState();
        // Immediate initialization directly tied into the clicked coordinate.
        // updateMouse matters: mousePosition defaults to (0,0) and the in-progress preview
        // draws a segment from the last point to it — without seeding it to the dot's own
        // coordinate, a stroke started from a dot renders a phantom line stretched to the
        // canvas's top-left corner until the first pointermove.
        if (!isDrawing) {
          pendingStartBindingRef.current = binding;
          setDrawing(true);
          addPoint([x, y]);
          updateMouse({ x, y });
        } else {
          pendingEndBindingRef.current = binding;
          addPoint([x, y]);
          updateMouse({ x, y });
          commitFlowConnection();
        }
      }}
    />
  ), [activeTool, viewport, snapWithObjects, snapForResize, selectedIds, handleDragCommit, handleBlockContextMenu, hoveredFrameId, handleDragMove, hoverBindTargetId, hoverBindDotSide, editingTextId, commitFlowConnection, eraserMarkedIds]);

  return (
    <CanvasEngineContext.Provider value={entity.id}>
    <div className="flex-1 relative overflow-hidden flex flex-col bg-[var(--app-background)]" onContextMenu={handleCanvasContextMenu}>
      {/* S7: page switcher chip (top-left) + find bar (top-centre) */}
      {remoteDirty && (
        <div
          data-canvas-remote-notice
          role="status"
          className="absolute left-1/2 top-3 -translate-x-1/2 z-[1700] flex items-center gap-2.5 rounded-[10px] border border-[var(--bone-12)] bg-[#242423] px-3 py-1.5 text-[12px] text-[var(--bone-100)] shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
        >
          <span>This board changed on disk — your unsaved edits were kept.</span>
          <button
            type="button"
            onClick={async () => {
              const ok = await reloadCanvasFromVault(entity.id);
              if (ok) setRemoteDirty(false);
            }}
            className="rounded-[6px] px-2 py-0.5 text-[12px] font-medium text-[var(--brand-blue)] hover:bg-[var(--hover-bg)] cursor-pointer"
          >
            Reload board
          </button>
        </div>
      )}

      <div className="absolute left-[280px] top-3 z-[1600]">
        <CanvasPagesMenu
          pages={pageInfos}
          activePageId={engineActivePageId}
          onSwitch={handleSwitchPage}
          onAdd={handleAddPage}
          onRename={handleRenamePage}
          onDuplicate={handleDuplicatePage}
          onRemove={handleRemovePage}
        />
      </div>
      {findOpen && !viewOnly && (
        <div className="absolute left-1/2 top-3 z-[1700] -translate-x-1/2">
          <CanvasFindBar
            query={findQuery}
            onQueryChange={(q) => { setFindQuery(q); setFindIndex(-1); }}
            count={findMatches.length}
            index={findMatches.length > 0 ? (findIndex >= 0 ? findIndex : 0) : -1}
            onPrev={() => focusFindMatch((findIndex < 0 ? 0 : findIndex) - 1)}
            onNext={() => focusFindMatch((findIndex < 0 ? -1 : findIndex) + 1)}
            onClose={handleCloseFind}
          />
        </div>
      )}
      <CanvasShortcutsSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      {bgMenu && <CanvasBgMenu x={bgMenu.x} y={bgMenu.y} items={bgMenuItems} onClose={() => setBgMenu(null)} />}
      {viewOnly && (
        <>
          <div className="absolute inset-0 z-[1900] cursor-default" aria-hidden data-view-only-overlay />
          <div className="pointer-events-none absolute left-1/2 top-3 z-[1950] -translate-x-1/2 rounded-[9px] border border-[var(--bone-12)] bg-panel px-3 py-1.5 text-[11px] font-medium text-[var(--bone-80)] shadow-[0_4px_12px_rgba(0,0,0,0.2)]" role="status">
            View only — press Esc to exit
          </div>
        </>
      )}
      <CanvasToolbar
        activeTool={activeTool}
        setActiveTool={setActiveTool}
        shapeTool={shapeTool}
        strokeWidth={activeStyle.strokeWidth ?? 2}
        strokeColor={activeStyle.stroke}
        onStrokeWidthChange={applyStrokeWidth}
        viewportScale={viewport.scale}
        onZoomIn={() => setViewport(p => ({ ...p, scale: Math.min(MAX_ZOOM, p.scale + ZOOM_STEP) }))}
        onZoomOut={() => setViewport(p => ({ ...p, scale: Math.max(MIN_ZOOM, p.scale - ZOOM_STEP) }))}
        onZoomReset={() => {
          const rect = canvasContainerRef.current?.getBoundingClientRect();
          const w = rect?.width || window.innerWidth;
          const h = rect?.height || window.innerHeight;
          const centered = computeCenteredViewport(pageBlocks, pageBlocks, w, h, 1.0);
          if (centered) setViewport(centered);
          else setViewport({ x: 0, y: 0, scale: 1.0 });
        }}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        onAskAi={() => {
          // S8.3: keep the board as the agent's view context after switching to the chat.
          setAskCanvasContext({ id: entity.id, title: entity.title, path: entity.filePath });
          useStore.getState().setActiveEntityId('chat');
        }}
        toolLock={toolLock}
        onToggleToolLock={() => setToolLock(v => !v)}
      />

      <div className="flex-1 relative overflow-hidden">
        {showLayers && (
          <div
            className="absolute left-4 top-3 z-[1500] flex flex-col select-none"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <CanvasLayersPanel
              canvasId={entity.id}
              selectedIds={selectedIds}
              onSelect={selectBlock}
            />
          </div>
        )}

        <div
          ref={canvasContainerRef}
          className="absolute inset-0 overflow-hidden"
          style={{
            cursor: activeTool === 'move' || spaceHeldRef.current
              ? 'grab'
              : activeTool === 'eraser'
                ? 'cell'
                : (isGeoShapeKind(activeTool) || ['arrow', 'line', 'freedraw', 'text', 'frame', 'note'].includes(activeTool))
                  ? 'crosshair'
                  : undefined,
            backgroundColor: resolvedBgColor,
            backgroundImage: canvasPattern === 'grid'
              ? `linear-gradient(to right, color-mix(in srgb, ${canvasPatternColor === 'default' ? 'var(--bone-100)' : canvasPatternColor} ${canvasPatternOpacity * 100}%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in srgb, ${canvasPatternColor === 'default' ? 'var(--bone-100)' : canvasPatternColor} ${canvasPatternOpacity * 100}%, transparent) 1px, transparent 1px)`
              : canvasPattern === 'dots'
                ? `radial-gradient(circle, color-mix(in srgb, ${canvasPatternColor === 'default' ? 'var(--bone-100)' : canvasPatternColor} ${canvasPatternOpacity * 100}%, transparent) 1.2px, transparent 1.2px)`
                : 'none',
            backgroundSize: `${20 * viewport.scale}px ${20 * viewport.scale}px`,
            backgroundPosition: `${viewport.x}px ${viewport.y}px`,
          }}
        >
          <div
            id="canvas-bg"
            onPointerDown={handleBgPointerDown}
            onClick={handleBgClick}
            onDoubleClick={handleBgDoubleClick}
            onPointerMove={(e) => {
              if (activeTool === 'arrow' || activeTool === 'line') {
                const { x, y } = screenToCanvas(e.clientX, e.clientY);
                const liveBlocks = engine.getState().blocks.filter(b => b.canvasId === entity.id);
                const target = findBindableBlockAt([x, y], liveBlocks);
                setHoverBindTargetId(prev => (target?.id ?? null) === prev ? prev : (target?.id ?? null));
                const dotSide = target ? nearestBindDotSide([x, y], target) : null;
                setHoverBindDotSide(prev => dotSide === prev ? prev : dotSide);
              } else if (!activeBindDragRef.current) {
                // Don't clear mid endpoint-drag: useBindingDrag/VectorPath own the highlight
                // then, and this handler would wipe it on every pointermove.
                if (hoverBindTargetId !== null) setHoverBindTargetId(null);
                if (hoverBindDotSide !== null) setHoverBindDotSide(null);
              }

              if (!cloudSyncEnabled || !supabase) return;
              const now = Date.now();
              if (now - lastCursorBroadcastRef.current < 33) return;
              lastCursorBroadcastRef.current = now;
              const { x, y } = screenToCanvas(e.clientX, e.clientY);
              supabase.channel(`cursors:${entity.id}`).send({
                type: 'broadcast',
                event: 'cursor',
                payload: { x, y },
              }).catch((err: unknown) => console.warn('[cursor broadcast]', err));
            }}
            className="w-full h-full relative"
          >
            <div
              id="canvas-viewport-export"
              style={{
                transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`,
                transformOrigin: '0 0',
                position: 'absolute', top: 0, left: 0,
                width: '100%', height: '100%',
                pointerEvents: 'none',
              }}
            >
              <div id="canvas-viewport-content" style={{ pointerEvents: 'auto' }}>
                <CanvasConnections canvasId={entity.id} selectedIds={selectedIds} onSelect={selectBlock} editingBlockId={editingBlockId} selectedPointIndex={selectedPointIndex} onDoubleClick={handleDoubleClickBlock} onPointSelect={setSelectedPointIndex} onBindingDragStart={handleBindingDrag} onDragStart={handleArrowDrag} activeTool={activeTool} viewportScale={viewport.scale} viewport={viewport} markedIds={eraserMarkedIds} setHoverBindTargetId={setHoverBindTargetIdFromDrag} />

                <CanvasShapeLayer
                  blocks={pageBlocks}
                  selectedIds={selectedIds}
                  viewport={viewport}
                  activeTool={activeTool}
                  snapWithObjects={snapWithObjects}
                  updateCanvasBlocks={updateCanvasBlocks}
                  onSelect={selectBlock}
                  onCommit={() => history.push(engine.getState().blocks.filter(x => x.canvasId === entity.id))}
                  onContextMenu={handleBlockContextMenu}
                  onDoubleClick={handleDoubleClickBlock}
                  markedIds={eraserMarkedIds}
                />

                {/* Snap Guides Overlay */}
                <svg
                  id="canvas-snap-guides"
                  className="absolute inset-0 pointer-events-none w-full h-full overflow-visible z-[5000]"
                />

                <FlowPreview
                  canvasId={entity.id}
                  activeStyle={activeStyle}
                  activeTool={activeTool}
                  startBindingRef={pendingStartBindingRef}
                  hoverBindTargetId={hoverBindTargetId}
                />

                {drawingShape && (() => {
                  const ds = drawingShape;
                  const isNote = ds.kind === 'note';
                  const kind = isNote ? 'sticky' : ds.kind;
                  const style = isNote ? { ...activeStyle, ...STICKY_STYLE } : activeStyle;
                  const f = style.fill || '#ffffff';
                  const fop = style.fillOpacity ?? 1;
                  const st = style.stroke || '#ffffff';
                  const sw = style.strokeWidth ?? 2;
                  const dash = style.strokeStyle === 'dashed' ? '4 3' : style.strokeStyle === 'dotted' ? '1 2' : undefined;
                  const geoPreview = isGeoShapeKind(kind) || kind === 'sticky';
                  return (
                    <svg className="absolute inset-0 w-full h-full overflow-visible pointer-events-none z-[4998]">
                      {ds.kind === 'frame' && (
                        <rect x={ds.x} y={ds.y} width={ds.w} height={ds.h}
                          fill={f} fillOpacity={fop} stroke={st} strokeWidth={sw} strokeDasharray={dash} rx={0} />
                      )}
                      {geoPreview && kind === 'ellipse' && (
                        <ellipse cx={ds.x + ds.w / 2} cy={ds.y + ds.h / 2} rx={ds.w / 2} ry={ds.h / 2}
                          fill={f} fillOpacity={fop} stroke={st} strokeWidth={sw} strokeDasharray={dash} />
                      )}
                      {geoPreview && kind === 'pill' && (
                        <rect x={ds.x} y={ds.y} width={ds.w} height={ds.h}
                          rx={Math.min(ds.w, ds.h) / 2} ry={Math.min(ds.w, ds.h) / 2}
                          fill={f} fillOpacity={fop} stroke={st} strokeWidth={sw} strokeDasharray={dash} />
                      )}
                      {geoPreview && kind !== 'ellipse' && kind !== 'pill' && (() => {
                        const r = kind === 'sticky' ? Math.min(12, ds.w * 0.12) : getCornerRadius(style.roundCorners, ds.w, ds.h);
                        return (
                          <g>
                            <path d={geoPathData(kind, ds.x, ds.y, ds.w, ds.h, r)} fill={f} fillOpacity={fop} stroke={st} strokeWidth={sw} strokeDasharray={dash} strokeLinejoin="round" />
                            {geoOverlayPaths(kind, ds.x, ds.y, ds.w, ds.h).map((d, i) => (
                              <path key={i} d={d} fill="none" stroke={st} strokeWidth={sw} strokeDasharray={dash} />
                            ))}
                          </g>
                        );
                      })()}
                      {(['line', 'arrow', 'freedraw'].includes(ds.kind)) && ds.points.length > 1 && (
                        <path d={ds.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ')}
                          fill="none" stroke={resolveArrowStroke(activeStyle)} strokeWidth={activeStyle.strokeWidth ?? 2}
                          strokeDasharray={activeStyle.strokeStyle === 'dashed' ? '4 3' : activeStyle.strokeStyle === 'dotted' ? '1 2' : undefined} strokeLinecap="round" strokeLinejoin="round" />
                      )}
                    </svg>
                  );
                })()}

                {multiSelect.selectionRect && (
                  <svg className="absolute inset-0 pointer-events-none w-full h-full overflow-visible z-[4999]">
                    <rect
                      x={multiSelect.selectionRect.x} y={multiSelect.selectionRect.y}
                      width={multiSelect.selectionRect.width} height={multiSelect.selectionRect.height}
                      fill="rgba(42,120,214,0.08)" stroke="var(--brand-blue)"
                      strokeWidth="2"
                    />
                  </svg>
                )}

                {remoteCursors.map(c => (
                  <div
                    key={c.userId}
                    className="absolute pointer-events-none flex items-start gap-1 z-[6000]"
                    style={{ left: c.x, top: c.y }}
                  >
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                      <path d="M2 2L6 12L7.5 8L11 6.5L2 2Z" fill={c.color} />
                    </svg>
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded-[4px] whitespace-nowrap"
                      style={{ background: `${c.color}20`, color: c.color, border: `1px solid ${c.color}40` }}
                    >
                      {c.name}
                    </span>
                  </div>
                ))}

                {/* Standalone arrows layer — outside viewport-export so z-index competes with HTML blocks */}
                {/* All linear shapes (arrow/line/freedraw, bound or free) render in
                    CanvasConnections above — a single render site so binding changes
                    never remount an arrow's DOM node mid-drag. */}

                {/* Sections render their members inside a clipped wrapper, positioned via a
                    negative-offset inner div so members keep their normal absolute canvas
                    coordinates (no coordinate rewriting needed). Members ALWAYS render here
                    (never move to a different DOM parent) so useDrag's cached drag nodes never
                    go stale mid-drag. Instead, while a member is being dragged, the wrapper's
                    overflow toggles to visible so the dragged member can paint past the
                    section border and stay visible while being dragged out; other (stationary)
                    members are unaffected since they're fully inside by definition. */}
                {frameBlocks.map(f => {
                  const members = pageBlocks.filter(b => b.parentId === f.id);
                  if (members.length === 0) return null;
                  const fx = f.x ?? 0, fy = f.y ?? 0, fw = f.width ?? 0, fh = f.height ?? 0;
                  const hasDraggingMember = members.some(m => draggingMemberIds.has(m.id));
                  return (
                    <div
                      key={`clip-${f.id}`}
                      className={cn("absolute pointer-events-none", hasDraggingMember ? "overflow-visible" : "overflow-hidden")}
                      style={{ left: fx, top: fy, width: fw, height: fh, zIndex: (f.zIndex ?? 0) + 2 }}
                    >
                      <div className="absolute" style={{ left: -fx, top: -fy, pointerEvents: 'auto' }}>
                        {members.map(renderBlock)}
                      </div>
                    </div>
                  );
                })}

                {pageBlocks
                  .filter(b => b.shapeKind !== 'arrow' && b.shapeKind !== 'line' && b.shapeKind !== 'freedraw')
                  .filter(b => !b.parentId || b.type === 'frame')
                  .map(renderBlock)}

                {/* Group bounding box drag overlays — transparent hit areas to drag groups by empty space */}
                {groupOverlays.map(({ groupId, members, bounds }) => (
                  <div
                    key={groupId}
                    className="absolute cursor-move"
                    style={{
                      left: bounds.x,
                      top: bounds.y,
                      width: bounds.width,
                      height: bounds.height,
                      zIndex: 1,
                      pointerEvents: 'auto',
                      touchAction: 'none',
                    }}
                    onPointerDown={(e) => handleGroupOverlayPointerDown(e, members)}
                  />
                ))}

                {/* Multi-selection unified bounding box */}
                <MultiSelectionBox
                  boundingBox={selectionBoundingBox}
                  selectedCount={selectedBlocks.length}
                  onResizeStart={handleGroupResizeStart}
                  onRotateStart={handleGroupRotateStart}
                />

                {/* Sticky clone handle: one click drops a copy at +28/+28 and selects it */}
                {activeTool === 'select' && selectionBoundingBox && selectedBlocks.length === 1
                  && selectedBlocks[0].type === 'shape' && selectedBlocks[0].shapeKind === 'sticky' && (() => {
                  const bb = selectionBoundingBox;
                  return (
                    <button
                      type="button"
                      aria-label="Clone note"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        const newIds = duplicateBlocks([selectedBlocks[0].id], { dx: 28, dy: 28 });
                        if (newIds.length > 0) setSelectedIds(new Set([newIds[0]]));
                        history.push(engine.getState().blocks);
                      }}
                      className="absolute z-[5002] flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-[var(--bone-15)] bg-panel text-[var(--bone-70)] shadow-[0_4px_12px_rgba(0,0,0,0.2)] transition-colors duration-150 hover:border-[var(--brand-blue)] hover:text-[var(--bone-100)]"
                      style={{ left: bb.x + bb.w, top: bb.y + bb.h, transform: `translate(-50%, -50%) scale(${1 / viewport.scale})` }}
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                  );
                })()}

                {selectionBoundingBox && selectedBlocks.length > 0 && activeTool === 'select'
                  && !editingTextId && !editingBlockId && selectedPointIndex == null && !drawingShape && (() => {
                  // Portal to <body>: inside the scaled canvas subtree the bar would paint under the
                  // floating Layers / style panels. Screen coords come from the canvas container rect.
                  const container = canvasContainerRef.current?.getBoundingClientRect();
                  const cLeft = container?.left ?? 0;
                  const cTop = container?.top ?? 0;
                  const scale = viewport.scale;
                  const rawLeft = cLeft + viewport.x + (selectionBoundingBox.x + selectionBoundingBox.w / 2) * scale;
                  const topScreen = cTop + viewport.y + selectionBoundingBox.y * scale;
                  const bottomScreen = cTop + viewport.y + (selectionBoundingBox.y + selectionBoundingBox.h) * scale;
                  const placement: 'above' | 'below' = topScreen - 16 - 44 < 56 ? 'below' : 'above';
                  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280;
                  const left = Math.max(180, Math.min(viewportW - 180, rawLeft));
                  return (
                    <ScreenLayer left={left} top={placement === 'below' ? bottomScreen + 12 : topScreen - 12} placement={placement}>
                      <CanvasContextBar
                        selected={selectedBlocks}
                        styleOpen={showStylePanel}
                        onFill={handleQuickColor}
                        onStroke={handleContextStroke}
                        onStrokeWidth={applyStrokeWidth}
                        onFontSize={applyFontSize}
                        onToggleLock={handleToggleLock}
                        onDuplicate={handleDuplicateSelection}
                        onLayerOrder={handleLayerOrder}
                        onDelete={handleDeleteSelection}
                        onToggleStyle={() => setShowStylePanel(v => !v)}
                        onShapeKind={handleShapeKindChange}
                      />
                    </ScreenLayer>
                  );
                })()}

                {/* Text link editor (Ctrl+K, S5) */}
                {linkEditId && (() => {
                  const lb = pageBlocks.find(b => b.id === linkEditId);
                  if (!lb) return null;
                  const container = canvasContainerRef.current?.getBoundingClientRect();
                  const scale = viewport.scale;
                  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280;
                  const left = Math.max(160, Math.min(viewportW - 160, (container?.left ?? 0) + viewport.x + ((lb.x ?? 0) + (lb.width ?? 0) / 2) * scale));
                  const top = (container?.top ?? 0) + viewport.y + (lb.y ?? 0) * scale;
                  return (
                    <ScreenLayer left={left} top={top - 10} placement="above">
                      <LinkEditPopover
                        initial={lb.link ?? ''}
                        onSave={(v) => {
                          const trimmed = v.trim();
                          const url = trimmed ? (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`) : undefined;
                          updateCanvasBlock(lb.id, { link: url });
                          history.push(engine.getState().blocks);
                          setLinkEditId(null);
                        }}
                        onClose={() => setLinkEditId(null)}
                      />
                    </ScreenLayer>
                  );
                })()}
              </div>
            </div>
          </div>

          {mediaPopover && (
            <MediaUploadPopover
              position={{ x: mediaPopover.x, y: mediaPopover.y }}
              onConfirm={(url) => {
                addCanvasBlock({
                  id: generateId(), type: 'image', content: '',
                  mediaUrl: url,
                  x: mediaPopover.canvasX, y: mediaPopover.canvasY,
                  width: 300, height: 200,
                  canvasId: entity.id,
                });
                setMediaPopover(null);
                setActiveTool('select');
                history.push(engine.getState().blocks.filter(x => x.canvasId === entity.id));
              }}
              onClose={() => setMediaPopover(null)}
            />
          )}

        </div>

        {/* Floating Toolbar above the Right Sidebar */}
        <div
          className="absolute right-4 top-3 z-[1500] w-[250px] h-[40px] flex items-center bg-panel border border-[var(--bone-12)] shadow-[0_4px_12px_rgba(0,0,0,0.12)] rounded-[11px] p-[5px] gap-[4px] select-none canvas-floating-panel"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-[4px] flex-1">
            {/* Save state dot — blue while a vault write is pending, green once the file is written */}
            <Tooltip content={saved ? 'All changes saved' : 'Saving…'} position="bottom" delay={300}>
              <span
                role="status"
                aria-label={saved ? 'All changes saved' : 'Saving changes'}
                data-save-state={saved ? 'saved' : 'saving'}
                className="flex h-[30px] w-[18px] flex-shrink-0 items-center justify-center"
              >
                <span className={cn(
                  'h-[7px] w-[7px] rounded-full transition-colors duration-200',
                  saved ? 'bg-[var(--tone-green)]' : 'bg-[var(--brand-blue)]',
                )} />
              </span>
            </Tooltip>

            {/* Toggle Right Sidebar */}
            <Tooltip content="Toggle style sidebar" position="bottom" delay={300}>
              <button
                aria-label="Style panel"
                aria-pressed={showStylePanel}
                onClick={() => setShowStylePanel(!showStylePanel)}
                className={cn(
                  "group w-[32px] h-[30px] rounded-[var(--radius-small)] flex items-center justify-center transition-all duration-150 ease-in-out cursor-pointer",
                  showStylePanel
                    ? "bg-[var(--bone-6)] text-[var(--bone-100)] font-semibold"
                    : "bg-transparent text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                )}
              >
                <span className={showStylePanel ? "" : "opacity-60 group-hover:opacity-100"}><PanelRight className="w-4 h-4 text-[var(--bone-100)]" /></span>
              </button>
            </Tooltip>

            {/* Toggle Left Sidebar (Layers) */}
            <Tooltip content="Layers panel" position="bottom" delay={300}>
              <button
                aria-label="Layers panel"
                aria-pressed={showLayers}
                onClick={() => setShowLayers(!showLayers)}
                className={cn(
                  "group w-[32px] h-[30px] rounded-[var(--radius-small)] flex items-center justify-center transition-all duration-150 ease-in-out cursor-pointer",
                  showLayers
                    ? "bg-[var(--bone-6)] text-[var(--bone-100)] font-semibold"
                    : "bg-transparent text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                )}
              >
                <span className={showLayers ? "" : "opacity-60 group-hover:opacity-100"}><Layers className="w-4 h-4 text-[var(--bone-100)]" /></span>
              </button>
            </Tooltip>

            {/* Toggle Snapping */}
            <Tooltip content={snapEnabled ? "Snapping is ON (aligns blocks to each other)" : "Snapping is OFF (smooth movement)"} position="bottom" delay={300}>
              <button
                aria-label="Snap to objects"
                aria-pressed={snapEnabled}
                onClick={() => setSnapEnabled(!snapEnabled)}
                className={cn(
                  "group w-[32px] h-[30px] rounded-[var(--radius-small)] flex items-center justify-center transition-all duration-150 ease-in-out cursor-pointer",
                  snapEnabled
                    ? "bg-[var(--bone-6)] text-[var(--bone-100)] font-semibold"
                    : "bg-transparent text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                )}
              >
                <span className={snapEnabled ? "" : "opacity-60 group-hover:opacity-100"}><Magnet className="w-4 h-4 text-[var(--bone-100)]" /></span>
              </button>
            </Tooltip>

            {/* Export PNG */}
            <Tooltip content={exportSuccess ? "Exported!" : "Export PNG (2x)"} position="bottom" delay={300}>
              <button
                aria-label="Export PNG"
                onClick={async () => {
                  if (exportSuccess) return;
                  const el = document.getElementById('canvas-viewport-export');
                  if (el) {
                    const bg = resolvedBgColor.startsWith('var(')
                      ? getComputedStyle(document.documentElement).getPropertyValue('--app-background').trim()
                      : resolvedBgColor;
                    await exportCanvasToPng(el as HTMLElement, entity.title, {
                      pixelRatio: 2,
                      backgroundColor: bg,
                      format: 'png',
                      ratio: 'screen',
                      orientation: 'horizontal',
                    });
                    setExportSuccess(true);
                    setTimeout(() => setExportSuccess(false), 1500);
                  }
                }}
                className={cn(
                  "group w-[32px] h-[30px] rounded-[var(--radius-small)] flex items-center justify-center transition-all duration-150 ease-in-out cursor-pointer",
                  exportSuccess
                    ? "bg-[#22c55e1a] text-[#22c55e]"
                    : "bg-transparent text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                )}
              >
                <span>{exportSuccess ? <Check className="w-4 h-4 text-[#22c55e]" /> : <Download className="w-4 h-4 text-[var(--bone-100)]" />}</span>
              </button>
            </Tooltip>

            {/* Copy to Clipboard */}
            <Tooltip content={copySuccess ? "Copied!" : "Copy to clipboard (2x)"} position="bottom" delay={300}>
              <button
                aria-label="Copy board as image"
                onClick={async () => {
                  if (copySuccess) return;
                  const el = document.getElementById('canvas-viewport-export');
                  if (el) {
                    const bg = resolvedBgColor.startsWith('var(')
                      ? getComputedStyle(document.documentElement).getPropertyValue('--app-background').trim()
                      : resolvedBgColor;
                    await copyCanvasToClipboard(el as HTMLElement, {
                      pixelRatio: 2,
                      backgroundColor: bg,
                      format: 'png',
                      ratio: 'screen',
                      orientation: 'horizontal',
                    });
                    setCopySuccess(true);
                    setTimeout(() => setCopySuccess(false), 1500);
                  }
                }}
                className={cn(
                  "group w-[32px] h-[30px] rounded-[var(--radius-small)] flex items-center justify-center transition-all duration-150 ease-in-out cursor-pointer",
                  copySuccess
                    ? "bg-[#22c55e1a] text-[#22c55e]"
                    : "bg-transparent text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                )}
              >
                <span>{copySuccess ? <Check className="w-4 h-4 text-[#22c55e]" /> : <Copy className="w-4 h-4 text-[var(--bone-100)]" />}</span>
              </button>
            </Tooltip>
          </div>

        </div>

        {showStylePanel && (
          <div
            className="absolute right-4 top-[64px] z-[1500] flex flex-col select-none"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <CanvasStylePanel
              selectedIds={selectedIds}
              canvasId={entity.id}
              activeStyle={activeStyle}
              onChangeActiveStyle={setActiveStyle}
              onAlignLeft={() => alignBlocks('left')}
              onAlignCenterH={() => alignBlocks('centerH')}
              onAlignRight={() => alignBlocks('right')}
              onAlignTop={() => alignBlocks('top')}
              onAlignCenterV={() => alignBlocks('centerV')}
              onAlignBottom={() => alignBlocks('bottom')}
              onDistributeH={() => distributeBlocks('horizontal')}
              onDistributeV={() => distributeBlocks('vertical')}
              onDuplicateSelection={handleDuplicateSelection}
              onDeleteSelection={handleDeleteSelection}
              canvasBgColor={canvasBgColor}
              onCanvasBgColorChange={handleCanvasBgColorChange}
              canvasBgOpacity={canvasBgOpacity}
              onCanvasBgOpacityChange={handleCanvasBgOpacityChange}
              canvasPattern={canvasPattern}
              onCanvasPatternChange={handleCanvasPatternChange}
              canvasPatternOpacity={canvasPatternOpacity}
              onCanvasPatternOpacityChange={handleCanvasPatternOpacityChange}
              canvasPatternColor={canvasPatternColor}
              onCanvasPatternColorChange={handleCanvasPatternColorChange}
              activeTool={activeTool}
              selectedPointIndex={selectedPointIndex}
              captureBg={captureBg}
              onCaptureBgChange={setCaptureBg}
              captureRatio={captureRatio}
              onCaptureRatioChange={setCaptureRatio}
              captureOrientation={captureOrientation}
              onCaptureOrientationChange={setCaptureOrientation}
              captureScale={captureScale}
              onCaptureScaleChange={setCaptureScale}
              exportFormat={exportFormat}
              onExportFormatChange={setExportFormat}
              fileName={exportFileName}
              onFileNameChange={setExportFileName}
              onCenterContent={centerViewOnContent}
            />
          </div>
        )}
      </div>
    </div>
    </CanvasEngineContext.Provider>
  );
}
