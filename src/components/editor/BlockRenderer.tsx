"use client";

import {
  GripVertical, Plus, ChevronRight, ChevronDown, Copy, Link as LinkIcon, ExternalLink, Check, Pencil, X, Trash2, FileText, ClipboardPaste, ImageIcon, Scissors, Film, WifiOff, FileWarning, ImageOff
} from 'lucide-react';
import { Tooltip } from '@/components/layout/Tooltip';
import { useTooltipSuppression } from '@/components/layout/TooltipOverlayContext';
import { cn } from '@/lib/utils';
import { EditorBlock, BlockStyle, BlockType, Entity, generateId } from '@/data/store';
import { ListBlock } from './ListBlock';
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { useStore } from '@/data/store';
import { TableBlock } from './TableBlock';
import { draggable, dropTargetForElements, monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { attachClosestEdge, type Edge, extractClosestEdge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge';
import { renderToStaticMarkup } from 'react-dom/server';
import { getEntityIcon, ICON_MAP } from '@/data/icons';

interface BlockViewProps {
  block: EditorBlock;
  index: number;
  onUpdate: (id: string, updates: Partial<EditorBlock>) => void;
  onDelete: (id: string) => void;
  onInsertAfter: (afterId: string, forceType?: BlockType, openSlash?: boolean) => void;
  onSlash: (blockId: string, rect: DOMRect) => void;
  listNumber?: number;
  slashMenuOpen?: boolean;
  menuOpen?: boolean;
  onOpenMenu: (id: string, position: { x: number; y: number }, shiftKey?: boolean, ctrlKey?: boolean) => void;
  onFocus?: (id: string) => void;
  isSelected?: boolean;
  isActive?: boolean;
  isInsideColumn?: boolean;
  isDragging?: boolean;
  style?: React.CSSProperties;
  onDragStart?: (id: string, e: React.DragEvent) => void;
  depth?: number;
}

function getHostname(urlStr: string): string {
  if (!urlStr) return '';
  try {
    let cleanUrl = urlStr.trim();
    if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
      cleanUrl = 'https://' + cleanUrl;
    }
    return new URL(cleanUrl).hostname;
  } catch (e) {
    return '';
  }
}

function getMediaInfo(url?: string, type?: 'image' | 'video') {
  if (!url) return { isVideo: false, isEmbed: false, parsedUrl: '' };
  const lowerUrl = url.toLowerCase();
  const isYouTube = lowerUrl.includes('youtube.com') || lowerUrl.includes('youtu.be');
  const isVimeo = lowerUrl.includes('vimeo.com');
  const isDirectVideo = lowerUrl.endsWith('.mp4') || lowerUrl.endsWith('.webm') || lowerUrl.endsWith('.mov') || lowerUrl.startsWith('data:video/');
  const isVideo = type === 'video' || isYouTube || isVimeo || isDirectVideo;

  if (!isVideo) {
    return { isVideo: false, isEmbed: false, parsedUrl: url };
  }

  if (isYouTube) {
    const vid = url.includes('v=') ? url.split('v=')[1].split('&')[0] : url.split('/').pop()?.split('?')[0];
    return { isVideo: true, isEmbed: true, parsedUrl: `https://www.youtube.com/embed/${vid}` };
  }

  if (isVimeo) {
    const vid = url.split('/').pop()?.split('?')[0];
    return { isVideo: true, isEmbed: true, parsedUrl: `https://player.vimeo.com/embed/${vid}` };
  }

  return { isVideo: true, isEmbed: false, parsedUrl: url };
}

type GridDropState = {
  insertAfterIdx: number | null;
  insertBeforeIdx: number | null;
  highlightCellIdx: number | null;
  highlightAdd: boolean;
} | null;

const MediaCell = React.memo(function MediaCell({
  item,
  idx,
  blockId,
  items,
  isReadOnly,
  isDragOverlay,
  onUpdate,
  toggleDesc,
  openDesc,
  handleCellFilePick,
  canAddCell,
  gridDropState,
  setGridDropState,
  updateCell,
  isCellDragActive = false,
  onCellContextMenu,
}: {
  item: { mediaUrl?: string; mediaType?: 'image' | 'video'; mediaCaption?: string };
  idx: number;
  blockId: string;
  items: { mediaUrl?: string; mediaType?: 'image' | 'video'; mediaCaption?: string }[];
  isReadOnly: boolean;
  isDragOverlay: boolean;
  onUpdate: (id: string, u: Partial<EditorBlock>) => void;
  toggleDesc: (k: string) => void;
  openDesc: Set<string>;
  handleCellFilePick: (idx: number) => (e: React.ChangeEvent<HTMLInputElement>) => void;
  canAddCell: boolean;
  gridDropState: GridDropState;
  setGridDropState: React.Dispatch<React.SetStateAction<GridDropState>>;
  updateCell: (idx: number, patch: Partial<{ mediaUrl: string; mediaType?: 'image' | 'video'; mediaCaption?: string }>) => void;
  isCellDragActive?: boolean;
  onCellContextMenu?: (e: React.MouseEvent, idx: number) => void;
}) {
  const cellRef = useRef<HTMLDivElement>(null);
  const [isDraggingSelf, setIsDraggingSelf] = useState(false);
  const [isOffline, setIsOffline] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const [mediaError, setMediaError] = useState(false);
  const [networkError, setNetworkError] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const mediaInfo = useMemo(() => getMediaInfo(item.mediaUrl, item.mediaType), [item.mediaUrl, item.mediaType]);

  useEffect(() => {
    setMediaError(false);
    setNetworkError(false);

    if (!mediaInfo.parsedUrl) return;

    let isMounted = true;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setNetworkError(true);
      return;
    }

    fetch(mediaInfo.parsedUrl, { mode: 'no-cors', cache: 'no-store' })
      .then(() => { if (isMounted) setNetworkError(false); })
      .catch(() => { if (isMounted) setNetworkError(true); });

    return () => { isMounted = false; };
  }, [mediaInfo.parsedUrl]);

  // Draggable source — only for filled cells
  useEffect(() => {
    const el = cellRef.current;
    if (!el || !item.mediaUrl || isReadOnly || isDragOverlay) return;
    return draggable({
      element: el,
      getInitialData: () => ({ type: 'media-cell', blockId, cellIndex: idx }),
      onDragStart: () => setIsDraggingSelf(true),
      onDrop: () => setIsDraggingSelf(false),
    });
  }, [blockId, idx, item.mediaUrl, isReadOnly, isDragOverlay]);

  // Drop target — allowed on any cell (empty or filled) when dragging a cell
  useEffect(() => {
    const el = cellRef.current;
    if (!el || isReadOnly || isDragOverlay) return;
    return dropTargetForElements({
      element: el,
      canDrop: ({ source }) => source.data.type === 'media-cell',
      getData: ({ input, element }) => {
        const isSameBlock = (source: any) => source.data.blockId === blockId;
        if (!item.mediaUrl) {
          return { type: 'media-cell-slot', blockId, cellIndex: idx, isEmpty: true };
        }
        return attachClosestEdge(
          { type: 'media-cell-slot', blockId, cellIndex: idx, isEmpty: false },
          { input, element, allowedEdges: ['left', 'right'] }
        );
      },
      onDrag: (args) => {
        const sourceData = args.source.data;
        const srcBlockId = sourceData.blockId as string;
        const srcIdx = sourceData.cellIndex as number;
        const isSameBlock = srcBlockId === blockId;

        if (!item.mediaUrl) {
          if (isSameBlock && srcIdx === idx) {
            setGridDropState(null);
            return;
          }
          setGridDropState({ insertAfterIdx: null, insertBeforeIdx: null, highlightCellIdx: idx, highlightAdd: false });
          return;
        }

        const edge = extractClosestEdge(args.self.data);

        if (isSameBlock) {
          if (edge === 'left' && (srcIdx === idx || srcIdx === idx - 1)) {
            setGridDropState(null);
            return;
          }
          if (edge === 'right' && (srcIdx === idx || srcIdx === idx + 1)) {
            setGridDropState(null);
            return;
          }
        }

        const targetIdx = edge === 'right' ? idx : idx - 1;
        const adjIdx = edge === 'right' ? idx + 1 : idx - 1;
        const adjItem = items[adjIdx];
        if (!adjItem?.mediaUrl) {
          setGridDropState({ insertAfterIdx: null, insertBeforeIdx: null, highlightCellIdx: adjIdx, highlightAdd: false });
        } else {
          setGridDropState({ insertAfterIdx: Math.min(idx, adjIdx), insertBeforeIdx: null, highlightCellIdx: null, highlightAdd: false });
        }
      },
      onDragLeave: () => setGridDropState(null),
      onDrop: () => setGridDropState(null),
    });
  }, [blockId, idx, item.mediaUrl, items, canAddCell, isReadOnly, isDragOverlay, setGridDropState]);

  const hasFilledCell = items.some((it: any) => !!it?.mediaUrl);

  const handleCellPaste = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    try {
      if (navigator.clipboard && navigator.clipboard.read) {
        const clipboardItems = await navigator.clipboard.read();
        for (const item of clipboardItems) {
          const imageType = item.types.find(t => t.startsWith('image/'));
          if (imageType) {
            const blob = await item.getType(imageType);
            const reader = new FileReader();
            reader.onload = (ev) => {
              if (ev.target?.result) {
                updateCell(idx, { mediaUrl: ev.target.result as string, mediaType: 'image' });
              }
            };
            reader.readAsDataURL(blob);
            return;
          }
        }
      }
    } catch (_) {}

    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        const trimmed = text.trim();
        if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:')) {
          const isVid = trimmed.includes('youtube.com') || trimmed.includes('youtu.be') || trimmed.includes('vimeo.com') || trimmed.endsWith('.mp4') || trimmed.endsWith('.webm');
          updateCell(idx, { mediaUrl: trimmed, mediaType: isVid ? 'video' : 'image' });
        }
      }
    } catch (_) {}
  };

  return (
    <div
      key={idx}
      ref={cellRef}
      onContextMenu={(e) => onCellContextMenu?.(e, idx)}
      className="relative flex-1 min-w-0 group/cell"
    >
      {!item.mediaUrl ? (
        <div className={cn(
          "relative w-full select-none transition-opacity duration-150",
          hasFilledCell ? "h-full min-h-[80px]" : "aspect-square",
          hasFilledCell && "opacity-0 group-hover/grid:opacity-100",
          (isCellDragActive || gridDropState?.highlightCellIdx === idx) && "opacity-100"
        )}>
          <label className={cn(
            "relative w-full h-full rounded-2xl border border-[var(--bone-6)] bg-[var(--bone-3)] flex flex-col items-center justify-center gap-2 cursor-pointer hover:border-[var(--bone-12)] hover:bg-[var(--bone-5)] transition-colors select-none p-3",
            gridDropState?.highlightCellIdx === idx && "border-[var(--brand-blue)]"
          )}>
            <input type="file" accept="image/*,video/*" className="sr-only" onChange={handleCellFilePick(idx)} />
            <span className={cn("text-xs font-semibold text-[var(--bone-100)] text-center select-none", hasFilledCell ? "opacity-25" : "opacity-40")} onMouseDown={(e) => e.preventDefault()}>
              Click to choose
            </span>
            <button
              type="button"
              onClick={handleCellPaste}
              onMouseDown={(e) => e.stopPropagation()}
              className={cn(
                "mt-0.5 flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[var(--bone-5)] text-xs font-medium cursor-pointer transition-all duration-200 ease-in-out select-none whitespace-nowrap",
                hasFilledCell
                  ? "text-[var(--bone-40)] opacity-50 hover:opacity-100 hover:text-[var(--bone-100)] hover:bg-[var(--bone-10)]"
                  : "text-[var(--bone-70)] hover:text-[var(--bone-100)] hover:bg-[var(--bone-10)]"
              )}
            >
              <ClipboardPaste strokeWidth={2} className="w-3.5 h-3.5" />
              Paste
            </button>
          </label>
          <Tooltip content="Delete" position="top" delay={300}>
            <button
              contentEditable={false}
              onClick={(e) => {
                e.stopPropagation(); e.preventDefault();
                const next = items.filter((_: unknown, i: number) => i !== idx);
                if (next.length < 2) {
                  const remaining = next[0];
                  const remInfo = getMediaInfo(remaining?.mediaUrl, remaining?.mediaType);
                  onUpdate(blockId, {
                    mediaItems: undefined,
                    mediaUrl: remaining?.mediaUrl || '',
                    mediaType: remInfo.isVideo ? 'video' : (remaining?.mediaType || 'image'),
                    mediaCaption: remaining?.mediaCaption || ''
                  });
                } else {
                  onUpdate(blockId, { mediaItems: next });
                }
              }}
              className="absolute top-2 right-2 px-1.5 py-1 rounded-md bg-[var(--bone-5)] text-[var(--bone-30)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] border border-[var(--bone-6)] transition-all opacity-0 group-hover/cell:opacity-100 select-none cursor-pointer z-20"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </Tooltip>
        </div>
      ) : (
        <div className={`relative w-full h-full rounded-2xl overflow-hidden border border-[var(--bone-5)] select-none flex flex-col transition-opacity ${isDraggingSelf ? 'opacity-30 cursor-grabbing bg-[var(--bone-12)]' : 'bg-[var(--bone-5)] cursor-grab active:cursor-grabbing'}`}>
          <div className="absolute top-2 right-2 z-20 flex items-center gap-1 opacity-0 group-hover/cell:opacity-100 transition-all select-none">
            <Tooltip content="Description" position="top" delay={300}>
              <button
                contentEditable={false}
                onClick={(e) => { e.stopPropagation(); e.preventDefault(); toggleDesc('cell-' + idx); }}
                className="px-1.5 py-1 rounded-md bg-[var(--bone-5)] text-[var(--bone-30)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] border border-[var(--bone-6)] transition-all cursor-pointer"
              >
                <FileText className="w-3 h-3" />
              </button>
            </Tooltip>
            <Tooltip content="Delete" position="top" delay={300}>
              <button
                contentEditable={false}
                onClick={(e) => {
                  e.stopPropagation(); e.preventDefault();
                  const next = items.filter((_: unknown, i: number) => i !== idx);
                  if (next.length < 2) {
                    const remaining = next[0];
                    const remInfo = getMediaInfo(remaining?.mediaUrl, remaining?.mediaType);
                    onUpdate(blockId, {
                      mediaItems: undefined,
                      mediaUrl: remaining?.mediaUrl || '',
                      mediaType: remInfo.isVideo ? 'video' : (remaining?.mediaType || 'image'),
                      mediaCaption: remaining?.mediaCaption || ''
                    });
                  } else {
                    onUpdate(blockId, { mediaItems: next });
                  }
                }}
                className="px-1.5 py-1 rounded-md bg-[var(--bone-5)] text-[var(--bone-30)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] border border-[var(--bone-6)] transition-all cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </Tooltip>
          </div>
          <div className="relative w-full flex-1 min-h-0 overflow-hidden flex items-center justify-center">
            {(isOffline || networkError) ? (
              <div className="w-full h-full bg-[var(--bone-3)] flex flex-col items-center justify-center text-center p-4">
                <WifiOff strokeWidth={1.25} className="w-6 h-6 text-[var(--bone-100)] opacity-20 mb-2" />
                <span className="text-xs text-[var(--bone-100)] opacity-40 font-semibold">Network Error</span>
                <span className="text-[10px] text-[var(--bone-100)] opacity-30 mt-1 max-w-[80%] leading-tight text-balance">Could not reach the server. Please check your connection or the link.</span>
              </div>
            ) : mediaInfo.isVideo ? (
              <div className="w-full h-full bg-black/40 flex items-center justify-center select-none overflow-hidden">
                {mediaInfo.isEmbed ? (
                  <iframe src={mediaInfo.parsedUrl} className="w-full h-full border-none select-none" allowFullScreen />
                ) : mediaError ? (
                  <div className="w-full h-full bg-[var(--bone-3)] flex flex-col items-center justify-center text-center p-4">
                    <FileWarning strokeWidth={1.25} className="w-6 h-6 text-[var(--bone-100)] opacity-20 mb-2" />
                    <span className="text-xs text-[var(--bone-100)] opacity-40 font-semibold">Video Unavailable</span>
                    <span className="text-[10px] text-[var(--bone-100)] opacity-30 mt-1 max-w-[80%] leading-tight text-balance">The link might be broken.</span>
                  </div>
                ) : (
                  <video src={mediaInfo.parsedUrl} controls draggable={false} className="w-full h-full object-cover select-none" onError={() => setMediaError(true)} />
                )}
              </div>
            ) : mediaError ? (
              <div className="w-full h-full bg-[var(--bone-3)] flex flex-col items-center justify-center text-center p-4">
                <ImageOff strokeWidth={1.25} className="w-6 h-6 text-[var(--bone-100)] opacity-20 mb-2" />
                <span className="text-xs text-[var(--bone-100)] opacity-40 font-semibold">Image Unavailable</span>
                <span className="text-[10px] text-[var(--bone-100)] opacity-30 mt-1 max-w-[80%] leading-tight text-balance">The link might be broken.</span>
              </div>
            ) : (
              <img src={item.mediaUrl} alt={item.mediaCaption || ''} draggable={false} className="w-full h-full object-cover select-none" onError={() => setMediaError(true)} />
            )}
          </div>
          {openDesc.has('cell-' + idx) && (
            <input
              type="text"
              placeholder="Add a description..."
              value={item.mediaCaption || ''}
              onChange={(e) => updateCell(idx, { mediaCaption: e.target.value })}
              className="w-full shrink-0 bg-[var(--bone-3)] backdrop-blur-md px-3 py-2 text-[11px] font-medium text-muted-foreground/40 outline-none border-t border-[var(--bone-5)] focus:text-foreground/80 placeholder:opacity-20"
            />
          )}
        </div>
      )}
      {gridDropState?.insertAfterIdx === idx && (
        <div className="absolute right-[-5px] top-0 bottom-0 w-[2px] bg-[var(--brand-blue)] rounded-full z-50 pointer-events-none" />
      )}
      {gridDropState?.insertBeforeIdx === idx && (
        <div className="absolute left-[-1px] top-0 bottom-0 w-[2px] bg-[var(--brand-blue)] rounded-full z-50 pointer-events-none" />
      )}
    </div>
  );
});

