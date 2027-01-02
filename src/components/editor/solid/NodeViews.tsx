"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import {
  NodeViewContent,
  NodeViewWrapper,
  type NodeViewProps,
} from '@tiptap/react';
import { ChevronRight, FileText, ExternalLink, Trash2 } from 'lucide-react';
import { NodeSelection } from '@tiptap/pm/state';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { cn } from '@/lib/utils';
import { Tooltip } from '@/components/layout/Tooltip';
import { resolveMediaSrc } from '@/lib/note-editor/mediaSrc';
import { useStore } from '@/data/store';

const attrStr = (v: unknown) => (typeof v === 'string' ? v : '');

function headingLevel(node: NodeViewProps['node']): 1 | 2 | 3 {
  const lvl = Number(node.attrs.level);
  return lvl === 1 || lvl === 2 || lvl === 3 ? lvl : 1;
}

export function HeadingView(props: NodeViewProps) {
  const level = headingLevel(props.node);
  const collapsed = Boolean(props.node.attrs.collapsed);
  const typography =
    level === 1
      ? 'flowr-h1 text-[28px] leading-[1.22]'
      : level === 2
        ? 'flowr-h2 text-[22px] leading-[1.28]'
        : 'flowr-h3 text-[18px] leading-[1.35]';

  const toggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const next = !collapsed;
    props.updateAttributes({ collapsed: next });
    if (next) {
      const pos = props.getPos?.();
      if (typeof pos === 'number') {
        const end = pos + props.node.nodeSize - 1;
        props.editor.commands.setTextSelection(end);
      }
    }
  };

  return (
    <NodeViewWrapper
      as="div"
      className={cn('flowr-heading-row group/heading relative', collapsed && 'is-collapsed')}
      data-level={level}
      data-collapsed={collapsed ? 'true' : 'false'}
    >
      <span
        contentEditable={false}
        className={cn(
          'flowr-heading-arrow absolute -left-7 flex w-5 items-center justify-center opacity-0 transition-opacity duration-100',
          'group-hover/heading:opacity-100 focus-within:opacity-100',
          collapsed && 'opacity-70',
        )}
      >
        <Tooltip content={collapsed ? 'Expand section' : 'Collapse section'} ignoreSuppression>
          <button
            type="button"
            aria-label={collapsed ? 'Expand section' : 'Collapse section'}
            aria-expanded={!collapsed}
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggle}
            className="flex h-5 w-5 items-center justify-center rounded-[5px] text-[var(--bone-35)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
          >
            <ChevronRight
              strokeWidth={2.2}
              className={cn(
                'h-3.5 w-3.5 transition-transform duration-150 ease-out',
                !collapsed && 'rotate-90',
              )}
            />
          </button>
        </Tooltip>
      </span>
      {level === 1 ? (
        <NodeViewContent<'h1'> as="h1" className={cn('flowr-heading-content', typography)} />
      ) : level === 2 ? (
        <NodeViewContent<'h2'> as="h2" className={cn('flowr-heading-content', typography)} />
      ) : (
        <NodeViewContent<'h3'> as="h3" className={cn('flowr-heading-content', typography)} />
      )}
    </NodeViewWrapper>
  );
}

