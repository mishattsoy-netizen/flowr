"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import { NodeSelection } from '@tiptap/pm/state';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { cn } from '@/lib/utils';

type MediaKind = 'image' | 'video' | 'mediaGrid';
const MEDIA_KINDS = new Set<string>(['image', 'video', 'mediaGrid']);

interface MediaRef {
  pos: number;
  node: ProseMirrorNode;
  dom: HTMLElement;
  kind: MediaKind;
}

interface MediaGeometry {
  ref: MediaRef;
  mediaEl: HTMLElement;
  rect: DOMRect;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PairTarget {
  pos: number;
  rect: Box;
  side: 'left' | 'right';
}

interface DragState {
  source: MediaRef;
  sourceRect: Box;
  lineY: number | null;
  lineLeft: number;
  lineWidth: number;
  pair: PairTarget | null;
}

interface ResizeDrag {
  pos: number;
  node: ProseMirrorNode;
  mediaEl: HTMLElement;
  startX: number;
  startWidth: number;
  contentWidth: number;
  lastWidth: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
const boxOf = (r: DOMRect): Box => ({ left: r.left, top: r.top, width: r.width, height: r.height });

function topMediaRefs(editor: Editor): MediaRef[] {
  const refs: MediaRef[] = [];
  let pos = 0;
  const { doc } = editor.state;
  for (let i = 0; i < doc.childCount; i++) {
    const node = doc.child(i);
    if (MEDIA_KINDS.has(node.type.name)) {
      const dom = editor.view.nodeDOM(pos);
      if (dom instanceof HTMLElement) {
        refs.push({ pos, node, dom, kind: node.type.name as MediaKind });
      }
    }
    pos += node.nodeSize;
  }
  return refs;
}

function mediaElementFor(ref: MediaRef): HTMLElement {
  if (ref.kind === 'mediaGrid') {
    return (ref.dom.querySelector('.flowr-media-grid') as HTMLElement | null) ?? ref.dom;
  }
  return (ref.dom.querySelector('img,video') as HTMLElement | null) ?? ref.dom;
}

function refFromElement(editor: Editor, el: Element): MediaRef | null {
  for (const ref of topMediaRefs(editor)) {
    if (ref.dom === el || ref.dom.contains(el) || el.contains(ref.dom)) return ref;
  }
  return null;
}

function selectedMediaRef(editor: Editor, refs: MediaRef[]): MediaRef | null {
  const sel = editor.state.selection;
  if (sel instanceof NodeSelection && MEDIA_KINDS.has(sel.node.type.name)) {
    return refs.find((ref) => ref.pos === sel.from) ?? null;
  }
  return null;
}

function DragGlyph() {
  return (
    <span className="flex flex-col items-center gap-[3px]" aria-hidden>
      <span className="h-[3px] w-[3px] rounded-full bg-current" />
      <span className="h-[3px] w-[3px] rounded-full bg-current" />
      <span className="h-[3px] w-[3px] rounded-full bg-current" />
    </span>
  );
}

export function MediaChrome({ editor }: { editor: Editor }) {
  const [geo, setGeo] = useState<MediaGeometry | null>(null);
  const [dragging, setDragging] = useState<DragState | null>(null);
  const [resizing, setResizing] = useState(false);

  const geoRef = useRef<MediaGeometry | null>(null);
  const hoverPosRef = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragActiveRef = useRef(false);
  const resizeDragRef = useRef<ResizeDrag | null>(null);
  const guideRef = useRef<HTMLDivElement | null>(null);
  const guideLabelRef = useRef<HTMLDivElement | null>(null);
  const cornerRef = useRef<HTMLDivElement | null>(null);

  const refresh = useCallback(() => {
    if (!editor.isEditable) {
      geoRef.current = null;
      setGeo(null);
      return;
    }
    const refs = topMediaRefs(editor);
    let active: MediaRef | null = null;
    const hp = hoverPosRef.current;
    if (hp != null) {
      const hovered = refs.find((ref) => ref.pos === hp && ref.dom.isConnected);
      if (hovered) active = hovered;
      else hoverPosRef.current = null;
    }
    if (!active) active = selectedMediaRef(editor, refs);
    if (!active) {
      geoRef.current = null;
      setGeo(null);
      return;
    }
    const mediaEl = mediaElementFor(active);
    const rect = mediaEl.getBoundingClientRect();
    const next = { ref: active, mediaEl, rect };
    geoRef.current = next;
    setGeo(next);
  }, [editor]);

  const beginResize = useCallback(
    (e: React.MouseEvent, geometry: MediaGeometry) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const { ref, mediaEl, rect } = geometry;
      editor.commands.setNodeSelection(ref.pos);
      const contentWidth = (editor.view.dom as HTMLElement).getBoundingClientRect().width || 1;
      resizeDragRef.current = {
        pos: ref.pos,
        node: ref.node,
        mediaEl,
        startX: e.clientX,
        startWidth: rect.width,
        contentWidth,
        lastWidth: rect.width,
      };
      setResizing(true);
      document.body.style.cursor = 'nwse-resize';
      document.body.style.userSelect = 'none';

      const positionGuide = (live: number, width: number) => {
        const drag = resizeDragRef.current;
        if (!drag) return;
        const liveRect = drag.mediaEl.getBoundingClientRect();
        if (guideRef.current) {
          guideRef.current.style.left = `${liveRect.right - 1}px`;
          guideRef.current.style.top = `${liveRect.top}px`;
          guideRef.current.style.height = `${liveRect.height}px`;
        }
        if (guideLabelRef.current) {
          guideLabelRef.current.textContent = `${Math.round(live)}%`;
          guideLabelRef.current.style.left = `${liveRect.right + 8}px`;
          guideLabelRef.current.style.top = `${liveRect.top + 6}px`;
        }
        if (cornerRef.current) {
          cornerRef.current.style.left = `${liveRect.right - 22}px`;
          cornerRef.current.style.top = `${liveRect.bottom - 22}px`;
        }
        drag.lastWidth = width;
      };
      positionGuide((rect.width / contentWidth) * 100, rect.width);

      const onMove = (ev: MouseEvent) => {
        const dragNow = resizeDragRef.current;
        if (!dragNow) return;
        const dx = ev.clientX - dragNow.startX;
        const raw = ((dragNow.startWidth + dx) / dragNow.contentWidth) * 100;
        const clamped = clamp(raw, 10, 100);
        const nearest = Math.round(clamped / 25) * 25;
        const magnetic = Math.abs(clamped - nearest) <= 4 ? nearest : clamped;
        const live = clamp(magnetic, 10, 100);
        dragNow.mediaEl.style.width = `${live}%`;
        positionGuide(live, (live / 100) * dragNow.contentWidth);
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        const drag = resizeDragRef.current;
        resizeDragRef.current = null;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        setResizing(false);
        if (!drag) return;
        const percent = (drag.lastWidth / drag.contentWidth) * 100;
        const step = clamp(Math.round(percent / 25), 1, 4);
        drag.mediaEl.style.width = '';
        const node = editor.state.doc.nodeAt(drag.pos);
        if (node && node.type.name === drag.node.type.name) {
          const tr = editor.state.tr.setNodeMarkup(drag.pos, undefined, {
            ...node.attrs,
            mediaWidth: step,
          });
          tr.setSelection(NodeSelection.create(tr.doc, drag.pos));
          editor.view.dispatch(tr);
        }
        requestAnimationFrame(refresh);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [editor, refresh],
  );

  const beginDrag = useCallback(
    (e: React.MouseEvent, geometry: MediaGeometry) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const source = geometry.ref;
      editor.commands.setNodeSelection(source.pos);
      const sourceRect = boxOf(geometry.rect);
      const startX = e.clientX;
      const startY = e.clientY;
      let active = false;
      let lastPair: PairTarget | null = null;
      let lastSlot: number | null = null;
      let lastPairRefs: MediaRef[] = [];

      const onMove = (ev: MouseEvent) => {
        if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
        if (!active) {
          active = true;
          dragActiveRef.current = true;
          document.body.style.cursor = 'grabbing';
          document.body.style.userSelect = 'none';
        }
        const refs = topMediaRefs(editor);
        lastPairRefs = refs;

        if (source.kind !== 'mediaGrid') {
          let best: { ref: MediaRef; rect: DOMRect; dist: number } | null = null;
          for (const ref of refs) {
            if (ref.pos === source.pos || ref.kind === 'mediaGrid') continue;
            const r = mediaElementFor(ref).getBoundingClientRect();
            if (ev.clientY < r.top || ev.clientY > r.bottom) continue;
            if (ev.clientX < r.left - 70 || ev.clientX > r.right + 70) continue;
            const dx = ev.clientX < r.left ? r.left - ev.clientX : ev.clientX > r.right ? ev.clientX - r.right : 0;
            const dist = dx + Math.abs(ev.clientY - (r.top + r.height / 2)) * 0.25;
            if (!best || dist < best.dist) best = { ref, rect: r, dist };
          }
          if (best) {
            lastPair = {
              pos: best.ref.pos,
              rect: boxOf(best.rect),
              side: ev.clientX < best.rect.left + best.rect.width / 2 ? 'left' : 'right',
            };
            lastSlot = null;
            setDragging({ source, sourceRect, lineY: null, lineLeft: 0, lineWidth: 0, pair: lastPair });
            return;
          }
        }

        lastPair = null;
        const { doc } = editor.state;
        const top: Array<{ node: ProseMirrorNode; offset: number }> = [];
        doc.forEach((node, offset) => top.push({ node, offset }));
        const remaining = top
          .filter((item) => item.offset !== source.pos)
          .map((item) => {
            const dom = editor.view.nodeDOM(item.offset);
            const el = dom instanceof HTMLElement ? dom : null;
            const rect = el ? el.getBoundingClientRect() : null;
            return { ...item, rect };
          });
        const edRect = editor.view.dom.getBoundingClientRect();
        let slot = remaining.length;
        let lineY = edRect.top;
        let foundRect = false;
        for (let k = 0; k < remaining.length; k++) {
          const r = remaining[k].rect;
          if (!r) continue;
          foundRect = true;
          if (ev.clientY < r.top + r.height / 2) {
            slot = k;
            lineY = r.top;
            break;
          }
          lineY = r.bottom;
        }
        if (!foundRect) lineY = edRect.top;
        lastSlot = slot;
        setDragging({
          source,
          sourceRect,
          lineY,
          lineLeft: edRect.left,
          lineWidth: edRect.width,
          pair: null,
        });
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        dragActiveRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        setDragging(null);
        if (!active) return;
        const { doc, schema } = editor.state;
        const top: Array<{ node: ProseMirrorNode; offset: number }> = [];
        doc.forEach((node, offset) => top.push({ node, offset }));
        const sourceIndex = top.findIndex((item) => item.offset === source.pos);
        if (sourceIndex < 0) return;

        if (lastPair) {
          const target = lastPairRefs.find((ref) => ref.pos === lastPair!.pos);
          const targetIndex = top.findIndex((item) => item.offset === lastPair!.pos);
          if (target && targetIndex >= 0) {
            const toItem = (node: ProseMirrorNode) =>
              schema.nodes.mediaItem.create(
                node.type.name === 'video'
                  ? { src: node.attrs.src, kind: 'video', caption: '' }
                  : { src: node.attrs.src, kind: 'image', caption: node.attrs.alt ?? '' },
              );
            const ordered =
              lastPair.side === 'left' ? [source.node, target.node] : [target.node, source.node];
            const grid = schema.nodes.mediaGrid.create({ mediaWidth: 2 }, ordered.map(toItem));
            const remaining = top
              .filter((item) => item.offset !== source.pos && item.offset !== lastPair!.pos)
              .map((item) => item.node);
            const insertIndex = top
              .slice(0, targetIndex)
              .filter((item) => item.offset !== source.pos && item.offset !== lastPair!.pos).length;
            const children = [...remaining];
            children.splice(insertIndex, 0, grid);
            const newDoc = doc.type.create(doc.attrs, children);
            let newPos = 0;
            for (let k = 0; k < insertIndex; k++) newPos += children[k].nodeSize;
            const tr = editor.state.tr.replaceWith(0, doc.content.size, newDoc);
            tr.setSelection(NodeSelection.create(tr.doc, newPos));
            hoverPosRef.current = null;
            editor.view.dispatch(tr.scrollIntoView());
            requestAnimationFrame(refresh);
            return;
          }
        }

        if (lastSlot === null || lastSlot === sourceIndex) {
          requestAnimationFrame(refresh);
          return;
        }
        const remaining = top
          .filter((item) => item.offset !== source.pos)
          .map((item) => item.node);
        const slot = clamp(lastSlot, 0, remaining.length);
        const children = [...remaining];
        children.splice(slot, 0, source.node);
        const newDoc = doc.type.create(doc.attrs, children);
        let newPos = 0;
        for (let k = 0; k < slot; k++) newPos += children[k].nodeSize;
        const tr = editor.state.tr.replaceWith(0, doc.content.size, newDoc);
        tr.setSelection(NodeSelection.create(tr.doc, newPos));
        hoverPosRef.current = null;
        editor.view.dispatch(tr.scrollIntoView());
        requestAnimationFrame(refresh);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [editor, refresh],
  );

  useEffect(() => {
    const dom = editor.view.dom as HTMLElement;
    let scrollIdleTimer: number | null = null;

    const onMove = (e: MouseEvent) => {
      if (resizeDragRef.current || dragActiveRef.current) return;
      const target = e.target as Element | null;
      if (!target) return;
      if (target.closest?.('[data-flowr-media-chrome]')) return;
      if (target instanceof Node && dom.contains(target)) {
        const ref = refFromElement(editor, target);
        if (ref) {
          if (hoverPosRef.current !== ref.pos) {
            hoverPosRef.current = ref.pos;
            refresh();
          }
          return;
        }
      }
      if (hoverPosRef.current != null) {
        hoverPosRef.current = null;
        refresh();
      }
    };

    const hideWhileScrolling = (e?: Event) => {
      const target = e?.target instanceof Element ? e.target : null;
      if (target && target !== document.documentElement) {
        const related = target.id === 'note-editor-container' || target.contains(dom) || dom.contains(target);
        if (!related) return;
      }
      const root = rootRef.current;
      if (root) {
        root.style.transition = 'none';
        root.style.opacity = '0';
        root.style.visibility = 'hidden';
      }
      if (scrollIdleTimer != null) window.clearTimeout(scrollIdleTimer);
      scrollIdleTimer = window.setTimeout(() => {
        scrollIdleTimer = null;
        refresh();
        const r = rootRef.current;
        if (r) {
          r.style.transition = '';
          r.style.opacity = '';
          r.style.visibility = '';
        }
      }, 140);
    };

    const onEditorChange = () => {
      if (!resizeDragRef.current) refresh();
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('scroll', hideWhileScrolling, true);
    window.addEventListener('resize', hideWhileScrolling);
    editor.on('transaction', onEditorChange);
    editor.on('selectionUpdate', onEditorChange);
    refresh();
    return () => {
      if (scrollIdleTimer != null) window.clearTimeout(scrollIdleTimer);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('scroll', hideWhileScrolling, true);
      window.removeEventListener('resize', hideWhileScrolling);
      editor.off('transaction', onEditorChange);
      editor.off('selectionUpdate', onEditorChange);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [editor, refresh]);

  if (!geo) return null;
  const { ref, rect } = geo;
  if (
    rect.bottom <= 0 ||
    rect.top >= window.innerHeight ||
    rect.right <= 0 ||
    rect.left >= window.innerWidth
  ) {
    return null;
  }

  const gripLeft = Math.max(2, rect.left - 26);
  const gripTop = clamp(rect.top + rect.height / 2 - 16, 2, window.innerHeight - 34);
  const isGrid = ref.kind === 'mediaGrid';

  return createPortal(
    <div
      data-flowr-media-chrome
      ref={rootRef}
      className="pointer-events-none fixed inset-0 z-[80] transition-opacity duration-150 ease-out"
    >
      {/* Dim the source block while dragging (fades all of its content toward the page bg). */}
      {dragging ? (
        <div
          className="pointer-events-none fixed"
          style={{
            left: dragging.sourceRect.left,
            top: dragging.sourceRect.top,
            width: dragging.sourceRect.width,
            height: dragging.sourceRect.height,
            background: 'var(--app-background)',
            opacity: 0.66,
          }}
        />
      ) : null}

      {/* Magnetic pair preview: snap outline around the target media. */}
      {dragging?.pair ? (
        <>
          <div
            className="pointer-events-none fixed"
            style={{
              left: dragging.pair.rect.left,
              top: dragging.pair.rect.top,
              width: dragging.pair.rect.width,
              height: dragging.pair.rect.height,
              background: 'rgba(77,163,255,0.07)',
              boxShadow: 'inset 0 0 0 1px rgba(77,163,255,0.55)',
            }}
          />
          <div
            className="pointer-events-none fixed z-[140] rounded-full bg-[#4DA3FF]"
            style={{
              left:
                dragging.pair.side === 'left'
                  ? dragging.pair.rect.left - 4
                  : dragging.pair.rect.left + dragging.pair.rect.width + 2,
              top: dragging.pair.rect.top,
              width: 2,
              height: dragging.pair.rect.height,
            }}
          />
        </>
      ) : null}

      {/* Vertical drop line while reordering. */}
      {dragging && !dragging.pair && dragging.lineY != null ? (
        <div
          data-flowr-media-drop-line
          className="pointer-events-none fixed z-[140] rounded-full bg-[#4DA3FF]"
          style={{
            left: dragging.lineLeft,
            top: dragging.lineY - 1,
            width: dragging.lineWidth,
            height: 2,
          }}
        />
      ) : null}

      {/* Resize magnetic guide + percentage (updated directly via refs while dragging). */}
      {resizing ? (
        <>
          <div
            ref={guideRef}
            className="pointer-events-none fixed z-[150] w-[2px] bg-[#4DA3FF]"
            style={{ left: rect.right - 1, top: rect.top, height: rect.height }}
          />
          <div
            ref={guideLabelRef}
            className="pointer-events-none fixed z-[150] rounded-[5px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--bone-70)]"
            style={{ left: rect.right + 8, top: rect.top + 6 }}
          >
            {Math.round((rect.width / (editor.view.dom as HTMLElement).getBoundingClientRect().width) * 100)}%
          </div>
        </>
      ) : null}

      {/* Drag grip (left side, outside the media). */}
      <div
        className="fixed"
        style={{ left: gripLeft, top: gripTop, pointerEvents: 'auto' }}
      >
        <button
          type="button"
          aria-label="Drag media"
          onMouseDown={(e) => beginDrag(e, geo)}
          className="group/media-handle flex h-8 w-7 cursor-grab items-center justify-center bg-transparent"
        >
          <span className="flex h-6 w-4 items-center justify-center rounded-[6px] border border-[var(--bone-10)] bg-[var(--surface-nested)] text-[var(--bone-60)] transition-colors duration-150 group-hover/media-handle:border-[var(--bone-15)] group-hover/media-handle:bg-[var(--surface-nested-hover)] group-hover/media-handle:text-[var(--bone-70)]">
            <DragGlyph />
          </span>
        </button>
      </div>

      {/* Resize corner handle at the bottom-right of single images/videos. */}
      {!isGrid ? (
        <div
          ref={cornerRef}
          data-flowr-media-resize-handle
          role="button"
          tabIndex={-1}
          aria-label="Resize media"
          className="group/media-resize fixed z-[95]"
          style={{
            left: rect.right - 22,
            top: rect.bottom - 22,
            width: 24,
            height: 24,
            pointerEvents: 'auto',
            cursor: 'nwse-resize',
          }}
          onMouseDown={(e) => beginResize(e, geo)}
        >
          <span
            className={cn(
              'pointer-events-none absolute bottom-[3px] right-[3px] h-[12px] w-[12px] rounded-br-[3px] transition-colors duration-150',
              resizing
                ? 'text-[#4DA3FF]'
                : 'text-[var(--bone-60)] group-hover/media-resize:text-[var(--bone-100)]',
            )}
            style={{
              borderRightWidth: 3,
              borderBottomWidth: 3,
              borderRightStyle: 'solid',
              borderBottomStyle: 'solid',
              borderColor: 'currentColor',
            }}
          />
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
