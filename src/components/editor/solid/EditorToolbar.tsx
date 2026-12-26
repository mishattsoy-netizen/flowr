"use client";
import { ScrollFade } from '@/components/ui/ScrollFade';

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  ChevronDown,
  Code,
  Eraser,
  Highlighter,
  Italic,
  Link2,
  List,
  ListChecks,
  ListMinus,
  ListOrdered,
  Minus,
  MoreVertical,
  Quote,
  Redo2,
  SeparatorHorizontal,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
  Unlink,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePopupLayer } from '@/components/ui/menu';
import { Tooltip } from '@/components/layout/Tooltip';
import { currentPlatform, formatShortcut } from '@/lib/platform';

export interface ToolbarPosition {
  x: number;
  y: number;
  placement: 'top' | 'bottom';
}

interface EditorToolbarProps {
  editor: Editor;
  position: ToolbarPosition;
}

const TEXT_COLORS = [
  { name: 'Default', value: null },
  { name: 'Gray', value: '#9CA3AF' },
  { name: 'Red', value: '#CC3925' },
  { name: 'Orange', value: '#E07A3F' },
  { name: 'Yellow', value: '#D9A441' },
  { name: 'Green', value: '#3CCB7F' },
  { name: 'Teal', value: '#2DD4BF' },
  { name: 'Purple', value: '#A78BFA' },
  { name: 'Pink', value: '#EC7FA9' },
] as const;

const HIGHLIGHT_COLORS = [
  { name: 'None', value: null },
  { name: 'Gray', value: 'rgba(156,163,175,0.25)' },
  { name: 'Red', value: 'rgba(204,57,37,0.22)' },
  { name: 'Orange', value: 'rgba(224,122,63,0.25)' },
  { name: 'Yellow', value: 'rgba(217,164,65,0.28)' },
  { name: 'Green', value: 'rgba(60,203,127,0.24)' },
  { name: 'Teal', value: 'rgba(45,212,191,0.24)' },
  { name: 'Purple', value: 'rgba(167,139,250,0.25)' },
  { name: 'Pink', value: 'rgba(236,127,169,0.25)' },
] as const;

type MenuKind = 'style' | 'color' | 'lists' | 'align' | 'more' | 'link';

