"use client";
import { ScrollFade } from '@/components/ui/ScrollFade';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare,
  Code,
  FileText,
  Folder,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  LayoutDashboard,
  List,
  ListOrdered,
  Minus,
  Quote,
  SeparatorHorizontal,
  Sigma,
  Table as TableIcon,
  Type,
  Video,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePopupLayer } from '@/components/ui/menu';
import { useStore } from '@/data/store';

export interface SlashMenuState {
  query: string;
  from: number;
  to: number;
  x: number;
  y: number;
}

export interface MentionMenuState {
  query: string;
  from: number;
  to: number;
  x: number;
  y: number;
}

interface SlashItem {
  id: string;
  label: string;
  hint?: string;
  category: string;
  icon: React.ReactNode;
  keywords?: string;
}

const ICON = 'h-4 w-4';

function slashItems(): SlashItem[] {
  return [
    { id: 'paragraph', label: 'Body', category: 'Text', icon: <Type className={ICON} strokeWidth={2} />, keywords: 'text paragraph body normal' },
    { id: 'h1', label: 'Title', category: 'Text', hint: 'Heading 1', icon: <Heading1 className={ICON} strokeWidth={2} />, keywords: 'h1 heading title' },
    { id: 'h2', label: 'Heading', category: 'Text', hint: 'Heading 2', icon: <Heading2 className={ICON} strokeWidth={2} />, keywords: 'h2 subheading' },
    { id: 'h3', label: 'Subheading', category: 'Text', hint: 'Heading 3', icon: <Heading3 className={ICON} strokeWidth={2} />, keywords: 'h3 heading' },
    { id: 'mono', label: 'Mono block', category: 'Text', hint: 'Code block', icon: <Code className={ICON} strokeWidth={2} />, keywords: 'code mono block ```' },
    { id: 'bullet', label: 'Bulleted list', category: 'Lists', icon: <List className={ICON} strokeWidth={2} />, keywords: 'ul bullets' },
    { id: 'numbered', label: 'Numbered list', category: 'Lists', icon: <ListOrdered className={ICON} strokeWidth={2} />, keywords: 'ol ordered' },
    { id: 'dashed', label: 'Dashed list', category: 'Lists', icon: <Minus className={ICON} strokeWidth={2} />, keywords: 'dash' },
    { id: 'checklist', label: 'Checklist', category: 'Lists', icon: <CheckSquare className={ICON} strokeWidth={2} />, keywords: 'todo task checkbox' },
    { id: 'quote', label: 'Quote', category: 'Blocks', icon: <Quote className={ICON} strokeWidth={2} />, keywords: 'blockquote' },
    { id: 'divider', label: 'Divider', category: 'Blocks', icon: <SeparatorHorizontal className={ICON} strokeWidth={2} />, keywords: 'hr line separator' },
    { id: 'table', label: 'Table', category: 'Blocks', icon: <TableIcon className={ICON} strokeWidth={2} />, keywords: 'grid cells' },
    { id: 'math', label: 'Equation', category: 'Blocks', icon: <Sigma className={ICON} strokeWidth={2} />, keywords: 'math latex formula block' },
    { id: 'image', label: 'Image', category: 'Media', icon: <ImageIcon className={ICON} strokeWidth={2} />, keywords: 'picture photo upload' },
    { id: 'video', label: 'Video', category: 'Media', icon: <Video className={ICON} strokeWidth={2} />, keywords: 'clip upload' },
  ];
}

