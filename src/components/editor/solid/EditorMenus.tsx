"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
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
  MoreHorizontal,
  Plus,
  Quote,
  SeparatorHorizontal,
  Sigma,
  Table as TableIcon,
  Type,
  Video,
} from 'lucide-react';
import { cn } from '@/lib/utils';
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

  return (
    <div
      ref={ref}
      role="listbox"
      aria-label="Insert block"
      className="flowr-menu fixed z-[140] overflow-hidden"
      style={{ left, top, width }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="max-h-[300px] overflow-y-auto flowr-menu-scroll">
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
                  <div className="px-2.5 pb-1 pt-2 text-[11px] font-medium text-[var(--bone-60)]">
                    {header}
                  </div>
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
      </div>
    </div>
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

  return (
    <div
      ref={ref}
      role="listbox"
      aria-label="Mention vault item"
      className="flowr-menu fixed z-[140] overflow-hidden"
      style={{ left, top, width }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="max-h-[280px] overflow-y-auto flowr-menu-scroll">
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
      </div>
    </div>
  );
}

interface TableMenuPos {
  left: number;
  top: number;
}

export function TableControls({ editor }: { editor: Editor }) {
  const [pos, setPos] = useState<TableMenuPos | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const update = () => {
      if (!editor.isEditable || !editor.isActive('table')) {
        setPos(null);
        setMenuOpen(false);
        return;
      }
      const dom = editor.view.dom as HTMLElement;
      const sel = window.getSelection();
      let selEl: Element | null = null;
      if (sel?.anchorNode) {
        selEl =
          sel.anchorNode.nodeType === Node.ELEMENT_NODE
            ? (sel.anchorNode as Element)
            : sel.anchorNode.parentElement;
      }
      const activeTable = selEl?.closest('table') ?? dom.querySelector('table');
      const wrapper = (activeTable?.closest('.tableWrapper') as HTMLElement | null) ?? activeTable;
      if (!wrapper) {
        setPos(null);
        return;
      }
      const rect = wrapper.getBoundingClientRect();
      const top = rect.top - 40 > 8 ? rect.top - 40 : rect.bottom + 8;
      setPos({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - 240)),
        top: Math.max(8, top),
      });
    };
    editor.on('transaction', update);
    editor.on('selectionUpdate', update);
    window.addEventListener('resize', update);
    document.addEventListener('scroll', update, true);
    update();
    return () => {
      editor.off('transaction', update);
      editor.off('selectionUpdate', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('scroll', update, true);
    };
  }, [editor]);

  if (!pos) return null;

  return (
    <div
      className="fixed z-[95] flex items-center gap-0.5 rounded-[10px] border border-[var(--bone-12)] bg-[#242423] p-1 shadow-[0_6px_18px_rgba(0,0,0,0.32)]"
      style={{ left: pos.left, top: pos.top }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editor.chain().focus().addRowAfter().run()}
        className="flex h-7 items-center gap-1 rounded-[7px] px-2 text-[12px] font-medium text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
      >
        <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
        Row
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editor.chain().focus().addColumnAfter().run()}
        className="flex h-7 items-center gap-1 rounded-[7px] px-2 text-[12px] font-medium text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
      >
        <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
        Column
      </button>
      <div className="relative">
        <button
          type="button"
          aria-label="Table options"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setMenuOpen((v) => !v)}
          className="flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
        >
          <MoreHorizontal className="h-4 w-4" strokeWidth={2.2} />
        </button>
        {menuOpen ? (
          <div className="flowr-menu absolute right-0 top-full z-[150] mt-1 w-[186px]">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                editor.chain().focus().deleteRow().run();
                setMenuOpen(false);
              }}
              className="flowr-menu-item"
            >
              Delete row
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                editor.chain().focus().deleteColumn().run();
                setMenuOpen(false);
              }}
              className="flowr-menu-item"
            >
              Delete column
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                editor.chain().focus().toggleHeaderRow().run();
                setMenuOpen(false);
              }}
              className="flowr-menu-item"
            >
              Toggle header row
            </button>
            <div className="flowr-menu-divider" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                editor.chain().focus().deleteTable().run();
                setMenuOpen(false);
              }}
              className="flowr-menu-item-danger"
            >
              Delete table
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