function FloatingMenu({
  anchor,
  width,
  children,
  onClose,
}: {
  anchor: DOMRect;
  width: number;
  children: React.ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({
    left: Math.max(8, anchor.left),
    top: anchor.bottom + 6,
  });
  const [flipped, setFlipped] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = el.offsetHeight;
    const left = Math.min(
      Math.max(8, anchor.left),
      Math.max(8, window.innerWidth - width - 8),
    );
    let top = anchor.bottom + 6;
    let flip = false;
    if (top + h > window.innerHeight - 8) {
      top = Math.max(8, anchor.top - h - 6);
      flip = true;
    }
    setFlipped(flip);
    setPos({ left, top });
  }, [anchor, width]);

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[90]"
        onMouseDown={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={ref}
        className="flowr-menu fixed z-[130] overflow-hidden"
        data-popup-state="open"
        data-popup-motion={flipped ? 'up-left' : 'down-left'}
        style={{ left: pos.left, top: pos.top, width }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}

function ToolButton({
  label,
  active,
  disabled,
  onClick,
  children,
  className,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Tooltip content={label} delay={450} ignoreSuppression>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
        className={cn(
          'flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--bone-70)] transition-colors duration-100',
          'hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
          active &&
            'bg-[var(--tone-blue-soft)] text-[var(--brand-blue)] hover:bg-[var(--tone-blue-soft)] hover:text-[var(--brand-blue)]',
          disabled && 'cursor-default opacity-35 hover:bg-transparent',
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

function blockPos(editor: Editor): { pos: number; node: import('@tiptap/pm/model').Node } | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (
      [
        'paragraph',
        'heading',
        'image',
        'video',
        'mediaGrid',
        'blockMath',
        'table',
        'codeBlock',
        'blockquote',
      ].includes(node.type.name)
    ) {
      return { pos: $from.before(depth), node };
    }
  }
  return null;
}

export function setBlockAlign(editor: Editor, align: 'left' | 'center' | 'right' | 'justify') {
  const target = blockPos(editor);
  if (!target) return;
  editor
    .chain()
    .focus()
    .command(({ tr }) => {
      tr.setNodeMarkup(target.pos, undefined, {
        ...target.node.attrs,
        textAlign: align === 'left' ? null : align,
      });
      return true;
    })
    .run();
}

/** Convert the current paragraph/heading to a dashed list, or unwrap a dashed list back to paragraphs. */
export function toggleDashedList(editor: Editor) {
  const { state } = editor;
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name === 'dashedList') {
      const pos = $from.before(d);
      const paragraphs: import('@tiptap/pm/model').Node[] = [];
      node.forEach((item) => {
        const first = item.firstChild;
        if (first?.type.name === 'paragraph') paragraphs.push(first);
      });
      if (paragraphs.length) {
        editor
          .chain()
          .focus()
          .command(({ tr }) => {
            tr.replaceWith(pos, pos + node.nodeSize, paragraphs);
            return true;
          })
          .run();
      }
      return;
    }
  }
  const target = blockPos(editor);
  if (!target || !['paragraph', 'heading'].includes(target.node.type.name)) return;
  const schema = state.schema;
  const paragraph = schema.nodes.paragraph.create(
    target.node.attrs.textAlign ? { textAlign: target.node.attrs.textAlign } : null,
    target.node.content,
  );
  const item = schema.nodes.listItem.create(null, paragraph);
  const list = schema.nodes.dashedList.create(null, item);
  editor
    .chain()
    .focus()
    .command(({ tr }) => {
      tr.replaceWith(target.pos, target.pos + target.node.nodeSize, list);
      return true;
    })
    .run();
}

function styleLabel(editor: Editor): string {
  if (editor.isActive('codeBlock')) return 'Mono';
  if (editor.isActive('heading', { level: 1 })) return 'Title';
  if (editor.isActive('heading', { level: 2 })) return 'Heading';
  if (editor.isActive('heading', { level: 3 })) return 'Subheading';
  return 'Body';
}

function ColorPanel({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [mode, setMode] = useState<'text' | 'highlight'>('text');
  const activeColor =
    mode === 'text'
      ? (editor.getAttributes('textStyle').color as string | undefined)
      : (editor.getAttributes('textStyle').backgroundColor as string | undefined);
  const palette = mode === 'text' ? TEXT_COLORS : HIGHLIGHT_COLORS;

  const apply = (value: string | null) => {
    const chain = editor.chain().focus();
    if (mode === 'text') {
      if (value) chain.setColor(value).run();
      else chain.unsetColor().run();
    } else if (value) {
      chain.setBackgroundColor(value).run();
    } else {
      chain.unsetBackgroundColor().run();
    }
    onClose();
  };

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-1 px-2 pb-1.5 pt-1">
        {(['text', 'highlight'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMode(m)}
            className={cn(
              'flex h-7 flex-1 items-center justify-center gap-1.5 rounded-[7px] text-[12px] font-medium',
              mode === m
                ? 'bg-[var(--bone-10)] text-[var(--bone-100)]'
                : 'text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-90)]',
            )}
          >
            {m === 'text' ? (
              <span className="font-display text-[15px] leading-none">A</span>
            ) : (
              <Highlighter className="h-3.5 w-3.5" strokeWidth={2} />
            )}
            {m === 'text' ? 'Text color' : 'Highlight'}
          </button>
        ))}
      </div>
      <div className="flowr-menu-divider" />
      <ScrollFade className="flex max-h-[276px] flex-col overflow-y-auto flowr-menu-scroll py-0.5">
        {palette.map((c) => {
          const selected = (activeColor ?? null) === c.value;
          return (
            <button
              key={c.name}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => apply(c.value)}
              className="flowr-menu-item"
            >
              <span
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-[var(--bone-12)]"
                style={{
                  backgroundColor:
                    c.value ?? (mode === 'text' ? 'var(--bone-100)' : 'transparent'),
                }}
              >
                {!c.value && mode === 'text' ? (
                  <Minus className="h-2.5 w-2.5 text-[var(--app-background)]" strokeWidth={3} />
                ) : null}
              </span>
              <span className="flex-1">{c.name}</span>
              {selected ? (
                <Check className="flowr-menu-check h-3.5 w-3.5" strokeWidth={2.4} />
              ) : null}
            </button>
          );
        })}
      </ScrollFade>
    </div>
  );
}