export const BlockRenderer = React.memo(function BlockRenderer({
  block,
  index,
  onUpdate,
  onDelete,
  onInsertAfter,
  onSlash,
  listNumber,
  slashMenuOpen,
  menuOpen,
  onOpenMenu,
  onFocus,
  onIndent,
  onUnindent,
  isSelected = false,
  isInsideColumn = false,
  onDragStart,
  isDragOverlay = false,
  depth = 0,
  isDraggingGlobal = false,
  isReadOnly = false,
  isActive = false,
}: any) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const dragHandleRef = useRef<HTMLDivElement | null>(null);
  const [isDraggingLocal, setIsDraggingLocal] = useState(false);
  const [closestEdge, setClosestEdge] = useState<Edge | null>(null);

  const [isOffline, setIsOffline] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const [mediaError, setMediaError] = useState(false);
  const [networkError, setNetworkError] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (block.type !== 'media' && block.type !== 'image' && block.type !== 'video') return;
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [block.type]);

  useEffect(() => {
    if (block.type !== 'media' && block.type !== 'image' && block.type !== 'video') return;
    setMediaError(false);
    setNetworkError(false);
    if (!block.mediaUrl) return;

    let isMounted = true;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setNetworkError(true);
      return;
    }

    const isImg = block.type === 'image';
    let vUrl = block.mediaUrl || '';
    if (!isImg) {
      if (vUrl.includes('youtube.com') || vUrl.includes('youtu.be')) {
        const vid = vUrl.includes('v=') ? vUrl.split('v=')[1].split('&')[0] : vUrl.split('/').pop();
        if (vid) vUrl = `https://www.youtube.com/embed/${vid}`;
      } else if (vUrl.includes('vimeo.com')) {
        const vid = vUrl.split('/').pop();
        if (vid) vUrl = `https://player.vimeo.com/embed/${vid}`;
      }
    }

    fetch(vUrl, { mode: 'no-cors', cache: 'no-store' })
      .then(() => { if (isMounted) setNetworkError(false); })
      .catch(() => { if (isMounted) setNetworkError(true); });

    return () => { isMounted = false; };
  }, [block.type, block.mediaUrl]);

  // Suppress tooltips during a global block drag
  useTooltipSuppression(isDraggingGlobal);

  useEffect(() => {
    const el = elementRef.current;
    const dragHandle = dragHandleRef.current;
    if (!el || !dragHandle || isDragOverlay || isReadOnly) return;

    return draggable({
      element: el,
      dragHandle: dragHandle,
      getInitialData: () => ({ type: 'note-block', blockId: block.id, blockType: block.type }),
      onDragStart: () => setIsDraggingLocal(true),
      onDrop: () => setIsDraggingLocal(false),
    });
  }, [block.id, block.type, isDragOverlay, isReadOnly]);

  useEffect(() => {
    const el = elementRef.current;
    if (!el || isDragOverlay || isReadOnly) return;

    return dropTargetForElements({
      element: el,
      canDrop: ({ source }) => 
        (source.data.type === 'note-block' && source.data.blockId !== block.id) ||
        (source.data.type === 'media-cell' && source.data.blockId !== block.id),
      getData: ({ input, element }) => attachClosestEdge(
        { type: 'note-block', blockId: block.id, blockType: block.type },
        { input, element, allowedEdges: ['top', 'bottom'] }
      ),
      // Deliberately NOT moving DOM nodes here (no manual insertBefore).
      // This used to reach into the live DOM with document.querySelector +
      // parent.insertBefore(draggedEl, ...) on every dragenter/dragover, to
      // give a live-reflow preview during the drag. That fought React for
      // ownership of the DOM: NoteEditor's onDrop commits the real reorder
      // via setBlocks (React state, derived from target.data.blockId + the
      // drop edge — never from DOM position), so after a drag React's fiber
      // tree still expected the ORIGINAL pre-drag sibling order, while the
      // actual DOM had already been shuffled multiple times by hand. On the
      // next render React's reconciler tried to insertBefore a sibling
      // reference that the manual mutation had already moved elsewhere,
      // throwing "NotFoundError: ... is not a child of this node." The drop
      // indicator (closestEdge, the blue line) plus the dragged block's
      // reduced opacity is sufficient drag feedback without a live reflow.
      onDragEnter: ({ self, location }) => {
        if (location.current.dropTargets[0]?.element !== self.element) {
          setClosestEdge(null);
          return;
        }
        setClosestEdge(extractClosestEdge(self.data));
      },
      onDrag: ({ self, location }) => {
        if (location.current.dropTargets[0]?.element !== self.element) {
          setClosestEdge(null);
          return;
        }
        setClosestEdge(extractClosestEdge(self.data));
      },
      onDragLeave: () => setClosestEdge(null),
      onDrop: () => setClosestEdge(null),
    });
  }, [block.id, block.type, isDragOverlay, isReadOnly]);

  const isDragging = isDraggingLocal;

  const style = {
    position: 'relative' as const,
    zIndex: isDragging ? 50 : undefined,
    opacity: isDragging ? 0.4 : undefined,
  };

  const contentRef = useRef<HTMLDivElement>(null);
  const lastTypedContent = useRef<string | null>(null);

  // Derived from the real caret position (NoteEditor's selectionchange
  // listener). Local focus state is impossible here: under the single
  // contentEditable host this div never receives focus, so onBlur never
  // fires and any locally-set flag sticks forever (the "stuck highlight" bug).
  const isFocused = isActive && !isReadOnly;

  const [copied, setCopied] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const hoverTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Inline link button Popover states
  const [activeInlineBtn, setActiveInlineBtn] = useState<{
    element: HTMLAnchorElement;
    rect: DOMRect;
    url: string;
    label: string;
    isStandardLink?: boolean;
  } | null>(null);

  const [isEditingInlineLabel, setIsEditingInlineLabel] = useState(false);
  const [isEditingInlineUrl, setIsEditingInlineUrl] = useState(false);
  const [inlineLabelInput, setInlineLabelInput] = useState('');
  const [inlineUrlInput, setInlineUrlInput] = useState('');
  const [inlineCopied, setInlineCopied] = useState(false);

  const inlineHoverTimeout = useRef<NodeJS.Timeout | null>(null);
  const inlinePopupHover = useRef(false);

  useEffect(() => {
    if (activeInlineBtn) {
      setInlineLabelInput(activeInlineBtn.label);
      setInlineUrlInput(activeInlineBtn.url);
      setIsEditingInlineLabel(false);
      setIsEditingInlineUrl(false);
      setInlineCopied(false);
    }
  }, [activeInlineBtn]);

  useEffect(() => {
    if (isDraggingGlobal) {
      setActiveInlineBtn(null);
      setPopoverOpen(false);
    }
  }, [isDraggingGlobal]);

  const handleInlineMouseEnter = () => {
    inlinePopupHover.current = true;
    if (inlineHoverTimeout.current) clearTimeout(inlineHoverTimeout.current);
  };

  const handleInlineMouseLeave = () => {
    inlinePopupHover.current = false;
    if (inlineHoverTimeout.current) clearTimeout(inlineHoverTimeout.current);
    inlineHoverTimeout.current = setTimeout(() => {
      if (!inlinePopupHover.current) setActiveInlineBtn(null);
    }, 60);
  };

  const handleContentMouseMove = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const inlineBtn = target.closest('.inline-link-btn') as HTMLAnchorElement;
    if (inlineBtn) {
      if (inlineHoverTimeout.current) clearTimeout(inlineHoverTimeout.current);
      inlineHoverTimeout.current = null;
      const rect = inlineBtn.getBoundingClientRect();
      const url = inlineBtn.getAttribute('data-url') || inlineBtn.getAttribute('href') || '';
      const label = inlineBtn.getAttribute('data-label') || inlineBtn.textContent || '';

      if (!activeInlineBtn || activeInlineBtn.element !== inlineBtn) {
        setActiveInlineBtn({
          element: inlineBtn,
          rect,
          url,
          label
        });
      }
    } else {
      // Also detect plain anchor tags (standard markdown underlined links)
      const anchor = target.closest('a') as HTMLAnchorElement;
      const isMentionPill = anchor?.getAttribute('data-mention') === '1'
        || (anchor?.getAttribute('href') || '').startsWith('flowr:');
      if (anchor && !anchor.classList.contains('inline-link-btn') && !isMentionPill && contentRef.current?.contains(anchor)) {
        if (inlineHoverTimeout.current) clearTimeout(inlineHoverTimeout.current);
        inlineHoverTimeout.current = null;
        const rect = anchor.getBoundingClientRect();
        const url = anchor.getAttribute('href') || '';
        const label = anchor.textContent || '';
        if (!activeInlineBtn || activeInlineBtn.element !== anchor) {
          setActiveInlineBtn({
            element: anchor,
            rect,
            url,
            label,
            isStandardLink: true
          });
        }
      } else if (activeInlineBtn && !inlinePopupHover.current) {
        if (inlineHoverTimeout.current) clearTimeout(inlineHoverTimeout.current);
        inlineHoverTimeout.current = setTimeout(() => {
          setActiveInlineBtn(null);
          inlineHoverTimeout.current = null;
        }, 60);
      }
    }
  };

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    if (isDraggingGlobal) return;
    const target = e.target as HTMLElement;
    const anchor = target.closest('a');
    const isMentionPill = anchor?.getAttribute('data-mention') === '1'
      || (anchor?.getAttribute('href') || '').startsWith('flowr:');

    if (anchor && !anchor.classList.contains('inline-link-btn') && !isMentionPill && contentRef.current?.contains(anchor)) {
      e.preventDefault();
      e.stopPropagation();

      const rect = anchor.getBoundingClientRect();
      const url = anchor.getAttribute('href') || '';
      const label = anchor.textContent || '';

      setActiveInlineBtn({
        element: anchor,
        rect,
        url,
        label,
        isStandardLink: true
      });
    }
  }, [isDraggingGlobal]);

  // Local buffer + debounce for the caption input: onUpdate is now
  // persistBlockUpdate (records undo history) since it also carries
  // one-shot structural edits from this component (fold toggle, media
  // width, type conversions). Calling it on every keystroke would push a
  // raw history entry per character; buffer locally and commit on a pause,
  // matching the coalescing pattern NoteEditor uses for block text typing.
  const [captionDraft, setCaptionDraft] = useState<string | null>(null);
  const captionCommitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitCaption = (value: string) => {
    setCaptionDraft(value);
    if (captionCommitTimer.current) clearTimeout(captionCommitTimer.current);
    captionCommitTimer.current = setTimeout(() => {
      onUpdate(block.id, { mediaCaption: value });
      setCaptionDraft(null);
    }, 600);
  };

  const [openDesc, setOpenDesc] = useState<Set<string>>(new Set());
  const toggleDesc = (key: string) => {
    setOpenDesc(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  // Tracks visual feedback for cell drag-and-drop within this block's grid.
  // `insertAfterIdx` = show blue line after this cell index (fill if `highlightCellIdx` is set instead)
  // `highlightCellIdx` = which cell slot to highlight (empty cell or add button)
  // `highlightAdd` = true if highlighting the add button slot, false if highlighting a cell slot
  const [gridDropState, setGridDropState] = useState<GridDropState>(null);

  // Used for draggable/dropTarget registration on individual cells
  const cellElementRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const addCellRef = useRef<HTMLButtonElement>(null);

  // Single (non-grid) media block drag-over feedback
  const singleMediaRef = useRef<HTMLDivElement>(null);
  const [singleDropEdge, setSingleDropEdge] = useState<'left' | 'right' | null>(null);
  const [isDraggingSingleSelf, setIsDraggingSingleSelf] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);

  // True while any media-cell drag is active. Native HTML5 drag suppresses
  // CSS :hover, so group-hover can't reveal the "+ Add Media" strip mid-drag —
  // we force it visible via this flag instead.
  const [isCellDragActive, setIsCellDragActive] = useState(false);
  useEffect(() => {
    return monitorForElements({
      canMonitor: ({ source }) => source.data.type === 'media-cell',
      onDragStart: () => setIsCellDragActive(true),
      onDrop: () => setIsCellDragActive(false),
    });
  }, []);

  // Drop target for "+ Add Media" button (declared outside conditional to satisfy hooks rules).
  // Registers whichever strip is mounted — the grid's or the single media block's.
  useEffect(() => {
    const el = addCellRef.current;
    const canAdd = !block.mediaItems || block.mediaItems.length < 4;
    if (!el || isReadOnly || isDragOverlay || !canAdd) return;
    return dropTargetForElements({
      element: el,
      canDrop: ({ source }) => source.data.type === 'media-cell',
      getData: () => ({ type: 'media-cell-slot', blockId: block.id, cellIndex: (block.mediaItems?.length || 0), isEmpty: true, isAddButton: true }),
      onDrag: (args) => {
        const sourceData = args.source.data;
        const srcBlockId = sourceData.blockId as string;
        const srcIdx = sourceData.cellIndex as number;
        const isSameBlock = srcBlockId === block.id;
        const isLastCell = block.mediaItems && srcIdx === block.mediaItems.length - 1;
        
        if (isSameBlock && isLastCell) {
          setGridDropState(null);
          return;
        }

        setGridDropState(prev => {
          if (!prev) return { insertAfterIdx: null, insertBeforeIdx: null, highlightCellIdx: null, highlightAdd: true };
          return { ...prev, highlightAdd: true };
        });
      },
      onDragLeave: () => setGridDropState(prev => prev ? { ...prev, highlightAdd: false } : null),
      onDrop: () => setGridDropState(null),
    });
  }, [block.id, block.mediaItems, isReadOnly, isDragOverlay, setGridDropState]);

  // Drop target on a single (non-grid) media block — dropping grows it into a grid
  useEffect(() => {
    const el = singleMediaRef.current;
    const isSingleMedia = (block.type === 'image' || block.type === 'video') && !((block.mediaItems?.length ?? 0) > 1);
    if (!el || !isSingleMedia || isReadOnly || isDragOverlay) return;
    return dropTargetForElements({
      element: el,
      canDrop: ({ source }) => source.data.type === 'media-cell' && source.data.blockId !== block.id,
      getData: ({ input, element }) => {
        if (!block.mediaUrl && !block.mediaItems?.length) {
          return { type: 'media-cell-slot', blockId: block.id, cellIndex: 0, isEmpty: true };
        }
        return attachClosestEdge(
          { type: 'media-cell-slot', blockId: block.id, cellIndex: 0, isEmpty: false },
          { input, element, allowedEdges: ['left', 'right'] }
        );
      },
      onDrag: (args) => {
        const sourceData = args.source.data;
        const srcBlockId = sourceData.blockId as string;
        const srcIdx = sourceData.cellIndex as number;
        const isSameBlock = srcBlockId === block.id;

        if (!block.mediaUrl && !block.mediaItems?.length) {
          setSingleDropEdge(null);
          setGridDropState({ insertAfterIdx: null, insertBeforeIdx: null, highlightCellIdx: 0, highlightAdd: false });
          return;
        }

        const edge = extractClosestEdge(args.self.data);
        if (edge === 'left') {
          if (isSameBlock && srcIdx === 0) {
            setSingleDropEdge(null);
            setGridDropState(null);
            return;
          }
          // Insert line on the left edge — drag to prepend
          setSingleDropEdge('left');
          setGridDropState(null);
        } else if (edge === 'right') {
          if (isSameBlock && srcIdx === 0) {
            setSingleDropEdge(null);
            setGridDropState(null);
            return;
          }
          // Right edge = append — highlight the '+ Add Media' strip instead
          setSingleDropEdge(null);
          setGridDropState({ insertAfterIdx: null, insertBeforeIdx: null, highlightCellIdx: null, highlightAdd: true });
        } else {
          setSingleDropEdge(null);
          setGridDropState(null);
        }
      },
      onDragLeave: () => { setSingleDropEdge(null); setGridDropState(null); },
      onDrop: () => { setSingleDropEdge(null); setGridDropState(null); },
    });
  }, [block.id, block.type, block.mediaUrl, block.mediaItems, isReadOnly, isDragOverlay]);

  // Grid wrapper gap handler — registers a drop target on the outer grid wrapper
  // so that hovering in the CSS gap-2 between cells (which has no cell-specific
  // drop target) still shows the blue insert line at the correct position.
  useEffect(() => {
    const el = gridRef.current;
    if (!el || isReadOnly || isDragOverlay || !block.mediaItems || block.mediaItems.length <= 1) return;
    const cells = () => Array.from(el.children).filter(
      (c): c is HTMLElement => c instanceof HTMLElement && c !== addCellRef.current
    );
    return dropTargetForElements({
      element: el,
      canDrop: ({ source }) => source.data.type === 'media-cell',
      getData: ({ input }) => {
        const cellArr = cells();
        if (cellArr.length < 2) return { type: 'media-cell-slot', blockId: block.id, cellIndex: 0, isEmpty: false };
        for (let i = 0; i < cellArr.length - 1; i++) {
          const r = cellArr[i].getBoundingClientRect();
          const rNext = cellArr[i + 1].getBoundingClientRect();
          if (input.clientX >= r.right && input.clientX <= rNext.left) {
            // Return data as if dropping on the preceding cell with edge='right'
            // (inserts the dragged cell at position i+1)
            return attachClosestEdge(
              { type: 'media-cell-slot', blockId: block.id, cellIndex: i, isEmpty: false },
              { input, element: cellArr[i], allowedEdges: ['right'] }
            );
          }
        }
        return { type: 'media-cell-slot', blockId: block.id, cellIndex: 0, isEmpty: false };
      },
      onDrag: (args) => {
        const sourceData = args.source.data;
        const srcBlockId = sourceData.blockId as string;
        const srcIdx = sourceData.cellIndex as number;
        const isSameBlock = srcBlockId === block.id;

        const cellArr = cells();
        const x = args.location.current.input.clientX;
        // If pointer is over a cell, let the cell's own onDrag handle feedback
        const overCell = cellArr.some(c => {
          const r = c.getBoundingClientRect();
          return x >= r.left && x <= r.right;
        });
        if (overCell) return;
        // If pointer is over the add button, let its onDrag handle feedback
        if (addCellRef.current) {
          const r = addCellRef.current.getBoundingClientRect();
          if (x >= r.left && x <= r.right) return;
        }
        // Find which gap the pointer is in
        for (let i = 0; i < cellArr.length - 1; i++) {
          const r = cellArr[i].getBoundingClientRect();
          const rNext = cellArr[i + 1].getBoundingClientRect();
          if (x >= r.right && x <= rNext.left) {
            if (isSameBlock && (srcIdx === i || srcIdx === i + 1)) {
              setGridDropState(null);
              return;
            }
            setGridDropState({ insertAfterIdx: i, insertBeforeIdx: null, highlightCellIdx: null, highlightAdd: false });
            return;
          }
        }
        setGridDropState(null);
      },
      onDragLeave: () => setGridDropState(null),
      onDrop: () => setGridDropState(null),
    });
  }, [block.id, block.mediaItems, isReadOnly, isDragOverlay, setGridDropState]);

  // Draggable source on single (non-grid) media block — allows dragging its
  // content as a media-cell to another grid, to fill an empty cell, or to
  // extract it as a new standalone block between documents.
  useEffect(() => {
    const el = singleMediaRef.current;
    const isSingleMedia = (block.type === 'image' || block.type === 'video') && !!(block.mediaUrl || (block.mediaItems && block.mediaItems.length === 1 && block.mediaItems[0].mediaUrl)) && !((block.mediaItems?.length ?? 0) > 1);
    if (!el) { console.log('singleDrag: no el'); return; }
    if (!isSingleMedia) { console.log('singleDrag: not single media', block.type, block.mediaUrl, block.mediaItems); return; }
    if (isReadOnly || isDragOverlay) return;
    console.log('singleDrag: registering draggable on', el);
    return draggable({
      element: el,
      getInitialData: () => ({ type: 'media-cell', blockId: block.id, cellIndex: 0 }),
      onDragStart: () => { console.log('singleDrag: dragstart'); setIsDraggingSingleSelf(true); },
      onDrop: () => { console.log('singleDrag: drop'); setIsDraggingSingleSelf(false); },
    });
  }, [block.id, block.type, block.mediaUrl, block.mediaItems, isReadOnly, isDragOverlay]);

  const [isEditingLabel, setIsEditingLabel] = useState(false);
  const [labelInput, setLabelInput] = useState(block.content || '');
  const [isEditingUrl, setIsEditingUrl] = useState(false);
  const [urlInput, setUrlInput] = useState(block.linkUrl || '');

  useEffect(() => {
    if (popoverOpen) {
      setLabelInput(block.content || '');
      setIsEditingLabel(false);
      setUrlInput(block.linkUrl || '');
      setIsEditingUrl(false);
    }
  }, [popoverOpen, block.content, block.linkUrl]);

  const blockPopupHover = useRef(false);

  const handleLinkMouseEnter = () => {
    blockPopupHover.current = true;
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    setPopoverOpen(true);
  };

  const handleLinkMouseLeave = () => {
    blockPopupHover.current = false;
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      if (!blockPopupHover.current) setPopoverOpen(false);
    }, 80);
  };

  const entities = useStore(s => s.entities);
  const spaces = useStore(s => s.spaces);
  const setActiveEntityId = useStore(s => s.setActiveEntityId);

  const colorStyle = getBlockColorStyle(block);

  const isList = ['bulletList', 'dashedList', 'numberedList'].includes(block.type);
  const isChecklist = block.type === 'checklist';

  const handleInput = useCallback(() => {
    if (contentRef.current) {
      const newContent = contentRef.current.innerHTML;
      lastTypedContent.current = newContent;
      onUpdate(block.id, { content: newContent });
    }
  }, [block.id, onUpdate]);

  useEffect(() => {
    if (contentRef.current) {
      const shouldUpdate = lastTypedContent.current === null ||
        (contentRef.current.innerHTML !== block.content && block.content !== lastTypedContent.current);
      if (shouldUpdate) {
        contentRef.current.innerHTML = block.content;
      }
    }
    lastTypedContent.current = block.content;
  }, [block.content]);

  // Mention pills carry their real target in data-mention-ref (href is "#"
  // so the browser's native status-bar link preview never shows the raw
  // flowr: id — see the serializer comment in markdownBlocks.ts). Notes
  // saved before that existed still have the id in href instead; the
  // fallback below keeps those working with no data migration. After every
  // content sync, walk the block's mention anchors and inject the entity's
  // real icon as a leading inline SVG — same icon source (`getEntityIcon`)
  // chat mention pills use — so a note's pill matches chat exactly instead
  // of showing a generic glyph.
  useEffect(() => {
    const host = contentRef.current;
    if (!host) return;
    const anchors = host.querySelectorAll('a[data-mention="1"], a[href^="flowr:"]');
    anchors.forEach((anchor) => {
      if (anchor.querySelector('[data-mention-icon]')) return; // already injected
      const ref = anchor.getAttribute('data-mention-ref') || anchor.getAttribute('href') || '';
      const parts = ref.split(':');
      const type = parts[1];
      const id = parts.slice(2).join(':');
      if (!type || !id) return;

      let resolvedType = type;
      let iconName: string | undefined;
      if (type === 'workspace') {
        const space = spaces.find((s: any) => s.id === id);
        iconName = space?.icon || (space?.type === 'personal' ? 'User' : 'Box');
      } else {
        const entity = entities.find((e: any) => e.id === id);
        if (entity) resolvedType = entity.type;
        iconName = entity?.icon;
      }

      // A known Lucide name goes through getEntityIcon → renderToStaticMarkup,
      // which only ever emits markup for the fixed, hardcoded ICON_MAP set —
      // safe to inject as HTML. Anything else (emoji override, or an
      // unrecognized value from an unexpected source) is set via textContent
      // below instead of interpolated into an HTML string, so it can never
      // be treated as markup.
      const isKnownIconName = !!iconName && iconName.length > 2 && iconName in ICON_MAP;
      const iconSpan = document.createElement('span');
      iconSpan.setAttribute('data-mention-icon', '1');
      iconSpan.setAttribute('contenteditable', 'false');
      iconSpan.className = 'inline-flex items-center shrink-0 pointer-events-none';

      if (isKnownIconName) {
        const IconComp = getEntityIcon(iconName);
        iconSpan.innerHTML = renderToStaticMarkup(<IconComp className="w-3.5 h-3.5 opacity-60 shrink-0" />);
      } else if (iconName) {
        const emojiSpan = document.createElement('span');
        emojiSpan.className = 'font-emoji text-[12px] leading-none text-center';
        emojiSpan.textContent = iconName; // safe: never parsed as HTML
        iconSpan.appendChild(emojiSpan);
      } else {
        const FallbackIcon = resolvedType === 'workspace'
          ? getEntityIcon('Box')
          : resolvedType === 'folder'
          ? getEntityIcon('Folder')
          : resolvedType === 'canvas'
          ? getEntityIcon('Frame')
          : getEntityIcon('FileText');
        iconSpan.innerHTML = renderToStaticMarkup(<FallbackIcon className="w-3.5 h-3.5 opacity-60 shrink-0" />);
      }
      anchor.insertBefore(iconSpan, anchor.firstChild);
    });
  }, [block.content, entities, spaces]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (slashMenuOpen && (e.key === 'Enter' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;
    if (e.key === 'Enter') {
      if (e.shiftKey) return;

      // Check for inline button shortcuts first
      if (contentRef.current) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          const node = range.startContainer;
          const offset = range.startOffset;
          if (node.nodeType === Node.TEXT_NODE) {
            const txt = node.textContent || "";
            const before = txt.substring(0, offset);
            if (before.endsWith('/button') || before.endsWith('/link')) {
              const trigLength = before.endsWith('/button') ? 7 : 5;
              e.preventDefault();
              range.setStart(node, offset - trigLength);
              range.setEnd(node, offset);
              sel.removeAllRanges();
              sel.addRange(range);
              range.deleteContents();

              const a = document.createElement('a');
              const url = '';
              const label = '';
              a.href = '#';
              a.className = 'inline-link-btn px-2 py-0.5 mx-1 inline-flex items-center gap-1.5 bg-panel hover:bg-[var(--bone-5)] rounded-full text-[11px] font-bold font-sans text-[var(--bone-70)] hover:text-[var(--bone-100)] no-underline select-none border border-[var(--bone-10)] align-baseline';
              a.setAttribute('contenteditable', 'false');
              a.setAttribute('data-url', url);
              a.setAttribute('data-label', label);

              const faviconHtml = `<span class="w-3.5 h-3.5 flex items-center justify-center shrink-0 overflow-hidden pointer-events-none"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-link w-3 h-3 text-[var(--bone-100)] opacity-60 shrink-0 pointer-events-none"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg></span>`;
              a.innerHTML = `${faviconHtml}<span class="max-w-[120px] truncate font-medium pointer-events-none">${label}</span>`;

              range.insertNode(a);

              const space = document.createTextNode('\u00A0');
              range.setStartAfter(a);
              range.collapse(true);
              range.insertNode(space);

              range.setStartAfter(space);
              range.collapse(true);
              sel.removeAllRanges();
              sel.addRange(range);

              onUpdate(block.id, { content: contentRef.current.innerHTML });
              return;
            }
          }
        }
      }

      // Plain Enter = new item / new block below
      e.preventDefault();
      const isListLike = isList || isChecklist;
      const contentText = contentRef.current?.textContent ?? '';

      // Empty list item → escape list (convert to plain text, no new block)
      if (isListLike && !contentText.trim()) {
        onUpdate(block.id, { type: 'text', content: '' });
        return;
      }

      // List item with children → insert new item as first child
      const hasChildren = !!(block.children && block.children.length > 0);
      if (isListLike && hasChildren) {
        onInsertAfter(block.id, block.type, false, true);
        return;
      }

      // New block: same list type if on a list, else plain text
      onInsertAfter(block.id, isListLike ? block.type : 'text');
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        onUnindent(block.id);
      } else {
        onIndent(block.id);
      }
      return;
    }

    if (e.key === 'Backspace') {
      const domText = contentRef.current?.textContent ?? '';
      const isEmpty = !domText.trim();
      const isListLikeForBackspace = isList || isChecklist;

      if (isEmpty) {
        e.preventDefault();
        if (isListLikeForBackspace && depth > 0) {
          // Nested empty list item: unindent back to parent level
          onUnindent(block.id);
        } else if (isListLikeForBackspace) {
          // Top-level empty list item: convert to plain text
          onUpdate(block.id, { type: 'text', content: '' });
        } else if (index > 0) {
          onDelete(block.id);
        }
        return;
      }
    }


    if (e.key === ' ' && contentRef.current) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        const node = range.startContainer;
        const offset = range.startOffset;
        if (node.nodeType === Node.TEXT_NODE) {
          const txt = node.textContent || "";
          const before = txt.substring(0, offset);

          // Check for inline button shortcut on Space press
          if (before.endsWith('/button') || before.endsWith('/link')) {
            const trigLength = before.endsWith('/button') ? 7 : 5;
            e.preventDefault();
            range.setStart(node, offset - trigLength);
            range.setEnd(node, offset);
            sel.removeAllRanges();
            sel.addRange(range);
            range.deleteContents();

            const a = document.createElement('a');
            const url = '';
            const label = '';
            a.href = '#';
            a.className = 'inline-link-btn px-2 py-0.5 mx-1 inline-flex items-center gap-1.5 bg-panel hover:bg-[var(--bone-5)] rounded-full text-[11px] font-bold font-sans text-[var(--bone-70)] hover:text-[var(--bone-100)] no-underline select-none border border-[var(--bone-10)] align-baseline';
            a.setAttribute('contenteditable', 'false');
            a.setAttribute('data-url', url);
            a.setAttribute('data-label', label);

            const faviconHtml = `<span class="w-3.5 h-3.5 flex items-center justify-center shrink-0 overflow-hidden pointer-events-none"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-link w-3 h-3 text-[var(--bone-100)] opacity-60 shrink-0 pointer-events-none"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg></span>`;
            a.innerHTML = `${faviconHtml}<span class="max-w-[120px] truncate font-medium pointer-events-none">${label}</span>`;

            range.insertNode(a);

            const space = document.createTextNode('\u00A0');
            range.setStartAfter(a);
            range.collapse(true);
            range.insertNode(space);

            range.setStartAfter(space);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);

            onUpdate(block.id, { content: contentRef.current.innerHTML });
            return;
          }

          const shortcuts: Record<string, string> = {
            '-->': '⟶', '->': '→', '==>': '⇒',
            '<--': '⟵', '<-': '←', '<==': '⇐',
            '<->': '↔', '/arrowdown': '↓', '/arrowup': '↑',
            '/arrowright': '→', '/arrowleft': '←'
          };
          for (const [trig, repl] of Object.entries(shortcuts)) {
            if (before.endsWith(trig)) {
              e.preventDefault();
              range.setStart(node, offset - trig.length);
              range.setEnd(node, offset);
              sel.removeAllRanges();
              sel.addRange(range);
              document.execCommand('insertText', false, repl + ' ');
              return;
            }
          }
        }
      }

      const text = contentRef.current.textContent ?? '';

      // Markdown shortcuts RELOCATED to NoteEditor's handleHostKeyDown.
    }

    // "/" slash-menu trigger RELOCATED to NoteEditor's handleHostKeyDown.
    // This per-block onKeyDown never fires once the container became the
    // single contentEditable host (native keydown targets the host, i.e.
    // document.activeElement — see handleHostBeforeInput's comment for the
    // fuller explanation of why per-block handlers are dead here). Left
    // this comment as the pattern reference for relocating the rest of
    // this function's logic (markdown shortcuts, Enter, Tab, Backspace).
  }, [block.id, block.type, block.children, index, depth, isList, isChecklist, onInsertAfter, onDelete, onUpdate, onSlash, onIndent, onUnindent, slashMenuOpen]);

  // Opens a flowr:<type>:<id> entity reference in-app instead of trying to
  // navigate a fake URL. Shared by the plain click handler below and the
  // hover popup's OPEN button. Returns true if it handled the href (i.e. it
  // was a flowr: link), false otherwise so callers can fall through to
  // their normal behavior.
  const openFlowrMention = useCallback((href: string): boolean => {
    if (!href.startsWith('flowr:')) return false;
    const parts = href.split(':');
    const type = parts[1];
    const id = parts.slice(2).join(':');
    if (!type || !id) return true;
    const store = useStore.getState();
    if (type === 'workspace' && store.spaces.some((s: any) => s.id === id)) {
      store.setActiveSpaceId(id);
    } else {
      store.addTab(id);
    }
    return true;
  }, []);

  const handleContentClick = useCallback((e: React.MouseEvent) => {
    if (isDraggingGlobal) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const target = e.target as HTMLElement;
    const anchor = target.closest('a');
    if (anchor) {
      e.preventDefault();
      e.stopPropagation();
      // Mention pills keep the real target in data-mention-ref (href is "#"
      // so the browser's native status-bar preview never shows the raw
      // flowr: id). Notes saved before this existed still have the id in
      // href — fall back to it so those pills keep opening correctly.
      const mentionRef = anchor.getAttribute('data-mention-ref') || anchor.getAttribute('href') || '';
      if (openFlowrMention(mentionRef)) return;
      window.open(anchor.href, '_blank', 'noopener,noreferrer');
    }
  }, [isDraggingGlobal, openFlowrMention]);

  const saveInlineLabel = useCallback((newLabel: string) => {
    if (!activeInlineBtn) return;
    const el = activeInlineBtn.element;
    el.setAttribute('data-label', newLabel);

    const labelSpan = el.querySelector('span:last-child');
    if (labelSpan) {
      labelSpan.textContent = newLabel;
    } else {
      el.textContent = newLabel;
    }

    if (contentRef.current) {
      const html = contentRef.current.innerHTML;
      lastTypedContent.current = html;
      onUpdate(block.id, { content: html });
    }

    setActiveInlineBtn(prev => prev ? { ...prev, label: newLabel } : null);
  }, [activeInlineBtn, block.id, onUpdate]);

  const saveInlineUrl = useCallback((newUrl: string) => {
    if (!activeInlineBtn) return;
    const el = activeInlineBtn.element;

    let formattedUrl = newUrl;
    if (newUrl && !newUrl.startsWith('http://') && !newUrl.startsWith('https://')) {
      formattedUrl = 'https://' + newUrl;
    }

    el.setAttribute('href', formattedUrl);
    el.setAttribute('data-url', formattedUrl);

    let faviconUrl = '';
    try {
      faviconUrl = `https://www.google.com/s2/favicons?domain=${getHostname(formattedUrl)}&sz=32`;
    } catch (e) { }

    const iconSpan = el.querySelector('span:first-child');
    if (iconSpan) {
      if (faviconUrl) {
        iconSpan.innerHTML = `<img src="${faviconUrl}" class="w-3 h-3 object-contain select-none opacity-80" alt="" />`;
      } else {
        iconSpan.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-link w-3 h-3 text-[var(--bone-100)] opacity-60 shrink-0 pointer-events-none"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>`;
      }
    }

    if (contentRef.current) {
      const html = contentRef.current.innerHTML;
      lastTypedContent.current = html;
      onUpdate(block.id, { content: html });
    }

    setActiveInlineBtn(prev => prev ? { ...prev, url: formattedUrl } : null);
  }, [activeInlineBtn, block.id, onUpdate]);

  const deleteInlineButton = useCallback(() => {
    if (!activeInlineBtn) return;
    const el = activeInlineBtn.element;
    if (activeInlineBtn.isStandardLink) {
      // Unlink: replace anchor with its children text nodes
      const parent = el.parentNode;
      if (parent) {
        while (el.firstChild) {
          parent.insertBefore(el.firstChild, el);
        }
        el.remove();
      }
    } else {
      el.remove();
    }
    if (contentRef.current) {
      const html = contentRef.current.innerHTML;
      lastTypedContent.current = html;
      onUpdate(block.id, { content: html });
    }
    setActiveInlineBtn(null);
  }, [activeInlineBtn, block.id, onUpdate]);

  const renderInlineLinkPopover = () => {
    const blockRect = elementRef.current?.getBoundingClientRect();
    const triggerLeft = blockRect && activeInlineBtn ? activeInlineBtn.rect.left - blockRect.left : 0;
    const triggerTop = blockRect && activeInlineBtn ? activeInlineBtn.rect.top - blockRect.top : 0;
    const triggerWidth = activeInlineBtn ? activeInlineBtn.rect.width : 0;
    const triggerHeight = activeInlineBtn ? activeInlineBtn.rect.height : 0;

    return (
      <Popover
        open={!!activeInlineBtn}
        onOpenChange={(open) => {
          if (!open) {
            setActiveInlineBtn(null);
          }
        }}
      >
        <PopoverTrigger asChild>
          <div
            style={{
              position: 'absolute',
              left: triggerLeft,
              top: triggerTop,
              width: triggerWidth,
              height: triggerHeight,
              pointerEvents: 'none',
              zIndex: -1,
            }}
          />
        </PopoverTrigger>
        {activeInlineBtn && (
          <PopoverContent
            side="top"
            align="start"
            sideOffset={8}
            className="z-[500] w-[260px] p-2 bg-[var(--app-panel)] border border-[var(--bone-12)] shadow-2xl backdrop-blur-2xl rounded-xl"
            onMouseEnter={handleInlineMouseEnter}
            onMouseLeave={handleInlineMouseLeave}
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
          >
            <div className="flex flex-col gap-2">
              {/* Section 1: Icon and Label */}
              {!activeInlineBtn.isStandardLink && (
                isEditingInlineLabel ? (
                  <div className="flex items-center justify-between w-full px-1.5 py-1 gap-2">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="w-5 h-5 flex items-center justify-center shrink-0 rounded-md bg-[var(--bone-5)]">
                        {activeInlineBtn.url ? (
                          <img
                            src={`https://www.google.com/s2/favicons?domain=${getHostname(activeInlineBtn.url)}&sz=32`}
                            alt=""
                            className="w-3.5 h-3.5 object-contain"
                            onError={(e) => {
                              const img = e.currentTarget;
                              img.style.display = 'none';
                              const fallback = img.parentElement?.querySelector('svg');
                              if (fallback) fallback.style.display = 'block';
                            }}
                          />
                        ) : null}
                        <LinkIcon className="w-3.5 h-3.5 text-[var(--bone-100)] opacity-60" style={{ display: activeInlineBtn.url ? 'none' : 'block' }} />
                      </span>
                      <input
                        type="text"
                        placeholder="Link Label"
                        className="bg-transparent border-none outline-none text-[11px] font-bold text-[var(--bone-100)] w-full p-0 border-b border-[var(--bone-12)] focus:border-[var(--bone-30)] font-sans"
                        value={inlineLabelInput}
                        onChange={(e) => setInlineLabelInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            saveInlineLabel(inlineLabelInput);
                            setIsEditingInlineLabel(false);
                          } else if (e.key === 'Escape') {
                            setInlineLabelInput(activeInlineBtn.label);
                            setIsEditingInlineLabel(false);
                          }
                        }}
                        autoFocus
                      />
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => {
                          saveInlineLabel(inlineLabelInput);
                          setIsEditingInlineLabel(false);
                        }}
                        className="w-5 h-5 flex items-center justify-center rounded hover:bg-[var(--bone-5)] text-green-500 hover:text-green-400 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => {
                          setInlineLabelInput(activeInlineBtn.label);
                          setIsEditingInlineLabel(false);
                        }}
                        className="w-5 h-5 flex items-center justify-center rounded hover:bg-[var(--bone-5)] text-red-500 hover:text-red-400 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between w-full px-1.5 py-1 group/inline-label">
                    <div
                      onClick={() => {
                        setIsEditingInlineLabel(true);
                        setIsEditingInlineUrl(false);
                      }}
                      className="flex items-center gap-2.5 min-w-0 cursor-pointer hover:opacity-80 transition-opacity"
                    >
                      <span className="w-5 h-5 flex items-center justify-center shrink-0 rounded-md bg-[var(--bone-5)]">
                        {activeInlineBtn.url ? (
                          <img
                            src={`https://www.google.com/s2/favicons?domain=${getHostname(activeInlineBtn.url)}&sz=32`}
                            alt=""
                            className="w-3.5 h-3.5 object-contain"
                            onError={(e) => {
                              const img = e.currentTarget;
                              img.style.display = 'none';
                              const fallback = img.parentElement?.querySelector('svg');
                              if (fallback) fallback.style.display = 'block';
                            }}
                          />
                        ) : null}
                        <LinkIcon className="w-3.5 h-3.5 text-[var(--bone-100)] opacity-60" style={{ display: activeInlineBtn.url ? 'none' : 'block' }} />
                      </span>
                      <span className="text-[11px] font-bold text-[var(--bone-100)] truncate max-w-[140px]">
                        {activeInlineBtn.label || 'Link Label'}
                      </span>
                    </div>
                    <button
                      onClick={() => {
                        setIsEditingInlineLabel(true);
                        setIsEditingInlineUrl(false);
                      }}
                      className="w-5 h-5 flex items-center justify-center rounded hover:bg-[var(--bone-5)] text-[var(--bone-100)] opacity-0 group-hover/inline-label:opacity-30 hover:!opacity-100 transition-all duration-150 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  </div>
                )
              )}

              {/* Section 2: URL Edit */}
              {isEditingInlineUrl ? (
                <div className="flex items-center justify-between w-full px-1.5 py-0.5 gap-2">
                  <input
                    type="text"
                    placeholder="Paste URL here..."
                    className="flex-1 bg-[var(--bone-5)] border border-[var(--bone-12)] focus:border-[var(--bone-30)] outline-none rounded-[6px] px-2 py-1 text-[11px] text-[var(--bone-100)] placeholder-[var(--bone-30)] font-sans"
                    value={inlineUrlInput}
                    onChange={(e) => setInlineUrlInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        saveInlineUrl(inlineUrlInput);
                        setIsEditingInlineUrl(false);
                      } else if (e.key === 'Escape') {
                        setInlineUrlInput(activeInlineBtn.url);
                        setIsEditingInlineUrl(false);
                      }
                    }}
                    autoFocus
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => {
                        saveInlineUrl(inlineUrlInput);
                        setIsEditingInlineUrl(false);
                      }}
                      className="w-5 h-5 flex items-center justify-center rounded hover:bg-[var(--bone-5)] text-green-500 hover:text-green-400 cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => {
                        setInlineUrlInput(activeInlineBtn.url);
                        setIsEditingInlineUrl(false);
                      }}
                      className="w-5 h-5 flex items-center justify-center rounded hover:bg-[var(--bone-5)] text-red-500 hover:text-red-400 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between w-full px-1.5 py-0.5 group/inline-url">
                  <span
                    onClick={() => {
                      setIsEditingInlineUrl(true);
                      setIsEditingInlineLabel(false);
                    }}
                    className="text-[10px] text-[var(--bone-40)] hover:text-[var(--bone-80)] cursor-pointer font-sans truncate max-w-[200px] transition-colors"
                  >
                    {activeInlineBtn.url || 'No URL set'}
                  </span>
                  <button
                    onClick={() => {
                      setIsEditingInlineUrl(true);
                      setIsEditingInlineLabel(false);
                    }}
                    className="w-5 h-5 flex items-center justify-center rounded hover:bg-[var(--bone-5)] text-[var(--bone-100)] opacity-0 group-hover/inline-url:opacity-30 hover:!opacity-100 transition-all duration-150 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Section 3: Copy, Open, and Delete buttons */}
              <div className="flex items-center gap-1 border-t border-[var(--bone-6)] pt-1.5 mt-0.5">
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (activeInlineBtn.url) {
                      navigator.clipboard.writeText(activeInlineBtn.url).then(() => {
                        setInlineCopied(true);
                        setTimeout(() => setInlineCopied(false), 2000);
                      });
                    }
                  }}
                  className={cn(
                    "flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md hover:bg-[var(--bone-5)] text-[var(--bone-100)] transition-colors cursor-pointer",
                    inlineCopied ? "opacity-100" : "opacity-35 hover:opacity-100"
                  )}
                >
                  {inlineCopied ? (
                    <Check className="w-3 h-3 text-green-500" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span className="text-[10px] font-bold uppercase tracking-wider">
                    {inlineCopied ? "COPIED" : "COPY"}
                  </span>
                </button>
                <div className="w-px h-3 bg-[var(--bone-6)]" />
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (activeInlineBtn.url) {
                      if (openFlowrMention(activeInlineBtn.url)) return;
                      window.open(activeInlineBtn.url, '_blank', 'noopener,noreferrer');
                    }
                  }}
                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md hover:bg-[var(--bone-5)] text-[var(--bone-100)] opacity-35 hover:opacity-100 transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3 h-3 shrink-0" />
                  <span className="text-[10px] font-bold uppercase tracking-wider">Open</span>
                </button>
                <div className="w-px h-3 bg-[var(--bone-6)]" />
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    deleteInlineButton();
                  }}
                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md hover:bg-[var(--bone-5)] text-red-500 hover:text-red-400 opacity-60 hover:opacity-100 transition-colors cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span className="text-[10px] font-bold uppercase tracking-wider">Delete</span>
                </button>
              </div>
            </div>
          </PopoverContent>
        )}
      </Popover>
    );
  };

  const isQuote = block.type === 'quote';
  const effectiveStyle = (isList || isChecklist) ? 'body' : block.style;
  const controlsProps = {
    blockId: block.id,
    menuOpen: menuOpen,
    onInsertAfter: onInsertAfter,
    onOpenMenu: onOpenMenu,
    onDragStart: onDragStart,
    isDragging: isDragOverlay,
    blockStyle: effectiveStyle,
    hasBgColor: !!block.bgColor,
    isFocused,
    isSelected,
    dragHandleRef,
    isDraggingGlobal,
    isReadOnly
  };

  // ─── Divider ──────────────────────────────────────────
  if (block.type === 'divider') {
    return (
      <div
        ref={elementRef}
        data-block-id={block.id}
        // Divider has no [data-block-content] — it's a pure visual rule, no
        // text. Without contentEditable={false} it silently inherited
        // editability from the single-editing-host container, so a click
        // could place a real caret inside it and native typing would write
        // into an untracked DOM node React never learns about.
        contentEditable={false}
        style={style}
        className={cn("editor-block group flex flex-col items-start relative px-1 before:absolute before:right-full before:top-[-4px] before:bottom-[-4px] before:w-16 before:content-['']")}
      >
        <BlockControls {...controlsProps} topOffset="2px" />
        <div className={cn(
          "flex items-center w-full py-4 relative group rounded-[var(--radius-medium)] transition-colors duration-0",

          isDragging && "bg-sidebar/80 rounded-[var(--radius-medium)]"
        )}>
          <div className="flex-1 h-px bg-[var(--bone-12)]" />
        </div>
        {closestEdge && (
          <div
            className={cn(
              "absolute left-0 right-0 h-[2px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-200 animate-in fade-in",
              closestEdge === 'top' ? 'top-[-1px]' : 'bottom-[-1px]'
            )}
          />
        )}
      </div>
    );
  }

  // ─── Table ────────────────────────────────────────────
  if (block.type === 'table') {
    return (
      <div
        ref={elementRef}
        data-block-id={block.id}
        style={{ ...style, ...colorStyle }}
        className={cn("editor-block group py-2 relative flex flex-col items-stretch before:absolute before:right-full before:top-[-4px] before:bottom-[-4px] before:w-16 before:content-['']")}
      >
        <BlockControls {...controlsProps} topOffset="8px" />
        <div className={cn(
          "relative w-full rounded-3xl transition-colors duration-0 group/table",

        )}>
          <TableBlock block={block} onUpdate={onUpdate} onContextMenu={handleContextMenu} isReadOnly={isReadOnly} />
        </div>
        {closestEdge && (
          <div
            className={cn(
              "absolute left-0 right-0 h-[2px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-200 animate-in fade-in",
              closestEdge === 'top' ? 'top-[-1px]' : 'bottom-[-1px]'
            )}
          />
        )}
        {renderInlineLinkPopover()}
      </div>
    );
  }

  // ─── Image / Video ────────────────────────────────────
  if (block.type === 'image' || block.type === 'video') {
    const alignVariant = block.align || 'left';
    const isEmpty = !block.mediaUrl && !block.mediaItems?.length;

    const [mediaMenu, setMediaMenu] = useState<{
      x: number;
      y: number;
      cellIndex: number;
      mediaUrl?: string;
      mediaType?: 'image' | 'video';
      hasDescription: boolean;
      isEmpty: boolean;
      isYouTube: boolean;
      isVideo: boolean;
    } | null>(null);
    const mediaMenuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
      if (!mediaMenu) return;
      const handleMousedown = (e: MouseEvent) => {
        if (mediaMenuRef.current && !mediaMenuRef.current.contains(e.target as Node)) {
          setMediaMenu(null);
        }
      };
      const handleKeydown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setMediaMenu(null);
      };
      document.addEventListener('mousedown', handleMousedown);
      document.addEventListener('keydown', handleKeydown);
      return () => {
        document.removeEventListener('mousedown', handleMousedown);
        document.removeEventListener('keydown', handleKeydown);
      };
    }, [mediaMenu]);

    const handleCellContextMenu = (e: React.MouseEvent, idx: number) => {
      e.preventDefault();
      e.stopPropagation();
      const cellItem = (block.mediaItems && block.mediaItems[idx]) || {};
      const info = getMediaInfo(cellItem.mediaUrl, cellItem.mediaType);
      const lower = (cellItem.mediaUrl || '').toLowerCase();
      const isYouTube = lower.includes('youtube.com') || lower.includes('youtu.be');

      let x = e.clientX;
      let y = e.clientY;
      const menuWidth = 210;
      const menuHeight = 220;
      if (x + menuWidth > window.innerWidth) x = Math.max(10, window.innerWidth - menuWidth - 10);
      if (y + menuHeight > window.innerHeight) y = Math.max(10, window.innerHeight - menuHeight - 10);

      setMediaMenu({
        x,
        y,
        cellIndex: idx,
        mediaUrl: cellItem.mediaUrl,
        mediaType: info.isVideo ? 'video' : 'image',
        hasDescription: openDesc.has('cell-' + idx),
        isEmpty: !cellItem.mediaUrl,
        isYouTube,
        isVideo: info.isVideo,
      });
    };

    const handleSingleContextMenu = (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const info = getMediaInfo(block.mediaUrl, block.mediaType);
      const lower = (block.mediaUrl || '').toLowerCase();
      const isYouTube = lower.includes('youtube.com') || lower.includes('youtu.be');
      const isEmptySingle = !block.mediaUrl && !block.mediaItems?.length;

      let x = e.clientX;
      let y = e.clientY;
      const menuWidth = 210;
      const menuHeight = 220;
      if (x + menuWidth > window.innerWidth) x = Math.max(10, window.innerWidth - menuWidth - 10);
      if (y + menuHeight > window.innerHeight) y = Math.max(10, window.innerHeight - menuHeight - 10);

      setMediaMenu({
        x,
        y,
        cellIndex: 0,
        mediaUrl: block.mediaUrl,
        mediaType: info.isVideo ? 'video' : 'image',
        hasDescription: openDesc.has('main'),
        isEmpty: isEmptySingle,
        isYouTube,
        isVideo: info.isVideo,
      });
    };

    const handleMenuCopy = async () => {
      if (!mediaMenu || !mediaMenu.mediaUrl) return;
      try {
        if (mediaMenu.mediaUrl.startsWith('data:image/')) {
          const res = await fetch(mediaMenu.mediaUrl);
          const blob = await res.blob();
          await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
        } else {
          await navigator.clipboard.writeText(mediaMenu.mediaUrl);
        }
      } catch {
        await navigator.clipboard.writeText(mediaMenu.mediaUrl);
      }
      setMediaMenu(null);
    };

    const handleMenuDelete = () => {
      if (!mediaMenu) return;
      if (block.mediaItems && block.mediaItems.length > 0) {
        const next = block.mediaItems.filter((_: unknown, i: number) => i !== mediaMenu.cellIndex);
        if (next.length < 2) {
          const remaining = next[0];
          const remInfo = getMediaInfo(remaining?.mediaUrl, remaining?.mediaType);
          onUpdate(block.id, {
            mediaItems: undefined,
            mediaUrl: remaining?.mediaUrl || '',
            mediaType: remInfo.isVideo ? 'video' : (remaining?.mediaType || 'image'),
            mediaCaption: remaining?.mediaCaption || ''
          });
        } else {
          onUpdate(block.id, { mediaItems: next });
        }
      } else {
        onDelete(block.id);
      }
      setMediaMenu(null);
    };

    const handleMenuCut = async () => {
      if (!mediaMenu) return;
      await handleMenuCopy();
      handleMenuDelete();
    };

    const handleMenuPaste = async () => {
      if (!mediaMenu) return;
      try {
        let pastedUrl = '';
        let pastedType: 'image' | 'video' = 'image';

        if (navigator.clipboard && navigator.clipboard.read) {
          const clipboardItems = await navigator.clipboard.read();
          for (const item of clipboardItems) {
            const imageType = item.types.find(t => t.startsWith('image/'));
            if (imageType) {
              const blob = await item.getType(imageType);
              pastedUrl = await new Promise<string>((resolve) => {
                const reader = new FileReader();
                reader.onload = (ev) => resolve(ev.target?.result as string || '');
                reader.readAsDataURL(blob);
              });
              pastedType = 'image';
              break;
            }
          }
        }

        if (!pastedUrl && navigator.clipboard && navigator.clipboard.readText) {
          const text = await navigator.clipboard.readText();
          const trimmed = text.trim();
          if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:')) {
            pastedUrl = trimmed;
            const isVid = trimmed.includes('youtube.com') || trimmed.includes('youtu.be') || trimmed.includes('vimeo.com') || trimmed.endsWith('.mp4') || trimmed.endsWith('.webm');
            pastedType = isVid ? 'video' : 'image';
          }
        }

        if (pastedUrl) {
          if (block.mediaItems && block.mediaItems.length > 0) {
            const nextItems = [...block.mediaItems];
            nextItems[mediaMenu.cellIndex] = {
              ...nextItems[mediaMenu.cellIndex],
              mediaUrl: pastedUrl,
              mediaType: pastedType,
            };
            onUpdate(block.id, { mediaItems: nextItems });
          } else {
            onUpdate(block.id, { mediaUrl: pastedUrl, type: pastedType });
          }
        }
      } catch (err) {
        console.warn('Menu paste failed:', err);
      }
      setMediaMenu(null);
    };

    const handleMenuToggleDesc = () => {
      if (!mediaMenu) return;
      if (block.mediaItems && block.mediaItems.length > 1) {
        toggleDesc('cell-' + mediaMenu.cellIndex);
      } else {
        toggleDesc('main');
      }
      setMediaMenu(null);
    };

    const renderMediaContextMenu = () => {
      if (!mediaMenu) return null;
      return (
        <div
          ref={mediaMenuRef}
          className="fixed z-[6000] popup-glass-small min-w-[180px] flex flex-col gap-[2px] p-1 select-none animate-in fade-in zoom-in-95 duration-100"
          style={{ left: mediaMenu.x, top: mediaMenu.y }}
          onMouseDown={(e) => e.stopPropagation()}
          contentEditable={false}
        >
          {!mediaMenu.isEmpty && (
            <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--bone-40)] flex items-center gap-1.5 select-none">
              {mediaMenu.isYouTube ? (
                <>
                  <Film strokeWidth={2} className="w-3.5 h-3.5 text-red-500 shrink-0" />
                  <span>YouTube Video</span>
                </>
              ) : mediaMenu.isVideo ? (
                <>
                  <Film strokeWidth={2} className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <span>Video</span>
                </>
              ) : (
                <>
                  <ImageIcon strokeWidth={2} className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Image</span>
                </>
              )}
            </div>
          )}
          {!mediaMenu.isEmpty && <div className="popup-divider" />}

          {!mediaMenu.isEmpty && (
            <button
              onClick={handleMenuCopy}
              className="popup-item group w-full flex items-center gap-2 px-3 py-[4px] text-sm cursor-pointer"
            >
              <div className="w-4 h-4 shrink-0 flex items-center justify-center">
                <Copy strokeWidth={2} className="w-4 h-4" />
              </div>
              <span className="flex-1 text-left font-medium tracking-wide">
                {mediaMenu.isYouTube ? 'Copy URL' : mediaMenu.isVideo ? 'Copy Video URL' : 'Copy Image'}
              </span>
            </button>
          )}

          {!mediaMenu.isEmpty && (
            <button
              onClick={handleMenuCut}
              className="popup-item group w-full flex items-center gap-2 px-3 py-[4px] text-sm cursor-pointer"
            >
              <div className="w-4 h-4 shrink-0 flex items-center justify-center">
                <Scissors strokeWidth={2} className="w-4 h-4" />
              </div>
              <span className="flex-1 text-left font-medium tracking-wide">Cut out</span>
            </button>
          )}

          <button
            onClick={handleMenuPaste}
            className="popup-item group w-full flex items-center gap-2 px-3 py-[4px] text-sm cursor-pointer"
          >
            <div className="w-4 h-4 shrink-0 flex items-center justify-center">
              <ClipboardPaste strokeWidth={2} className="w-4 h-4" />
            </div>
            <span className="flex-1 text-left font-medium tracking-wide">Paste</span>
          </button>

          {!mediaMenu.isEmpty && (
            <button
              onClick={handleMenuToggleDesc}
              className="popup-item group w-full flex items-center gap-2 px-3 py-[4px] text-sm cursor-pointer"
            >
              <div className="w-4 h-4 shrink-0 flex items-center justify-center">
                <FileText strokeWidth={2} className="w-4 h-4" />
              </div>
              <span className="flex-1 text-left font-medium tracking-wide">Description</span>
              {mediaMenu.hasDescription && (
                <Check strokeWidth={2} className="w-3.5 h-3.5 text-[var(--bone-70)] group-hover:text-[var(--bone-100)] shrink-0" />
              )}
            </button>
          )}

          <div className="popup-divider" />

          <button
            onClick={handleMenuDelete}
            className="popup-item group w-full flex items-center gap-2 px-3 py-[4px] text-sm cursor-pointer !text-danger hover:!bg-danger/10"
          >
            <div className="w-4 h-4 shrink-0 flex items-center justify-center">
              <Trash2 strokeWidth={2} className="w-4 h-4" />
            </div>
            <span className="flex-1 text-left font-medium tracking-wide">Delete</span>
          </button>
        </div>
      );
    };

    // ── Empty state: dashed drop-zone with click-to-choose ──
    if (isEmpty) {
      const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
          onUpdate(block.id, { mediaUrl: event.target?.result as string, type: file.type.startsWith('video/') ? 'video' : 'image' });
        };
        reader.readAsDataURL(file);
      };

      const handlePasteFromClipboard = async (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        try {
          if (navigator.clipboard && navigator.clipboard.read) {
            const items = await navigator.clipboard.read();
            for (const item of items) {
              const imageType = item.types.find(t => t.startsWith('image/'));
              if (imageType) {
                const blob = await item.getType(imageType);
                const reader = new FileReader();
                reader.onload = (ev) => {
                  if (ev.target?.result) {
                    onUpdate(block.id, { mediaUrl: ev.target.result as string, type: 'image' });
                  }
                };
                reader.readAsDataURL(blob);
                return;
              }
            }
          }
        } catch (_) {}

        try {
          if (navigator.clipboard && navigator.clipboard.readText) {
            const text = await navigator.clipboard.readText();
            const trimmed = text.trim();
            if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:')) {
              const isVid = trimmed.includes('youtube.com') || trimmed.includes('youtu.be') || trimmed.includes('vimeo.com') || trimmed.endsWith('.mp4') || trimmed.endsWith('.webm');
              onUpdate(block.id, { mediaUrl: trimmed, type: isVid ? 'video' : 'image' });
            }
          }
        } catch (_) {}
      };

      return (
        <div
          ref={elementRef}
          data-block-id={block.id}
          className={cn(
            "editor-block group py-2 relative flex flex-col items-stretch before:absolute before:right-full before:top-[-4px] before:bottom-[-4px] before:w-16 before:content-['']",
            alignVariant === 'center' && "items-center",
            alignVariant === 'right' && "items-end",
            alignVariant === 'left' && "items-start"
          )}
          style={{ ...style }}
        >
          <BlockControls {...controlsProps} topOffset="8px" />
          <div ref={singleMediaRef} onContextMenu={handleSingleContextMenu} className="relative w-full select-none" contentEditable={false} onMouseDown={(e) => e.preventDefault()}>
            <label className={cn(
              "relative w-full aspect-[3/1] rounded-3xl border border-[var(--bone-6)] bg-[var(--bone-3)] flex flex-col items-center justify-center gap-2 cursor-pointer hover:border-[var(--bone-12)] hover:bg-[var(--bone-5)] transition-colors select-none p-4",
              gridDropState?.highlightCellIdx === 0 && "border-[var(--brand-blue)] border-solid"
            )}>
              <input type="file" accept="image/*,video/*" className="sr-only" onChange={handleFilePick} />
              <ImageIcon strokeWidth={1.25} className="w-11 h-11 text-[var(--bone-100)] opacity-20 mb-1 select-none" />
              <span className="text-[13px] font-semibold text-[var(--bone-100)] opacity-40 select-none" onMouseDown={(e) => e.preventDefault()}>
                Click to choose, or drop an image or video
              </span>
              <button
                type="button"
                onClick={handlePasteFromClipboard}
                onMouseDown={(e) => e.stopPropagation()}
                className="mt-1 flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] bg-[var(--bone-5)] text-[var(--bone-70)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] text-xs font-medium cursor-pointer transition-all duration-200 ease-in-out select-none"
              >
                <ClipboardPaste strokeWidth={2} className="w-3.5 h-3.5" />
                Paste from clipboard
              </button>
            </label>
            <Tooltip content="Delete" position="top" delay={300}>
              <button
                contentEditable={false}
                onClick={(e) => { e.stopPropagation(); e.preventDefault(); onDelete(block.id); }}
                className="absolute top-2.5 right-3 px-2 py-1.5 rounded-md bg-[var(--bone-5)] text-[var(--bone-30)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] border border-[var(--bone-6)] transition-all opacity-0 group-hover:opacity-100 select-none cursor-pointer z-20 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
          </div>
          {closestEdge && (
            <div
              className={cn(
                "absolute left-0 right-0 h-[2px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-200 animate-in fade-in",
                closestEdge === 'top' ? 'top-[-1px]' : 'bottom-[-1px]'
              )}
            />
          )}
          {renderMediaContextMenu()}
        </div>
      );
    }

    // ── Multi-cell grid state (grew via strip) ──
    if (block.mediaItems && block.mediaItems.length > 1) {
      const items = block.mediaItems;
      const canAddCell = items.length < 4;

      const updateCell = (idx: number, patch: Partial<{ mediaUrl: string; mediaType?: 'image' | 'video'; mediaCaption?: string }>) => {
        const nextItems = items.map((it: { mediaUrl?: string; mediaType?: 'image' | 'video'; mediaCaption?: string }, i: number) => (i === idx ? { ...it, ...patch } : it));
        onUpdate(block.id, { mediaItems: nextItems });
      };

      const handleCellFilePick = (idx: number) => (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
          updateCell(idx, { mediaUrl: event.target?.result as string, mediaType: file.type.startsWith('video/') ? 'video' : 'image' });
        };
        reader.readAsDataURL(file);
      };

      return (
        <div
          ref={elementRef}
          data-block-id={block.id}
          className={cn(
            "editor-block group py-2 relative flex flex-col items-stretch before:absolute before:right-full before:top-[-4px] before:bottom-[-4px] before:w-16 before:content-['']",
            alignVariant === 'center' && "items-center",
            alignVariant === 'right' && "items-end",
            alignVariant === 'left' && "items-start"
          )}
          style={{ ...style }}
        >
          <BlockControls {...controlsProps} topOffset="8px" />
          <div
            ref={gridRef}
            className="relative group/grid flex gap-2 w-full items-stretch"
            contentEditable={false}
            onMouseDown={(e) => {
              // Only prevent default for non-draggable targets (empty cells, gaps).
              // preventDefault on mousedown kills native dragstart — filled cells
              // must be allowed to initiate their drag.
              if (!(e.target as HTMLElement).closest('[draggable="true"]')) {
                e.preventDefault();
              }
            }}
          >
            {items.map((item: { mediaUrl?: string; mediaType?: 'image' | 'video'; mediaCaption?: string }, idx: number) => (
              <MediaCell
                key={idx}
                item={item}
                idx={idx}
                blockId={block.id}
                items={items}
                isReadOnly={isReadOnly}
                isDragOverlay={isDragOverlay}
                onUpdate={onUpdate}
                toggleDesc={toggleDesc}
                openDesc={openDesc}
                handleCellFilePick={handleCellFilePick}
                canAddCell={canAddCell}
                gridDropState={gridDropState}
                setGridDropState={setGridDropState}
                updateCell={updateCell}
                isCellDragActive={isCellDragActive}
                onCellContextMenu={handleCellContextMenu}
              />
            ))}
            {canAddCell && (
              <button
                ref={addCellRef}
                contentEditable={false}
                onClick={() => onUpdate(block.id, { mediaItems: [...items, {}] })}
                className={cn(
                  "w-6 flex-shrink-0 opacity-0 group-hover/grid:opacity-100 flex flex-col items-center justify-center text-[10px] font-medium text-muted-foreground/40 hover:text-foreground hover:bg-[var(--bone-5)] rounded-[var(--radius-small)] transition-all [writing-mode:vertical-rl]",
                  isCellDragActive && "opacity-100",
                  gridDropState?.highlightAdd && "bg-[var(--brand-blue)] text-white opacity-100"
                )}
              >
                + Add Cell
              </button>
            )}
          </div>
          {closestEdge && (
            <div
              className={cn(
                "absolute left-0 right-0 h-[2px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-200 animate-in fade-in",
                closestEdge === 'top' ? 'top-[-1px]' : 'bottom-[-1px]'
              )}
            />
          )}
          {renderMediaContextMenu()}
        </div>
      );
    }

    // ── Filled single-cell state ──
    const isImage = block.type === 'image';
    let videoUrl = block.mediaUrl || '';
    let isEmbed = false;
    if (!isImage) {
      if (videoUrl.includes('youtube.com') || videoUrl.includes('youtu.be')) {
        isEmbed = true;
        const vid = videoUrl.includes('v=') ? videoUrl.split('v=')[1].split('&')[0] : videoUrl.split('/').pop();
        videoUrl = `https://www.youtube.com/embed/${vid}`;
      } else if (videoUrl.includes('vimeo.com')) {
        isEmbed = true;
        const vid = videoUrl.split('/').pop();
        videoUrl = `https://player.vimeo.com/embed/${vid}`;
      }
    }

    return (
      <div
        ref={elementRef}
        data-block-id={block.id}
        className={cn(
          "editor-block group py-2 relative flex flex-col items-stretch before:absolute before:right-full before:top-[-4px] before:bottom-[-4px] before:w-16 before:content-['']",
          alignVariant === 'center' && "items-center",
          alignVariant === 'right' && "items-end",
          alignVariant === 'left' && "items-start"
        )}
        style={{ ...style }}
      >
        <BlockControls {...controlsProps} topOffset="8px" />
        <div className="flex gap-2 w-full items-stretch cursor-default" contentEditable={false} onMouseDown={(e) => {
          // Only prevent default for non-draggable targets (empty cells, gaps).
          // preventDefault on mousedown kills native dragstart — filled cells
          // must be allowed to initiate their drag.
          if (!(e.target as HTMLElement).closest('[draggable="true"]')) {
            e.preventDefault();
          }
        }}>
          <div ref={singleMediaRef} onContextMenu={handleSingleContextMenu} className={cn(
              "relative rounded-3xl flex-1 min-w-0",
              isDraggingSingleSelf
                ? "bg-[var(--bone-12)] overflow-hidden"
                : "group/media border border-[var(--bone-5)] bg-[var(--bone-5)] cursor-grab active:cursor-grabbing"
            )}>
            <div className="absolute top-2.5 right-3 z-20 flex items-center gap-1 opacity-0 group-hover/media:opacity-100 transition-all select-none">
              <Tooltip content="Description" position="top" delay={300}>
                <button
                  contentEditable={false}
                  onClick={(e) => { e.stopPropagation(); e.preventDefault(); toggleDesc('main'); }}
                  className="px-2 py-1.5 rounded-md bg-[var(--bone-5)] text-[var(--bone-30)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] border border-[var(--bone-6)] transition-all cursor-pointer flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <Tooltip content="Delete" position="top" delay={300}>
                <button
                  contentEditable={false}
                  onClick={(e) => { e.stopPropagation(); e.preventDefault(); onDelete(block.id); }}
                  className="px-2 py-1.5 rounded-md bg-[var(--bone-5)] text-[var(--bone-30)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] border border-[var(--bone-6)] transition-all cursor-pointer flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            </div>
            <div className={cn("overflow-hidden rounded-3xl select-none", isDraggingSingleSelf && "invisible")}>
              {(isOffline || networkError) ? (
                <div className="w-full aspect-video bg-[var(--bone-3)] flex flex-col items-center justify-center text-center p-4">
                  <WifiOff strokeWidth={1.25} className="w-8 h-8 text-[var(--bone-100)] opacity-20 mb-3" />
                  <span className="text-sm text-[var(--bone-100)] opacity-40 font-semibold">Network Error</span>
                  <span className="text-xs text-[var(--bone-100)] opacity-30 mt-1 max-w-[60%] leading-tight text-balance">Could not reach the server. Please check your connection or the link.</span>
                </div>
              ) : isImage ? (
                mediaError ? (
                  <div className="w-full aspect-video bg-[var(--bone-3)] flex flex-col items-center justify-center text-center p-4">
                    <ImageOff strokeWidth={1.25} className="w-8 h-8 text-[var(--bone-100)] opacity-20 mb-3" />
                    <span className="text-sm text-[var(--bone-100)] opacity-40 font-semibold">Image Unavailable</span>
                    <span className="text-xs text-[var(--bone-100)] opacity-30 mt-1 max-w-[60%] leading-tight text-balance">The link might be broken.</span>
                  </div>
                ) : (
                  <img src={block.mediaUrl} alt={block.mediaCaption || 'Image'} draggable={false} className="w-full h-auto object-cover select-none" onError={() => setMediaError(true)} />
                )
              ) : (
                <div className="aspect-video bg-black/40 flex items-center justify-center select-none">
                  {isEmbed ? (
                    <iframe src={videoUrl} className="w-full h-full border-none select-none" allowFullScreen />
                  ) : mediaError ? (
                    <div className="w-full h-full bg-[var(--bone-3)] flex flex-col items-center justify-center text-center p-4">
                      <FileWarning strokeWidth={1.25} className="w-8 h-8 text-[var(--bone-100)] opacity-20 mb-3" />
                      <span className="text-sm text-[var(--bone-100)] opacity-40 font-semibold">Video Unavailable</span>
                      <span className="text-xs text-[var(--bone-100)] opacity-30 mt-1 max-w-[60%] leading-tight text-balance">The link might be broken.</span>
                    </div>
                  ) : (
                    <video src={videoUrl} controls draggable={false} className="w-full h-full select-none" onError={() => setMediaError(true)} />
                  )}
                </div>
              )}
              {openDesc.has('main') && (
                <input type="text" placeholder="Add a description..." value={captionDraft ?? (block.mediaCaption || '')} onChange={(e) => commitCaption(e.target.value)} className="w-full bg-[var(--bone-3)] backdrop-blur-md px-5 py-3 text-[11px] font-medium text-muted-foreground/40 outline-none border-t border-[var(--bone-5)] focus:text-foreground/80 placeholder:opacity-20" />
              )}
            </div>
            {singleDropEdge === 'left' && (
              <div className="absolute left-[-1px] top-0 bottom-0 w-[2px] bg-[var(--brand-blue)] rounded-full z-50 pointer-events-none" />
            )}
            {singleDropEdge === 'right' && (
              <div className="absolute right-[-5px] top-0 bottom-0 w-[2px] bg-[var(--brand-blue)] rounded-full z-50 pointer-events-none" />
            )}
          </div>
          {/* "+ Add Media" strip — click to grow into a grid */}
          <button
            ref={addCellRef}
            contentEditable={false}
            onClick={() => {
              const info = getMediaInfo(block.mediaUrl, block.mediaType);
              onUpdate(block.id, {
                mediaItems: [{ mediaUrl: block.mediaUrl, mediaType: info.isVideo ? 'video' : (block.mediaType || 'image'), mediaCaption: block.mediaCaption || '' }, {}]
              });
            }}
            className={cn(
              "w-6 flex-shrink-0 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center text-[10px] font-medium text-muted-foreground/40 hover:text-foreground hover:bg-[var(--bone-5)] rounded-[var(--radius-small)] transition-all [writing-mode:vertical-rl]",
              isCellDragActive && "opacity-100",
              gridDropState?.highlightAdd && "bg-[var(--brand-blue)] text-white opacity-100"
            )}
          >
            + Add Cell
          </button>
        </div>
        {closestEdge && (
          <div
            className={cn(
              "absolute left-0 right-0 h-[2px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-200 animate-in fade-in",
              closestEdge === 'top' ? 'top-[-1px]' : 'bottom-[-1px]'
            )}
          />
        )}
        {renderMediaContextMenu()}
      </div>
    );
  }

  // ─── Link Block ───────────────────────────────────────
  if (block.type === 'link') {
    let faviconUrl = '';
    try {
      if (block.linkUrl) faviconUrl = `https://www.google.com/s2/favicons?domain=${getHostname(block.linkUrl)}&sz=32`;
    } catch (e) { }

    return (
      <div
        ref={elementRef}
        data-block-id={block.id}
        style={{ ...style, ...colorStyle }}
        className={cn("editor-block group py-1.5 relative flex flex-col items-start before:absolute before:right-full before:top-[-4px] before:bottom-[-4px] before:w-16 before:content-['']")}
      >
        <BlockControls {...controlsProps} topOffset="6px" />
        <div className="flex items-center ml-4 relative z-10">
          <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
            <PopoverTrigger asChild>
              <a
                href={block.linkUrl || '#'}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (block.linkUrl) {
                    window.open(block.linkUrl, '_blank', 'noopener,noreferrer');
                  }
                }}
                target="_blank"
                rel="noopener noreferrer"
                onMouseEnter={handleLinkMouseEnter}
                onMouseLeave={handleLinkMouseLeave}
                className="link-block-btn inline-flex items-center gap-1.5 px-2 py-1 bg-[var(--bone-5)] hover:bg-[var(--bone-10)] rounded-full text-[11px] font-bold font-sans text-[var(--bone-70)] hover:text-[var(--bone-100)] no-underline transition-all duration-200 select-none border border-[var(--bone-10)]"
              >
                {faviconUrl ? (
                  <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 overflow-hidden rounded-[4px]">
                    <img src={faviconUrl} className="w-3 h-3 object-contain select-none opacity-80" alt="" />
                  </span>
                ) : (
                  <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 overflow-hidden">
                    <LinkIcon className="w-3 h-3 text-[var(--bone-100)] opacity-60 shrink-0" />
                  </span>
                )}
                <span className="min-w-[40px] font-medium truncate max-w-[120px]">
                  {block.content || 'Link Label'}
                </span>
              </a>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="start"
              sideOffset={8}
              className="z-[500] w-[260px] p-2 bg-[var(--app-panel)] border border-[var(--bone-12)] shadow-2xl backdrop-blur-2xl rounded-xl"
              onMouseEnter={handleLinkMouseEnter}
              onMouseLeave={handleLinkMouseLeave}
            >
              <div className="flex flex-col gap-2">
                {/* Section 1: Icon and Label */}
                {isEditingLabel ? (
                  <div className="flex items-center justify-between w-full px-1.5 py-1 gap-2">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {faviconUrl ? (
                        <span className="w-5 h-5 flex items-center justify-center shrink-0 rounded-md bg-[var(--bone-5)]">
                          <img src={faviconUrl} alt="" className="w-3.5 h-3.5 object-contain" />
                        </span>
                      ) : (
                        <span className="w-5 h-5 flex items-center justify-center shrink-0 rounded-md bg-[var(--bone-5)]">
                          <LinkIcon className="w-3.5 h-3.5 text-[var(--bone-100)] opacity-60" />
                        </span>
                      )}
                      <input
                        type="text"
                        placeholder="Link Label"
                        className="bg-transparent border-none outline-none text-[11px] font-bold text-[var(--bone-100)] w-full p-0 border-b border-[var(--bone-12)] focus:border-[var(--bone-30)] font-sans"
                        value={labelInput}
                        onChange={(e) => setLabelInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            onUpdate(block.id, { content: labelInput });
                            setIsEditingLabel(false);
                          } else if (e.key === 'Escape') {
                            setLabelInput(block.content || '');
                            setIsEditingLabel(false);
                          }
                        }}
                        autoFocus
                      />
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => {
                          onUpdate(block.id, { content: labelInput });
                          setIsEditingLabel(false);
                        }}
                        className="w-5 h-5 flex items-center justify-center rounded hover:bg-[var(--bone-5)] text-green-500 hover:text-green-400 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => {
                          setLabelInput(block.content || '');
                          setIsEditingLabel(false);
                        }}
                        className="w-5 h-5 flex items-center justify-center rounded hover:bg-[var(--bone-5)] text-red-500 hover:text-red-400 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between w-full px-1.5 py-1 group/label">
                    <div
                      onClick={() => {
                        setIsEditingLabel(true);
                        setIsEditingUrl(false);
                      }}
                      className="flex items-center gap-2.5 min-w-0 cursor-pointer hover:opacity-80 transition-opacity"
                    >
                      {faviconUrl ? (
                        <span className="w-5 h-5 flex items-center justify-center shrink-0 rounded-md bg-[var(--bone-5)]">
                          <img src={faviconUrl} alt="" className="w-3.5 h-3.5 object-contain" />
                        </span>
                      ) : (
                        <span className="w-5 h-5 flex items-center justify-center shrink-0 rounded-md bg-[var(--bone-5)]">
                          <LinkIcon className="w-3.5 h-3.5 text-[var(--bone-100)] opacity-60" />
                        </span>
                      )}
                      <span className="text-[11px] font-bold text-[var(--bone-100)] truncate max-w-[140px]">
                        {block.content || 'Link Label'}
                      </span>
                    </div>
                    <button
                      onClick={() => {
                        setIsEditingLabel(true);
                        setIsEditingUrl(false);
                      }}
                      className="w-5 h-5 flex items-center justify-center rounded hover:bg-[var(--bone-5)] text-[var(--bone-100)] opacity-0 group-hover/label:opacity-30 hover:!opacity-100 transition-all duration-150 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  </div>
                )}

                {/* Section 2: Input box to paste and edit URL */}
                {isEditingUrl ? (
                  <div className="flex items-center justify-between w-full px-1.5 py-0.5 gap-2">
                    <input
                      type="text"
                      placeholder="Paste URL here..."
                      className="flex-1 bg-[var(--bone-5)] border border-[var(--bone-12)] focus:border-[var(--bone-30)] outline-none rounded-none px-2 py-1 text-[11px] text-[var(--bone-100)] placeholder-[var(--bone-30)] font-sans"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          onUpdate(block.id, { linkUrl: urlInput });
                          setIsEditingUrl(false);
                        } else if (e.key === 'Escape') {
                          setUrlInput(block.linkUrl || '');
                          setIsEditingUrl(false);
                        }
                      }}
                      autoFocus
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => {
                          onUpdate(block.id, { linkUrl: urlInput });
                          setIsEditingUrl(false);
                        }}
                        className="w-5 h-5 flex items-center justify-center rounded hover:bg-[var(--bone-5)] text-green-500 hover:text-green-400 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => {
                          setUrlInput(block.linkUrl || '');
                          setIsEditingUrl(false);
                        }}
                        className="w-5 h-5 flex items-center justify-center rounded hover:bg-[var(--bone-5)] text-red-500 hover:text-red-400 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between w-full px-1.5 py-0.5 group/url">
                    <span
                      onClick={() => {
                        setIsEditingUrl(true);
                        setIsEditingLabel(false);
                      }}
                      className="text-[10px] text-[var(--bone-40)] hover:text-[var(--bone-80)] cursor-pointer font-sans truncate max-w-[200px] transition-colors"
                    >
                      {block.linkUrl || 'No URL set'}
                    </span>
                    <button
                      onClick={() => {
                        setIsEditingUrl(true);
                        setIsEditingLabel(false);
                      }}
                      className="w-5 h-5 flex items-center justify-center rounded hover:bg-[var(--bone-5)] text-[var(--bone-100)] opacity-0 group-hover/url:opacity-30 hover:!opacity-100 transition-all duration-150 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  </div>
                )}

                {/* Section 3: Copy and Open buttons */}
                <div className="flex items-center gap-1 border-t border-[var(--bone-6)] pt-1.5 mt-0.5">
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (block.linkUrl) {
                        navigator.clipboard.writeText(block.linkUrl).then(() => {
                          setCopied(true);
                          setTimeout(() => setCopied(false), 2000);
                        });
                      }
                    }}
                    className={cn(
                      "flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md hover:bg-[var(--bone-5)] text-[var(--bone-100)] transition-all cursor-pointer",
                      copied ? "opacity-100" : "opacity-35 hover:opacity-100"
                    )}
                  >
                    {copied ? (
                      <Check className="w-3 h-3 text-green-500" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span className="text-[10px] font-bold uppercase tracking-wider">
                      {copied ? "COPIED" : "COPY"}
                    </span>
                  </button>
                  <div className="w-px h-3 bg-[var(--bone-6)]" />
                  <a
                    href={block.linkUrl || '#'}
                    onClick={(e) => { if (!block.linkUrl) e.preventDefault(); }}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md hover:bg-[var(--bone-5)] text-[var(--bone-100)] opacity-35 hover:opacity-100 transition-all cursor-pointer no-underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span className="text-[10px] font-bold uppercase tracking-wider">Open</span>
                  </a>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
        {closestEdge && (
          <div
            className={cn(
              "absolute left-0 right-0 h-[2px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-200 animate-in fade-in",
              closestEdge === 'top' ? 'top-[-1px]' : 'bottom-[-1px]'
            )}
          />
        )}
      </div>
    );
  }

  // ─── Column / Columns ────────────────────────────────
  // REMOVED in 2026-07-25 refactor — columns/column block types no longer exist.
  // Existing persisted data is flattened at NoteEditor.tsx hydration via flattenColumns().

  if (isList || isChecklist) {
    return (
      <div
        ref={elementRef}
        data-block-id={block.id}
        className={cn(
          "editor-block group flex flex-col relative overflow-visible transition-all duration-0 py-0.5",
          "before:absolute before:right-full before:top-[-4px] before:bottom-[-4px] before:w-16 before:content-['']",
          isFocused && "focused",
          isSelected && "selected-block",
        )}
        style={{ ...style, fontFamily: 'var(--font-display)', letterSpacing: '-0.01em' }}
      >
        <BlockControls {...controlsProps} topOffset="8px" />
        <div className={cn(
          "flex-1 flex items-start w-full relative rounded-[var(--radius-medium)] pl-3 pr-1 py-1 transition-all duration-0",
          (!isSelected && !isReadOnly) && "group-hover:bg-[var(--bone-2)]"
        )}>
          <ListBlock
            block={block}
            listNumber={listNumber}
            onUpdate={onUpdate}
            onFocus={onFocus}
            isReadOnly={isReadOnly}
            onExitBottom={() => onInsertAfter(block.id, 'text')}
            onExitTop={() => {
              if (index > 0) {
                onUpdate(block.id, { type: 'text', content: '', children: undefined });
              } else {
                onUpdate(block.id, { type: 'text', content: '', children: undefined });
              }
            }}
            isDraggingGlobal={isDraggingGlobal}
            onMouseMove={handleContentMouseMove}
            onMouseLeave={handleInlineMouseLeave}
            onContextMenu={handleContextMenu}
          />
        </div>
        {closestEdge && (
          <div
            className={cn(
              "absolute left-0 right-0 h-[2px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-200 animate-in fade-in",
              closestEdge === 'top' ? 'top-[-1px]' : 'bottom-[-1px]'
            )}
          />
        )}
        {renderInlineLinkPopover()}
      </div>
    );
  }

  const blockRect = elementRef.current?.getBoundingClientRect();
  const triggerLeft = blockRect && activeInlineBtn ? activeInlineBtn.rect.left - blockRect.left : 0;
  const triggerTop = blockRect && activeInlineBtn ? activeInlineBtn.rect.top - blockRect.top : 0;

  const textTopOffset = effectiveStyle === 'mono' ? '20px' : (block.bgColor ? '10px' : '6px');

  return (
    <div
      ref={elementRef}
      data-block-id={block.id}
      className={cn(
        "editor-block group flex flex-col relative overflow-visible transition-all duration-0",
        effectiveStyle === 'mono' ? "py-2" : "py-0.5",
        "before:absolute before:right-full before:top-[-4px] before:bottom-[-4px] before:w-16 before:content-['']",
        isFocused && "focused",
        isSelected && "selected-block",
        isInsideColumn && ("rounded-[var(--radius-medium)] break-words min-h-[100px] column-container" + (!isReadOnly ? " hover:bg-hover/10" : "")),
        isInsideColumn && !block.content && "empty"
      )}
      style={{ ...style, fontFamily: 'var(--font-display)', letterSpacing: '-0.01em' }}
      onMouseDown={!isReadOnly ? () => onFocus?.(block.id) : undefined}
    >
      <BlockControls {...controlsProps} topOffset={textTopOffset} />
      <div
        className={cn(
          effectiveStyle === 'mono'
            ? "relative w-full rounded-3xl transition-colors duration-0"
            : "flex-1 flex items-start w-full relative min-h-[1.5em] transition-all duration-0 rounded-[var(--radius-medium)] pl-3 pr-1 py-1",
          (!isSelected && effectiveStyle !== 'mono' && !isReadOnly) && (isFocused ? "bg-[var(--bone-2)]" : "group-hover:bg-[var(--bone-2)]")
        )}
        style={{ ... (block.bgColor ? colorStyle : {}) }}
      >
        <div className="flex-1 flex items-start w-full min-h-[1.5em] h-full relative">
          {block.foldingEnabled && (
            <div
              contentEditable={false}
              className={cn(
                "mr-1.5 shrink-0 flex items-center justify-center cursor-pointer hover:bg-[var(--bone-10)] rounded transition-colors text-muted-foreground/40 hover:text-foreground",
                getLineHeightClass(effectiveStyle),
                isDraggingGlobal && "pointer-events-none"
              )}
              style={{ width: '20px' }}
              onClick={(e) => {
                e.stopPropagation();
                if (isDraggingGlobal) return;
                onUpdate(block.id, { isFolded: !block.isFolded });
              }}
            >
              {block.isFolded ? <ChevronRight strokeWidth={2} className="w-4 h-4" /> : <ChevronDown strokeWidth={2} className="w-4 h-4" />}
            </div>
          )}
          <div
            ref={contentRef}
            // The blocks container is the single contentEditable host (see
            // NoteEditor). A per-block contenteditable would be its own editing
            // host, and a native Selection cannot cross an editing-host
            // boundary — that is what made selection stop at block edges.
            contentEditable={undefined}
            // Marks the actual editable text node for NoteEditor's container-level
            // input handler: [data-block-id] is the block WRAPPER (also holds
            // BlockControls, fold chevron, etc.), not the editable text itself.
            data-block-content
            suppressContentEditableWarning
            spellCheck={effectiveStyle === 'mono' ? "false" : "true"}
            data-placeholder={getPlaceholder(effectiveStyle, block.type, isFocused)}
            className={cn(
              "flex-1 outline-none min-h-[1.5em] leading-[1.6]",
              !block.textColor && "text-bone-100",
              getStyleClasses(effectiveStyle),
              isQuote && "italic text-muted-foreground",
              block.checked && "text-muted-foreground",
            )}
            dir="ltr"
            style={{
              textAlign: block.align ?? 'left',
              direction: 'ltr',
              ...(block.checked ? {
                color: 'var(--bone-30)',
                textDecoration: 'line-through',
                textDecorationThickness: '1px',
                textDecorationColor: 'var(--bone-70)',
              } : {}),
            }}
            onInput={handleInput}
            onKeyDown={handleKeyDown}
            onClick={handleContentClick}
            onMouseMove={handleContentMouseMove}
            onContextMenu={handleContextMenu}
            onMouseLeave={handleInlineMouseLeave}
            onPaste={(e) => {
              // Clean paste for mono code blocks always, and enforce text only for normal blocks to strip external styling
              e.preventDefault();
              const text = e.clipboardData.getData('text/plain');
              document.execCommand('insertText', false, text);
            }}
          />
          {effectiveStyle === 'mono' && (
            <button
              contentEditable={false}
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                const text = contentRef.current?.textContent || '';
                navigator.clipboard.writeText(text);
              }}
              className="absolute top-2.5 right-3 px-2 py-1.5 rounded-md bg-[var(--bone-5)] text-[var(--bone-30)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] border border-[var(--bone-6)] transition-all opacity-0 group-hover:opacity-100 select-none cursor-pointer z-20 flex items-center gap-1.5"

            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
      {closestEdge && (
          <div
            className={cn(
              "absolute left-0 right-0 h-[2px] bg-[var(--brand-blue)] rounded-full pointer-events-none z-50 transition-all duration-200 animate-in fade-in",
              closestEdge === 'top' ? 'top-[-1px]' : 'bottom-[-1px]'
            )}
          />
      )}

      {/* Dynamic Popover for Inline Link Buttons */}
      {renderInlineLinkPopover()}
    </div>
  );
});

