"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useEscapeClose, usePopupLayer } from '@/components/ui/menu';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import {
  BookOpen,
  Check,
  Copy,
  Download,
  FileCode,
  FileJson,
  FileText,
  Globe,
  Link,
  MoreVertical,
  Pencil,
  Plus,
  Star,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useStore, type Entity } from '@/data/store';
import { requestDelete } from '@/data/deleteActions';
import { vaultClient } from '@/data/vaultClient';
import { recordNoteWrite } from '@/data/vaultSync';
import { markdownToDoc, docToMarkdown } from '@/lib/note-editor/codec';
import { docToEditorBlocks } from '@/lib/note-editor/legacy';
import type { NoteDoc, NoteNode } from '@/lib/note-editor/types';
import { blocksToMarkdown as legacyBlocksToMarkdown } from '@/lib/editor/markdownBlocks';
import { Portal } from '@/components/layout/Portal';
import { Tooltip } from '@/components/layout/Tooltip';
import { OverlayScrollbar } from '@/components/tracker/OverlayScrollbar';
import { buildSolidExtensions } from './extensions';
import { EditorToolbar, toggleDashedList, type ToolbarPosition } from './EditorToolbar';
import {
  NewMentionMenu,
  SlashMenu,
  type MentionMenuState,
  type SlashMenuState,
} from './EditorMenus';
import { TableChrome } from './TableChrome';
import { MediaChrome } from './MediaChrome';
import { NoteOutlineRail } from './NoteOutlineRail';
import { parseDelimitedTable, tablePasteToTiptap } from '@/lib/note-editor/tablePaste';
import { getScrollPosition, saveScrollPosition, settleScroll } from '@/lib/scrollMemory';
import { useSurfaceId } from '@/components/layout/SurfaceContext';

interface SolidNoteEditorProps {
  entity: Entity;
  isLoading?: boolean;
}

type SaveStatus = 'saved' | 'saving' | 'error';

function initialMarkdownFor(entity: Entity): string {
  if (typeof entity.markdown === 'string') return entity.markdown;
  if (entity.content?.length) return legacyBlocksToMarkdown(entity.content);
  return '';
}

function ensureEmptyParagraphs(doc: NoteDoc): NoteDoc {
  const content = doc.content ?? [];
  if (!content.length) return doc;
  const out: NoteNode[] = [];
  for (let i = 0; i < content.length; i++) {
    const node = content[i];
    out.push(node);
    if (node.type === 'table' || node.type === 'horizontalRule') {
      const next = content[i + 1];
      if (!next || next.type !== 'paragraph') out.push({ type: 'paragraph' });
    }
  }
  return { ...doc, content: out };
}

function editorDocFromMarkdown(markdown: string): NoteDoc {
  const doc = markdownToDoc(markdown);
  if (!doc.content?.length) {
    return { type: 'doc', content: [{ type: 'paragraph' }] };
  }
  return ensureEmptyParagraphs(doc);
}

/** Put the caret after the last character; non-text endings get an empty paragraph below them. */
function focusEndOfNote(ed: Editor): void {
  const { doc, schema } = ed.state;
  const last = doc.lastChild;
  if (!last) {
    ed.chain().focus('end').run();
    return;
  }
  const focusable =
    last.isTextblock ||
    ['bulletList', 'orderedList', 'dashedList', 'taskList', 'blockquote'].includes(last.type.name);
  if (!focusable) {
    const paragraph = schema.nodes.paragraph.create();
    const end = doc.content.size;
    const tr = ed.state.tr.insert(end, paragraph);
    tr.setSelection(TextSelection.near(tr.doc.resolve(end + 1)));
    ed.view.dispatch(tr.scrollIntoView());
    ed.commands.focus();
    return;
  }
  ed.chain().focus('end').run();
}