function LinkPanel({
  editor,
  onClose,
}: {
  editor: Editor;
  onClose: () => void;
}) {
  const existing = String(editor.getAttributes('link').href ?? '');
  const [value, setValue] = useState(existing);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const normalize = (raw: string) => {
    const v = raw.trim();
    if (!v) return '';
    if (/^(https?:\/\/|mailto:|flowr:)/i.test(v)) return v;
    return `https://${v}`;
  };

  const apply = () => {
    const url = normalize(value);
    if (!url) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    }
    onClose();
  };

  return (
    <div className="p-2">
      <div className="flex h-9 items-center gap-2 rounded-[9px] border border-[var(--bone-12)] bg-[var(--bone-6)] px-2.5 focus-within:border-[var(--brand-blue)]">
        <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--bone-60)]" strokeWidth={2} />
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              apply();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            }
          }}
          placeholder="Paste a link…"
          className="min-w-0 flex-1 bg-transparent text-[12.5px] font-medium text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-60)]"
        />
        <button
          type="button"
          aria-label="Apply link"
          onMouseDown={(e) => e.preventDefault()}
          onClick={apply}
          className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
        >
          <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
        </button>
      </div>
      {existing ? (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            editor.chain().focus().extendMarkRange('link').unsetLink().run();
            onClose();
          }}
          className="mt-1.5 flex h-8 w-full items-center gap-2 rounded-[8px] px-2 text-[12.5px] text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
        >
          <Unlink className="h-3.5 w-3.5" strokeWidth={2} />
          Remove link
        </button>
      ) : null}
    </div>
  );
}

