"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import {
  NodeViewContent,
  NodeViewWrapper,
  type NodeViewProps,
} from '@tiptap/react';
import { ChevronRight, FileText, ExternalLink, Trash2 } from 'lucide-react';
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
  const select = (e: React.MouseEvent) => {
    e.preventDefault();
    const pos = props.getPos?.();
    if (typeof pos === 'number') props.editor.commands.setNodeSelection(pos);
  };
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
  return (
    <NodeViewWrapper
      as="div"
      className={cn('flowr-divider-node group/divider relative', selected && 'is-selected')}
      contentEditable={false}
      onMouseDown={select}
    >
      <div
        role="separator"
        aria-label="Divider — click to select, Delete/Backspace to remove"
        className="flowr-divider-hit -mx-2 -my-1 cursor-pointer select-none rounded-[6px] px-2 py-2"
      >
        <div className="flowr-divider-line h-px w-full bg-[var(--bone-12)] transition-colors duration-100" />
      </div>
      <span
        className={cn(
          'flowr-divider-delete absolute right-1 top-1/2 flex -translate-y-1/2 items-center transition-opacity duration-100 group-hover/divider:opacity-100 group-focus-within/divider:opacity-100',
          selected ? 'opacity-100' : 'opacity-0',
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
            className="flex h-6 w-6 items-center justify-center rounded-[6px] border border-[var(--bone-10)] bg-[#242423] text-[var(--bone-60)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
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

export function FlowrRefView(props: NodeViewProps) {
  const kind = attrStr(props.node.attrs.kind) || 'mention';
  const ref = attrStr(props.node.attrs.ref);
  const label = attrStr(props.node.attrs.label) || ref;
  const Icon = kind === 'link' ? ExternalLink : FileText;

  const open = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (kind === 'link' && /^https?:\/\//i.test(ref)) {
      window.open(ref, '_blank', 'noopener,noreferrer');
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
  if (!Number.isFinite(n) || n <= 0 || n >= 4) return undefined;
  return `${Math.round((n / 4) * 100)}%`;
}

export function ImageView(props: NodeViewProps) {
  const src = resolveMediaSrc(props.node.attrs.src);
  const alt = attrStr(props.node.attrs.alt);
  const align = attrStr(props.node.attrs.textAlign);
  const width = mediaWidthPercent(props.node.attrs.mediaWidth);
  return (
    <NodeViewWrapper
      as="div"
      className="flowr-image-node my-3 flex flex-col gap-1.5"
      style={{ alignItems: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start' }}
      contentEditable={false}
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
  return (
    <NodeViewWrapper as="div" className="flowr-video-node my-3" contentEditable={false}>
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
    <NodeViewWrapper as="figure" className="flowr-media-item m-0 min-w-0" contentEditable={false}>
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
    <NodeViewWrapper as="div" className="flowr-media-grid-node my-3" contentEditable={false}>
      <NodeViewContent
        as="div"
        className="flowr-media-grid grid gap-2"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      />
    </NodeViewWrapper>
  );
}