function getStyleClasses(style?: BlockStyle): string {
  switch (style) {
    case 'title': return 'text-[28px] font-semibold tracking-[-0.02em] font-display leading-snug text-bone-100';
    case 'heading': return 'text-[24px] font-semibold tracking-[-0.02em] font-display leading-snug text-bone-100';
    case 'subheading': return 'text-[20px] font-semibold tracking-[-0.02em] font-display text-bone-100 leading-snug';
    case 'mono': return 'font-mono text-[14px] bg-panel border border-[var(--bone-6)] rounded-3xl px-4 py-3 leading-relaxed overflow-x-auto whitespace-pre text-[var(--bone-100)] w-full';
    case 'body':
    default: return 'text-[16px] font-normal font-display leading-[1.6] tracking-[-0.02em] text-bone-100';
  }
}

function getLineHeightClass(style?: BlockStyle): string {
  switch (style) {
    case 'title':
    case 'heading':
    case 'subheading': return 'h-[1.3em]';
    case 'body':
    default: return 'h-[1.7em]';
  }
}

function getPlaceholder(style?: BlockStyle, type?: string, isFocused?: boolean): string {
  const isDefaultRow = (type === 'text' || !type) && (style === 'body' || !style);
  if (isDefaultRow) return isFocused ? "Type '/' for commands..." : "";
  if (type === 'checklist') return 'To-do...';
  if (type === 'quote') return 'Type a quote...';
  if (type === 'bulletList' || type === 'dashedList' || type === 'numberedList') return 'List item...';

  switch (style) {
    case 'title': return 'Title';
    case 'heading': return 'Heading';
    case 'subheading': return 'Subheading';
    case 'mono': return 'Code...';
    default: return "Type '/' for commands...";
  }
}

