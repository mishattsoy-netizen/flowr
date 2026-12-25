"use client";

import { Entity, EntityType, useStore, generateId, AppTask } from '@/data/store';
import { focusedEntityId } from '@/lib/splitLayout';
import { getDescendantIds } from '@/data/store.helpers';
import { getEntityIcon } from '@/data/icons';
import { selectSidebarEntity, openEntityInNewTab } from '@/lib/sidebarNavigation';
import { ChevronRight, ChevronDown, FileText, Frame, Folder, Plus, MoreVertical, StarOff, Tag } from 'lucide-react';
import { cn } from '@/lib/utils';
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { IconPicker } from './IconPicker';
import { Tooltip } from './Tooltip';
import { useEscapeClose, usePopupLayer, usePresenceValue } from '@/components/ui/menu';
import { draggable, dropTargetForElements, monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { attachClosestEdge, type Edge, extractClosestEdge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge';
import { disableNativeDragPreview } from '@atlaskit/pragmatic-drag-and-drop/element/disable-native-drag-preview';
import { stripHtml } from '@/lib/utils';

// Global cursor tracker — updated by both the source draggable's onDrag
// (Chrome) and a window-level pointermove listener (Safari fallback).
// Safari doesn't reliably provide location.current.input in drop target
// callbacks, so drop targets read from this instead.
const dragCursor = { x: 0, y: 0, ready: false };

// Bind a window-level listener so dragCursor is always in sync regardless
// of pragmatic-dnd adapter quirks per browser.
if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', (e) => {
    dragCursor.x = e.clientX;
    dragCursor.y = e.clientY;
    dragCursor.ready = true;
  }, { passive: true });

  window.addEventListener('dragstart', (e) => {
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
    }
  }, { capture: true });

  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'move';
    }
  }, { capture: true });
}

const getRootAncestorId = (entityId: string, currentEntities: Entity[]): string => {
  const cleanId = entityId.startsWith('pinned-') ? entityId.replace('pinned-', '') : entityId;
  let cur = currentEntities.find(e => e.id === cleanId);
  while (cur && cur.parentId) {
    const pId = cur.parentId;
    const parent = currentEntities.find(p => p.id === pId);
    if (!parent) break;
    cur = parent;
  }
  return cur ? cur.id : cleanId;
};

/**
 * Top-level folder row — what used to be entity type `workspace`. Nested
 * folders have a parentId; root folders are the sidebar's top-level rows.
 */
export function isRootFolder(e?: { type?: string; parentId?: string | null } | null): boolean {
  return !!e && e.type === 'folder' && !e.parentId;
}

export interface RedirectedResult {
  overId: string;
  edge: Edge | null;
  depth: number;
}

export function getRedirectedTarget(
  entities: Entity[],
  collapsedIds: string[],
  dragId: string,
  targetEntity: Entity,
  targetDepth: number,
  siblings: Entity[],
  edge: Edge | null
): RedirectedResult {
  if (edge !== 'top') {
    return { overId: targetEntity.id, edge, depth: targetDepth };
  }

  const cleanDragId = (dragId && typeof dragId === 'string')
    ? (dragId.startsWith('pinned-') ? dragId.replace('pinned-', '') : dragId)
    : '';
  const dragItem = cleanDragId ? entities.find(e => e.id === cleanDragId) : undefined;

  // Fix for "highlighting instead of insert line" and "1px gap line disappears":
  // When dragging a regular item to the top edge of ANY workspace, we ALWAYS want
  // to show an insert line at depth 1 (which represents appending to the previous section).
  // We NEVER want to highlight the previous workspace's deep folders, and we NEVER
  // want to return depth 0 (which would trigger isBlockNesting and hide the line).
  if (targetDepth === 0 && isRootFolder(targetEntity) && (!dragItem || !isRootFolder(dragItem))) {
    return { overId: targetEntity.id, edge: 'top' as Edge, depth: 1 };
  }

  const idx = siblings.findIndex(e => e.id === targetEntity.id);
  if (idx <= 0) {
    return { overId: targetEntity.id, edge, depth: targetDepth };
  }

  const prev = siblings[idx - 1];
  const hasChildren = entities.some(e => e.parentId === prev.id);
  if (!hasChildren || collapsedIds.includes(prev.id)) {
    return { overId: targetEntity.id, edge, depth: targetDepth };
  }

  // Find deepest expanded descendant container
  let current = prev;
  let currentDepth = targetDepth; // prev is at same level as targetEntity visually, which is targetDepth

  while (true) {
    if (dragItem && current.id === dragItem.parentId) {
      break;
    }

    const children = entities
      .filter(e => e.parentId === current.id)
      .sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
    if (children.length === 0) break;

    const lastChild = children[children.length - 1];
    const isLastChildFolder = lastChild.type === 'folder';
    const isLastChildExpanded = isLastChildFolder && !collapsedIds.includes(lastChild.id);

    if (isLastChildExpanded) {
      current = lastChild;
      currentDepth++;
    } else {
      break;
    }
  }

  // Now current is the deepest expanded container
  const isNoOpNest = cleanDragId === current.id || (dragItem && dragItem.parentId === current.id);

  // If the descent never progressed past the initial previous sibling (its own
  // last child isn't an expanded folder), there's no deeper container to nest
  // into — show an insert line before targetEntity at targetDepth instead of a
  // nest-into-folder highlight.
  const didDescend = current !== prev;

  if (isNoOpNest || !didDescend) {
    return { overId: targetEntity.id, edge: 'top' as Edge, depth: targetDepth };
  } else {
    // Otherwise, nest inside
    return {
      overId: current.id,
      edge: null,
      depth: currentDepth + 1
    };
  }
}

/** Small spacer rendered after a folder's children list. When hovered during a
 *  tree-item drag it shows an edge line at the folder's depth to signal
 *  "insert after this folder at the parent level." The Sidebar's onDrop
 *  recognizes the isAfterFolder flag and forces edge='bottom' on the folder. */