export function SlashMenu({
  state,
  onClose,
  onAction,
}: {
  state: SlashMenuState;
  onClose: () => void;
  onAction: (id: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const items = useMemo(() => slashItems(), []);
  const filtered = useMemo(() => {
    const q = state.query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((it) =>
      `${it.label} ${it.hint ?? ''} ${it.category} ${it.keywords ?? ''}`.toLowerCase().includes(q),
    );
  }, [items, state.query]);

  useEffect(() => {
    setActive(0);
  }, [state.query]);

  usePopupLayer(true, onClose);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setActive((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActive((i) => Math.max(i - 1, 0));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        const item = filtered[active];
        if (item) onAction(item.id);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [active, filtered, onAction, onClose]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [onClose]);

  useEffect(() => {
    const onScroll = (e: Event) => {
      if (ref.current && ref.current.contains(e.target as Node)) return;
      onClose();
    };
    document.addEventListener('scroll', onScroll, true);
    return () => document.removeEventListener('scroll', onScroll, true);
  }, [onClose]);

  const width = 264;
  const left = Math.max(8, Math.min(state.x, window.innerWidth - width - 8));
  const top =
    state.y + 8 > window.innerHeight - 320
      ? Math.max(8, state.y - 318)
      : state.y + 8;

  let lastCategory = '';

  return createPortal(
    <div
      ref={ref}
      role="listbox"
      aria-label="Insert block"
      className="flowr-menu fixed z-[140] overflow-hidden"
      data-popup-state="open"
      style={{ left, top, width }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <ScrollFade className="flex max-h-[300px] flex-col gap-[var(--menu-gap)] overflow-y-auto flowr-menu-scroll">
        {filtered.length === 0 ? (
          <div className="px-3 py-4 text-center text-[12.5px] text-[var(--bone-60)]">
            No matching blocks
          </div>
        ) : (
          filtered.map((it, idx) => {
            const header = it.category !== lastCategory ? it.category : null;
            lastCategory = it.category;
            return (
              <div key={it.id}>
                {header ? (
                  <div className="flowr-menu-label">{header}</div>
                ) : null}
                <button
                  type="button"
                  role="option"
                  aria-selected={idx === active}
                  onMouseEnter={() => setActive(idx)}
                  onClick={() => onAction(it.id)}
                  className={cn(
                    'flowr-menu-item',
                    idx === active && 'bg-[var(--hover-bg)] text-[var(--bone-100)]',
                  )}
                >
                  <span className="text-[var(--bone-60)]">{it.icon}</span>
                  <span className="flex-1">{it.label}</span>
                  {it.hint ? (
                    <span className="menu-muted text-[11px]">{it.hint}</span>
                  ) : null}
                </button>
              </div>
            );
          })
        )}
      </ScrollFade>
    </div>,
    document.body,
  );
}

export function NewMentionMenu({
  state,
  onClose,
  onSelect,
}: {
  state: MentionMenuState;
  onClose: () => void;
  onSelect: (item: { id: string; title: string; type: string }) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  usePopupLayer(true, onClose);
  const [active, setActive] = useState(0);
  const entities = useStore((s) => s.entities);
  const spaces = useStore((s) => s.spaces);

  const items = useMemo(() => {
    const fromEntities = entities
      .filter((e) => ['note', 'folder', 'canvas', 'workspace'].includes(e.type) && e.title?.trim())
      .map((e) => ({ id: e.id, title: e.title, type: e.type }));
    const fromSpaces = spaces
      .filter((s) => s.name?.trim())
      .map((s) => ({ id: s.id, title: s.name, type: 'workspace' }));
    const all = [...fromEntities, ...fromSpaces];
    const q = state.query.trim().toLowerCase();
    const matched = q ? all.filter((i) => i.title.toLowerCase().includes(q)) : all;
    return matched
      .sort((a, b) => {
        const ap = a.title.toLowerCase().startsWith(q) ? 0 : 1;
        const bp = b.title.toLowerCase().startsWith(q) ? 0 : 1;
        return ap - bp || a.title.localeCompare(b.title);
      })
      .slice(0, 30);
  }, [entities, spaces, state.query]);

  useEffect(() => {
    setActive(0);
  }, [state.query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setActive((i) => Math.min(i + 1, Math.max(0, items.length - 1)));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActive((i) => Math.max(i - 1, 0));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        const item = items[active];
        if (item) onSelect(item);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [active, items, onClose, onSelect]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [onClose]);

  const width = 268;
  const left = Math.max(8, Math.min(state.x, window.innerWidth - width - 8));
  const top =
    state.y + 8 > window.innerHeight - 320
      ? Math.max(8, state.y - 318)
      : state.y + 8;

  return createPortal(
    <div
      ref={ref}
      role="listbox"
      aria-label="Mention vault item"
      className="flowr-menu fixed z-[140] overflow-hidden"
      data-popup-state="open"
      style={{ left, top, width }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <ScrollFade className="flex max-h-[280px] flex-col gap-[var(--menu-gap)] overflow-y-auto flowr-menu-scroll">
        {items.length === 0 ? (
          <div className="px-3 py-4 text-center text-[12.5px] text-[var(--bone-60)]">
            No matches
          </div>
        ) : (
          items.map((item, idx) => (
            <button
              key={`${item.type}-${item.id}`}
              type="button"
              role="option"
              aria-selected={idx === active}
              onMouseEnter={() => setActive(idx)}
              onClick={() => onSelect(item)}
              className={cn(
                'flowr-menu-item',
                idx === active && 'bg-[var(--hover-bg)] text-[var(--bone-100)]',
              )}
            >
              <span className="text-[var(--bone-60)]">
                {item.type === 'folder' ? (
                  <Folder className={ICON} strokeWidth={2} />
                ) : item.type === 'canvas' ? (
                  <LayoutDashboard className={ICON} strokeWidth={2} />
                ) : (
                  <FileText className={ICON} strokeWidth={2} />
                )}
              </span>
              <span className="truncate flex-1">{item.title}</span>
              <span className="menu-muted text-[10.5px] capitalize">{item.type}</span>
            </button>
          ))
        )}
      </ScrollFade>
    </div>,
    document.body,
  );
}