function hexToRgba(hex: string, alpha: number): string {
  if (hex.startsWith('var(')) return hex;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function getBlockColorStyle(block: EditorBlock): React.CSSProperties {
  const style: React.CSSProperties = {};
  if (block.textColor) {
    style.color = block.textColor;
  }
  if (block.bgColor) {
    style.backgroundColor = block.bgColor.startsWith('var(')
      ? 'color-mix(in srgb, var(--accent) 15%, transparent)'
      : hexToRgba(block.bgColor, 0.15);
    style.borderColor = block.bgColor.startsWith('var(')
      ? 'color-mix(in srgb, var(--accent) 15%, transparent)'
      : hexToRgba(block.bgColor, 0.15);
  }
  return style;
}

interface ControlsProps {
  blockId: string;
  menuOpen?: boolean;
  onInsertAfter: (afterId: string, forceType?: BlockType, openSlash?: boolean, inside?: boolean) => void;
  onOpenMenu: (id: string, position: { x: number; y: number }, shiftKey?: boolean, ctrlKey?: boolean) => void;
  isDragging?: boolean;
  variant?: 'standard' | 'section';
  blockStyle?: string;
  hasBgColor?: boolean;
  isFocused?: boolean;
  isSelected?: boolean;
  isDraggingGlobal?: boolean;
}

interface BlockControlsProps extends ControlsProps {
  onDragStart?: (id: string, e: React.DragEvent) => void;
  topOffset?: string;
  dragHandleRef?: React.RefObject<HTMLDivElement | null>;
  isReadOnly?: boolean;
}

function BlockControls({
  blockId,
  menuOpen,
  onInsertAfter,
  onOpenMenu,
  isDragging,
  onDragStart,
  blockStyle,
  hasBgColor,
  isFocused,
  isSelected,
  topOffset,
  dragHandleRef,
  isDraggingGlobal = false,
  isReadOnly = false
}: BlockControlsProps) {
  if (isReadOnly) return null;
  const markerBtnClass = "w-7 h-7 flex items-center justify-center rounded-sm hover:bg-[var(--bone-10)] text-muted-foreground opacity-40 hover:opacity-100 hover:text-[var(--bone-100)] transition-none";

  const handleGripClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (isDraggingGlobal) return;
    window.getSelection()?.removeAllRanges();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    // User requested left side popup. Setting X to left edge - estimate menu width (approx 210px). 
    // BlockOptionsMenu has internal bounding logic to keep it safe inside screen width.
    onOpenMenu(blockId, { x: rect.left - 218, y: rect.top }, e.shiftKey, e.ctrlKey || e.metaKey);
  };

  const heightClass = getLineHeightClass(blockStyle as BlockStyle);

  return (
    <div
      contentEditable={false}
      className={cn(
        "absolute right-full pr-[8px] flex items-start justify-center gap-1 select-none",
        heightClass,
        (menuOpen || isDragging || isFocused || isSelected) ? "opacity-100 visible" : "opacity-0 group-hover:opacity-100 hover:opacity-100 has-[:active]:opacity-100 transition-none",
        isDraggingGlobal && "pointer-events-none opacity-0 invisible"
      )}
      style={{
        width: 'auto',
        minWidth: '42px',
        top: topOffset ?? (hasBgColor ? '0.5rem' : '0'),
        zIndex: 101,
        height: heightClass ? undefined : '1.5em'
      }}
    >
      <Tooltip content="Add below" disabled={isDraggingGlobal}>
        <button onClick={() => onInsertAfter(blockId)} className={markerBtnClass} disabled={isDraggingGlobal}>
          <Plus strokeWidth={2} className="w-4 h-4" />
        </button>
      </Tooltip>

      <Tooltip content="Drag / Options" disabled={isDraggingGlobal}>
        <div
          ref={dragHandleRef}
          onClick={handleGripClick}
          onMouseDown={() => { window.getSelection()?.removeAllRanges(); }}
          onMouseUp={() => { window.getSelection()?.removeAllRanges(); }}
          className={cn(
            markerBtnClass,
            "cursor-grab active:cursor-grabbing",
            (menuOpen || isDragging) && "bg-[var(--bone-10)] text-[var(--bone-100)] opacity-100"
          )}
        >
          <GripVertical strokeWidth={2} className="w-4 h-4" />
        </div>
      </Tooltip>
    </div>
  );
}