function formatDate(date: string | number): string {
  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * The element that actually scrolls this note. In the main column that is the note's own
 * OverlayScrollbar; in a split column the column's outer OverlayScrollbar scrolls instead, so walk
 * up to the nearest scrolling ancestor.
 */
function scrollContainerFor(el: HTMLElement): HTMLElement {
  let cur: HTMLElement | null = el;
  while (cur) {
    const oy = getComputedStyle(cur).overflowY;
    if (oy === 'auto' || oy === 'scroll') return cur;
    cur = cur.parentElement;
  }
  return el;
}

const ScrollWrapper = ({
  children,
  isSplit,
  scrollRef,
}: {
  children: React.ReactNode;
  isSplit: boolean;
  scrollRef?: (node: HTMLDivElement | null) => void;
}) => {
  if (isSplit) {
    return (
      <div
        id="note-editor-container"
        ref={scrollRef}
        className="note-editor-bg min-h-0 flex-1 overflow-hidden"
      >
        {children}
      </div>
    );
  }
  return (
    <OverlayScrollbar
      thumbOffsetRight={0}
      thumbRightClass="right-0"
      scrollRef={scrollRef}
      scrollProps={{ id: 'note-editor-container' } as never}
      className="note-editor-bg min-h-0 flex-1"
      scrollClassName="note-editor-bg flex-1"
    >
      {children}
    </OverlayScrollbar>
  );
};

function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function SolidNoteEditor({ entity, isLoading }: SolidNoteEditorProps) {
  const renameEntity = useStore((s) => s.renameEntity);
  const updateEntityMeta = useStore((s) => s.updateEntityMeta);
  const setTagsForEntity = useStore((s) => s.setTagsForEntity);
  const favoriteIds = useStore((s) => s.favoriteIds);
  const toggleFavorite = useStore((s) => s.toggleFavorite);
  const duplicateEntity = useStore((s) => s.duplicateEntity);
  const openModal = useStore((s) => s.openModal);
  const splitViewActive = useStore((s) => s.splitViewActive);
  const isReadMode = useStore((s) => !!s.readModeStates[entity.id]);
  const setReadMode = useStore((s) => s.setReadMode);

  const initialMarkdownRef = useRef<string>(initialMarkdownFor(entity));
  const initialDocRef = useRef<NoteDoc>(editorDocFromMarkdown(initialMarkdownRef.current));
  const lastDocMarkdownRef = useRef<string>(docToMarkdown(initialDocRef.current));
  const lastSavedMarkdownRef = useRef<string>(initialMarkdownRef.current);
  const latestMarkdownRef = useRef<string>(initialMarkdownRef.current);
  const suppressUpdatesRef = useRef(false);
  const savingRef = useRef(false);
  const retryAfterSaveRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editorEmpty, setEditorEmpty] = useState(initialMarkdownRef.current.trim().length === 0);
  const [conflictMarkdown, setConflictMarkdown] = useState<string | null>(null);

  const [title, setTitle] = useState(entity.title);
  const titleFocusRef = useRef(false);
  const titleRef = useRef<HTMLTextAreaElement>(null);

  const [addingTag, setAddingTag] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const tagInputRef = useRef<HTMLInputElement>(null);

  const [toolbarPos, setToolbarPos] = useState<ToolbarPosition | null>(null);
  const [noteScroller, setNoteScroller] = useState<HTMLDivElement | null>(null);
  const attachNoteScroller = useCallback((node: HTMLDivElement | null) => {
    setNoteScroller(node);
  }, []);
  const surfaceId = useSurfaceId();
  // Reading position memory: the editor is rebuilt every time the note is reopened, so the scroll
  // offset is kept in the session scroll memory and re-applied once the content has laid out.
  // Keyed per surface: the same note in the main column and in a split column keeps two spots.
  const restoringNoteScrollRef = useRef(false);
  const cancelNoteRestoreRef = useRef<(() => void) | null>(null);
  const noteScrollTopRef = useRef(0);
  const noteScrollKey = `note:${surfaceId}:${entity.id}`;
  useEffect(() => {
    const el = noteScroller;
    if (!el) return;
    const scroller = scrollContainerFor(el);
    const key = noteScrollKey;
    noteScrollTopRef.current = scroller.scrollTop;
    const onScroll = () => {
      noteScrollTopRef.current = scroller.scrollTop;
      if (restoringNoteScrollRef.current) return;
      saveScrollPosition(key, scroller.scrollTop);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      // Flush the last known offset when the note closes (covers a scroll with no trailing event).
      // While a restore is still settling its own onDone saves the settled spot instead.
      if (!restoringNoteScrollRef.current) saveScrollPosition(key, noteScrollTopRef.current);
    };
  }, [noteScroller, noteScrollKey]);
  useEffect(() => {
    const el = noteScroller;
    if (!el || isLoading) return;
    const scroller = scrollContainerFor(el);
    const key = noteScrollKey;
    const saved = getScrollPosition(key);
    if (!saved) {
      // Split panes reuse one scroll container across tabs: without a saved spot, start at the top
      // instead of inheriting the previous tab's offset.
      if (scroller.scrollTop > 0) scroller.scrollTop = 0;
      return;
    }
    const apply = (target: HTMLElement) => {
      const max = Math.max(0, target.scrollHeight - target.clientHeight);
      const want = Math.min(saved, max);
      if (Math.abs(target.scrollTop - want) > 0.5) target.scrollTop = want;
      return max > 0 && Math.abs(target.scrollTop - want) <= 1;
    };
    let done = false;
    const unlisten = () => {
      window.removeEventListener('wheel', stop, true);
      window.removeEventListener('touchstart', stop, true);
      window.removeEventListener('keydown', stop, true);
      scroller.removeEventListener('mousedown', stop);
    };
    const stop = () => {
      if (done) return;
      done = true;
      restoringNoteScrollRef.current = false;
      cancelNoteRestoreRef.current?.();
      cancelNoteRestoreRef.current = null;
      unlisten();
    };
    restoringNoteScrollRef.current = true;
    apply(scroller);
    // Real input (wheel, touch, typing, grabbing the scrollbar or clicking into the text) wins
    // over the restore so the reader is never dragged back.
    window.addEventListener('wheel', stop, { capture: true, passive: true });
    window.addEventListener('touchstart', stop, { capture: true, passive: true });
    window.addEventListener('keydown', stop, true);
    scroller.addEventListener('mousedown', stop);
    cancelNoteRestoreRef.current = settleScroll(() => scroller, apply, {
      maxMs: 700,
      onDone: () => {
        if (done) return;
        done = true;
        restoringNoteScrollRef.current = false;
        cancelNoteRestoreRef.current = null;
        unlisten();
        // Keep the settled spot (late layout can move it a little) unless the note had no height yet.
        if (scroller.scrollHeight - scroller.clientHeight > 0) saveScrollPosition(key, scroller.scrollTop);
      },
    });
    return () => {
      stop();
    };
  }, [noteScroller, isLoading, noteScrollKey]);
  const toolbarScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [slashMenu, setSlashMenu] = useState<SlashMenuState | null>(null);
  const [mentionMenu, setMentionMenu] = useState<MentionMenuState | null>(null);
  const dismissedTriggerRef = useRef<string | null>(null);

  const [optionsMenuPos, setOptionsMenuPos] = useState<{ x: number; y: number } | null>(null);
  useEscapeClose(optionsMenuPos !== null, () => setOptionsMenuPos(null));
  usePopupLayer(optionsMenuPos !== null, () => setOptionsMenuPos(null));

  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const scheduleSave = useCallback((markdown: string, delay = 500) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void saveNowRef.current(markdown);
    }, delay);
  }, []);

  const saveNowRef = useRef<(markdown: string) => Promise<void>>(async () => {});

  const saveNow = useCallback(
    async (markdown: string) => {
      if (markdown === lastSavedMarkdownRef.current) {
        setSaveStatus('saved');
        return;
      }
      if (savingRef.current) {
        retryAfterSaveRef.current = true;
        return;
      }
      savingRef.current = true;
      setSaveStatus('saving');
      setSaveError(null);
      let succeeded = false;
      try {
        const res = await vaultClient.updateNote(entity.id, { markdown });
        const saved = res.markdown ?? markdown;
        const blocks = docToEditorBlocks(markdownToDoc(saved));
        lastSavedMarkdownRef.current = saved;
        recordNoteWrite(entity.id, { markdown: saved, blocks, path: res.path });
        succeeded = true;
        if (latestMarkdownRef.current === markdown) {
          setSaveStatus('saved');
        }
      } catch (err) {
        setSaveStatus('error');
        setSaveError(err instanceof Error ? err.message : 'Could not save note');
      } finally {
        savingRef.current = false;
        if (succeeded && retryAfterSaveRef.current) {
          retryAfterSaveRef.current = false;
          const latest = latestMarkdownRef.current;
          if (latest !== lastSavedMarkdownRef.current) scheduleSave(latest, 150);
        } else if (!succeeded) {
          retryAfterSaveRef.current = false;
        }
      }
    },
    [entity.id, scheduleSave],
  );

  useEffect(() => {
    saveNowRef.current = saveNow;
  }, [saveNow]);

  const handleEditorUpdate = useCallback(
    (ed: Editor) => {
      if (suppressUpdatesRef.current) return;
      const md = docToMarkdown(ed.getJSON() as NoteDoc);
      setEditorEmpty(ed.isEmpty);
      // View-only transactions (e.g. heading collapse attrs) produce the same
      // Markdown; never turn them into disk writes.
      if (md === lastDocMarkdownRef.current) return;
      lastDocMarkdownRef.current = md;
      latestMarkdownRef.current = md;
      if (md === lastSavedMarkdownRef.current) {
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        setSaveStatus('saved');
        return;
      }
      setSaveStatus('saving');
      scheduleSave(md, 500);
    },
    [scheduleSave],
  );

  const handleUpdateRef = useRef(handleEditorUpdate);
  useEffect(() => {
    handleUpdateRef.current = handleEditorUpdate;
  }, [handleEditorUpdate]);

  const editor = useEditor({
    extensions: buildSolidExtensions(),
    content: initialDocRef.current,
    editable: !isReadMode,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: 'flowr-tiptap focus:outline-none',
        spellcheck: 'true',
      },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
          const ed = editorRef.current;
          if (ed && !ed.state.selection.empty && ed.isEditable) {
            event.preventDefault();
            window.dispatchEvent(new CustomEvent('flowr:editor-open-link'));
            return true;
          }
        }
        return false;
      },
      handlePaste: (view, event) => {
        const text = event.clipboardData?.getData('text/plain') ?? '';
        if (!text || !text.includes('\n')) return false;
        const { state } = view;
        const { $from } = state.selection;
        for (let d = $from.depth; d > 0; d--) {
          const name = $from.node(d).type.name;
          if (name === 'table' || name === 'codeBlock') return false;
        }
        const parsed = parseDelimitedTable(text);
        if (!parsed) return false;
        let node;
        try {
          node = state.schema.nodeFromJSON(tablePasteToTiptap(parsed));
        } catch {
          return false;
        }
        const tr = state.tr;
        if (
          state.selection.empty &&
          $from.parent.type.name === 'paragraph' &&
          $from.parent.content.size === 0
        ) {
          tr.replaceWith($from.before($from.depth), $from.after($from.depth), node);
        } else {
          let depth = $from.depth;
          while (depth > 1) depth -= 1;
          tr.insert($from.after(depth), node);
        }
        event.preventDefault();
        view.dispatch(tr.scrollIntoView());
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => handleUpdateRef.current(ed),
  });

  const editorRef = useRef<Editor | null>(null);
  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  // Editable state follows reading mode.
  useEffect(() => {
    editor?.setEditable(!isReadMode);
  }, [editor, isReadMode]);

  // Title state sync
  useEffect(() => {
    if (!titleFocusRef.current) setTitle(entity.title);
  }, [entity.title]);

  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [title]);

  // External disk changes: reload when clean, otherwise offer conflict reload.
  useEffect(() => {
    const incoming = entity.markdown;
    if (incoming === undefined) return;
    if (incoming === lastSavedMarkdownRef.current) {
      setConflictMarkdown(null);
      return;
    }
    if (incoming === latestMarkdownRef.current) return;
    if (
      savingRef.current ||
      latestMarkdownRef.current !== lastSavedMarkdownRef.current
    ) {
      setConflictMarkdown(incoming);
      return;
    }
    if (!editor) return;
    suppressUpdatesRef.current = true;
    editor.commands.setContent(editorDocFromMarkdown(incoming), { emitUpdate: false });
    suppressUpdatesRef.current = false;
    lastDocMarkdownRef.current = docToMarkdown(editor.getJSON() as NoteDoc);
    lastSavedMarkdownRef.current = incoming;
    latestMarkdownRef.current = incoming;
    setEditorEmpty(editor.isEmpty);
    setSaveStatus('saved');
    setConflictMarkdown(null);
  }, [entity.markdown, editor]);

  const reloadFromDisk = useCallback(() => {
    if (!conflictMarkdown || !editor) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    suppressUpdatesRef.current = true;
    editor.commands.setContent(editorDocFromMarkdown(conflictMarkdown), {
      emitUpdate: false,
    });
    suppressUpdatesRef.current = false;
    lastDocMarkdownRef.current = docToMarkdown(editor.getJSON() as NoteDoc);
    lastSavedMarkdownRef.current = conflictMarkdown;
    latestMarkdownRef.current = conflictMarkdown;
    setEditorEmpty(editor.isEmpty);
    setSaveStatus('saved');
    setSaveError(null);
    setConflictMarkdown(null);
  }, [conflictMarkdown, editor]);

  // Flush pending edits on unmount / note switch (component is keyed per note).
  useEffect(() => {
    const noteId = entity.id;
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      const md = latestMarkdownRef.current;
      if (md === lastSavedMarkdownRef.current) return;
      void vaultClient
        .updateNote(noteId, { markdown: md })
        .then((res) => {
          const saved = res.markdown ?? md;
          recordNoteWrite(noteId, {
            markdown: saved,
            blocks: docToEditorBlocks(markdownToDoc(saved)),
            path: res.path,
          });
        })
        .catch(() => undefined);
    };
  }, [entity.id]);

  // Selection toolbar geometry.
  const updateToolbar = useCallback(() => {
    const ed = editorRef.current;
    if (!ed || !ed.isEditable || readModeRef.current) {
      setToolbarPos(null);
      return;
    }
    const { selection } = ed.state;
    if (
      !(selection instanceof TextSelection) ||
      selection.empty ||
      ed.isActive('codeBlock')
    ) {
      setToolbarPos(null);
      return;
    }
    const from = ed.view.coordsAtPos(selection.from);
    const to = ed.view.coordsAtPos(selection.to);
    const centerX = (Math.min(from.left, to.left) + Math.max(from.right, to.right)) / 2;
    const top = Math.min(from.top, to.top) - 10;
    const placement: 'top' | 'bottom' = top > 76 ? 'top' : 'bottom';
    const y = placement === 'top' ? top : Math.max(from.bottom, to.bottom) + 10;
    const half = Math.min(300, window.innerWidth / 2 - 8);
    const x = Math.min(Math.max(centerX, half), Math.max(half, window.innerWidth - half));
    setToolbarPos({ x, y, placement });
  }, []);

  const readModeRef = useRef(isReadMode);
  useEffect(() => {
    readModeRef.current = isReadMode;
    if (isReadMode) {
      setToolbarPos(null);
      setSlashMenu(null);
      setMentionMenu(null);
    }
    updateToolbar();
  }, [isReadMode, updateToolbar]);

  useEffect(() => {
    if (!editor) return;
    const onSelection = () => updateToolbar();
    const editDom = editor.view.dom as HTMLElement;
    const hideToolbarForScroll = (e: Event) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target && target !== document.documentElement) {
        const related = target.id === 'note-editor-container' || target.contains(editDom) || editDom.contains(target);
        if (!related) return;
      }
      const bar = document.querySelector('.flowr-editor-toolbar') as HTMLElement | null;
      if (bar) bar.style.visibility = 'hidden';
      if (toolbarScrollTimerRef.current) clearTimeout(toolbarScrollTimerRef.current);
      toolbarScrollTimerRef.current = setTimeout(() => {
        toolbarScrollTimerRef.current = null;
        updateToolbar();
        window.setTimeout(() => {
          const nextBar = document.querySelector('.flowr-editor-toolbar') as HTMLElement | null;
          if (nextBar) nextBar.style.visibility = '';
        }, 0);
      }, 140);
    };
    editor.on('selectionUpdate', onSelection);
    editor.on('transaction', onSelection);
    const hideToolbarForLayout = () => {
      const bar = document.querySelector('.flowr-editor-toolbar') as HTMLElement | null;
      if (bar) bar.style.visibility = 'hidden';
      if (toolbarScrollTimerRef.current) clearTimeout(toolbarScrollTimerRef.current);
      toolbarScrollTimerRef.current = setTimeout(() => {
        toolbarScrollTimerRef.current = null;
        updateToolbar();
        window.setTimeout(() => {
          const nextBar = document.querySelector('.flowr-editor-toolbar') as HTMLElement | null;
          if (nextBar) nextBar.style.visibility = '';
        }, 0);
      }, 120);
    };
    window.addEventListener('resize', hideToolbarForLayout);
    let ro: ResizeObserver | null = null;
    let lastWidth = noteScroller?.clientWidth ?? 0;
    if (noteScroller && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        const w = noteScroller.clientWidth;
        if (w !== lastWidth) {
          lastWidth = w;
          hideToolbarForLayout();
        }
      });
      ro.observe(noteScroller);
    }
    document.addEventListener('scroll', hideToolbarForScroll, true);
    return () => {
      editor.off('selectionUpdate', onSelection);
      editor.off('transaction', onSelection);
      window.removeEventListener('resize', hideToolbarForLayout);
      ro?.disconnect();
      document.removeEventListener('scroll', hideToolbarForScroll, true);
      if (toolbarScrollTimerRef.current) clearTimeout(toolbarScrollTimerRef.current);
    };
  }, [editor, updateToolbar, noteScroller]);

  // Undo/redo must also work when focus sits on a drag handle, the settings handle or a note blank area
  // (ProseMirror only receives Mod-Z while its contenteditable is focused). When focus is inside the
  // editor/inputs/menus, let those handle the shortcut natively.
  useEffect(() => {
    if (!editor) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest?.(
          'input, textarea, [contenteditable="true"], [role="dialog"], [role="menu"], .flowr-menu',
        )
      ) {
        return;
      }
      if (!editor.isEditable) return;
      e.preventDefault();
      if (key === 'y' || e.shiftKey) editor.commands.redo();
      else editor.commands.undo();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [editor]);

  // Slash (`/`) and mention (`[[`) trigger detection.
  useEffect(() => {
    if (!editor) return;
    const recompute = () => {
      const ed = editorRef.current;
      if (!ed || !ed.isEditable || readModeRef.current) {
        setSlashMenu(null);
        setMentionMenu(null);
        return;
      }
      const { state } = ed;
      const { selection } = state;
      if (!selection.empty) {
        setSlashMenu(null);
        setMentionMenu(null);
        return;
      }
      const $from = selection.$from;
      if (!$from.parent.isTextblock || $from.parent.type.name === 'codeBlock') {
        setSlashMenu(null);
        setMentionMenu(null);
        return;
      }
      const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\0');
      const signature = `${$from.pos}:${textBefore}`;
      if (dismissedTriggerRef.current === signature) {
        return;
      }
      const mentionMatch = /\[\[([^\[\]\n]*)$/.exec(textBefore);
      if (mentionMatch && mentionMatch[1].length <= 40) {
        const coords = ed.view.coordsAtPos(selection.from);
        setSlashMenu(null);
        setMentionMenu({
          query: mentionMatch[1],
          from: selection.from - mentionMatch[0].length,
          to: selection.from,
          x: coords.left,
          y: coords.bottom,
        });
        return;
      }
      const slashMatch = /(?:^|\s)\/([^/\n]*)$/.exec(textBefore);
      if (slashMatch && slashMatch[1].length <= 32) {
        const coords = ed.view.coordsAtPos(selection.from);
        setMentionMenu(null);
        setSlashMenu({
          query: slashMatch[1],
          from: selection.from - (slashMatch[0].length - (slashMatch[0].startsWith('/') ? 0 : 1)),
          to: selection.from,
          x: coords.left,
          y: coords.bottom,
        });
        return;
      }
      setSlashMenu(null);
      setMentionMenu(null);
    };
    const onUpdate = () => recompute();
    const onBlur = () => {
      setSlashMenu(null);
      setMentionMenu(null);
    };
    editor.on('update', onUpdate);
    editor.on('selectionUpdate', onUpdate);
    editor.on('blur', onBlur);
    return () => {
      editor.off('update', onUpdate);
      editor.off('selectionUpdate', onUpdate);
      editor.off('blur', onBlur);
    };
  }, [editor]);

  const pickMedia = useCallback(
    (kind: 'image' | 'video') => {
      const ed = editorRef.current;
      if (!ed) return;
      if (kind === 'image') imageInputRef.current?.click();
      else videoInputRef.current?.click();
    },
    [],
  );

  const insertFile = useCallback(
    (kind: 'image' | 'video', file: File) => {
      const ed = editorRef.current;
      if (!ed) return;
      const reader = new FileReader();
      reader.onload = () => {
        const src = String(reader.result ?? '');
        if (!src) return;
        if (kind === 'image') {
          ed.chain()
            .focus()
            .insertContent({
              type: 'image',
              attrs: { src, alt: file.name.replace(/\.[^.]+$/, ''), title: null, mediaWidth: 2 },
            })
            .run();
        } else {
          ed.chain().focus().insertContent({ type: 'video', attrs: { src, mediaWidth: 2 } }).run();
        }
      };
      reader.readAsDataURL(file);
    },
    [],
  );

  const runSlashAction = useCallback(
    (id: string) => {
      const ed = editorRef.current;
      const menu = slashMenu;
      setSlashMenu(null);
      if (!ed || !menu) return;
      const range = { from: menu.from, to: menu.to };
      if (id === 'image' || id === 'video') {
        ed.chain().focus().deleteRange(range).run();
        pickMedia(id);
        return;
      }
      if (id === 'dashed') {
        ed.chain().focus().deleteRange(range).run();
        toggleDashedList(ed);
        return;
      }
      const chain = ed.chain().focus().deleteRange(range);
      switch (id) {
        case 'paragraph':
          chain.setParagraph().run();
          break;
        case 'h1':
          chain.setHeading({ level: 1 }).run();
          break;
        case 'h2':
          chain.setHeading({ level: 2 }).run();
          break;
        case 'h3':
          chain.setHeading({ level: 3 }).run();
          break;
        case 'mono':
          chain.toggleCodeBlock().run();
          break;
        case 'bullet':
          chain.toggleBulletList().run();
          break;
        case 'numbered':
          chain.toggleOrderedList().run();
          break;
        case 'checklist':
          chain.toggleTaskList().run();
          break;
        case 'quote':
          chain.toggleBlockquote().run();
          break;
        case 'divider':
          chain.setHorizontalRule().run();
          break;
        case 'table':
          chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
          break;
        case 'math':
          chain
            .insertContent({ type: 'blockMath', attrs: { latex: 'x = y' } })
            .run();
          break;
        default:
          chain.run();
      }
    },
    [pickMedia, slashMenu],
  );

  const selectMention = useCallback(
    (item: { id: string; title: string; type: string }) => {
      const ed = editorRef.current;
      const menu = mentionMenu;
      setMentionMenu(null);
      if (!ed || !menu) return;
      ed.chain()
        .focus()
        .deleteRange({ from: menu.from, to: menu.to })
        .insertContent([
          {
            type: 'flowrRef',
            attrs: {
              kind: 'mention',
              ref: `flowr:${item.type}:${item.id}`,
              label: item.title,
            },
          },
          { type: 'text', text: ' ' },
        ])
        .run();
    },
    [mentionMenu],
  );

  const commitTitle = useCallback(() => {
    titleFocusRef.current = false;
    const value = title.trim() || 'Untitled';
    if (value !== entity.title) {
      renameEntity(entity.id, value);
    } else {
      setTitle(entity.title);
    }
  }, [entity.id, entity.title, renameEntity, title]);

  const addTag = useCallback(() => {
    const value = tagDraft.trim().toLowerCase();
    if (value) {
      const existing = entity.tags ?? [];
      if (!existing.includes(value)) {
        setTagsForEntity(entity.id, [...existing, value]);
      }
    }
    setTagDraft('');
    setAddingTag(false);
  }, [entity.id, entity.tags, setTagsForEntity, tagDraft]);

  useEffect(() => {
    if (addingTag) {
      const id = requestAnimationFrame(() => tagInputRef.current?.focus());
      return () => cancelAnimationFrame(id);
    }
  }, [addingTag]);

  const currentMarkdown = useCallback(() => {
    const ed = editorRef.current;
    return ed ? docToMarkdown(ed.getJSON() as NoteDoc) : latestMarkdownRef.current;
  }, []);

  const currentBlocks = useCallback(() => {
    const ed = editorRef.current;
    return docToEditorBlocks((ed?.getJSON() as NoteDoc) ?? initialDocRef.current);
  }, []);

  const exportMarkdown = useCallback(() => {
    download(`${entity.title || 'Untitled'}.md`, currentMarkdown(), 'text/markdown');
  }, [currentMarkdown, entity.title]);

  const exportText = useCallback(() => {
    const plain = currentMarkdown()
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/\*(.*?)\*/g, '$1')
      .replace(/`(.*?)`/g, '$1')
      .replace(/\[(.*?)\]\((.*?)\)/g, '$1 ($2)')
      .replace(/<!--.*?-->/g, '')
      .trim();
    download(`${entity.title || 'Untitled'}.txt`, plain, 'text/plain');
  }, [currentMarkdown, entity.title]);

  const exportHtml = useCallback(() => {
    const blocks = currentBlocks();
    const body = blocks
      .map((b) => {
        if (b.type === 'text' && b.style === 'title') return `<h1>${b.content}</h1>`;
        if (b.type === 'text' && b.style === 'heading') return `<h2>${b.content}</h2>`;
        if (b.type === 'text' && b.style === 'subheading') return `<h3>${b.content}</h3>`;
        if (b.type === 'text') return `<p>${b.content}</p>`;
        if (b.type === 'bulletList') return `<p>• ${b.content}</p>`;
        if (b.type === 'numberedList') return `<p>1. ${b.content}</p>`;
        if (b.type === 'checklist') return `<p>${b.checked ? '☑' : '☐'} ${b.content}</p>`;
        if (b.type === 'quote') return `<blockquote>${b.content}</blockquote>`;
        if (b.type === 'divider') return '<hr />';
        return '';
      })
      .join('\n');
    download(
      `${entity.title || 'Untitled'}.html`,
      `<html><head><meta charset="utf-8"><title>${entity.title}</title></head><body>${body}</body></html>`,
      'text/html',
    );
  }, [currentBlocks, entity.title]);

  const exportJson = useCallback(() => {
    download(
      `${entity.title || 'Untitled'}.json`,
      JSON.stringify(
        {
          title: entity.title,
          markdown: currentMarkdown(),
          doc: editorRef.current?.getJSON(),
        },
        null,
        2,
      ),
      'application/json',
    );
  }, [currentMarkdown, entity.title]);

  const openOptions = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setOptionsMenuPos({ x: Math.max(8, rect.right - 208), y: rect.bottom + 6 });
  }, []);

  const saveLabel =
    saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Couldn’t save' : 'Saved';

  const dismissTrigger = useCallback(() => {
    const ed = editorRef.current;
    if (ed) {
      const { $from } = ed.state.selection;
      const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\0');
      dismissedTriggerRef.current = `${$from.pos}:${textBefore}`;
    }
    setSlashMenu(null);
    setMentionMenu(null);
  }, []);

  return (
    <div
      className="note-editor-bg relative flex flex-1 flex-col overflow-hidden"
      onMouseDown={(e) => {
        const ed = editorRef.current;
        if (!ed) return;
        const target = e.target as HTMLElement | null;
        if (
          !target ||
          target.closest(
            'textarea, input, button, a, [role="button"], [role="dialog"], [role="menu"], .flowr-tiptap, .flowr-menu, [data-flowr-table-chrome]',
          )
        ) {
          return;
        }
        const editorEl = ed.view.dom as HTMLElement;
        const rect = editorEl.getBoundingClientRect();
        if (!rect.width && !rect.height) return;
        const clearEditorSelection = () => {
          const tr = ed.state.tr.setSelection(TextSelection.atStart(ed.state.doc));
          ed.view.dispatch(tr);
          ed.commands.blur();
          window.getSelection()?.removeAllRanges();
        };
        // Left/right/above blank areas of the note page: clear text + node selection.
        if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top) {
          e.preventDefault();
          clearEditorSelection();
          return;
        }
        // Below the last block: put the caret at the end so typing starts immediately.
        if (e.clientY > rect.bottom) {
          e.preventDefault();
          if (ed.isEditable) focusEndOfNote(ed);
        }
      }}
    >
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) insertFile('image', file);
          e.target.value = '';
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) insertFile('video', file);
          e.target.value = '';
        }}
      />

      {!splitViewActive && (
        <div className="absolute right-6 top-4 z-40 flex items-center gap-1.5 [-webkit-app-region:no-drag]">
          <Tooltip content={isReadMode ? 'Switch to edit mode' : 'Switch to reading mode'}>
            <button
              type="button"
              onClick={() => setReadMode(entity.id, !isReadMode)}
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-medium)] border border-transparent text-[var(--bone-100)] opacity-70 transition-all hover:bg-[var(--hover-bg)] hover:opacity-100"
              aria-label={isReadMode ? 'Switch to edit mode' : 'Switch to reading mode'}
            >
              {isReadMode ? <BookOpen className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
            </button>
          </Tooltip>
          <Tooltip content="More options">
            <button
              type="button"
              onClick={openOptions}
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-medium)] border border-transparent text-[var(--bone-100)] opacity-70 transition-all hover:bg-[var(--hover-bg)] hover:opacity-100"
              aria-label="More options"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </Tooltip>
        </div>
      )}

      <ScrollWrapper isSplit={splitViewActive} scrollRef={attachNoteScroller}>
        <div
          className={cn(
            'note-editor-bg mx-auto w-full max-w-[800px] px-10 pb-40 pt-20',
            splitViewActive && 'px-8 pt-14',
            entity.fontFamily === 'sans' && 'flowr-note-sans',
          )}
          dir="ltr"
          style={{ direction: 'ltr' }}
        >
          <textarea
            ref={titleRef}
            rows={1}
            value={title}
            readOnly={isReadMode}
            placeholder="Untitled"
            aria-label="Note title"
            onFocus={() => {
              titleFocusRef.current = true;
            }}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
                editorRef.current?.commands.focus('start');
              } else if (e.key === 'Escape') {
                setTitle(entity.title);
                titleFocusRef.current = false;
                e.currentTarget.blur();
              }
            }}
            className={cn(
              'block w-full resize-none overflow-hidden break-words border-0 bg-transparent p-0 font-display text-[40px] font-medium leading-tight text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-30)]',
            )}
          />

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-[11.5px] text-[var(--bone-35)]">
              {formatDate(entity.lastModified)}
            </span>
            <span className="h-3 w-px bg-[var(--bone-10)]" />
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {(entity.tags ?? []).map((tag) => (
                <span
                  key={tag}
                  className="group/tag inline-flex h-[22px] items-center gap-1 rounded-full border border-[var(--bone-10)] bg-[var(--bone-5)] pl-2 pr-1 text-[11px] font-medium text-[var(--bone-70)]"
                >
                  {tag}
                  {!isReadMode ? (
                    <button
                      type="button"
                      aria-label={`Remove tag ${tag}`}
                      onClick={() =>
                        setTagsForEntity(
                          entity.id,
                          (entity.tags ?? []).filter((t) => t !== tag),
                        )
                      }
                      className="flex h-4 w-4 items-center justify-center rounded-full text-[var(--bone-35)] opacity-0 transition-opacity hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] group-hover/tag:opacity-100"
                    >
                      <X className="h-2.5 w-2.5" strokeWidth={2.5} />
                    </button>
                  ) : null}
                </span>
              ))}
              {!isReadMode ? (
                addingTag ? (
                  <input
                    ref={tagInputRef}
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onBlur={addTag}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addTag();
                      } else if (e.key === 'Escape') {
                        setTagDraft('');
                        setAddingTag(false);
                      }
                    }}
                    placeholder="tag"
                    className="h-[22px] w-[86px] rounded-full border border-[var(--brand-blue)] bg-[var(--bone-6)] px-2 text-[11px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingTag(true)}
                    className="inline-flex h-[22px] items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--bone-35)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-90)]"
                  >
                    <Plus className="h-2.5 w-2.5" strokeWidth={2.4} />
                    Tag
                  </button>
                )
              ) : null}
            </div>
            <Tooltip
              content={saveStatus === 'error' ? saveError ?? 'Could not save note' : ''}
              disabled={saveStatus !== 'error'}
              ignoreSuppression
            >
              <button
                type="button"
                disabled={saveStatus !== 'error'}
                onClick={() => {
                  if (saveStatus === 'error') void saveNow(latestMarkdownRef.current);
                }}
                className={cn(
                  'shrink-0 text-[11.5px] tabular-nums',
                  saveStatus === 'error'
                    ? 'cursor-pointer text-[#D9A441] hover:text-[var(--bone-100)]'
                    : 'cursor-default text-[var(--bone-35)]',
                )}
              >
                {saveLabel}
              </button>
            </Tooltip>
          </div>

          {conflictMarkdown !== null ? (
            <div className="mt-5 flex items-center justify-between gap-3 rounded-[12px] border border-[var(--bone-12)] bg-[var(--bone-5)] px-3.5 py-2.5">
              <span className="text-[12.5px] text-[var(--bone-70)]">
                This note changed on disk while you were editing.
              </span>
              <button
                type="button"
                onClick={reloadFromDisk}
                className="h-7 shrink-0 rounded-[7px] bg-[var(--bone-10)] px-2.5 text-[12px] font-medium text-[var(--bone-90)] hover:bg-[var(--bone-15)] hover:text-[var(--bone-100)]"
              >
                Reload note
              </button>
            </div>
          ) : null}

          <div className="relative mt-8 min-h-[55vh]">
            {editorEmpty && !isLoading ? (
              <div className="pointer-events-none absolute left-0 top-0 z-0 text-[16px] leading-[1.65] text-[var(--bone-30)]">
                Start writing… type / for blocks, [[ to mention
              </div>
            ) : null}
            {isLoading ? (
              <div className="flex flex-col gap-4 py-2">
                {[...Array(7)].map((_, i) => (
                  <div
                    key={i}
                    className={cn(
                      'h-5 rounded-[6px] bg-[var(--bone-5)] skeleton-shimmer-container',
                      i % 3 === 0 ? 'w-full' : i % 3 === 1 ? 'w-3/4' : 'w-5/6',
                      i === 0 && 'mb-3 h-7 w-1/3',
                    )}
                  />
                ))}
              </div>
            ) : (
              <EditorContent editor={editor} />
            )}
          </div>
        </div>
      </ScrollWrapper>

      <NoteOutlineRail scroller={noteScroller} title={title} editor={editor} splitView={splitViewActive} />

      {editor && toolbarPos && !isReadMode ? (
        <EditorToolbar editor={editor} position={toolbarPos} />
      ) : null}

      {editor ? <TableChrome editor={editor} /> : null}
      {editor ? <MediaChrome editor={editor} /> : null}

      {slashMenu ? (
        <SlashMenu
          state={slashMenu}
          onClose={dismissTrigger}
          onAction={runSlashAction}
        />
      ) : null}

      {mentionMenu ? (
        <NewMentionMenu
          state={mentionMenu}
          onClose={dismissTrigger}
          onSelect={selectMention}
        />
      ) : null}

      {optionsMenuPos ? (
        <Portal>
          <div className="fixed inset-0 z-[9998]" onClick={() => setOptionsMenuPos(null)} />
          <div
            data-popup-state="open"
            className="flowr-menu fixed z-[9999] w-[208px]"
            style={{ left: optionsMenuPos.x, top: optionsMenuPos.y }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                toggleFavorite(entity.id);
                setOptionsMenuPos(null);
              }}
              className="flowr-menu-item"
            >
              <Star
                className={cn(
                  'h-3.5 w-3.5',
                  favoriteIds.includes(entity.id) && 'fill-[var(--brand-blue)] text-[var(--brand-blue)]',
                )}
                strokeWidth={2}
              />
              <span>{favoriteIds.includes(entity.id) ? 'Unpin from sidebar' : 'Pin to sidebar'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOptionsMenuPos(null);
                titleRef.current?.focus();
                titleRef.current?.select();
              }}
              className="flowr-menu-item"
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Rename</span>
            </button>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(window.location.href);
                setOptionsMenuPos(null);
              }}
              className="flowr-menu-item"
            >
              <Link className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Copy link</span>
            </button>
            <button
              type="button"
              onClick={() => {
                updateEntityMeta(entity.id, {
                  fontFamily: entity.fontFamily === 'sans' ? 'serif' : 'sans',
                });
                setOptionsMenuPos(null);
              }}
              className="flowr-menu-item"
            >
              <Type className="h-3.5 w-3.5" strokeWidth={2} />
              <span className="flex-1">Sans font</span>
              {entity.fontFamily === 'sans' ? (
                <Check className="h-3.5 w-3.5 text-[#4DA3FF]" strokeWidth={2.4} />
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => {
                duplicateEntity(entity.id);
                setOptionsMenuPos(null);
              }}
              className="flowr-menu-item"
            >
              <Copy className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Duplicate</span>
            </button>
            <div className="flowr-menu-divider" />
            <button
              type="button"
              onClick={() => {
                exportMarkdown();
                setOptionsMenuPos(null);
              }}
              className="flowr-menu-item"
            >
              <FileCode className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Export Markdown</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportText();
                setOptionsMenuPos(null);
              }}
              className="flowr-menu-item"
            >
              <FileText className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Export Text</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportHtml();
                setOptionsMenuPos(null);
              }}
              className="flowr-menu-item"
            >
              <Globe className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Export HTML</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportJson();
                setOptionsMenuPos(null);
              }}
              className="flowr-menu-item"
            >
              <FileJson className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              onClick={() => {
                openModal({
                  kind: 'pdfExport',
                  entityId: entity.id,
                  entityTitle: entity.title,
                  blocks: currentBlocks(),
                });
                setOptionsMenuPos(null);
              }}
              className="flowr-menu-item"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Export PDF</span>
            </button>
            <div className="flowr-menu-divider" />
            <button
              type="button"
              onClick={() => {
                requestDelete({ entityId: entity.id });
                setOptionsMenuPos(null);
              }}
              className="flowr-menu-item-danger"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Delete</span>
            </button>
          </div>
        </Portal>
      ) : null}
    </div>
  );
}
