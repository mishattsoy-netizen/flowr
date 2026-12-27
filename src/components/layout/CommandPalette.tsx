"use client";

import { useStore, generateId, generateTaskId } from '@/data/store';
import { getCanvasCommands } from '@/lib/canvas/canvasCommands';
import type { Entity, EntityType } from '@/data/store';
import { useChatStore } from '@/data/chatStore';
import { getEntityIcon } from '@/data/icons';
import { PageTypeChip } from '@/components/ui/new-page-chip';
import { ScrollFade } from '@/components/ui/ScrollFade';
import { Tooltip } from './Tooltip';
import { useState, useMemo, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import {
  Search, FileText, Frame, Folder, ArrowUp as ArrowUpIcon, ListTodo, Command as CommandIcon,
  MessageCircle, Settings2, LibraryBig, Home, Plug, FolderPlus, Clock, MousePointerClick} from 'lucide-react';
import { cn, stripHtml } from '@/lib/utils';

/**
 * Command palette (Ctrl+Space; editable in Settings → Shortcuts) — Flowr's Spotlight:
 *  - empty query: recommended action tiles (coloured chips, launcher style) + recent pages
 *  - query: page matches; when nothing matches the palette turns into "Ask Flowr":
 *    recommended actions stay visible and the AI star toggle becomes the blue send button
 *    (same technique as the launcher command bar)
 *  - "/" prefix: commands (coloured chips + shortcut)
 * The card grows/shrinks smoothly (height transition on measured content), no footer chrome.
 */

type IconType = typeof Search;

/**
 * Chip colours. Reserved page colours (never reused for anything else):
 * Note #7ea6ff, Canvas #b18cff, Interactive #ffc46b. Accents are unique per action;
 * default views/pages (Home, Chat, Tasks, Memory, Plugins, Settings) stay mono.
 */
const ACTION_COLORS = {
  note: '#7ea6ff',
  canvas: '#b18cff',
  task: '#fb923c',
  chat: '#22c55e',
  memory: '#f78fa7',
  settings: '#9aa7b8',
  vault: '#a3e635',
} as const;

interface Entry {
  key: string;
  idx: number;
  label: string;
  sub?: string;
  Icon: IconType;
  /** Accent colour for action/command chips; undefined = mono chip (default views). */
  color?: string;
  /** Action rows show an icon chip; page/chat results show a plain icon. */
  chip?: boolean;
  /** Compact coloured icon (no chip) — page rows use the reserved page colours. */
  iconColor?: string;
  run: () => void;
}

interface Section {
  key: string;
  label: string;
  kind: 'tiles' | 'rows';
  entries: Omit<Entry, 'idx'>[];
}

export function CommandPalette() {
  const isOpen = useStore((s) => s.isCommandPaletteOpen);
  const setOpen = useStore((s) => s.setCommandPaletteOpen);
  const entities = useStore((s) => s.entities);
  const recentEntityIds = useStore((s) => s.recentEntityIds);
  const setActiveEntityId = useStore((s) => s.setActiveEntityId);
  const openModal = useStore((s) => s.openModal);
  const openTaskPanel = useStore((s) => s.openTaskPanel);
  const addEntity = useStore((s) => s.addEntity);
  const conversations = useChatStore((s) => s.conversations);

  const [query, setQuery] = useState('');
  const [askMode, setAskMode] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  // Only keyboard navigation scrolls the list — hover/wheel must never yank the scroll position.
  const navByKeyRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [contentH, setContentH] = useState<number | null>(null);

  const close = useCallback(() => setOpen(false), [setOpen]);

  // Reset state when opening.
  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setAskMode(false);
    setActiveIdx(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [isOpen]);

  // Esc closes the palette even when the input lost focus (global while open).
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, setOpen]);

  // Smooth grow/shrink: track the measured content height and let CSS transition it.
  useLayoutEffect(() => {
    if (!isOpen) {
      setContentH(null);
      return;
    }
    const el = contentRef.current;
    if (!el) return;
    const measure = () => {
      const h = el.offsetHeight;
      setContentH((prev) => (prev === h ? prev : h));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen]);

  const q = query.trim();
  const qLower = q.toLowerCase();
  const isCommandMode = !askMode && query.startsWith('/');
  const askAI = useCallback(
    (text: string) => {
      close();
      const st = useStore.getState();
      useChatStore.getState().newChat();
      if (st.splitViewActive) st.exitSplitView();
      useStore.getState().setActiveEntityId('chat');
      void useChatStore.getState().send(text);
    },
    [close],
  );

  // ── Actions (default tiles, coloured like the launcher) ──────────────────
  const createPage = useCallback(
    (type: 'note' | 'canvas') => {
      const id = generateId();
      addEntity({
        id,
        title: `Untitled ${type === 'note' ? 'Note' : 'Design page'}`,
        type: type as EntityType,
        parentId: null,
        lastModified: Date.now(),
      });
      setActiveEntityId(id);
      close();
    },
    [addEntity, setActiveEntityId, close],
  );

  const recommended = useMemo(
    () => [
      { key: 'new-note', label: 'New note', color: ACTION_COLORS.note, Icon: FileText as IconType, run: () => createPage('note') },
      { key: 'new-canvas', label: 'New design page (posters, mockups, UI)', color: ACTION_COLORS.canvas, Icon: Frame as IconType, run: () => createPage('canvas') },
      {
        key: 'new-task',
        label: 'New task',
        color: ACTION_COLORS.task,
        Icon: ListTodo as IconType,
        run: () => {
          openTaskPanel(generateTaskId());
          close();
        },
      },
      {
        key: 'new-chat',
        label: 'New chat',
        color: ACTION_COLORS.chat,
        Icon: MessageCircle as IconType,
        run: () => {
          close();
          const st = useStore.getState();
          useChatStore.getState().newChat();
          if (st.splitViewActive) st.exitSplitView();
          useStore.getState().setActiveEntityId('chat');
        },
      },
      {
        key: 'memory',
        label: 'Memory',
        color: ACTION_COLORS.memory,
        Icon: LibraryBig as IconType,
        run: () => {
          setActiveEntityId('brain');
          close();
        },
      },
      {
        key: 'settings',
        label: 'Settings',
        color: ACTION_COLORS.settings,
        Icon: Settings2 as IconType,
        run: () => {
          openModal({ kind: 'settings' });
          close();
        },
      },
    ],
    [createPage, close, openTaskPanel, setActiveEntityId, openModal],
  );

  // ── Commands ("/…") ───────────────────────────────────────────────────────
  const commands = useMemo(
    () => [
      { id: 'note-create', label: 'Create note', description: 'New unsorted note', color: ACTION_COLORS.note as string | undefined, Icon: FileText as IconType, shortcut: '/note', aliases: [] as string[], run: () => createPage('note') },
      { id: 'canvas-create', label: 'Create design page', description: 'New design page', color: ACTION_COLORS.canvas as string | undefined, Icon: Frame as IconType, shortcut: '/canvas', aliases: [] as string[], run: () => createPage('canvas') },
      { id: 'task-open', label: 'Create task', description: 'Task creation window', color: ACTION_COLORS.task as string | undefined, Icon: ListTodo as IconType, shortcut: '/task', aliases: [] as string[], run: () => { openTaskPanel(generateTaskId()); close(); } },
      { id: 'vault-create', label: 'Create vault', description: 'New vault setup dialog', color: ACTION_COLORS.vault as string | undefined, Icon: FolderPlus as IconType, shortcut: '/vault', aliases: ['new vault', 'create vault'], run: () => { openModal({ kind: 'newVault' }); close(); } },
      { id: 'tasks', label: 'Open tasks', description: 'Tasks & kanban board', color: undefined as string | undefined, Icon: ListTodo as IconType, shortcut: '/tasks', aliases: ['kanban', 'board'], run: () => { setActiveEntityId('tracker'); close(); } },
      { id: 'chat', label: 'Go to chat', description: 'Chat page', color: undefined as string | undefined, Icon: MessageCircle as IconType, shortcut: '/chat', aliases: ['chat page'], run: () => { const st = useStore.getState(); if (st.splitViewActive) st.exitSplitView(); st.setActiveEntityId('chat'); close(); } },
      { id: 'memory', label: 'Open memory', description: 'Memory & brain', color: undefined as string | undefined, Icon: LibraryBig as IconType, shortcut: '/memory', aliases: ['brain'], run: () => { setActiveEntityId('brain'); close(); } },
      { id: 'routines', label: 'Open routines', description: 'Scheduled prompts', color: undefined as string | undefined, Icon: Clock as IconType, shortcut: '/routines', aliases: ['scheduled'], run: () => { setActiveEntityId('routines'); close(); } },
      { id: 'plugins', label: 'Open plugins', description: 'Plugins & skills', color: undefined as string | undefined, Icon: Plug as IconType, shortcut: '/plugins', aliases: ['skills'], run: () => { setActiveEntityId('plugins'); close(); } },
      { id: 'dashboard', label: 'Go to home', description: 'Dashboard', color: undefined as string | undefined, Icon: Home as IconType, shortcut: '/dashboard', aliases: [], run: () => { setActiveEntityId('dashboard'); close(); } },
      { id: 'settings', label: 'Open settings', description: 'Application settings', color: undefined as string | undefined, Icon: Settings2 as IconType, shortcut: '/settings', aliases: [], run: () => { openModal({ kind: 'settings' }); close(); } },
    ],
    [createPage, close, openModal, openTaskPanel, setActiveEntityId],
  );
  const filteredCommands = useMemo(() => {
    if (!isCommandMode) return [];
    const term = query.slice(1).toLowerCase().trim();
    // Canvas-scoped actions registered by the open canvas page (whiteboard S7): /zoom, /find, /page…
    const canvasCmds = getCanvasCommands().map((c) => ({
      id: `canvas-${c.key}`,
      label: c.label,
      description: 'Design page action',
      color: undefined as string | undefined,
      Icon: (c.Icon ?? Frame) as IconType,
      shortcut: c.shortcut ?? '',
      aliases: ['canvas', 'board'],
      run: () => { close(); c.run(); },
    }));
    const all = [...commands, ...canvasCmds];
    if (!term) return all;
    return all.filter(
      (c) =>
        c.id.includes(term) ||
        c.label.toLowerCase().includes(term) ||
        c.aliases.some((a) => a.includes(term)) ||
        c.shortcut.slice(1).includes(term),
    );
  }, [isCommandMode, query, commands, close]);

  // ── Page matches ──────────────────────────────────────────────────────────
  const matches = useMemo(() => {
    if (!q || isCommandMode) return [];
    return entities
      .filter((e) => stripHtml(e.title || '').toLowerCase().includes(qLower) || (e.tags ?? []).some((t) => t.toLowerCase().includes(qLower)))
      .slice(0, 10);
  }, [q, qLower, isCommandMode, entities]);

  const chatMatches = useMemo(() => {
    if (!q || isCommandMode) return [];
    return conversations.filter((c) => (c.title || '').toLowerCase().includes(qLower)).slice(0, 6);
  }, [q, qLower, isCommandMode, conversations]);

  const recentPages = useMemo(() => {
    const out: Entity[] = [];
    const seen = new Set<string>();
    for (const id of recentEntityIds) {
      const e = entities.find((x) => x.id === id && (x.type === 'note' || x.type === 'canvas' || x.type === 'page'));
      if (e && !seen.has(e.id)) {
        seen.add(e.id);
        out.push(e);
      }
      if (out.length === 3) break;
    }
    return out;
  }, [recentEntityIds, entities]);

  const noMatchAsk = !isCommandMode && q.length > 0 && matches.length === 0 && chatMatches.length === 0;
  const askActive = !isCommandMode && (askMode || noMatchAsk);
  const showSend = askActive && q.length > 0;

  // ── Sections for the current state ────────────────────────────────────────
  const sections: Section[] = useMemo(() => {
    const tiles: Omit<Entry, 'idx'>[] = recommended.map((a) => ({ key: a.key, label: a.label, Icon: a.Icon, color: a.color, chip: true, run: a.run }));
    const pageEntry = (e: Entity): Omit<Entry, 'idx'> => ({
      key: e.id,
      label: stripHtml(e.title || 'Untitled'),
      Icon: entityIcon(e),
      // Compact colour coding: icon tint only, no chip background. Reserved page colours.
      ...(pageIconColor(e) ? { iconColor: pageIconColor(e) } : {}),
      run: () => {
        setActiveEntityId(e.id);
        close();
      },
    });
    const out: Section[] = [];
    if (showSend && !noMatchAsk) {
      // Explicit Ask toggle with text: only the send hint is shown (matches the launcher behaviour).
      return out;
    }
    if (isCommandMode) {
      if (filteredCommands.length > 0) {
        out.push({
          key: 'commands',
          label: 'Commands',
          kind: 'rows',
          entries: filteredCommands.map((c) => ({ key: c.id, label: c.label, sub: c.shortcut, Icon: c.Icon, color: c.color, chip: true, run: c.run })),
        });
      } else {
        out.push({ key: 'actions', label: 'Recommended', kind: 'tiles', entries: tiles });
      }
      return out;
    }
    if (q.length > 0) {
      if (matches.length > 0) {
        out.push({ key: 'pages', label: 'Pages', kind: 'rows', entries: matches.map(pageEntry) });
      }
      if (chatMatches.length > 0) {
        out.push({
          key: 'chats',
          label: 'Chats',
          kind: 'rows',
          entries: chatMatches.map((c) => ({
            key: `chat-${c.id}`,
            label: stripHtml(c.title || 'Untitled chat'),
            Icon: MessageCircle as IconType,
            run: () => {
              close();
              const st = useStore.getState();
              if (st.splitViewActive) st.exitSplitView();
              useStore.getState().setActiveEntityId('chat');
              void useChatStore.getState().openChat(c.id);
            },
          })),
        });
      }
      if (matches.length === 0 && chatMatches.length === 0) {
        // Nothing found → the AI fallback: recommended actions stay available.
        out.push({ key: 'actions', label: 'Recommended', kind: 'tiles', entries: tiles });
      }
      return out;
    }
    // Default state: recommended actions + recent pages.
    out.push({ key: 'actions', label: 'Actions', kind: 'tiles', entries: tiles });
    if (recentPages.length > 0) {
      out.push({ key: 'recent', label: 'Recent', kind: 'rows', entries: recentPages.map(pageEntry) });
    }
    return out;
  }, [recommended, filteredCommands, matches, chatMatches, recentPages, showSend, noMatchAsk, isCommandMode, q.length, setActiveEntityId, close]);

  // Assign flat indices in render order for arrow-key navigation.
  const entries: Entry[] = useMemo(() => {
    const flat: Entry[] = [];
    for (const sec of sections) {
      for (const e of sec.entries) {
        const withIdx = { ...e, idx: flat.length };
        flat.push(withIdx);
      }
    }
    return flat;
  }, [sections]);

  useEffect(() => {
    setActiveIdx(0);
    navByKeyRef.current = false;
    listRef.current?.scrollTo({ top: 0 });
  }, [query, askMode]);

  useEffect(() => {
    if (activeIdx >= entries.length && entries.length > 0) setActiveIdx(entries.length - 1);
  }, [entries.length, activeIdx]);

  useEffect(() => {
    if (!navByKeyRef.current) return;
    navByKeyRef.current = false;
    const el = listRef.current?.querySelector(`[data-index="${activeIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  const submit = useCallback(() => {
    if (showSend) {
      if (q) askAI(q);
      return;
    }
    const target = entries[Math.min(activeIdx, entries.length - 1)];
    target?.run();
  }, [showSend, q, askAI, entries, activeIdx]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (entries.length) {
          navByKeyRef.current = true;
          setActiveIdx((i) => (i + 1) % entries.length);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (entries.length) {
          navByKeyRef.current = true;
          setActiveIdx((i) => (i - 1 + entries.length) % entries.length);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    },
    [entries.length, submit, close],
  );

  if (!isOpen) return null;

  const sectionLabel = (text: string) => (
    <div className="px-2 pb-1 pt-1.5 text-[11.5px] font-medium text-[var(--bone-35)]">{text}</div>
  );

  const chip = (e: Entry) =>
    e.color ? (
      <PageTypeChip color={e.color} icon={e.Icon} />
    ) : (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[var(--bone-6)] text-[var(--bone-60)]">
        <e.Icon strokeWidth={2} className="h-4 w-4" />
      </span>
    );

  const renderTile = (e: Entry) => {
    const active = e.idx === activeIdx;
    return (
      <button
        key={e.key}
        type="button"
        data-index={e.idx}
        onMouseEnter={() => setActiveIdx(e.idx)}
        onClick={e.run}
        className={cn(
          'flex h-11 items-center gap-2 rounded-[10px] border p-2 text-left text-[13px] font-medium tracking-wide',
          active
            ? 'border-[var(--bone-30)] bg-[var(--bone-6)] text-[var(--bone-100)]'
            : 'border-[var(--bone-10)] bg-[var(--bone-3)] text-[var(--bone-90)] hover:border-[var(--bone-30)] hover:bg-[var(--bone-6)]',
        )}
      >
        {chip(e)}
        <span className="min-w-0 flex-1 truncate">{e.label}</span>
      </button>
    );
  };

  const renderRow = (e: Entry) => {
    const active = e.idx === activeIdx;
    return (
      <button
        key={e.key}
        type="button"
        data-index={e.idx}
        onMouseEnter={() => setActiveIdx(e.idx)}
        onClick={e.run}
        className={cn('flowr-menu-item', active && 'bg-[var(--hover-bg)]')}
      >
        {e.chip ? (
          chip(e)
        ) : (
          <e.Icon
            strokeWidth={1.75}
            className={cn('h-3.5 w-3.5 shrink-0', e.iconColor ? undefined : 'text-[var(--bone-60)]')}
            style={e.iconColor ? { color: e.iconColor } : undefined}
          />
        )}
        <span className="min-w-0 flex-1 truncate">{e.label}</span>
        {e.sub ? <span className="shrink-0 pl-2 text-[11.5px] text-[var(--bone-35)]">{e.sub}</span> : null}
      </button>
    );
  };

  // Flatten sections with global indices for rendering.
  let cursor = 0;
  const indexedSections = sections.map((sec) => ({
    ...sec,
    entries: sec.entries.map((e) => ({ ...e, idx: cursor++ })),
  }));

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4" onClick={close}>
      <div className="absolute inset-0 bg-black/40" />
      <div className="relative w-full max-w-[560px] px-4" onClick={(e) => e.stopPropagation()}>
        <div
          className="overflow-hidden rounded-[14px] border border-[var(--bone-12)] bg-[var(--app-panel)] shadow-[0_24px_64px_rgba(0,0,0,0.55)]"
          style={{
            height: contentH != null ? contentH : undefined,
            transition: contentH != null ? 'height 150ms cubic-bezier(0.25, 0.9, 0.3, 1)' : undefined,
            willChange: 'height',
          }}
        >
          <div ref={contentRef} className="flex flex-col">
            {/* Search / Ask input with the star toggle ↔ blue send morph */}
            <div className="flex items-center gap-2.5 px-3.5 py-3">
              {isCommandMode ? (
                <CommandIcon strokeWidth={2} className="h-4 w-4 shrink-0 text-[var(--bone-50)]" />
              ) : (
                <Search strokeWidth={2} className="h-4 w-4 shrink-0 text-[var(--bone-35)]" />
              )}
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={askMode ? 'Ask Flowr anything…' : 'Search pages or ask Flowr…'}
                aria-label="Search pages or ask Flowr"
                className="min-w-0 flex-1 bg-transparent text-[14.5px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]"
                autoComplete="off"
                spellCheck={false}
              />
              {showSend ? (
                <Tooltip content="Send" delay={400}>
                  <button
                    type="button"
                    aria-label="Send message"
                    onClick={() => q && askAI(q)}
                    className="btn-pop flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--brand-blue)] text-white hover:brightness-110"
                  >
                    <ArrowUpIcon className="h-4 w-4" strokeWidth={2.4} />
                  </button>
                </Tooltip>
              ) : (
                <Tooltip content="Ask Flowr" delay={400}>
                  <button
                    type="button"
                    aria-pressed={askActive}
                    aria-label="Toggle Ask"
                    onClick={() => {
                      setAskMode((v) => !v);
                      inputRef.current?.focus();
                    }}
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] transition-colors',
                      askActive
                        ? 'bg-[color-mix(in_srgb,var(--brand-blue)_22%,transparent)] text-[var(--brand-blue)]'
                        : 'text-[var(--bone-60)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="block h-[17px] w-[17px] bg-current"
                      style={{
                        WebkitMaskImage: "url('/Main brand icons/Ai star.svg')",
                        WebkitMaskSize: 'contain',
                        WebkitMaskRepeat: 'no-repeat',
                        WebkitMaskPosition: 'center',
                        maskImage: "url('/Main brand icons/Ai star.svg')",
                        maskSize: 'contain',
                        maskRepeat: 'no-repeat',
                        maskPosition: 'center',
                      }}
                    />
                  </button>
                </Tooltip>
              )}
            </div>

            {/* Body */}
            <ScrollFade innerRef={listRef} className="flex max-h-[min(54vh,420px)] flex-col gap-1 overflow-y-auto px-1.5 pb-3.5">
              {indexedSections.map((sec, i) => (
                <div key={sec.key}>
                  {sectionLabel(sec.label)}
                  {sec.kind === 'tiles' ? (
                    <div className="grid grid-cols-2 gap-1.5 px-0.5">{sec.entries.map(renderTile)}</div>
                  ) : (
                    <div className="flex flex-col gap-[1px]">{sec.entries.map(renderRow)}</div>
                  )}
                  {i < indexedSections.length - 1 && sec.kind !== 'tiles' && <div className="mx-2 mt-1.5 h-px bg-[var(--bone-6)]" />}
                </div>
              ))}
              {showSend && (
                <p className="px-2 pb-0.5 pt-1.5 text-[11.5px] text-[var(--bone-35)]">↵ Ask Flowr — opens chat</p>
              )}
            </ScrollFade>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Reserved page colours for compact row icons (note / canvas / interactive only). */
function pageIconColor(e: Entity): string | undefined {
  if (e.type === 'note') return ACTION_COLORS.note;
  if (e.type === 'canvas') return ACTION_COLORS.canvas;
  if (e.type === 'page' || (e.type as string) === 'interactive') return '#ffc46b';
  return undefined;
}

// Helper to get an entity's icon (custom icon, canvas frame, note file, folder…)
function entityIcon(typeOrEntity: EntityType | Entity, entity?: Entity): IconType {
  const e = typeof typeOrEntity === 'string' ? entity : typeOrEntity;
  const type = typeof typeOrEntity === 'string' ? typeOrEntity : typeOrEntity.type;
  if (type === 'folder' && e?.icon) return getEntityIcon(e.icon) as unknown as IconType;
  switch (type) {
    case 'canvas':
      return Frame as unknown as IconType;
    case 'page':
      return MousePointerClick as unknown as IconType;
    case 'folder':
      return Folder as unknown as IconType;
    case 'note':
    default:
      return FileText as unknown as IconType;
  }
}