export function DividerView(props: NodeViewProps) {
  const lineRef = useRef<HTMLDivElement | null>(null);
  const remove = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = props.getPos?.();
    if (typeof pos === 'number') {
      props.editor
        .chain()
        .focus()
        .deleteRange({ from: pos, to: pos + props.node.nodeSize })
        .run();
    }
  };
  const selected = props.selected;

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const pos = props.getPos?.();
    if (typeof pos !== 'number') return;
    const editor = props.editor;
    editor.commands.setNodeSelection(pos);

    const draggedNode = editor.state.doc.nodeAt(pos);
    if (!draggedNode) return;
    if (!lineRef.current?.parentElement) return;
    let active = false;
    const startY = e.clientY;
    const guide = document.createElement('div');
    guide.style.cssText =
      'position:fixed;height:2px;background:#4DA3FF;border-radius:999px;z-index:200;pointer-events:none;display:none;';
    document.body.appendChild(guide);

    const resolveDrop = (clientY: number) => {
      const { doc } = editor.state;
      const top: Array<{ node: ProseMirrorNode; offset: number }> = [];
      doc.forEach((node, offset) => {
        top.push({ node, offset });
      });
      const draggedIndex = top.findIndex((item) => item.offset === pos);
      if (draggedIndex < 0) return null;
      const skipSpacer =
        top[draggedIndex + 1]?.node.type.name === 'paragraph' &&
        top[draggedIndex + 1]?.node.content.size === 0;
      const remaining = top
        .filter((_, index) => index !== draggedIndex && !(skipSpacer && index === draggedIndex + 1))
        .map((item) => {
          const dom = editor.view.nodeDOM(item.offset);
          const el = dom instanceof HTMLElement ? dom : (dom as Node | null)?.parentElement;
          const r = el ? el.getBoundingClientRect() : null;
          return { ...item, rect: r };
        })
        .filter((item) => item.rect);
      const edRect = editor.view.dom.getBoundingClientRect();
      let slot = remaining.length;
      let lineY = remaining.length ? remaining[remaining.length - 1].rect!.bottom : edRect.top;
      for (let k = 0; k < remaining.length; k++) {
        const r = remaining[k].rect!;
        if (clientY < r.top + r.height / 2) {
          slot = k;
          lineY = r.top;
          break;
        }
      }
      return { remaining, slot, lineY, edRect, draggedIndex };
    };

    const onMove = (ev: MouseEvent) => {
      if (!active && Math.abs(ev.clientY - startY) < 4) return;
      if (!active) {
        active = true;
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
        guide.style.display = 'block';
      }
      const drop = resolveDrop(ev.clientY);
      if (!drop) return;
      guide.style.left = `${drop.edRect.left}px`;
      guide.style.width = `${drop.edRect.width}px`;
      guide.style.top = `${drop.lineY - 1}px`;
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      guide.remove();
      if (!active) return;
      const drop = resolveDrop(ev.clientY);
      if (!drop || drop.slot === drop.draggedIndex) return;
      const children: ProseMirrorNode[] = drop.remaining.map((item) => item.node);
      children.splice(drop.slot, 0, draggedNode);
      const { doc, tr } = editor.state;
      const newDoc = doc.type.create(doc.attrs, children);
      let newPos = 0;
      for (let k = 0; k < drop.slot; k++) newPos += children[k].nodeSize;
      tr.replaceWith(0, doc.content.size, newDoc);
      tr.setSelection(NodeSelection.create(tr.doc, newPos));
      editor.view.dispatch(tr.scrollIntoView());
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <NodeViewWrapper
      as="div"
      className={cn('flowr-divider-node group/divider relative', selected && 'is-selected')}
      contentEditable={false}
      onMouseDown={onMouseDown}
    >
      <div
        role="separator"
        aria-label="Divider — drag to move, click to select, Delete/Backspace to remove"
        className="flowr-divider-hit -mx-2 -my-1 cursor-grab select-none rounded-[6px] px-2 py-2 active:cursor-grabbing"
      >
        <div ref={lineRef} className="flowr-divider-line h-px w-full bg-[var(--bone-12)] transition-colors duration-100" />
      </div>
      <span
        className={cn(
          'flowr-divider-delete absolute right-full top-1/2 mr-2 flex -translate-y-1/2 items-center transition-opacity duration-100',
          selected ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0',
        )}
      >
        <Tooltip content="Delete divider" ignoreSuppression>
          <button
            type="button"
            aria-label="Delete divider"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={remove}
            className="flex h-6 w-6 items-center justify-center rounded-[6px] border border-[var(--bone-10)] bg-[var(--surface-nested)] text-[var(--bone-60)] hover:bg-[var(--surface-nested-hover)] hover:text-[var(--bone-100)]"
          >
            <Trash2 className="h-3 w-3" strokeWidth={2} />
          </button>
        </Tooltip>
      </span>
    </NodeViewWrapper>
  );
}

function renderKatex(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(latex || (displayMode ? '\\;' : '\\text{}'), {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
    });
  } catch {
    return latex.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}