export function AfterFolderSpacer({ folderId, depth, spaceId, fillRemainingSpace }: { folderId: string; depth: number; spaceId?: string | null; fillRemainingSpace?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [isOver, setIsOver] = useState(false);
  const [activeDepth, setActiveDepth] = useState(depth + 1);

  const getTargetConfig = useCallback((clientX: number | undefined, dragId: string | undefined, dragRoot: boolean) => {
    const el = ref.current;
    if (!el) return { targetDepth: depth + 1, ancestor: undefined, isNoOp: false };

    const rect = el.getBoundingClientRect();
    const safeClientX = clientX !== undefined ? clientX : (dragCursor.ready ? dragCursor.x : 0);
    const localX = safeClientX - rect.left;
    const isDragWS = dragRoot;
    const minDepth = isDragWS ? 0 : 1;

    // Workspaces can never nest inside another workspace, so the horizontal
    // depth-picking below doesn't apply — always resolve to "insert after"
    // at the top level regardless of cursor X position.
    let targetDepth = isDragWS ? depth : depth + 1;
    while (targetDepth > minDepth) {
      const levelStart = 8 + targetDepth * 18;
      if (localX < levelStart - 4) {
        targetDepth--;
      } else {
        break;
      }
    }

    const freshEntities = useStore.getState().entities;
    const hiddenEntityIds = useStore.getState().hiddenEntityIds;
    let ancestor: Entity | undefined = undefined;
    if (targetDepth <= depth) {
      ancestor = freshEntities.find(e => e.id === folderId);
      let ancestorDepth = depth;
      while (ancestor && ancestorDepth > targetDepth) {
        const parentId = ancestor.parentId;
        ancestor = parentId ? freshEntities.find(e => e.id === parentId) : undefined;
        ancestorDepth--;
      }
    }

    // Check no-op
    let isNoOp = false;
    const dragEntityId = (dragId && typeof dragId === 'string')
      ? (dragId.startsWith('pinned-') ? dragId.replace('pinned-', '') : dragId)
      : '';
    const dragEntity = dragEntityId ? freshEntities.find(e => e.id === dragEntityId) : undefined;

    if (dragEntity) {
      if (targetDepth === depth + 1) {
        if (dragEntity.parentId === folderId) {
          const children = freshEntities
            .filter(e => e.parentId === folderId)
            .sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
          if (children.length > 0 && children[children.length - 1].id === dragEntityId) {
            isNoOp = true;
          }
        }
      } else if (ancestor) {
        if ((dragEntity.parentId || null) === (ancestor.parentId || null) && (dragEntity.spaceId || 'ws-personal') === (ancestor.spaceId || 'ws-personal')) {
          const siblings = freshEntities
            .filter(e => e.parentId === ancestor!.parentId && !hiddenEntityIds.includes(e.id))
            .sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
          const dragIdx = siblings.findIndex(e => e.id === dragEntityId);
          const targetIdx = siblings.findIndex(e => e.id === ancestor!.id);
          if (dragIdx !== -1 && targetIdx !== -1 && targetIdx === dragIdx - 1) {
            isNoOp = true;
          }
        }
      }
    }

    return { targetDepth, ancestor, isNoOp };
  }, [depth, folderId]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    return dropTargetForElements({
      element: el,
      canDrop: ({ source }) => {
        if (source.data.type !== 'tree-item' || source.data.id === folderId) return false;
        if (source.data.isPinned) return false;
        const dragId = source.data.id as string;
        const dragType = source.data.entityType as EntityType;
        const freshEntities = useStore.getState().entities;

        // Root folders can never nest inside another row
        const isDragWS = dragType === 'folder' && source.data.parentId == null;
        if (isDragWS && depth > 0) return false;

        // Folder Descendant Drag Suppression
        const descendantIds = getDescendantIds(freshEntities, dragId);
        if (descendantIds.includes(folderId)) return false;

        return true;
      },
      getData: ({ input, source }) => {
        const dragId = source.data.id as string;
        const dragRoot = source.data.entityType === 'folder' && source.data.parentId == null;
        const clientX = input?.clientX;
        const { targetDepth, ancestor, isNoOp } = getTargetConfig(clientX, dragId, dragRoot);

        if (isNoOp) {
          return {
            type: 'tree-item',
            id: folderId,
            edge: null,
            isAfterFolder: false,
            isInsertInsideBottom: false,
            visualEdge: null,
            visualDepth: targetDepth,
          };
        }

        if (targetDepth === depth + 1) {
          return {
            type: 'tree-item',
            id: folderId,
            edge: null,
            isAfterFolder: false,
            isInsertInsideBottom: true,
            visualEdge: 'bottom',
            visualDepth: depth + 1,
          };
        }

        if (ancestor) {
          return {
            type: 'tree-item',
            id: ancestor.id,
            edge: 'bottom',
            isAfterFolder: true,
            isInsertInsideBottom: false,
            visualEdge: 'bottom',
            visualDepth: targetDepth,
          };
        }

        return {
          type: 'tree-item',
          id: folderId,
          edge: null,
          isAfterFolder: false,
          isInsertInsideBottom: true,
          visualEdge: 'bottom',
          visualDepth: depth + 1,
        };
      },
      onDragEnter: ({ location, source }) => {
        const dragId = source.data.id as string;
        const dragRoot = source.data.entityType === 'folder' && source.data.parentId == null;
        const clientX = location.current.input?.clientX;
        const { targetDepth, ancestor, isNoOp } = getTargetConfig(clientX, dragId, dragRoot);

        setIsOver(true);
        setActiveDepth(targetDepth);
      },
      onDrag: ({ location, source }) => {
        const dragId = source.data.id as string;
        const dragRoot = source.data.entityType === 'folder' && source.data.parentId == null;
        const clientX = location.current.input?.clientX;
        const { targetDepth, ancestor, isNoOp } = getTargetConfig(clientX, dragId, dragRoot);

        setIsOver(true);
        setActiveDepth(targetDepth);
      },
      onDragLeave: () => {
        setIsOver(false);
      },
      onDrop: () => {
        setIsOver(false);
      },
    });
  }, [folderId, depth, getTargetConfig]);

  return (
    <div
      ref={ref}
      className={cn("relative w-full", fillRemainingSpace ? "flex-1 min-h-[24px]" : "-mt-px")}
      style={fillRemainingSpace ? { zIndex: 10 + depth } : { height: '0px', zIndex: 10 + depth }}
    >
      {/* Invisible expanded hit target for dragging */}
      <div
        className={cn(
          "absolute right-0 bg-transparent z-10 sidebar-spacer-hit-target",
          fillRemainingSpace ? "inset-0" : "h-5"
        )}
        style={fillRemainingSpace ? { left: '0px' } : { left: '0px', top: '-7px' }}
      />
      {isOver && (
        <div
          className={cn(
            "absolute h-px bg-[var(--bone-30)] pointer-events-none z-20",
            fillRemainingSpace ? "-top-[8px]" : "top-0"
          )}
          style={{
            left: `${8 + activeDepth * 18}px`,
            right: '3px',
          }}
        />
      )}
    </div>
  );
}