export function EditorToolbar({ editor, position }: EditorToolbarProps) {
  const [, force] = useReducer((n: number) => n + 1, 0);
  const [menu, setMenu] = useState<{ kind: MenuKind; anchor: DOMRect } | null>(null);
  usePopupLayer(menu !== null, () => setMenu(null));
  const toolbarRef = useRef<HTMLDivElement>(null);
  const platform = currentPlatform();

  useEffect(() => {
    const openLink = () => {
      const rect = toolbarRef.current?.getBoundingClientRect();
      if (rect) setMenu({ kind: 'link', anchor: rect });
    };
    window.addEventListener('flowr:editor-open-link', openLink);
    return () => window.removeEventListener('flowr:editor-open-link', openLink);
  }, []);

  useEffect(() => {
    const update = () => force();
    editor.on('transaction', update);
    editor.on('selectionUpdate', update);
    return () => {
      editor.off('transaction', update);
      editor.off('selectionUpdate', update);
    };
  }, [editor]);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMenu(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menu]);

  const openMenu = useCallback(
    (kind: MenuKind, e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      const anchor = e.currentTarget.getBoundingClientRect();
      setMenu((cur) => (cur?.kind === kind ? null : { kind, anchor }));
    },
    [],
  );

  const currentStyle = styleLabel(editor);
  const currentAlign = editor.isActive('paragraph', { textAlign: 'center' }) ||
    editor.isActive('heading', { textAlign: 'center' })
    ? 'center'
    : editor.isActive('paragraph', { textAlign: 'right' }) ||
        editor.isActive('heading', { textAlign: 'right' })
      ? 'right'
      : editor.isActive('paragraph', { textAlign: 'justify' }) ||
          editor.isActive('heading', { textAlign: 'justify' })
        ? 'justify'
        : 'left';
  const anyList = editor.isActive('bulletList') || editor.isActive('orderedList') || editor.isActive('taskList') || editor.isActive('dashedList');
  // The Lists button shows the list type that is actually active, like every other toolbar button.
  const ActiveListIcon = editor.isActive('orderedList') ? ListOrdered
    : editor.isActive('dashedList') ? ListMinus
    : editor.isActive('taskList') ? ListChecks
    : List;

  const transform =
    position.placement === 'top' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)';

  // Portaled to body: the floating toolbar must never be clipped by a split-view column.
  return createPortal(
    <div
      ref={toolbarRef}
      className="flowr-editor-toolbar fixed z-[100] select-none"
      style={{ left: position.x, top: position.y, transform }}
      onMouseDown={(e) => {
        if (!(e.target as HTMLElement).closest('input')) e.preventDefault();
      }}
    >
      <div className="flex h-11 items-center gap-0.5 rounded-[14px] border border-[var(--bone-12)] bg-[#242423] px-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => openMenu('style', e)}
          className={cn(
            'flex h-8 items-center gap-1 rounded-[8px] px-2.5 text-[12.5px] font-medium text-[var(--bone-90)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
            menu?.kind === 'style' && 'bg-[var(--hover-bg)] text-[var(--bone-100)]',
          )}
          aria-label="Text style"
        >
          <span className="min-w-[46px] text-left">{currentStyle}</span>
          <ChevronDown className="h-3 w-3 text-[var(--bone-60)]" strokeWidth={2.2} />
        </button>
        <div className="mx-1 h-5 w-px bg-[var(--bone-12)]" />
        <ToolButton
          label={`Bold (${formatShortcut(['Mod', 'B'], platform)})`}
          active={editor.isActive('bold')}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold className="h-4 w-4" strokeWidth={2.2} />
        </ToolButton>
        <ToolButton
          label={`Italic (${formatShortcut(['Mod', 'I'], platform)})`}
          active={editor.isActive('italic')}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic className="h-4 w-4" strokeWidth={2.2} />
        </ToolButton>
        <ToolButton
          label={`Underline (${formatShortcut(['Mod', 'U'], platform)})`}
          active={editor.isActive('underline')}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        >
          <UnderlineIcon className="h-4 w-4" strokeWidth={2.2} />
        </ToolButton>
        <ToolButton
          label={`Strikethrough (${formatShortcut(['Mod', 'Shift', 'S'], platform)})`}
          active={editor.isActive('strike')}
          onClick={() => editor.chain().focus().toggleStrike().run()}
        >
          <Strikethrough className="h-4 w-4" strokeWidth={2.2} />
        </ToolButton>
        <ToolButton
          label={`Inline code (${formatShortcut(['Mod', 'E'], platform)})`}
          active={editor.isActive('code')}
          onClick={() => editor.chain().focus().toggleCode().run()}
        >
          <Code className="h-4 w-4" strokeWidth={2.2} />
        </ToolButton>
        <button
          type="button"
          aria-label="Text color"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => openMenu('color', e)}
          className={cn(
            'flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
            menu?.kind === 'color' &&
              'bg-[var(--tone-blue-soft)] text-[var(--brand-blue)] hover:bg-[var(--tone-blue-soft)]',
          )}
        >
          <span className="relative flex flex-col items-center leading-none">
            <span className="font-display text-[15px] font-medium">A</span>
            <span
              className="mt-[-1px] h-[3px] w-3.5 rounded-full"
              style={{
                backgroundColor:
                  (editor.getAttributes('textStyle').color as string | undefined) ??
                  'var(--bone-60)',
              }}
            />
          </span>
        </button>
        <div className="mx-1 h-5 w-px bg-[var(--bone-12)]" />
        <button
          type="button"
          aria-label="Lists"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => openMenu('lists', e)}
          className={cn(
            'flex h-8 items-center gap-0.5 rounded-[8px] px-1.5 text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
            (anyList || menu?.kind === 'lists') &&
              'bg-[var(--tone-blue-soft)] text-[var(--brand-blue)] hover:bg-[var(--tone-blue-soft)] hover:text-[var(--brand-blue)]',
          )}
        >
          <ActiveListIcon className="h-4 w-4" strokeWidth={2.2} />
          <ChevronDown className="h-3 w-3 opacity-70" strokeWidth={2.2} />
        </button>
        <button
          type="button"
          aria-label="Alignment"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => openMenu('align', e)}
          className={cn(
            'flex h-8 items-center gap-0.5 rounded-[8px] px-1.5 text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
            menu?.kind === 'align' &&
              'bg-[var(--tone-blue-soft)] text-[var(--brand-blue)] hover:bg-[var(--tone-blue-soft)]',
          )}
        >
          {currentAlign === 'center' ? (
            <AlignCenter className="h-4 w-4" strokeWidth={2.2} />
          ) : currentAlign === 'right' ? (
            <AlignRight className="h-4 w-4" strokeWidth={2.2} />
          ) : currentAlign === 'justify' ? (
            <AlignJustify className="h-4 w-4" strokeWidth={2.2} />
          ) : (
            <AlignLeft className="h-4 w-4" strokeWidth={2.2} />
          )}
          <ChevronDown className="h-3 w-3 opacity-70" strokeWidth={2.2} />
        </button>
        <ToolButton
          label={`Link (${formatShortcut(['Mod', 'K'], platform)})`}
          active={editor.isActive('link')}
          onClick={(e) => {
            e.preventDefault();
            if (menu?.kind === 'link') setMenu(null);
            else setMenu({ kind: 'link', anchor: e.currentTarget.getBoundingClientRect() });
          }}
        >
          <Link2 className="h-4 w-4" strokeWidth={2.2} />
        </ToolButton>
        <div className="mx-1 h-5 w-px bg-[var(--bone-12)]" />
        <ToolButton
          label={`Undo (${formatShortcut(['Mod', 'Z'], platform)})`}
          disabled={!editor.can().undo()}
          onClick={() => editor.chain().focus().undo().run()}
        >
          <Undo2 className="h-4 w-4" strokeWidth={2.2} />
        </ToolButton>
        <ToolButton
          label={`Redo (${formatShortcut(['Mod', 'Shift', 'Z'], platform)})`}
          disabled={!editor.can().redo()}
          onClick={() => editor.chain().focus().redo().run()}
        >
          <Redo2 className="h-4 w-4" strokeWidth={2.2} />
        </ToolButton>
        <ToolButton
          label="More formatting"
          active={menu?.kind === 'more'}
          onClick={(e) => {
            e.preventDefault();
            openMenu('more', e);
          }}
        >
          <MoreVertical className="h-4 w-4" strokeWidth={2.2} />
        </ToolButton>
      </div>

      {menu?.kind === 'style' ? (
        <FloatingMenu anchor={menu.anchor} width={246} onClose={() => setMenu(null)}>
          <div className="px-2.5 pb-1 pt-1.5 text-[11.5px] font-medium text-[var(--bone-60)]">
            Text style
          </div>
          {[
            { label: 'Body', level: 0, key: 'Mod-Alt-0', sample: 'font-sans text-[14px]' },
            { label: 'Title', level: 1, key: 'Mod-Alt-1', sample: 'font-display text-[20px] font-medium' },
            { label: 'Heading', level: 2, key: 'Mod-Alt-2', sample: 'font-display text-[17px] font-medium' },
            { label: 'Subheading', level: 3, key: 'Mod-Alt-3', sample: 'font-display text-[15px] font-medium' },
            { label: 'Mono', level: -1, key: 'Mod-Alt-7', sample: 'font-mono text-[13px]' },
          ].map((row) => {
            const active =
              row.level === -1
                ? editor.isActive('codeBlock')
                : row.level === 0
                  ? !editor.isActive('heading') && !editor.isActive('codeBlock')
                  : editor.isActive('heading', { level: row.level });
            return (
              <button
                key={row.label}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const chain = editor.chain().focus();
                  if (row.level === -1) chain.toggleCodeBlock().run();
                  else if (row.level === 0) chain.setParagraph().run();
                  else chain.setHeading({ level: row.level as 1 | 2 | 3 }).run();
                  setMenu(null);
                }}
                className="flowr-menu-item"
              >
                <span className={cn('flex-1 truncate', row.sample)}>{row.label}</span>
                {active ? (
                  <Check className="flowr-menu-check h-3.5 w-3.5" strokeWidth={2.4} />
                ) : null}
                <span className="menu-muted ml-2 font-mono text-[10.5px]">
                  {formatShortcut(row.key.split('-'), platform)}
                </span>
              </button>
            );
          })}
        </FloatingMenu>
      ) : null}

      {menu?.kind === 'color' ? (
        <FloatingMenu anchor={menu.anchor} width={190} onClose={() => setMenu(null)}>
          <ColorPanel editor={editor} onClose={() => setMenu(null)} />
        </FloatingMenu>
      ) : null}

      {menu?.kind === 'lists' ? (
        <FloatingMenu anchor={menu.anchor} width={206} onClose={() => setMenu(null)}>
          {[
            {
              label: 'Bulleted list',
              Icon: List,
              active: editor.isActive('bulletList'),
              run: () => editor.chain().focus().toggleBulletList().run(),
            },
            {
              label: 'Numbered list',
              Icon: ListOrdered,
              active: editor.isActive('orderedList'),
              run: () => editor.chain().focus().toggleOrderedList().run(),
            },
            {
              label: 'Dashed list',
              Icon: ListMinus,
              active: editor.isActive('dashedList'),
              run: () => toggleDashedList(editor),
            },
            {
              label: 'Checklist',
              Icon: ListChecks,
              active: editor.isActive('taskList'),
              run: () => editor.chain().focus().toggleTaskList().run(),
            },
          ].map((row) => (
            <button
              key={row.label}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                row.run();
                setMenu(null);
              }}
              className="flowr-menu-item"
              aria-selected={row.active || undefined}
            >
              <row.Icon strokeWidth={2} />
              <span className="flex-1">{row.label}</span>
              {row.active ? (
                <Check className="flowr-menu-check h-3.5 w-3.5" strokeWidth={2.4} />
              ) : null}
            </button>
          ))}
        </FloatingMenu>
      ) : null}

      {menu?.kind === 'align' ? (
        <FloatingMenu anchor={menu.anchor} width={184} onClose={() => setMenu(null)}>
          {[
            { value: 'left' as const, label: 'Align left', Icon: AlignLeft },
            { value: 'center' as const, label: 'Align center', Icon: AlignCenter },
            { value: 'right' as const, label: 'Align right', Icon: AlignRight },
            { value: 'justify' as const, label: 'Justify', Icon: AlignJustify },
          ].map((row) => (
            <button
              key={row.value}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setBlockAlign(editor, row.value);
                setMenu(null);
              }}
              className="flowr-menu-item"
            >
              <row.Icon className="h-4 w-4" strokeWidth={2} />
              <span className="flex-1">{row.label}</span>
              {currentAlign === row.value ? (
                <Check className="flowr-menu-check h-3.5 w-3.5" strokeWidth={2.4} />
              ) : null}
            </button>
          ))}
        </FloatingMenu>
      ) : null}

      {menu?.kind === 'link' ? (
        <FloatingMenu anchor={menu.anchor} width={340} onClose={() => setMenu(null)}>
          <LinkPanel editor={editor} onClose={() => setMenu(null)} />
        </FloatingMenu>
      ) : null}

      {menu?.kind === 'more' ? (
        <FloatingMenu anchor={menu.anchor} width={220} onClose={() => setMenu(null)}>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
              setMenu(null);
            }}
            className="flowr-menu-item"
          >
            <TableIcon className="h-4 w-4" strokeWidth={2} />
            <span className="flex-1">Table</span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.chain().focus().toggleBlockquote().run();
              setMenu(null);
            }}
            className="flowr-menu-item"
          >
            <Quote className="h-4 w-4" strokeWidth={2} />
            <span className="flex-1">Quote</span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.chain().focus().toggleCodeBlock().run();
              setMenu(null);
            }}
            className="flowr-menu-item"
          >
            <Code className="h-4 w-4" strokeWidth={2} />
            <span className="flex-1">Code block</span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.chain().focus().setHorizontalRule().run();
              setMenu(null);
            }}
            className="flowr-menu-item"
          >
            <SeparatorHorizontal className="h-4 w-4" strokeWidth={2} />
            <span className="flex-1">Divider</span>
          </button>
          <div className="flowr-menu-divider" />
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.chain().focus().unsetAllMarks().clearNodes().run();
              setMenu(null);
            }}
            className="flowr-menu-item"
          >
            <Eraser className="h-4 w-4" strokeWidth={2} />
            <span className="flex-1">Clear formatting</span>
          </button>
        </FloatingMenu>
      ) : null}
    </div>,
    document.body,
  );
}