function MathView(props: NodeViewProps) {
  const display = props.node.type.name === 'blockMath';
  const current = attrStr(props.node.attrs.latex);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(current);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!editing) setValue(current);
  }, [current, editing]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const commit = () => {
    setEditing(false);
    if (value !== current) props.updateAttributes({ latex: value });
  };

  const cancel = () => {
    setEditing(false);
    setValue(current);
  };

  const html = useMemo(() => renderKatex(current, display), [current, display]);

  if (editing) {
    return (
      <NodeViewWrapper
        as={display ? 'div' : 'span'}
        className={display ? 'flowr-math-block-edit my-3' : 'flowr-math-inline-edit'}
        contentEditable={false}
      >
        {display ? (
          <textarea
            ref={(el) => {
              inputRef.current = el;
            }}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                cancel();
              } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                commit();
              }
            }}
            rows={Math.max(2, Math.min(8, value.split('\n').length + 1))}
            spellCheck={false}
            className="w-full resize-y rounded-[10px] border border-[var(--bone-12)] bg-[var(--bone-6)] px-3 py-2 font-mono text-[13.5px] leading-relaxed text-[var(--bone-100)] outline-none focus:border-[var(--brand-blue)]"
            aria-label="Edit block equation"
          />
        ) : (
          <input
            ref={(el) => {
              inputRef.current = el;
            }}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                cancel();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              }
            }}
            spellCheck={false}
            className="rounded-[7px] border border-[var(--bone-12)] bg-[var(--bone-6)] px-2 py-1 font-mono text-[13.5px] text-[var(--bone-100)] outline-none focus:border-[var(--brand-blue)]"
            aria-label="Edit inline equation"
          />
        )}
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper
      as={display ? 'div' : 'span'}
      className={cn(
        'flowr-math-node cursor-text',
        display ? 'flowr-math-block my-3 overflow-x-auto py-1' : 'flowr-math-inline',
      )}
      contentEditable={false}
      onClick={(e: React.MouseEvent) => {
        e.stopPropagation();
        setEditing(true);
      }}
    >
      {/* KaTeX renders TeX with its default trust:false (no raw HTML/URL execution). */}
      <span dangerouslySetInnerHTML={{ __html: html }} />
    </NodeViewWrapper>
  );
}

export const InlineMathView = MathView;
export const BlockMathView = MathView;

/**
 * Resolve an external URL from a pill's ref. Link pills carry a full URL, but notes
 * (and older markdown) also contain bare hosts — `[pill:Site](flowr.dev)` or
 * `www.example.com` — which the codec records as an entity ref; those must still open
 * in the browser instead of silently doing nothing on click.
 */
function externalHrefFor(ref: string): string {
  if (/^https?:\/\//i.test(ref)) return ref;
  if (!/\s/.test(ref) && /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(ref)) {
    return `https://${ref}`;
  }
  return '';
}

/**
 * Open a URL in the system browser. Uses a real `target="_blank"` anchor click (the
 * same path chat links already use) rather than window.open with noopener features, so
 * Electron's setWindowOpenHandler → shell.openExternal picks it up reliably.
 */
function openExternalLink(href: string) {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function FlowrRefView(props: NodeViewProps) {
  const ref = attrStr(props.node.attrs.ref);
  const label = attrStr(props.node.attrs.label) || ref;
  const href = externalHrefFor(ref);
  const Icon = href ? ExternalLink : FileText;

  const open = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (href) {
      openExternalLink(href);
      return;
    }
    const state = useStore.getState();
    const refId = ref.replace(/^flowr:[^:]+:/, '');
    const ent = state.entities.find((x) => x.id === refId || x.id === ref);
    if (ent) state.setActiveEntityId(ent.id);
  };

  return (
    <NodeViewWrapper as="span" className="flowr-ref-node inline" contentEditable={false}>
      <span
        role="button"
        tabIndex={0}
        onClick={open}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            open(e as unknown as React.MouseEvent);
          }
        }}
        className="flowr-ref-pill inline-flex max-w-full items-center gap-1 rounded-[6px] bg-[var(--bone-6)] px-1.5 py-[1px] align-baseline text-[0.9em] font-medium leading-[1.45] text-[var(--bone-90)] no-underline transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
      >
        <Icon className="h-3 w-3 shrink-0 text-[var(--bone-60)]" strokeWidth={2} />
        <span className="truncate">{label}</span>
      </span>
    </NodeViewWrapper>
  );
}