interface TreeItemProps {
  entity: Entity;
  depth: number;
  idOverride?: string;
  isDragOverlay?: boolean;
  disableNesting?: boolean;
  isMultiSelected?: boolean;
  onShiftClick?: (entityId: string, e: React.MouseEvent) => void;
  /** On the drag-overlay clone only: show an "unpin on drop" hint badge. */
  showUnpinHint?: boolean;
}

export const TreeItem = React.memo(function TreeItem({ entity, depth, idOverride, isDragOverlay, disableNesting, isMultiSelected, onShiftClick, showUnpinHint }: TreeItemProps) {
  const entities = useStore(state => state.entities);
  const activeEntityId = useStore(state => state.activeEntityId);
  const splitViewLeftId = useStore(state => state.splitViewLeftId);
  const splitViewRightId = useStore(state => state.splitViewRightId);
  const focusedId = useStore(state => focusedEntityId(state));
  const collapsedIds = useStore(state => state.collapsedIds);
  const favoriteIds = useStore(state => state.favoriteIds);
  const setActiveEntityId = useStore(state => state.setActiveEntityId);
  const toggleCollapsed = useStore(state => state.toggleCollapsed);
  const openModal = useStore(state => state.openModal);
  const openContextMenu = useStore(state => state.openContextMenu);
  const editingEntity = useStore(state => state.editingEntity);
  const setEditingEntityId = useStore(state => state.setEditingEntityId);
  const renameEntity = useStore(state => state.renameEntity);
  const addEntity = useStore(state => state.addEntity);
  const aiCursor = useStore(state => state.aiCursor);
  const contextMenu = useStore(state => state.contextMenu);
  const sidebarSectionSettings = useStore(state => state.sidebarSectionSettings);
  const hiddenEntityIds = useStore(state => state.hiddenEntityIds);
  const tasks = useStore(state => state.tasks);

  const elementRef = useRef<HTMLDivElement | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);

  const getSortedSiblings = useCallback((targetEntity: Entity) => {
    const getSectionId = (): 'spaces' | 'unsorted' | null => {
      if (targetEntity.parentId && entities.some(p => p.id === targetEntity.parentId)) return null;
      return isRootFolder(targetEntity) ? 'spaces' : 'unsorted';
    };

    const getSectionSiblings = () => {
      const sectionId = getSectionId();
      if (sectionId === 'spaces') {
        return entities.filter(e =>
          e.type === 'folder' &&
          (!e.parentId || !entities.some(p => p.id === e.parentId)) &&
          (e.spaceId || 'ws-personal') === (targetEntity.spaceId || 'ws-personal') &&
          !hiddenEntityIds.includes(e.id)
        );
      }
      if (sectionId === 'unsorted') {
        return entities.filter(e =>
          (e.type === 'note' || e.type === 'canvas') &&
          (!e.parentId || !entities.some(p => p.id === e.parentId)) &&
          (e.spaceId || 'ws-personal') === (targetEntity.spaceId || 'ws-personal') &&
          !hiddenEntityIds.includes(e.id)
        );
      }
      return entities.filter(e => e.parentId === targetEntity.parentId && !hiddenEntityIds.includes(e.id));
    };

    const sortSiblings = (items: Entity[]) => {
      const sectionId = getSectionId();
      if (!sectionId) {
        return [...items].sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
      }
      const mode = sidebarSectionSettings?.[sectionId]?.sortMode || 'lastModified';
      if (mode === 'alphabetical') {
        return [...items].sort((a, b) => a.title.localeCompare(b.title));
      }
      if (mode === 'lastModified') {
        return [...items].sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0));
      }
      return [...items].sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
    };

    return sortSiblings(getSectionSiblings());
  }, [entities, sidebarSectionSettings, hiddenEntityIds]);

  const getPinnedSiblings = useCallback(() => {
    const isEntityVisible = (e: Entity) => {
      return (e.spaceId || 'ws-personal') === (entity.spaceId || 'ws-personal') && !hiddenEntityIds.includes(e.id);
    };
    const items = entities.filter(e => favoriteIds.includes(e.id) && isEntityVisible(e));
    const mode = sidebarSectionSettings?.pinned?.sortMode || 'lastModified';
    if (mode === 'alphabetical') {
      return [...items].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (mode === 'lastModified') {
      return [...items].sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0));
    }
    return [...items].sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
  }, [entities, favoriteIds, entity.spaceId, hiddenEntityIds, sidebarSectionSettings]);

  const [isDraggingLocal, setIsDraggingLocal] = useState(false);
  const [closestEdge, setClosestEdge] = useState<Edge | null>(null);
  const [dropDepth, setDropDepth] = useState<number>(depth);
  const [isOver, setIsOver] = useState(false);
  const [isAfterFolderDrop, setIsAfterFolderDrop] = useState(false);
  const edgeRef = useRef<Edge | null>(null);
  const [isNestingBlocked, setIsNestingBlocked] = useState(false);


  const myId = idOverride || entity.id;
  const isFolder = entity.type === 'folder';
  const isFolderDropTarget = isOver && isFolder && closestEdge === null && !isNestingBlocked;

  // Render ghost preview portal using createPortal
  const [preview, setPreview] = useState<boolean>(false);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = elementRef.current;
    if (!el || isDragOverlay) return;

    // Set cursor to grabbing immediately on native dragstart — before
    // pragmatic-dnd's lifecycle fires — so the browser never shows the
    // default copy/green-plus cursor.
    const handleDragStart = (e: DragEvent) => {
      e.dataTransfer!.effectAllowed = 'move';
      e.dataTransfer!.dropEffect = 'move';
      document.body.style.cursor = 'grabbing';
    };
    el.addEventListener('dragstart', handleDragStart, { capture: true });

    const cleanup = draggable({
      element: el,
      getInitialData: () => ({
        type: 'tree-item',
        id: myId,
        parentId: entity.parentId,
        spaceId: entity.spaceId,
        entityType: entity.type,
        isPinned: idOverride?.startsWith('pinned-') || false,
        depth: depth,
      }),
      onGenerateDragPreview: ({ nativeSetDragImage, source, location }) => {
        disableNativeDragPreview({ nativeSetDragImage });
        setPreview(true);
      },
      onDrag: ({ location }) => {
        const node = previewRef.current;
        if (!node) return;
        // The centering wrapper inside the portal offsets by -50%,
        // so positioning the outer wrapper's top-left at the cursor
        // keeps the preview centered on it.
        node.style.transform = `translate(${location.current.input.clientX}px, ${location.current.input.clientY}px)`;
        // Keep the global cursor tracker updated for Safari fallback
        dragCursor.x = location.current.input.clientX;
        dragCursor.y = location.current.input.clientY;
      },
      onDragStart: () => {
        setIsDraggingLocal(true);
        setPreview(true);
      },
      onDrop: () => {
        setIsDraggingLocal(false);
        setPreview(false);
      },
    });

    return () => {
      el.removeEventListener('dragstart', handleDragStart, { capture: true } as EventListenerOptions);
      cleanup();
    };
  }, [myId, entity.parentId, entity.spaceId, idOverride, isDragOverlay, depth]);

  // Drop target is on the row div only (not the wrapper that includes children),
  // so the gap below an item's children doesn't get caught by the parent's drop
  // target — hover must be on a specific item's row to see edge zone lines.
  useEffect(() => {
    const el = rowRef.current;
    if (!el || isDragOverlay) return;

    return dropTargetForElements({
      element: el,
      canDrop: ({ source }) => {
        if (source.data.type !== 'tree-item') return false;
        const dragDepth = source.data.depth as number | undefined;
        const dragWsId = source.data.spaceId as string | undefined;
        const sameWorkspace = (dragWsId || 'ws-personal') === (entity.spaceId || 'ws-personal');
        const dragId = source.data.id as string;

        const dragRootId = getRootAncestorId(dragId, entities);
        const targetRootId = getRootAncestorId(entity.id, entities);
        const sameFolderTree = dragRootId === targetRootId;

        // Root-folder depth restriction
        const dragType = source.data.entityType as EntityType;
        const isDragWS = dragType === 'folder' && source.data.parentId == null;
        if (isDragWS && depth > 0) return false;

        // Root-folder targets for regular items are handled by isRegularOnWorkspace
        // logic in getData — skip depth constraint so getData can compute the right redirect.
        const isTargetWorkspaceRow = depth === 0 && entity.type === 'folder';
        const isDragWorkspace = source.data.entityType === 'folder' && source.data.parentId == null;
        if (isTargetWorkspaceRow && !isDragWorkspace) {
          return true;
        }

        if (dragDepth !== undefined && sameWorkspace && sameFolderTree) {
          if (depth < dragDepth - 2) {
            return false;
          }
        }
        return true;
      },
      getData: ({ input, element, source }) => {
        const rect = element.getBoundingClientRect();
        const clientY = input.clientY || (dragCursor.ready ? dragCursor.y : 0);
        const dragId = source.data.id as string;
        const dragEntityId = dragId.startsWith('pinned-') ? dragId.replace('pinned-', '') : dragId;
        const dragEntity = entities.find(e => e.id === dragEntityId);
        const isDraggingWorkspace = isRootFolder(dragEntity);

        const isTargetDescendant = dragEntityId ? getDescendantIds(entities, dragEntityId).includes(entity.id) : false;
        const canInsertIn =
          isFolder &&
          !disableNesting &&
          !isDraggingWorkspace &&
          dragEntityId !== myId &&
          !isTargetDescendant;

        const hasChildren = entities.some(e => e.parentId === entity.id);
        const isPinned = idOverride?.startsWith('pinned-');
        const isCollapsible = hasChildren && !isPinned && !disableNesting;
        const isCollapsed = collapsedIds.includes(entity.id);
        const isExpanded = isCollapsible && !isCollapsed;

        let edge: Edge | null = null;
        const isTargetWorkspace = depth === 0 && entity.type === 'folder';
        const isDragWorkspace = isRootFolder(dragEntity);
        const isRegularOnWorkspace = isTargetWorkspace && !isDragWorkspace;

        if (isRegularOnWorkspace) {
          const topThreshold = rect.height * 0.3;
          const bottomThreshold = rect.height * 0.7;

          if (clientY < rect.top + topThreshold) {
            const siblings = getSortedSiblings(entity);
            const idx = siblings.findIndex(e => e.id === entity.id);
            if (idx > 0) {
              const prev = siblings[idx - 1];
              const hasChildren = entities.some(e => e.parentId === prev.id);
              const isCollapsed = collapsedIds.includes(prev.id);
              if (hasChildren && !isCollapsed) {
                edge = 'top';
              } else {
                edge = null;
              }
            } else {
              edge = null;
            }
          } else if (clientY > rect.top + bottomThreshold) {
            edge = 'bottom';
          } else {
            edge = null;
          }
        } else if (canInsertIn) {
          // Folders/collections/spaces: top 30%=reorder above,
          // middle 40%/70%=nest inside (null), bottom 30%=reorder below.
          const threshold = rect.height * 0.3;
          if (clientY < rect.top + threshold) {
            edge = 'top';
          } else if (clientY > rect.bottom - threshold) {
            edge = 'bottom';
          } else {
            edge = null;
          }
        } else {
          edge = clientY < rect.top + rect.height / 2 ? 'top' : 'bottom';
        }

        // Apply Top-edge redirect BEFORE checking depth constraint and no-ops
        let redirectedId = myId;
        let redirectedEntity = entity;
        let redirectedDepth = depth;
        let originalEdge = edge;

        if (edge === 'top' && !isDraggingWorkspace) {
          const siblings = getSortedSiblings(entity);
          const redirected = getRedirectedTarget(
            entities,
            collapsedIds,
            dragId,
            entity,
            depth,
            siblings,
            edge
          );
          redirectedId = redirected.overId;
          const cleanRedirectedId = redirectedId.startsWith('pinned-') ? redirectedId.replace('pinned-', '') : redirectedId;
          redirectedEntity = entities.find(e => e.id === cleanRedirectedId) || entity;
          edge = redirected.edge;
          redirectedDepth = redirected.depth;
        }

        if (edge === 'bottom' && isFolder && isExpanded) {
          const folderChildren = entities
            .filter(e => e.parentId === entity.id && !hiddenEntityIds.includes(e.id))
            .sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
          if (folderChildren.length > 0) {
            const firstChild = folderChildren[0];
            redirectedId = firstChild.id;
            redirectedEntity = firstChild;
            edge = 'top';
            redirectedDepth = depth + 1;
          } else {
            edge = null;
          }
        }

        let isAfterFolder = false;
        if (edge === 'bottom' && !isDraggingWorkspace) {
          const parentId = redirectedEntity.parentId;
          if (parentId) {
            const siblingsList = getSortedSiblings(redirectedEntity);
            if (siblingsList.length > 0 && siblingsList[siblingsList.length - 1].id === redirectedEntity.id) {
              const parentEntity = entities.find(e => e.id === parentId);
              if (parentEntity) {
                redirectedId = parentId;
                redirectedEntity = parentEntity;
                redirectedDepth = depth - 1;
                edge = 'bottom';
                isAfterFolder = true;
              }
            }
          }
        }

        const dragDepth = source.data.depth as number | undefined;
        const dragWsId = source.data.spaceId as string | undefined;
        const sameWs = (dragWsId || 'ws-personal') === (redirectedEntity.spaceId || 'ws-personal');
        const dragRootId = getRootAncestorId(dragId, entities);
        const targetRootId = getRootAncestorId(redirectedEntity.id, entities);
        const sameFolderTree = dragRootId === targetRootId;

        if (dragDepth !== undefined && sameWs && sameFolderTree) {
          if (edge !== null && redirectedDepth < dragDepth - 1) {
            edge = null;
          }
        }

        const targetEntityId = redirectedId.startsWith('pinned-') ? redirectedId.replace('pinned-', '') : redirectedId;
        const isTargetDescendantResolved = dragEntityId ? getDescendantIds(entities, dragEntityId).includes(targetEntityId) : false;

        // Suppress visual lines on no-op drops
        if (edge !== null) {
          const isPinnedDrag = source.data.isPinned as boolean;
          const isTargetPinned = idOverride?.startsWith('pinned-') || false;

          if (dragEntityId === targetEntityId || isTargetDescendantResolved) {
            edge = null;
          } else if (isPinnedDrag && !isTargetPinned) {
            edge = null; // Dragging pinned item outside pinned section only unpins it; show no insert lines.
          } else if (isPinnedDrag && isTargetPinned) {
            const siblings = getPinnedSiblings();
            const dragIdx = siblings.findIndex(e => e.id === dragId.replace('pinned-', ''));
            const targetIdx = siblings.findIndex(e => e.id === redirectedId.replace('pinned-', ''));
            if (dragIdx !== -1 && targetIdx !== -1) {
              if (targetIdx === dragIdx - 1 && edge === 'bottom') {
                edge = null;
              } else if (targetIdx === dragIdx + 1 && edge === 'top') {
                edge = null;
              }
            }
          } else if (!isPinnedDrag && isTargetPinned) {
            // Dragging a normal item into the pinned section
            if (favoriteIds.includes(dragEntityId)) {
              // It is already pinned, so it's a reorder inside the pinned section
              const siblings = getPinnedSiblings();
              const dragIdx = siblings.findIndex(e => e.id === dragEntityId);
              const targetIdx = siblings.findIndex(e => e.id === targetEntityId);
              if (dragIdx !== -1 && targetIdx !== -1) {
                if (targetIdx === dragIdx - 1 && edge === 'bottom') {
                  edge = null;
                } else if (targetIdx === dragIdx + 1 && edge === 'top') {
                  edge = null;
                }
              }
            }
          } else if (dragEntity) {
            const isDragWS = isRootFolder(dragEntity);
            const isTargetWS = isRootFolder(redirectedEntity);

            if (isDragWS && !isTargetWS) {
              edge = null; // Cannot drop a workspace onto a regular item
            } else if (!isDragWS && isTargetWS && edge !== 'top') {
              edge = null; // Regular items can only be dropped at the top edge of a workspace
            } else if (isDragWS === isTargetWS && (dragEntity.parentId || null) === (redirectedEntity.parentId || null) && (dragEntity.spaceId || 'ws-personal') === (redirectedEntity.spaceId || 'ws-personal')) {
              const siblingsList = getSortedSiblings(redirectedEntity);
              const dragIdx = siblingsList.findIndex(e => e.id === dragEntityId);
              const targetIdx = siblingsList.findIndex(e => e.id === redirectedEntity.id);
              if (dragIdx !== -1 && targetIdx !== -1) {
                if (targetIdx === dragIdx - 1 && edge === 'bottom') {
                  edge = null;
                } else if (targetIdx === dragIdx + 1 && edge === 'top') {
                  edge = null;
                }
              }
            }

            // Parent container check: if the target is the parent of the dragged item,
            // and we are inserting at the bottom (edge === 'bottom'), and the dragged item
            // is already the last child of this parent, it's a no-op.
            if (edge === 'bottom' && dragEntity.parentId === redirectedEntity.id && !isAfterFolder) {
              const siblingsList = getSortedSiblings(dragEntity);
              const cleanDragId = dragId.replace('pinned-', '');
              if (siblingsList.length > 0 && siblingsList[siblingsList.length - 1].id === cleanDragId) {
                edge = null;
              }
            }
          }
        }

        let isBlockNesting = false;
        if (isDraggingWorkspace) {
          isBlockNesting = true;
        } else if (redirectedDepth === 0 && !isDraggingWorkspace && edge !== null) {
          isBlockNesting = true; // Bug 3 fix: Regular items cannot be placed at depth 0 as siblings
        } else if (dragEntityId === targetEntityId || isTargetDescendantResolved) {
          isBlockNesting = true;
        } else if (edge === null) {
          const isTargetWorkspace = isRootFolder(redirectedEntity);
          const dragParentId = dragEntity?.parentId;
          const isChildOfWorkspace = isTargetWorkspace && !dragParentId && (dragEntity?.spaceId || 'ws-personal') === redirectedEntity.id;
          const isChildOfFolder = dragParentId === redirectedEntity.id;

          if (isChildOfWorkspace || isChildOfFolder) {
            isBlockNesting = true; // Bug 2 fix: Cannot nest inside parent (or workspace) if already nested
          }
        } else if (edge === null && dragDepth !== undefined && sameWs && sameFolderTree) {
          const isTargetFolder = redirectedEntity.type === 'folder';
          if (!isTargetFolder || (redirectedDepth + 1 < dragDepth - 1)) {
            isBlockNesting = true;
          }
        }

        return {
          type: 'tree-item',
          id: redirectedId,
          edge,
          visualEdge: originalEdge,
          visualDepth: redirectedDepth,
          isBlockNesting,
          isAfterFolder,
        };
      },
      onDragEnter: ({ self }) => {
        setIsOver(true);
        const edge = self.data.edge === null ? null : (self.data.visualEdge !== undefined ? self.data.visualEdge : self.data.edge) as Edge | null;
        setClosestEdge(edge);
        edgeRef.current = edge;
        setDropDepth(self.data.visualDepth !== undefined ? (self.data.visualDepth as number) : depth);
        setIsNestingBlocked(self.data.isBlockNesting === true);
        setIsAfterFolderDrop(self.data.isAfterFolder === true);
      },
      onDrag: ({ self }) => {
        const edge = self.data.edge === null ? null : (self.data.visualEdge !== undefined ? self.data.visualEdge : self.data.edge) as Edge | null;
        if (edge !== edgeRef.current) {
          setClosestEdge(edge);
          edgeRef.current = edge;
        }
        setDropDepth(self.data.visualDepth !== undefined ? (self.data.visualDepth as number) : depth);
        setIsNestingBlocked(self.data.isBlockNesting === true);
        setIsAfterFolderDrop(self.data.isAfterFolder === true);
      },
      onDragLeave: () => {
        setIsOver(false);
        edgeRef.current = null;
        setClosestEdge(null);
        setDropDepth(depth);
        setIsNestingBlocked(false);
        setIsAfterFolderDrop(false);
      },
      onDrop: () => {
        setIsOver(false);
        edgeRef.current = null;
        setClosestEdge(null);
        setDropDepth(depth);
        setIsNestingBlocked(false);
        setIsAfterFolderDrop(false);
      },
    });
  }, [myId, isFolder, isDragOverlay, entities, collapsedIds, idOverride, disableNesting, getSortedSiblings, getPinnedSiblings]);

  const style = {
    zIndex: isDraggingLocal ? 1000 : (isDragOverlay ? 2000 : undefined),
    position: 'relative' as const,
  };
  const rowStyle = {
    opacity: isDraggingLocal && !isDragOverlay ? 0.4 : undefined,
  };

  const [tempTitle, setTempTitle] = React.useState(entity.title);
  const [iconPickerAnchor, setIconPickerAnchor] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [plusPopupPos, setPlusPopupPos] = useState<{ x: number; y: number } | null>(null);
  const plusPresence = usePresenceValue(plusPopupPos);
  usePopupLayer(plusPopupPos !== null, () => setPlusPopupPos(null));
  useEscapeClose(plusPopupPos !== null, () => setPlusPopupPos(null));
  const inputRef = useRef<HTMLInputElement>(null);

  const isEditing = editingEntity?.id === entity.id && editingEntity?.source === 'sidebar';

  React.useEffect(() => {
    if (isEditing) {
      setTempTitle(entity.title);
    }
  }, [isEditing, entity.title]);

  const handleRename = () => {
    if (tempTitle.trim() && tempTitle !== entity.title) {
      renameEntity(entity.id, tempTitle.trim());
    } else {
      setEditingEntityId(null);
    }
  };

  React.useEffect(() => {
    if (isEditing && inputRef.current) {
      const target = inputRef.current;
      target.focus();
      target.setSelectionRange(target.value.length, target.value.length);
    }
  }, [isEditing]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleRename();
    if (e.key === 'Escape') setEditingEntityId(null);
  };

  const isDescendantActive = (parentId: string): boolean => {
    const activeIds = [focusedId].filter(Boolean) as string[];
    return activeIds.some(aid => {
      let current = entities.find(e => e.id === aid);
      while (current?.parentId) {
        if (current.parentId === parentId) return true;
        const nextId = current.parentId;
        current = entities.find(e => e.id === nextId);
      }
      return false;
    });
  };

  const isChildActive = isDescendantActive(entity.id);
  const children = entities
    .filter(e => e.parentId === entity.id)
    .sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
  const hasChildren = children.length > 0;
  const isPinned = idOverride?.startsWith('pinned-');
  const isCollapsible = hasChildren && !isPinned && !disableNesting;
  const isCollapsed = collapsedIds.includes(entity.id);
  const isActive = focusedId === entity.id;

  const selectedSidebarIds = useStore(state => state.selectedSidebarIds);
  const clearSelectedSidebarIds = useStore(state => state.clearSelectedSidebarIds);
  const effectiveMultiSelected = isMultiSelected || selectedSidebarIds.includes(entity.id);



  const handleClick = (e: React.MouseEvent) => {
    if (isDragOverlay) return;
    if (e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      onShiftClick?.(entity.id, e);
      return;
    }

    // Clear multi-select on any non-shift click
    clearSelectedSidebarIds();
    // Notes/canvases follow the sidebar tab workflow (replace focused tab unless protected).
    if (entity.type === 'note' || entity.type === 'canvas') {
      selectSidebarEntity(entity.id);
    } else if (
      entity.type !== 'folder' &&
      entity.type !== 'tag' &&
      entity.type !== 'divider'
    ) {
      setActiveEntityId(entity.id, { keepTabs: true });
    }
  };

  const handleAuxClick = (e: React.MouseEvent) => {
    if (e.button === 1) { // Middle click — open in new tab at the front of the header
      e.preventDefault();
      e.stopPropagation();
      if (entity.type !== 'note' && entity.type !== 'canvas') return;
      openEntityInNewTab(entity.id);
    }
  };

  const handleChevronClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggleCollapsed(entity.id);
  };

  const handlePlusClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setPlusPopupPos({ x: rect.left, y: rect.bottom + 4 });
  };

  const handleOptionsClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    openContextMenu(entity.id, rect.right + 4, rect.top, 'sidebar');
  };

  const handleIconClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isRootFolder(entity)) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setIconPickerAnchor({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
  }, [entity.type]);

  const closeIconPicker = useCallback(() => {
    setIconPickerAnchor(null);
  }, []);

  const getIcon = (type: EntityType) => {
    const size = "w-[18px] h-[18px]";
    const cls = `${size} shrink-0 `;

    // Page-type icons get .sidebar-entity-icon so Appearance → "Colored sidebar icons" can colour
    // them like tabs (globals.css rules keyed on html[data-sidebar-colored-icons] + data-entity-type).
    const iconColorClass = "text-inherit sidebar-entity-icon";

    if (type === 'folder') {
      const FolderIcon = isRootFolder(entity) ? getEntityIcon(entity.icon) : Folder;

      const mainIcon = (
        <div
          className={cn(
            "flex items-center justify-center",
            isCollapsible && !isDraggingLocal && "group-hover:opacity-0"
          )}
        >
          <FolderIcon strokeWidth={2} className={cn(cls, iconColorClass)} />
        </div>
      );

      return (
        <div className="relative flex items-center justify-center w-[18px] h-[18px]">
          {mainIcon}

          {isCollapsible && (
            <button
              onClick={handleChevronClick}
              onPointerDown={(e) => e.stopPropagation()}
              className={cn(
                "sidebar-actions absolute btn-sidebar-utility opacity-0",
                !isDraggingLocal && "group-hover:opacity-100"
              )}
              style={{ top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }}
            >
              {isCollapsed
                ? <ChevronRight strokeWidth={2} className="w-[18px] h-[18px]" />
                : <ChevronDown strokeWidth={2} className="w-[18px] h-[18px]" />}
            </button>
          )}
        </div>
      );
    }

    const isTargeted = aiCursor?.id === entity.id;
    const typingIndicator = isTargeted && (aiCursor?.type === 'writing' || aiCursor?.type === 'generating_image');
    const presenceBadge = isTargeted && (
      <span className="absolute -top-1 -right-1 w-2 h-2 bg-accent rounded-full border border-background" />
    );

    switch (type) {
      case 'note': return <FileText strokeWidth={2} className={cn(cls, iconColorClass)} />;
      case 'canvas': return <Frame strokeWidth={2} className={cn(cls, iconColorClass)} />;
    }
  };


  // Folder with tasks (directly or in a subfolder) reads as a Project.
  const isProject = useMemo(() => {
    if (entity.type !== 'folder') return false;
    const ids = new Set([entity.id, ...getDescendantIds(entities, entity.id)]);
    return tasks.some(t => !!t.entityId && ids.has(t.entityId));
  }, [entity.type, entity.id, entities, tasks]);

  const isWorkspace = depth === 0 && entity.type === 'folder';
  const isExpanded = isCollapsible && !isCollapsed;
  const blockActive = isActive || isChildActive;

  const isLastChildExpandedFolderWithChildren = useStore(state => {
    if (children.length === 0) return false;
    const lastChild = children[children.length - 1];
    const isFolder = lastChild.type === 'folder';
    if (!isFolder) return false;
    const isExpanded = !state.collapsedIds.includes(lastChild.id);
    if (!isExpanded) return false;
    const hasChildren = state.entities.some(e => e.parentId === lastChild.id && !state.hiddenEntityIds.includes(e.id));
    return hasChildren;
  });

  return (
    <div
      ref={elementRef}
      style={style}
      className={cn(
        isWorkspace && "rounded-[7px] ",
        isWorkspace && isExpanded && "group/workspace",
        "relative group/treeitem flex flex-col gap-[1px]",
        isOver && "z-20"
      )}
    >
      <div ref={rowRef} className="relative">
        <div
          onClick={handleClick}
          onAuxClick={handleAuxClick}
          onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
          data-selected={isActive || undefined}
          data-entity-type={entity.type}
          className={cn(
            "sidebar-item-row group relative flex w-full select-none items-center h-8 pl-3 pr-[3px] rounded-[7px]",
            "border border-transparent",
            effectiveMultiSelected
              ? isDraggingLocal
                ? "bg-[var(--bone-10)] text-[var(--bone-100)]"
                : "bg-[var(--bone-10)] text-[var(--bone-100)]"
              : isActive
                ? "!bg-[var(--bone-10)] text-[var(--bone-100)]"
                : isDraggingLocal
                  ? "text-[var(--bone-70)] bg-transparent"
                  : "text-[var(--bone-70)] hover:text-[var(--bone-100)] [&:hover:not(:has(.sidebar-actions:hover))]:bg-[var(--bone-6)]",
            isWorkspace && !isActive && !isDraggingLocal && "group-hover/workspace:text-[var(--bone-100)]",
            isFolderDropTarget && "sidebar-folder-drop-target",
            "text-[15px]",
          )}
          style={{ paddingLeft: `${10 + depth * 20}px`, paddingRight: '3px', ...rowStyle }}
        >
          <div className={cn(
            "w-[16px] shrink-0 flex items-center justify-center text-[var(--bone-100)]",
            isActive
              ? "opacity-100"
              : isDraggingLocal
                ? "opacity-70"
                : "opacity-70 group-hover:opacity-100"
          )}>
            {(!disableNesting && isCollapsible) ? getIcon(entity.type) : getIcon(entity.type)}
          </div>

          {isEditing ? (
            <input
              ref={inputRef}
              value={tempTitle}
              onChange={(e) => setTempTitle(e.target.value)}
              onBlur={handleRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleRename();
                }
                if (e.key === 'Escape') setEditingEntityId(null);
              }}
              onClick={(e) => e.stopPropagation()}
              className="ml-[7px] flex-1 min-w-0 bg-transparent outline-none text-[var(--bone-100)] border-none p-0 text-[15px] truncate w-full translate-y-[0.25px]"
            />
          ) : (
            <span className={cn(
              "ml-[7px] flex-1 text-left truncate",
              isActive ? "text-[var(--bone-100)]" : "text-[var(--bone-70)] group-hover:text-[var(--bone-100)]"
            )}>
              {stripHtml(entity.title)}
            </span>
          )}

          {isProject && !isEditing && (
            <Tooltip content="Project — this folder has tasks">
              <span className="ml-1.5 shrink-0 rounded-[4px] bg-[var(--bone-10)] px-1.5 py-[1px] text-[10px] font-medium leading-[14px] tracking-wide text-[var(--bone-50)] group-hover:text-[var(--bone-80)]">
                Project
              </span>
            </Tooltip>
          )}

          <div className={cn(
            "sidebar-actions flex items-center gap-1 shrink-0",
            contextMenu?.entityId === entity.id ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          )}>
            {entity.type === 'folder' && (
              <button
                onClick={handlePlusClick}
                className={cn(
                  "btn-sidebar-utility",
                  plusPopupPos && isActive && "!bg-[var(--bone-10)] !text-[var(--bone-100)] !opacity-100"
                )}
              >
                <Plus strokeWidth={2} className="w-[18px] h-[18px]" />
              </button>
            )}
            <button
              onClick={handleOptionsClick}
              className={cn(
                "btn-sidebar-utility",
                contextMenu?.entityId === entity.id && "!bg-[var(--bone-10)] !text-[var(--bone-100)] !opacity-100"
              )}
            >
              <MoreVertical strokeWidth={2} className="w-[18px] h-[18px]" />
            </button>
          </div>

          {isOver && closestEdge && !isAfterFolderDrop && (
            <div
              className={cn(
                "absolute h-px bg-[var(--bone-30)] pointer-events-none z-10",
                closestEdge === 'top' ? '-top-[2px]' : '-bottom-[2px]'
              )}
              style={{
                left: `${8 + dropDepth * 18}px`,
                right: '3px'
              }}
            />
          )}
        </div>
      </div>

      {/* Overlay-clone only: dragging a pinned item outside the pinned section
          will unpin it on drop (it never moves the real entity). Surface that. */}
      {isDragOverlay && showUnpinHint && (
        <div className="absolute -right-1 -top-2 z-20 flex items-center gap-1 rounded-full bg-danger px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-md pointer-events-none">
          <StarOff strokeWidth={2.5} className="w-3 h-3" />
          <span>Unpin</span>
        </div>
      )}

      {iconPickerAnchor && (
        <IconPicker
          entityId={entity.id}
          anchorRect={iconPickerAnchor}
          onClose={closeIconPicker}
        />
      )}

      {children.length > 0 && !isPinned && !disableNesting && (
        <div
          className={cn(
            "grid transition-all duration-100 ease-out",
            isExpanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
          )}
          style={isDraggingLocal && !isDragOverlay ? { opacity: 0.4 } : undefined}
        >
          <div className="overflow-hidden pb-[2px] -mb-[2px]">
            <div className="relative flex flex-col gap-[1px]">
              {/* Hierarchy Line */}
              <div
                className="absolute top-0 bottom-0 w-[1px] bg-[var(--bone-6)] pointer-events-none"
                style={{ left: `${8 + depth * 18 + 6}px` }}
              />
              {children.map((child) => (
                <TreeItem
                  key={idOverride ? `${idOverride.split('-')[0]}-${child.id}` : child.id}
                  entity={child}
                  depth={depth + 1}
                  idOverride={idOverride ? `${idOverride.split('-')[0]}-${child.id}` : undefined}
                  onShiftClick={onShiftClick}
                />
              ))}
            </div>
          </div>
        </div>
      )}
      {isFolder && children.length > 0 && !!isExpanded && !isLastChildExpandedFolderWithChildren && (
        <AfterFolderSpacer folderId={entity.id} depth={depth} spaceId={entity.spaceId} />
      )}
      {plusPresence.mounted && plusPresence.value && createPortal(
        <>
          {plusPopupPos && <div className="fixed inset-0 z-[299]" onClick={(e) => { e.stopPropagation(); setPlusPopupPos(null); }} />}
          <div
            className="fixed z-[300] flowr-menu min-w-[160px]"
            data-popup-state={plusPresence.state}
            style={{ left: plusPresence.value.x, top: plusPresence.value.y }}
            onClick={(e) => e.stopPropagation()}
          >
            {[
              { type: 'note' as const, label: 'Note', icon: FileText },
              { type: 'canvas' as const, label: 'Canvas', icon: Frame },
              { type: 'folder' as const, label: 'Group', icon: Folder },
            ].map(opt => (
              <button
                key={opt.type}
                onClick={() => {
                  const newId = generateId();
                  addEntity({
                    id: newId,
                    title: `Untitled ${opt.label}`,
                    type: opt.type,
                    parentId: entity.id,
                    lastModified: Date.now()
                  });
                  setActiveEntityId(newId);
                  setPlusPopupPos(null);
                }}
                className="popup-item group w-full flex items-center gap-2 px-3 text-sm transition-none"
              >
                <opt.icon strokeWidth={2} className="w-[18px] h-[18px] shrink-0 text-[var(--bone-70)] group-hover:text-[var(--bone-100)]" />
                <span className="flex-1 text-left font-medium tracking-wide">{opt.label}</span>
              </button>
            ))}
          </div>
        </>,
        document.body
      )}
      {preview &&
        createPortal(
          <div
            ref={previewRef}
            className="fixed top-0 left-0 z-[10000] pointer-events-none"
            style={{ transform: 'translate(-9999px, -9999px)' }}
          >
            {/* Centering wrapper offsets the preview so its center is at
                the cursor position set by the parent's JS transform */}
            <div className="-translate-x-1/2 -translate-y-1/2">
              <div className="w-[240px] bg-sidebar rounded-[7px] opacity-85 shadow-lg border border-[var(--bone-10)]">
                <TreeItem
                  entity={entity}
                  depth={0}
                  isDragOverlay
                  disableNesting
                  showUnpinHint={showUnpinHint}
                />
              </div>
            </div>
          </div>,
          document.body
        )
      }
    </div>
  );
});

