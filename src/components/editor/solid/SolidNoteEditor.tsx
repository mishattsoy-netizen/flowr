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
  ChevronDown,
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
import { copyEntityPath } from '@/lib/copyPath';
import {
  exportNoteHtml,
  exportNoteJson,
  exportNoteMarkdown,
  exportNoteText,
} from '@/lib/noteExport';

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

/** "2 min ago" relative time, absolute date after a week. */
function formatRelative(date: string | number, now: number): string {
  const t = new Date(date).getTime();
  const diff = Math.max(0, now - t);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const days = Math.floor(hr / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return formatDate(date);
}

function countWords(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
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
  const rootRef = useRef<HTMLDivElement>(null);

  const [addingTag, setAddingTag] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const tagInputRef = useRef<HTMLInputElement>(null);
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [editTagDraft, setEditTagDraft] = useState('');
  const tagEditCancelledRef = useRef(false);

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
  const [exportMenuPos, setExportMenuPos] = useState<{ x: number; y: number } | null>(null);
  useEscapeClose(exportMenuPos !== null, () => setExportMenuPos(null));
  usePopupLayer(exportMenuPos !== null, () => setExportMenuPos(null));

  // Masthead: relative "Edited N min ago" clock, word count, sticky-bar visibility, tag overflow.
  const [nowTick, setNowTick] = useState(() => Date.now());
  // Read mode: repeated clicks on the text (trying to edit) pop a small notice at the cursor.
  const readClickRef = useRef({ count: 0, last: 0 });
  const [readNotice, setReadNotice] = useState<{ left: number; top: number; phase: 'open' | 'closing' } | null>(null);
  const readNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readNoticeRemoveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [words, setWords] = useState(0);
  const [titleScrolled, setTitleScrolled] = useState(false);
  const [splitBar, setSplitBar] = useState<{ left: number; top: number; width: number; rl: number; rr: number } | null>(null);
  /** Vertical centre of the sidebar Home/Chat slider, relative to the editor root (fullscreen). */
  const [sliderCenter, setSliderCenter] = useState<number | null>(null);
  const [tagsExpanded, setTagsExpanded] = useState(false);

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
      setWords(countWords(ed.getText()));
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
    setWords(countWords(editor.getText()));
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
    setWords(countWords(editor.getText()));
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

  const pointerSelectingRef = useRef(false);

  // Selection toolbar geometry.
  const updateToolbar = useCallback(() => {
    if (pointerSelectingRef.current) {
      setToolbarPos(null);
      return;
    }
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
    const editDom = editor.view.dom as HTMLElement;
    // The toolbar only shows once the selection is finished: drag-selecting keeps it hidden,
    // mouseup reveals it; keyboard selection waits for the selection to settle for a beat.
    let showTimer: ReturnType<typeof setTimeout> | null = null;
    const clearShowTimer = () => {
      if (showTimer) {
        clearTimeout(showTimer);
        showTimer = null;
      }
    };
    const beginPointer = (e: Event) => {
      const t = e.target instanceof Node ? e.target : null;
      if (!t) return;
      const inNote =
        editDom.contains(t) || (t instanceof Element && !!t.closest('#note-editor-container'));
      if (!inNote) return;
      pointerSelectingRef.current = true;
      clearShowTimer();
      setToolbarPos(null);
    };
    const endPointer = () => {
      if (!pointerSelectingRef.current) return;
      pointerSelectingRef.current = false;
      clearShowTimer();
      showTimer = setTimeout(() => {
        showTimer = null;
        updateToolbar();
      }, 0);
    };
    const onSelection = () => {
      if (pointerSelectingRef.current) {
        clearShowTimer();
        setToolbarPos(null);
        return;
      }
      clearShowTimer();
      showTimer = setTimeout(() => {
        showTimer = null;
        updateToolbar();
      }, 90);
    };
    window.addEventListener('mousedown', beginPointer, true);
    window.addEventListener('touchstart', beginPointer, true);
    window.addEventListener('mouseup', endPointer, true);
    window.addEventListener('touchend', endPointer, true);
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
      clearShowTimer();
      window.removeEventListener('mousedown', beginPointer, true);
      window.removeEventListener('touchstart', beginPointer, true);
      window.removeEventListener('mouseup', endPointer, true);
      window.removeEventListener('touchend', endPointer, true);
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

  const commitTagEdit = useCallback(
    (oldTag: string) => {
      if (tagEditCancelledRef.current) {
        tagEditCancelledRef.current = false;
        setEditingTag(null);
        setEditTagDraft('');
        return;
      }
      const value = editTagDraft.trim().toLowerCase();
      setEditingTag(null);
      setEditTagDraft('');
      if (!value || value === oldTag) return;
      const rest = (entity.tags ?? []).filter((t) => t !== oldTag);
      // Renaming onto an existing tag merges the duplicates.
      setTagsForEntity(entity.id, rest.includes(value) ? rest : (entity.tags ?? []).map((t) => (t === oldTag ? value : t)));
    },
    [editTagDraft, entity.id, entity.tags, setTagsForEntity],
  );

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
    exportNoteMarkdown(entity.title, currentMarkdown());
  }, [currentMarkdown, entity.title]);

  const exportText = useCallback(() => {
    exportNoteText(entity.title, currentMarkdown());
  }, [currentMarkdown, entity.title]);

  const exportHtml = useCallback(() => {
    exportNoteHtml(entity.title, currentMarkdown());
  }, [currentMarkdown, entity.title]);

  const exportJson = useCallback(() => {
    exportNoteJson(entity.title, currentMarkdown(), editorRef.current?.getJSON() as NoteDoc | undefined);
  }, [currentMarkdown, entity.title]);

  const openOptions = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setExportMenuPos(null);
    setOptionsMenuPos({ x: Math.max(8, rect.right - 208), y: rect.bottom + 6 });
  }, []);

  const openExport = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setOptionsMenuPos(null);
    setExportMenuPos({ x: Math.max(8, rect.right - 192), y: rect.bottom + 6 });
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

  useEffect(() => {
    if (isReadMode) return;
    if (readNoticeTimerRef.current) {
      clearTimeout(readNoticeTimerRef.current);
      readNoticeTimerRef.current = null;
    }
    if (readNoticeRemoveRef.current) {
      clearTimeout(readNoticeRemoveRef.current);
      readNoticeRemoveRef.current = null;
    }
    setReadNotice(null);
    readClickRef.current = { count: 0, last: 0 };
  }, [isReadMode]);

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [entity.id]);

  useEffect(() => {
    if (editor) setWords(countWords(editor.getText()));
  }, [editor]);

  // Sticky compact masthead appears once the big title scrolls out of the note's scroller.
  useEffect(() => {
    setTitleScrolled(false);
    setTagsExpanded(false);
    const el = titleRef.current;
    if (!el) return;
    const scroller = scrollContainerFor(el);
    let raf = 0;
    const check = () => {
      raf = 0;
      const titleRect = el.getBoundingClientRect();
      const scrollerTop = scroller.getBoundingClientRect().top;
      // Hysteresis: show once the title is fully above the scroller, hide only after it has
      // scrolled back 16px into view — stops the bar flickering while the boundary is hovered.
      const titleBottom = titleRect.bottom;
      if (titleBottom <= scrollerTop) setTitleScrolled(true);
      else if (titleBottom >= scrollerTop + 16) setTitleScrolled(false);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    check();
    scroller.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const ro = new ResizeObserver(schedule);
    ro.observe(scroller);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      scroller.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      ro.disconnect();
    };
  }, [entity.id, isLoading, splitViewActive]);

  // In split view the column's own scroller scrolls the whole editor root, so an absolute bar would
  // scroll away with the content — pin it to the column scroller's rect instead.
  useEffect(() => {
    if (!splitViewActive || !titleScrolled) {
      setSplitBar(null);
      return;
    }
    const titleEl = titleRef.current;
    if (!titleEl) return;
    const scroller = scrollContainerFor(titleEl);
    const measure = () => {
      const r = scroller.getBoundingClientRect();
      // Match the top corners of the nearest rounded, clipping ancestor (the workspace card) so the
      // bar and its fade never bleed outside the rounded window corner.
      let rl = 0;
      let rr = 0;
      let anc: HTMLElement | null = scroller.parentElement;
      while (anc) {
        const cs = getComputedStyle(anc);
        const rad = parseFloat(cs.borderTopLeftRadius) || 0;
        if (rad > 0 && cs.overflow !== 'visible') {
          const ar = anc.getBoundingClientRect();
          if (Math.abs(r.left - ar.left) < 1.5) rl = rad;
          if (Math.abs(r.right - ar.right) < 1.5) rr = rad;
          break;
        }
        anc = anc.parentElement;
      }
      setSplitBar((prev) =>
        prev && prev.left === r.left && prev.top === r.top && prev.width === r.width && prev.rl === rl && prev.rr === rr
          ? prev
          : { left: r.left, top: r.top, width: r.width, rl, rr },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(scroller);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [splitViewActive, titleScrolled, entity.id]);

  // Fullscreen: the sticky title row and the action buttons line up with the sidebar's Home/Chat
  // slider band. Measured (not hard-coded) so it holds on web and desktop header heights.
  useEffect(() => {
    if (splitViewActive) {
      setSliderCenter(null);
      return;
    }
    let raf = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const measure = () => {
      const root = rootRef.current;
      const slider = document.querySelector<HTMLElement>('[data-sidebar-slider]');
      if (!root || !slider) return;
      const sr = slider.getBoundingClientRect();
      const rr = root.getBoundingClientRect();
      if (sr.width === 0 || sr.height === 0) return;
      const cy = Math.round(sr.top + sr.height / 2 - rr.top);
      setSliderCenter((prev) => (prev === cy ? prev : cy));
    };
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    schedule();
    // The sidebar may mount after the note; retry a few times while it settles.
    timers.push(setTimeout(schedule, 150), setTimeout(schedule, 500), setTimeout(schedule, 1200));
    const ro = new ResizeObserver(schedule);
    if (rootRef.current) ro.observe(rootRef.current);
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      ro.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [splitViewActive, entity.id]);

  const allTags = entity.tags ?? [];
  const TAG_LIMIT = 3;
  const visibleTags = tagsExpanded ? allTags : allTags.slice(0, TAG_LIMIT);
  const hiddenTagCount = allTags.length - TAG_LIMIT;
  const MAST_BTN =
    'inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium text-[var(--bone-90)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]';
  const headerCenter = sliderCenter ?? 53;
  const headerPad = splitViewActive ? 8 : Math.max(0, headerCenter - 28);
  const headerRowH = splitViewActive ? 40 : 56;
  // Split: extra solid cushion under the title before the fade starts.
  const solidCushion = splitViewActive ? 12 : 0;
  const fadeLen = 48;
  const solidH = headerPad + headerRowH + solidCushion;
  const fadeSolidPct = Math.round((solidH / (solidH + fadeLen)) * 100);
  const STICKY_BTN =
    'flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--bone-70)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]';

  return (
    <div
      ref={rootRef}
      className="note-editor-bg relative flex flex-1 flex-col overflow-hidden"
      onMouseDown={(e) => {
        if (isReadMode) {
          const t = e.target as HTMLElement | null;
          if (t && !t.closest('button, a, input, textarea, [role="button"], .flowr-menu')) {
            const now = performance.now();
            const st = readClickRef.current;
            st.count = now - st.last < 1500 ? st.count + 1 : 1;
            st.last = now;
            if (st.count >= 4) {
              st.count = 0;
              if (readNoticeTimerRef.current) clearTimeout(readNoticeTimerRef.current);
              if (readNoticeRemoveRef.current) clearTimeout(readNoticeRemoveRef.current);
              setReadNotice({
                left: Math.min(Math.max(8, e.clientX + 12), window.innerWidth - 250),
                top: Math.min(e.clientY + 20, window.innerHeight - 44),
                phase: 'open',
              });
              // Short dwell, then a closing animation before unmounting.
              readNoticeTimerRef.current = setTimeout(() => {
                readNoticeTimerRef.current = null;
                setReadNotice((prev) => (prev ? { ...prev, phase: 'closing' } : prev));
                readNoticeRemoveRef.current = setTimeout(() => {
                  readNoticeRemoveRef.current = null;
                  setReadNotice(null);
                }, 120);
              }, 1500);
            }
          }
          return;
        }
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

      {/* Fullscreen only: note actions pinned to the top-right corner. In split they live in the
          tab's options popup (ColumnHeader ⋮), so the column stays clean. */}
      {!splitViewActive ? (
        <div
          className="absolute right-10 z-40 flex items-center gap-1 [-webkit-app-region:no-drag]"
          style={{ top: headerCenter - 16 }}
        >
          <button
            type="button"
            onClick={() => setReadMode(entity.id, !isReadMode)}
            className={MAST_BTN}
          >
            {isReadMode ? (
              <Pencil className="h-4 w-4" strokeWidth={2} />
            ) : (
              <BookOpen className="h-4 w-4" strokeWidth={2} />
            )}
            {isReadMode ? 'Edit' : 'Read'}
          </button>
          <button
            type="button"
            onClick={openExport}
            aria-haspopup="menu"
            className={cn(MAST_BTN, exportMenuPos && 'bg-[var(--bone-10)] text-[var(--bone-100)]')}
          >
            <Download className="h-4 w-4" strokeWidth={2} />
            Export
            <ChevronDown className="h-3 w-3 opacity-60" strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={openOptions}
            aria-haspopup="menu"
            aria-label="More options"
            title="More options"
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--bone-90)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
              optionsMenuPos && 'bg-[var(--bone-10)] text-[var(--bone-100)]',
            )}
          >
            <MoreVertical className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      ) : null}

      {/* Sticky compact masthead — slides in only after the big title scrolls out of view. */}
      {(() => {
        const sticky = (
      <div
        aria-hidden={!titleScrolled}
        className={cn(
          'pointer-events-none z-30 transition-opacity duration-150 ease-out',
          splitViewActive ? 'fixed' : 'absolute inset-x-0 top-0',
          splitViewActive && !splitBar && 'invisible',
          titleScrolled ? 'opacity-100' : 'opacity-0',
        )}
        style={
          splitViewActive && splitBar
            ? {
                left: splitBar.left,
                top: splitBar.top,
                width: splitBar.width,
              }
            : undefined
        }
      >
        <div
          className="relative"
          style={{ paddingTop: headerPad }}
        >
          {/* No solid bar: one gradient that starts at the top of the editor and dissolves the
              scrolling content underneath the small title and the action buttons. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0"
            style={{
              height: solidH + fadeLen,
              borderTopLeftRadius: splitBar?.rl || undefined,
              borderTopRightRadius: splitBar?.rr || undefined,
              backgroundImage: `linear-gradient(to bottom, var(--app-background) 0%, var(--app-background) ${fadeSolidPct}%, transparent 100%)`,
            }}
          />
          <div
            className={cn(
              'relative flex w-full items-center gap-2.5',
              splitViewActive ? 'h-10 px-10' : 'h-14 px-10',
              titleScrolled && 'pointer-events-auto',
            )}
          >
            {/* Capped width, trimmed with a fade instead of an ellipsis. */}
            <span
              className={cn(
                'relative shrink-0',
                splitViewActive ? 'w-[min(60%,420px)]' : 'w-[min(45%,420px)]',
              )}
            >
              <span className="block overflow-hidden whitespace-nowrap font-sans text-[15px] font-medium text-[var(--bone-100)]">
                {title || 'Untitled'}
              </span>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[var(--app-background)] to-transparent"
              />
            </span>
            <div className="min-w-0 flex-1" />
            {/* Fullscreen shows the words + saved state next to the title in the masthead; the sticky
                bar leaves its right end free for the top-right action buttons. */}
            {splitViewActive ? (
              <span className="shrink-0 text-[12px] tabular-nums text-[var(--bone-35)]">
                {words > 0 ? `${words.toLocaleString('en-US')} words · ` : ''}
                {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Couldn’t save' : 'Saved'}
              </span>
            ) : null}
          </div>
        </div>
      </div>
        );
        // Split columns mask their scroller with a top scroll-fade, which also dims anything rendered
        // inside it (the bar is fixed, so it lands in the top 40px fade band). Portal it to body in
        // split so the fade never darkens the small title.
        return splitViewActive ? <Portal>{sticky}</Portal> : sticky;
      })()}

      <ScrollWrapper isSplit={splitViewActive} scrollRef={attachNoteScroller}>
        <div
          className={cn(
            'note-editor-bg mx-auto w-full max-w-[800px] px-10 pb-40 pt-12',
            splitViewActive && 'px-10 pt-12',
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
              'block w-full resize-none overflow-hidden break-words border-0 bg-transparent p-0 font-medium leading-[1.15] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-30)]',
              entity.fontFamily === 'sans' ? 'font-sans tracking-[-0.015em]' : 'font-display',
              splitViewActive ? 'text-[32px]' : 'text-[40px]',
            )}
          />

          <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-2">
            <Tooltip content={formatDate(entity.lastModified)}>
              <span className="text-[12.5px] text-[var(--bone-60)]">
                Edited {formatRelative(entity.lastModified, nowTick)}
              </span>
            </Tooltip>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {visibleTags.map((tag) => (
                <span
                  key={tag}
                  className={cn(
                    'group/tag inline-flex h-6 items-center rounded-[8px] pl-2 text-[12px] font-medium transition-[background-color,color,padding-right] duration-150 ease-out',
                    editingTag === tag
                      ? 'bg-[var(--bone-10)] pr-2 text-[var(--bone-100)]'
                      : 'bg-[var(--bone-6)] pr-2 text-[var(--bone-70)] hover:pr-1',
                  )}
                >
                  {editingTag === tag ? (
                    <input
                      autoFocus
                      value={editTagDraft}
                      onChange={(e) => setEditTagDraft(e.target.value)}
                      onBlur={() => commitTagEdit(tag)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.currentTarget.blur();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          tagEditCancelledRef.current = true;
                          e.currentTarget.blur();
                        }
                      }}
                      aria-label={`Edit tag ${tag}`}
                      className="h-5 w-[72px] rounded-[4px] bg-transparent text-[12px] font-medium text-[var(--bone-100)] outline-none"
                    />
                  ) : (
                    <span
                      onDoubleClick={() => {
                        if (isReadMode) return;
                        setEditingTag(tag);
                        setEditTagDraft(tag);
                      }}
                      title={isReadMode ? undefined : 'Double-click to edit'}
                    >
                      {tag}
                    </span>
                  )}
                  {!isReadMode && editingTag !== tag ? (
                    <button
                      type="button"
                      aria-label={`Remove tag ${tag}`}
                      onClick={() =>
                        setTagsForEntity(
                          entity.id,
                          allTags.filter((t) => t !== tag),
                        )
                      }
                      className="pointer-events-none ml-0 flex h-4 w-0 shrink-0 items-center justify-center overflow-hidden rounded-[4px] text-[var(--bone-35)] opacity-0 transition-[width,opacity,margin] duration-150 ease-out hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] group-hover/tag:pointer-events-auto group-hover/tag:ml-1 group-hover/tag:w-4 group-hover/tag:opacity-100"
                    >
                      <X className="h-2.5 w-2.5" strokeWidth={2.5} />
                    </button>
                  ) : null}
                </span>
              ))}
              {hiddenTagCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setTagsExpanded((v) => !v)}
                  className="inline-flex h-6 items-center rounded-[8px] bg-[var(--bone-6)] px-2 text-[12px] font-medium text-[var(--bone-35)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-90)]"
                >
                  {tagsExpanded ? 'Show less' : `+${hiddenTagCount} more`}
                </button>
              ) : null}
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
                    className="h-6 w-[92px] rounded-[8px] border border-[var(--brand-blue)] bg-[var(--bone-6)] px-2 text-[12px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingTag(true)}
                    className="inline-flex h-6 items-center gap-1 rounded-[8px] px-2 text-[12px] font-medium text-[var(--bone-35)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-90)]"
                  >
                    <Plus className="h-3 w-3" strokeWidth={2.4} />
                    Tag
                  </button>
                )
              ) : null}
            </div>

            <span className="shrink-0 text-[12.5px] tabular-nums text-[var(--bone-35)]">
              {words > 0 ? `${words.toLocaleString('en-US')} words · ` : ''}
              {saveStatus === 'saving' ? (
                <span className="text-[var(--bone-60)]">Saving…</span>
              ) : saveStatus === 'error' ? (
                <Tooltip content={saveError ?? 'Could not save note'} ignoreSuppression>
                  <button
                    type="button"
                    onClick={() => void saveNow(latestMarkdownRef.current)}
                    className="cursor-pointer text-[#D9A441] transition-colors hover:text-[var(--bone-100)]"
                  >
                    Couldn’t save · Retry
                  </button>
                </Tooltip>
              ) : (
                <Tooltip content={formatDate(entity.lastModified)}>
                  <span>Saved</span>
                </Tooltip>
              )}
            </span>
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

      <NoteOutlineRail scroller={noteScroller ? scrollContainerFor(noteScroller) : null} title={title} editor={editor} splitView={splitViewActive} pinned={splitViewActive} />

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

      {exportMenuPos ? (
        <Portal>
          <div className="fixed inset-0 z-[9998]" onClick={() => setExportMenuPos(null)} />
          <div
            data-popup-state="open"
            data-popup-motion="down-right"
            className="flowr-menu fixed z-[9999] w-[192px]"
            style={{ left: exportMenuPos.x, top: exportMenuPos.y }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flowr-menu-label">Export</div>
            <button type="button" onClick={() => { exportMarkdown(); setExportMenuPos(null); }} className="flowr-menu-item">
              <FileCode className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Markdown</span>
            </button>
            <button type="button" onClick={() => { exportText(); setExportMenuPos(null); }} className="flowr-menu-item">
              <FileText className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Plain text</span>
            </button>
            <button type="button" onClick={() => { exportHtml(); setExportMenuPos(null); }} className="flowr-menu-item">
              <Globe className="h-3.5 w-3.5" strokeWidth={2} />
              <span>HTML</span>
            </button>
            <button type="button" onClick={() => { exportJson(); setExportMenuPos(null); }} className="flowr-menu-item">
              <FileJson className="h-3.5 w-3.5" strokeWidth={2} />
              <span>JSON</span>
            </button>
            <button
              type="button"
              onClick={() => {
                openModal({ kind: 'pdfExport', entityId: entity.id, entityTitle: entity.title, blocks: currentBlocks(), fontFamily: entity.fontFamily });
                setExportMenuPos(null);
              }}
              className="flowr-menu-item"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={2} />
              <span>PDF</span>
            </button>
          </div>
        </Portal>
      ) : null}

      {optionsMenuPos ? (
        <Portal>
          <div className="fixed inset-0 z-[9998]" onClick={() => setOptionsMenuPos(null)} />
          <div
            data-popup-state="open"
            data-popup-motion="down-right"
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
                void copyEntityPath(
                  { id: entity.id, title: entity.title, parentId: entity.parentId, filePath: entity.filePath },
                  useStore.getState().entities,
                );
                setOptionsMenuPos(null);
              }}
              className="flowr-menu-item"
            >
              <Link className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Copy path</span>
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
                <Check className="flowr-menu-check h-3.5 w-3.5" strokeWidth={2.4} />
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
      {isReadMode && readNotice ? (
        <button
          type="button"
          data-state={readNotice.phase}
          onClick={() => {
            if (readNotice.phase === 'closing') return;
            setReadMode(entity.id, false);
            setReadNotice(null);
          }}
          className="flowr-read-notice fixed z-[160] flex items-center gap-1.5 rounded-[8px] border border-[var(--bone-12)] bg-[var(--app-panel)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--bone-90)] shadow-[0_4px_12px_var(--popup-shadow-color)] transition-colors hover:text-[var(--bone-100)]"
          style={{ left: readNotice.left, top: readNotice.top }}
        >
          <BookOpen className="h-3.5 w-3.5" strokeWidth={2} />
          Read mode — click to edit
        </button>
      ) : null}
    </div>
  );
}