function mediaWidthPercent(raw: unknown): string | undefined {
  const n = Number(raw);
  // Default media size is half the note width so two items can sit side by side.
  if (!Number.isFinite(n) || n <= 0) return '50%';
  if (n >= 4) return '100%';
  return `${Math.round((n / 4) * 100)}%`;
}

function openMediaViewer(srcRaw: unknown, kind: 'image' | 'video', caption: string) {
  const src = attrStr(srcRaw);
  if (!src) return;
  useStore.getState().openModal({
    kind: 'mediaViewer',
    url: resolveMediaSrc(src),
    mediaType: kind,
    title: caption || undefined,
  });
}

export function ImageView(props: NodeViewProps) {
  const src = resolveMediaSrc(props.node.attrs.src);
  const alt = attrStr(props.node.attrs.alt);
  const align = attrStr(props.node.attrs.textAlign);
  const width = mediaWidthPercent(props.node.attrs.mediaWidth);
  const select = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = props.getPos?.();
    if (typeof pos === 'number') props.editor.commands.setNodeSelection(pos);
  };
  return (
    <NodeViewWrapper
      as="div"
      className={cn('flowr-image-node my-3 flex flex-col gap-1.5', props.selected && 'is-selected')}
      style={{ alignItems: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start' }}
      contentEditable={false}
      onClick={select}
      onDoubleClick={(e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        openMediaViewer(props.node.attrs.src, 'image', alt);
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        draggable={false}
        className="max-w-full rounded-[10px] object-contain"
        style={{ width }}
      />
      {alt ? (
        <span className="max-w-full text-center text-[12px] leading-snug text-[var(--bone-60)]">
          {alt}
        </span>
      ) : null}
    </NodeViewWrapper>
  );
}

export function VideoView(props: NodeViewProps) {
  const src = resolveMediaSrc(props.node.attrs.src);
  const width = mediaWidthPercent(props.node.attrs.mediaWidth);
  const select = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = props.getPos?.();
    if (typeof pos === 'number') props.editor.commands.setNodeSelection(pos);
  };
  return (
    <NodeViewWrapper
      as="div"
      className={cn('flowr-video-node my-3', props.selected && 'is-selected')}
      contentEditable={false}
      onClick={select}
      onDoubleClick={(e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        openMediaViewer(props.node.attrs.src, 'video', '');
      }}
    >
      <video
        src={src}
        controls
        preload="metadata"
        className="max-w-full rounded-[12px] bg-black/40"
        style={{ width }}
      />
    </NodeViewWrapper>
  );
}

export function MediaItemView(props: NodeViewProps) {
  const src = resolveMediaSrc(props.node.attrs.src);
  const kind = attrStr(props.node.attrs.kind) || 'image';
  const caption = attrStr(props.node.attrs.caption);
  return (
    <NodeViewWrapper
      as="figure"
      className="flowr-media-item m-0 min-w-0"
      contentEditable={false}
      onDoubleClick={(e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        openMediaViewer(props.node.attrs.src, kind === 'video' ? 'video' : 'image', caption);
      }}
    >
      {kind === 'video' ? (
        <video src={src} controls preload="metadata" className="h-full w-full rounded-[10px] bg-black/40 object-cover" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={caption} draggable={false} className="h-full w-full rounded-[10px] object-cover" />
      )}
      {caption ? (
        <figcaption className="mt-1 text-center text-[11.5px] leading-snug text-[var(--bone-60)]">
          {caption}
        </figcaption>
      ) : null}
    </NodeViewWrapper>
  );
}

export function MediaGridView(props: NodeViewProps) {
  const attrWidth = Number(props.node.attrs.mediaWidth);
  const childCount = props.node.childCount || 1;
  const cols =
    Number.isFinite(attrWidth) && attrWidth >= 1 && attrWidth <= 4
      ? attrWidth
      : Math.min(4, Math.max(1, childCount));
  return (
    <NodeViewWrapper
      as="div"
      className={cn('flowr-media-grid-node my-3', props.selected && 'is-selected')}
      contentEditable={false}
      onClick={(e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const pos = props.getPos?.();
        if (typeof pos === 'number') props.editor.commands.setNodeSelection(pos);
      }}
    >
      <NodeViewContent
        as="div"
        className="flowr-media-grid grid gap-2"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      />
    </NodeViewWrapper>
  );
}
