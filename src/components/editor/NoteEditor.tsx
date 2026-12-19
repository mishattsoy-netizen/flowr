"use client";

import { useState, useCallback, useMemo, useRef, useEffect, useLayoutEffect } from 'react';
import { X, Plus, Pencil, MoreVertical, BookOpen, Star, Link, Copy, Trash2, Download, ChevronRight, FileText, FileCode, Image as ImageIcon, FileJson, Globe, Type } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Entity, EditorBlock, BlockType, BlockStyle, generateId, useStore } from '@/data/store';
import { SelectionToolbar } from './SelectionToolbar';
import { SlashCommandMenu } from './SlashCommandMenu';
import { MentionMenu } from './MentionMenu';
import { BlockRenderer } from './BlockRenderer';
import { BlockOptionsMenu } from './BlockOptionsMenu';
import { flattenRows, nestRows } from './ListBlock';
import { Portal } from '../layout/Portal';
import { Tooltip } from '../layout/Tooltip';
import { useTooltipSuppression } from '../layout/TooltipOverlayContext';
import { Skeleton } from '@/components/ui/Skeleton';
import { Toggle } from '@/components/ui/Toggle';
import { OverlayScrollbar } from '@/components/tracker/OverlayScrollbar';
import { mergeAcrossBlocks } from '@/lib/editor/mergeSelection';
import { getBlockSelection, restoreCursor, sliceHtmlByTextOffset, blockOf } from '@/lib/editor/domSelection';
import { calculateMediaCellMutations } from '@/lib/editor/mediaCellMutations';

import { monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { extractClosestEdge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge';
import { looksLikeMarkdown, parseMarkdownToBlocks, blocksToMarkdown, blocksToHtml } from '@/lib/editor/markdownBlocks';
import { flattenColumns } from '@/lib/editor/flattenColumns';

function arrayMove<T>(array: T[], from: number, to: number): T[] {
  const newArray = array.slice();
  newArray.splice(to < 0 ? newArray.length + to : to, 0, newArray.splice(from, 1)[0]);
  return newArray;
}

interface NoteEditorProps {
  entity: Entity;
  isMixed?: boolean;
  isLoading?: boolean;
}

function createBlock(type: BlockType = 'text', extra?: Record<string, unknown>): EditorBlock {
  return {
    id: generateId(),
    type,
    content: '',
    style: (extra?.style as BlockStyle) ?? (type === 'text' ? 'body' : undefined),
    checked: type === 'checklist' ? false : undefined,
    tableData: type === 'table' ? [['Header 1', 'Header 2', 'Header 3'], ['', '', ''], ['', '', '']] : undefined,
    mediaUrl: extra?.mediaUrl as string | undefined,
    mediaWidth: (extra?.mediaWidth as any) || 4,
    mediaCaption: (extra?.mediaCaption as string) || '',
    align: 'left',
    linkUrl: type === 'link' ? '' : undefined,
    ...extra,
  };
}

const findBlockById = (list: EditorBlock[], id: string): EditorBlock | undefined => {
  for (const b of list) {
    if (b.id === id) return b;
    if (b.children) {
      const found = findBlockById(b.children, id);
      if (found) return found;
    }
  }
  return undefined;
};

const updateBlockRecursive = (list: EditorBlock[], id: string, updates: Partial<EditorBlock>): EditorBlock[] => {
  return list.map(b => {
    if (b.id === id) return { ...b, ...updates };
    if (b.children) {
      return {
        ...b,
        children: updateBlockRecursive(b.children, id, updates)
      };
    }
    return b;
  });
};

const findAndRemoveBlock = (list: EditorBlock[], id: string): { list: EditorBlock[], removed: EditorBlock | null } => {
  let removed: EditorBlock | null = null;

  const newList = list.flatMap(b => {
    if (b.id === id) {
      removed = b;
      return [];
    }

    if (b.children) {
      const res = findAndRemoveBlock(b.children, id);
      if (res.removed) removed = res.removed;
      return [{ ...b, children: res.list }];
    }
    return [b];
  });

  return { list: newList, removed };
};

const moveBlocksRecursive = (
  list: EditorBlock[],
  activeIds: string[],
  overId: string,
  edge: 'top' | 'bottom'
): EditorBlock[] => {
  let removedBlocks: EditorBlock[] = [];

  const removeBlocks = (blocks: EditorBlock[]): EditorBlock[] => {
    return blocks.flatMap(b => {
      if (activeIds.includes(b.id)) {
        removedBlocks.push(b);
        return [];
      }
      if (b.children) {
        return [{
          ...b,
          children: removeBlocks(b.children)
        }];
      }
      return [b];
    });
  };

  const cleanList = removeBlocks(list);
  if (removedBlocks.length === 0) return list;

  const insertBlocks = (blocks: EditorBlock[]): EditorBlock[] => {
    const idx = blocks.findIndex(b => b.id === overId);
    if (idx !== -1) {
      const newList = [...blocks];
      const insertIdx = edge === 'bottom' ? idx + 1 : idx;
      newList.splice(insertIdx, 0, ...removedBlocks);
      return newList;
    }

    return blocks.map(b => {
      if (b.children && b.children.length > 0) {
        return {
          ...b,
          children: insertBlocks(b.children)
        };
      }
      return b;
    });
  };

  return insertBlocks(cleanList);
};




const getTagColors = (tag: string) => {
  return {
    bg: 'var(--bone-5)',
    text: 'var(--bone-70)',
    border: 'var(--bone-10)'
  };
};

function TagItem({
  tag,
  index,
  isEditing,
  onEdit,
  onDelete,
  onUpdate,
  allTags,
  disabled
}: {
  tag: string;
  index: number;
  isEditing: boolean;
  onEdit: (idx: number) => void;
  onDelete: (tag: string) => void;
  onUpdate: (oldTag: string, newTag: string) => void;
  allTags: string[];
  disabled?: boolean;
}) {
  const [editValue, setEditValue] = useState(tag);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number; width: number } | null>(null);

  const suggestions = useMemo(() => {
    if (!editValue) return [];
    return allTags
      .filter(t => t.toLowerCase().includes(editValue.toLowerCase()) && t !== editValue)
      .slice(0, 5);
  }, [editValue, allTags]);

  const suggestionsOpen = isEditing && showSuggestions && suggestions.length > 0;

  useEffect(() => {
    if (!suggestionsOpen) {
      setMenuPos(null);
      return;
    }
    const update = () => {
      const r = wrapperRef.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.max(168, Math.round(r.width));
      setMenuPos({
        left: Math.min(r.left, window.innerWidth - width - 8),
        top: Math.round(r.bottom + 4),
        width,
      });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [suggestionsOpen, editValue]);

  useEffect(() => {
    if (isEditing) {
      setEditValue(tag);
      requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.setSelectionRange(0, inputRef.current.value.length);
        }
      });
    }
  }, [isEditing, tag]);

  const handleSave = useCallback(() => {
    const value = editValue.trim();
    if (value === "") {
      onDelete(tag);
    } else if (value !== tag) {
      onUpdate(tag, value.toLowerCase());
    }
    onEdit(-1);
    setShowSuggestions(false);
    setSelectedIndex(-1);
  }, [editValue, tag, onDelete, onUpdate, onEdit]);

  const handleBlur = () => {
    // Short delay to allow suggestion selection
    setTimeout(() => {
      if (isEditing) handleSave();
    }, 150);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (selectedIndex >= 0 && suggestions[selectedIndex]) {
        onUpdate(tag, suggestions[selectedIndex]);
        onEdit(-1);
      } else {
        handleSave();
      }
      setShowSuggestions(false);
      setSelectedIndex(-1);
    } else if (e.key === 'Escape') {
      onEdit(-1);
      setShowSuggestions(false);
      setSelectedIndex(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev < suggestions.length - 1 ? prev + 1 : (prev === -1 ? 0 : 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev > 0 ? prev - 1 : (prev === -1 ? suggestions.length - 1 : suggestions.length - 1)));
    }
  };

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    onDelete(tag);
  };

  const colors = getTagColors(tag);

  return (
    <div ref={wrapperRef} className="relative flex items-center group">
      <div
        onClick={(!isEditing && !disabled) ? () => onEdit(index) : undefined}
        className={cn(
          "px-2 py-0.5 rounded-full text-[11px] font-medium flex items-center gap-1 transition-all border",
          (!isEditing && !disabled) ? "cursor-pointer hover:brightness-110" : "cursor-default"
        )}
        style={{
          backgroundColor: colors.bg,
          color: colors.text,
          borderColor: colors.border
        }}
      >
        {isEditing ? (
          <div className="relative inline-grid items-center grid-cols-1 min-w-0">
            <span className="invisible col-start-1 row-start-1 px-0 text-[11px] font-medium whitespace-pre">
              {editValue.padEnd(3, ' ')}
            </span>
            <input
              ref={inputRef}
              type="text"
              value={editValue}
              onChange={e => {
                setEditValue(e.target.value);
                setShowSuggestions(true);
                setSelectedIndex(-1);
              }}
              onBlur={handleBlur}
              onKeyDown={handleKeyDown}
              className="bg-transparent outline-none text-[11px] font-medium p-0 m-0 border-none text-inherit col-start-1 row-start-1 w-0 min-w-full"
              style={{ color: 'inherit' }}
            />
          </div>
        ) : (
          <span className="truncate max-w-[120px]">{tag || "new tag"}</span>
        )}
        {!disabled && (
          <button
            onClick={handleDelete}
            aria-label={`Delete tag ${tag}`}
            className="hover:text-danger rounded-full p-0.5 transition-all opacity-60 hover:opacity-100"
          >
            <X strokeWidth={2} className="w-3 h-3" />
          </button>
        )}
      </div>

      {suggestionsOpen && menuPos ? (
        <Portal>
          <div
            role="listbox"
            aria-label="Tag suggestions"
            style={{ left: menuPos.left, top: menuPos.top, width: menuPos.width }}
            className="fixed z-[600] flex flex-col gap-[1px] rounded-[12px] border border-[var(--bone-12)] bg-[#242423] p-1 shadow-[0_4px_12px_rgba(0,0,0,0.32)]"
          >
            {suggestions.map((s, idx) => (
              <button
                key={s}
                type="button"
                role="option"
                aria-selected={selectedIndex === idx}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onUpdate(tag, s);
                  onEdit(-1);
                }}
                className={cn(
                  "w-full rounded-[8px] px-2.5 py-1.5 text-left text-[12.5px] transition-colors duration-75",
                  selectedIndex === idx ? "bg-[var(--hover-bg)] text-[var(--bone-100)]" : "text-[var(--bone-90)] hover:bg-[var(--hover-bg)]",
                )}
              >
                {s}
              </button>
            ))}
          </div>
        </Portal>
      ) : null}
    </div>
  );
}

const ScrollWrapper = ({ children, isSplit }: { children: React.ReactNode, isSplit: boolean }) => {
  if (isSplit) {
    return (
      <div id="note-editor-container" className="flex-1 note-editor-bg overflow-hidden min-h-0">
        {children}
      </div>
    );
  }
  return (
    <OverlayScrollbar
      thumbOffsetRight={0}
      thumbRightClass="right-0"
      scrollProps={{ id: "note-editor-container" } as any}
      className="flex-1 note-editor-bg min-h-0"
      scrollClassName="flex-1 note-editor-bg"
    >
      {children}
    </OverlayScrollbar>
  );
};

export function NoteEditor({ entity, isMixed = false, isLoading }: NoteEditorProps) {
  const updateEntityContent = useStore(s => s.updateEntityContent);
  const updateEntityMeta = useStore(s => s.updateEntityMeta);
  const removeTagFromEntity = useStore(s => s.removeTagFromEntity);
  const updateTagInEntity = useStore(s => s.updateTagInEntity);
  const renameEntity = useStore(s => s.renameEntity);
  const setEditingEntityId = useStore(s => s.setEditingEntityId);
  const editingEntity = useStore(s => s.editingEntity);
  const entities = useStore(s => s.entities);
  const setActiveEntityId = useStore(s => s.setActiveEntityId);
  const addEmptyTag = useStore(s => s.addEmptyTag);
  const aiCursor = useStore(s => s.aiCursor);
  const favoriteIds = useStore(s => s.favoriteIds);
  const toggleFavorite = useStore(s => s.toggleFavorite);
  const duplicateEntity = useStore(s => s.duplicateEntity);
  const openModal = useStore(s => s.openModal);
  const splitViewActive = useStore(s => s.splitViewActive);

  const allUniqueTags = useMemo(() => {
    return Array.from(new Set(entities.flatMap(e => e.tags || [])));
  }, [entities]);

  const [blocks, setBlocks] = useState<EditorBlock[]>(() => {
    if (Array.isArray(entity.content) && entity.content.length > 0) return flattenColumns(entity.content);
    return [createBlock('text', { style: 'body' })];
  });

  const lastSyncedVersion = useRef<string>(JSON.stringify(Array.isArray(entity.content) ? entity.content : []));
  const lastEntityId = useRef<string>(entity.id);
  const isFirstMount = useRef<boolean>(true);
  const isUserModified = useRef<boolean>(false);
  const draggedCellRef = useRef<{ sourceBlockId: string; cellIndex: number } | null>(null);
  const blocksRef = useRef<EditorBlock[]>(blocks);

  useEffect(() => {
    blocksRef.current = blocks;
  }, [blocks]);

  // Debounced Store Sync
  const syncTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const debouncedSyncToStore = useCallback((id: string, content: EditorBlock[]) => {
    if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
    syncTimeoutRef.current = setTimeout(() => {
      updateEntityContent(id, content);
      lastSyncedVersion.current = JSON.stringify(content || []);
      isUserModified.current = false; // Reset after sync
    }, 1000); // 1s debounce for store persistence
  }, [updateEntityContent]);

  useEffect(() => {
    // 1. Entity Switch Protection
    if (entity.id !== lastEntityId.current) {
      // Flush any pending debounced save for the previous entity before switching
      if (isUserModified.current) {
        if (syncTimeoutRef.current) {
          clearTimeout(syncTimeoutRef.current);
          syncTimeoutRef.current = null;
        }
        updateEntityContent(lastEntityId.current, blocksRef.current);
      }

      const newContent = Array.isArray(entity.content) && entity.content.length > 0
        ? flattenColumns(entity.content)
        : [createBlock('text', { style: 'body' })];
      setBlocks(newContent);
      setHistory([newContent]);
      setHistoryIndex(0);
      lastSyncedVersion.current = JSON.stringify(Array.isArray(entity.content) ? entity.content : []);
      lastEntityId.current = entity.id;
      isFirstMount.current = true;
      isUserModified.current = false;
      return;
    }

    const isAiWritingThis = aiCursor?.id === entity.id;
    const storeJson = JSON.stringify(Array.isArray(entity.content) ? entity.content : []);

    // CASE A: External update (AI or another tab/component)
    if (storeJson !== lastSyncedVersion.current) {
      const localJson = JSON.stringify(blocks);
      if (storeJson !== localJson) {
        setBlocks(Array.isArray(entity.content) ? flattenColumns(entity.content) : []);
      }
      lastSyncedVersion.current = storeJson;
      isFirstMount.current = false;
    }
    // CASE B: Local user update
    else if (isUserModified.current && !isAiWritingThis) {
      const localJson = JSON.stringify(blocks);
      if (localJson !== lastSyncedVersion.current) {
        debouncedSyncToStore(entity.id, blocks);
      }
    } else {
      isFirstMount.current = false;
    }
  }, [entity.id, entity.content, blocks, debouncedSyncToStore, aiCursor, updateEntityContent]);

  // Flush sync on unmount or entity change
  useEffect(() => {
    return () => {
      if (isUserModified.current) {
        if (syncTimeoutRef.current) {
          clearTimeout(syncTimeoutRef.current);
        }
        updateEntityContent(lastEntityId.current, blocksRef.current);
      }
    };
  }, [updateEntityContent]); // Only depend on store action

  const [activeBlockId, setActiveBlockId] = useState<string | null>(null);

  const [slashMenu, setSlashMenu] = useState<{ blockId: string; position: { x: number; y: number } } | null>(null);
  const [mentionMenu, setMentionMenu] = useState<{ blockId: string; position: { x: number; y: number } } | null>(null);
  const [activeOptionsMenu, setActiveOptionsMenu] = useState<{ blockId: string; position: { x: number; y: number } } | null>(null);
  const [deletingIds, setDeletingIds] = useState<string[]>([]);


  const [selectedBlockIds, setSelectedBlockIds] = useState<Set<string>>(new Set());
  const [disjointTextRanges, setDisjointTextRanges] = useState<Array<{ id: string; text: string; range: Range }>>([]);
  const [isDragging, setIsDragging] = useState(false);

  // Force grabbing cursor during active block or media cell drag operations
  useEffect(() => {
    if (!isDragging) return;
    const style = document.createElement('style');
    style.id = 'drag-cursor-override';
    style.innerHTML = `* { cursor: grabbing !important; cursor: -webkit-grabbing !important; }`;
    document.head.appendChild(style);
    return () => {
      style.remove();
    };
  }, [isDragging]);

  // The most recent PLAIN (non-ctrl) text selection, captured at its mouseup.
  // Chrome collapses the old selection on a ctrl+mousedown, so by the time the
  // ctrl-select mouseup fires, the first word is already gone from the live
  // selection — it can only be recovered from a value stashed beforehand.
  const lastPlainSelection = useRef<{ text: string; range: Range } | null>(null);

  // Apply CSS Custom Highlight for multi-range text selections
  useEffect(() => {
    if (typeof CSS === 'undefined' || !(CSS as any).highlights) return;

    try {
      const validRanges = disjointTextRanges.map(r => r.range).filter(r => !r.collapsed);
      if (validRanges.length > 0) {
        const highlight = new (window as any).Highlight(...validRanges);
        (CSS as any).highlights.set('disjoint-selection', highlight);
      } else {
        (CSS as any).highlights.delete('disjoint-selection');
      }
    } catch (_) {}

    return () => {
      try {
        (CSS as any).highlights?.delete?.('disjoint-selection');
      } catch (_) {}
    };
  }, [disjointTextRanges]);

  // Capture multi-range inline text selection on mouseup when Ctrl / Cmd is held
  useEffect(() => {
    const mkEntry = (t: string, r: Range) => ({
      id: `range-${Date.now()}-${Math.random()}`,
      text: t,
      range: r,
    });

    // On ctrl+mousedown, immediately promote the remembered first plain
    // selection (word A) into the disjoint list so its highlight is painted by
    // the CSS Custom Highlight — which survives Chrome collapsing word A's
    // native selection as the drag for word B begins. Without this, word A
    // vanishes during the drag and only reappears at mouseup. MUST NOT touch
    // the live selection here — word B's native drag-select is forming now.
    const handleMouseDown = (e: MouseEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      const host = blocksHostRef.current;
      if (!host) return;
      const target = e.target as HTMLElement;
      if (!host.contains(target) && target !== editorRef.current) return;
      setDisjointTextRanges(prev =>
        prev.length === 0 && lastPlainSelection.current
          ? [mkEntry(lastPlainSelection.current.text, lastPlainSelection.current.range)]
          : prev
      );
    };

    const handleMouseUp = (e: MouseEvent) => {
      const host = blocksHostRef.current;
      if (!host) return;

      const target = e.target as HTMLElement;
      if (!host.contains(target) && target !== editorRef.current) return;

      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
          // A plain click that selects nothing clears both the multi-select and
          // the remembered plain selection, so a later ctrl-select can't seed
          // from a stale word the user already clicked away from.
          lastPlainSelection.current = null;
          setDisjointTextRanges([]);
        }
        return;
      }

      const text = sel.toString();
      if (!text || !text.trim()) return;

      if (e.ctrlKey || e.metaKey) {
        try {
          const range = sel.getRangeAt(0).cloneRange();
          setDisjointTextRanges(prev => {
            // First ctrl-select: the existing PLAIN selection was never in the
            // disjoint list (plain select clears it). Seed the list with that
            // saved first word so it isn't lost, then add this one. (handleMouseDown
            // usually seeds word A already, making prev length 1 here — this is
            // the fallback for when that setState hasn't flushed yet.)
            if (prev.length === 0 && lastPlainSelection.current) {
              const seed = lastPlainSelection.current;
              return [mkEntry(seed.text, seed.range), mkEntry(text, range)];
            }
            return [...prev, mkEntry(text, range)];
          });
          // Collapse single native selection so no unified box bridges intermediate text
          sel.removeAllRanges();
        } catch (_) {}
      } else if (!e.shiftKey) {
        // Plain selection: remember it so a subsequent ctrl-select can promote
        // it into the first disjoint range, and clear any prior multi-select.
        lastPlainSelection.current = { text, range: sel.getRangeAt(0).cloneRange() };
        setDisjointTextRanges([]);
      }
    };

    const handleCopy = (e: ClipboardEvent) => {
      if (disjointTextRanges.length > 0) {
        e.preventDefault();
        const combinedText = disjointTextRanges.map(r => r.text.trim()).filter(Boolean).join('\n');
        e.clipboardData?.setData('text/plain', combinedText);
      }
    };

    document.addEventListener('mousedown', handleMouseDown, true);
    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('copy', handleCopy);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown, true);
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('copy', handleCopy);
    };
  }, [disjointTextRanges]);

  useEffect(() => {
    const handleGlobalMouseUp = () => {
      setIsDragging(false);
    };
    window.addEventListener('mouseup', handleGlobalMouseUp);
    return () => window.removeEventListener('mouseup', handleGlobalMouseUp);
  }, []);

  // Suppress tooltips when a popup menu is open or a block drag is in progress
  useTooltipSuppression(Boolean(activeOptionsMenu || slashMenu || mentionMenu || isDragging));
  const [activeId, setActiveId] = useState<string | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const blocksHostRef = useRef<HTMLDivElement>(null);
  const pendingCursor = useRef<{ blockId: string; offset: number } | null>(null);
  const typingHistoryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isReadMode = useStore(s => !!s.readModeStates[entity.id]);
  const setReadMode = useStore(s => s.setReadMode);
  const [optionsMenuPos, setOptionsMenuPos] = useState<{ x: number, y: number } | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null!);
  const [editingTagIndex, setEditingTagIndex] = useState<number | null>(null);

  const isEditingTitle = !isReadMode && editingEntity?.id === entity.id && editingEntity.source === 'view';

  useLayoutEffect(() => {
    if (isEditingTitle && titleRef.current) {
      titleRef.current.focus();
      const range = document.createRange();
      const sel = window.getSelection();
      range.selectNodeContents(titleRef.current);
      range.collapse(false);
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
  }, [isEditingTitle]);

  const [history, setHistory] = useState<EditorBlock[][]>(() => [blocks]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const historyIndexRef = useRef(historyIndex);
  useEffect(() => {
    historyIndexRef.current = historyIndex;
  }, [historyIndex]);

  const persistBlocks = useCallback((newBlocks: EditorBlock[], skipHistory = false) => {
    // Any persist means a definite state is committed right now, so a
    // still-pending coalesced-typing flush is obsolete. Harmless/redundant
    // on its own (its target ref is live, not stale), but clearing it here
    // is correct in spirit — a completed persist supersedes a pending one.
    if (typingHistoryTimer.current) {
      clearTimeout(typingHistoryTimer.current);
      typingHistoryTimer.current = null;
    }

    const sanitizeRecursive = (list: EditorBlock[]): EditorBlock[] => {
      return list.map(b => {
        if (b.children) {
          return { ...b, children: sanitizeRecursive(b.children) };
        }
        return b;
      });
    };

    const sanitized = sanitizeRecursive(newBlocks);
    setBlocks(sanitized);
    blocksRef.current = sanitized;
    isUserModified.current = true; // User interaction recorded
    updateEntityContent(entity.id, sanitized);

    // ROOT CAUSE of markdown-shortcut conversions (`- `, `# `, `--- `, etc.)
    // silently reverting ~1s after conversion with zero further user
    // interaction: plain typing (handleHostInput -> updateBlock) only calls
    // setBlocks, so it never reaches here — it instead flows through the
    // entity-sync useEffect's "CASE B: Local user update" branch, which
    // schedules debouncedSyncToStore(entity.id, blocks) with `blocks`
    // captured BY VALUE in that setTimeout's closure. If persistBlocks
    // (here) then commits a DIFFERENT value (the conversion) before that
    // 1000ms elapses, the orphaned timer still fires afterward and
    // overwrites the store with its stale pre-conversion snapshot — this
    // function's own synchronous updateEntityContent call above gets
    // silently undone. Clearing the pending timer, and marking this
    // persist as already synced, closes the race.
    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
      syncTimeoutRef.current = null;
    }
    isUserModified.current = false;
    lastSyncedVersion.current = JSON.stringify(sanitized);

    if (!skipHistory) {
      setHistory(prev => {
        const newHistory = prev.slice(0, historyIndexRef.current + 1);
        newHistory.push(sanitized);
        if (newHistory.length > 50) newHistory.shift();
        setHistoryIndex(newHistory.length - 1);
        return newHistory;
      });
    }
  }, [entity.id, updateEntityContent]);

  // A native Selection can span blocks now that they share one editing host.
  // Let the browser handle everything inside a single block; intercept only
  // DESTRUCTIVE edits that span two or more blocks, so the store cannot fall
  // out of sync with a DOM the browser rewrote across several blocks at once.
  //
  // MUST be a native `addEventListener('beforeinput', ...)`, not React's
  // `onBeforeInput` prop. Measured: React's onBeforeInput is a legacy
  // polyfilled synthetic event (predates the native Input Events API) —
  // native.inputType came through as undefined for typing, and the handler
  // never fired at all for deleteContentBackward/Forward. A raw capture-phase
  // listener on the same host received the real native `beforeinput` with the
  // correct inputType every time. Without this, the entire cross-block merge
  // path (type-over, Backspace, Cut, Paste) silently never ran in the browser.
  const handleHostBeforeInput = useCallback((native: InputEvent) => {
    if (isReadMode) return;
    const host = blocksHostRef.current;
    if (!host) return;

    const DESTRUCTIVE = new Set([
      'insertText',
      'insertParagraph',
      'insertLineBreak',
      'insertFromPaste',
      'deleteContentBackward',
      'deleteContentForward',
      'deleteByCut',
      'deleteByDrag',
    ]);
    if (!DESTRUCTIVE.has(native.inputType)) return;

    const selection = getBlockSelection(host);
    if (!selection) {
      // Collapsed caret / single block. Everything is native EXCEPT
      // insertParagraph: every legitimate Enter is already handled (and
      // preventDefaulted) in handleHostKeyDown, so one reaching here means
      // the caret was somewhere we couldn't resolve (chrome, gap). Letting
      // the browser split host children creates unmanaged divs React
      // doesn't know about — swallow it instead.
      if (native.inputType === 'insertParagraph') native.preventDefault();
      return;
    }

    native.preventDefault();

    const insert =
      native.inputType === 'insertText' ? (native.data ?? '')
      : native.inputType === 'insertFromPaste'
        ? (native.dataTransfer?.getData('text/plain') ?? '')
      : '';

    // Slice the surviving head/tail as HTML, so bold/links in text the user
    // never selected are preserved. Doing this here (not in mergeSelection)
    // keeps the merge function DOM-free and therefore unit-testable.
    const aIdx = blocksRef.current.findIndex(b => b.id === selection.startBlockId);
    const bIdx = blocksRef.current.findIndex(b => b.id === selection.endBlockId);
    if (aIdx === -1 || bIdx === -1) return;

    const forward = aIdx < bIdx;
    const first = blocksRef.current[forward ? aIdx : bIdx];
    const last = blocksRef.current[forward ? bIdx : aIdx];
    const headOffset = forward ? selection.startOffset : selection.endOffset;
    const tailOffset = forward ? selection.endOffset : selection.startOffset;

    const surviving = {
      headHtml: sliceHtmlByTextOffset(first.content, 0, headOffset),
      tailHtml: sliceHtmlByTextOffset(last.content, tailOffset, Number.MAX_SAFE_INTEGER),
    };

    const result = mergeAcrossBlocks(blocksRef.current, selection, insert, surviving);
    if (result.blocks === blocksRef.current) return;   // guard said no change

    pendingCursor.current = { blockId: result.cursorBlockId, offset: result.cursorOffset };
    persistBlocks(result.blocks);
  }, [isReadMode, persistBlocks]);

  useEffect(() => {
    const host = blocksHostRef.current;
    if (!host) return;
    host.addEventListener('beforeinput', handleHostBeforeInput);
    return () => host.removeEventListener('beforeinput', handleHostBeforeInput);
  }, [handleHostBeforeInput]);

  // Sole owner of multi-line content-inserting paste (markdown or plain
  // text), for BOTH a collapsed caret and a cross-block selection (e.g.
  // Ctrl+A). Must be a native CAPTURE-phase `paste` listener, not React's
  // onPaste prop — two things measured:
  //
  // 1. By the time React's bubble-phase onPaste fires, the browser has
  //    already started its own native paste handling. For a collapsed
  //    caret, execCommand-equivalent multi-line insertion has already
  //    happened: Chrome splits embedded newlines into one new content
  //    <div> per line, injected as untracked siblings inside a single
  //    block's flex-row wrapper. Only the first ever gets read back into
  //    the block's stored content — the rest render as an unrecoverable
  //    grid of narrow columns. preventDefault() in a bubble-phase handler
  //    is too late to stop this.
  // 2. For a cross-block selection, window.getSelection() is ALREADY
  //    collapsed to a single point at the first selected block by the
  //    time onPaste fires — the original selection is unrecoverable
  //    there. Inserting next to that stale anchor while every originally
  //    selected block sits untouched in the store crashes React's
  //    reconciler on the next render ("insertBefore ... not a child of
  //    this node"), because the browser's Selection API still holds a
  //    live reference into DOM React is about to restructure.
  //
  // A capture-phase listener runs before either of those, so it is the
  // only place that can reliably intercept and replace the DOM instead of
  // reacting to already-corrupted state. handlePaste (React onPaste) keeps
  // image paste, image/video link paste, and single-line execCommand —
  // none of which touch multiple blocks or embed newlines, so they aren't
  // affected by either race.
  const handleHostCapturePaste = useCallback((native: ClipboardEvent) => {
    if (isReadMode) return;
    const host = blocksHostRef.current;
    if (!host) return;
    const target = native.target as HTMLElement;
    if (!target?.isContentEditable) return;

    const plainText = native.clipboardData?.getData('text/plain') ?? '';
    if (!plainText) return;

    const isMd = looksLikeMarkdown(plainText);
    const newBlocksToInsert = isMd
      ? parseMarkdownToBlocks(plainText)
      : (() => {
          const lines = plainText.split('\n').map(l => l.trim()).filter(Boolean);
          if (lines.length < 2) return null; // single line: let handlePaste's execCommand handle it
          const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          return lines.map(line => createBlock('text', { content: escapeHtml(line) }));
        })();
    if (!newBlocksToInsert || newBlocksToInsert.length === 0) return;

    native.preventDefault();
    native.stopPropagation();

    const selection = getBlockSelection(host);
    if (selection) {
      // Cross-block selection: replace the whole selected block range.
      const aIdx = blocksRef.current.findIndex(b => b.id === selection.startBlockId);
      const bIdx = blocksRef.current.findIndex(b => b.id === selection.endBlockId);
      if (aIdx === -1 || bIdx === -1) return;
      const firstIdx = Math.min(aIdx, bIdx);
      const lastIdx = Math.max(aIdx, bIdx);
      const newBlocks = [...blocksRef.current];
      newBlocks.splice(firstIdx, lastIdx - firstIdx + 1, ...newBlocksToInsert);
      persistBlocks(newBlocks);
      return;
    }

    // Collapsed caret: splice into/after the focused block, same as before.
    const anchorBlockEl = blockOf(window.getSelection()?.anchorNode ?? null);
    const focusedId = anchorBlockEl?.getAttribute('data-block-id');
    const focusedBlock = focusedId ? blocksRef.current.find(b => b.id === focusedId) : null;

    if (focusedBlock && !focusedBlock.content.trim()) {
      const idx = blocksRef.current.findIndex(b => b.id === focusedId);
      const newBlocks = [...blocksRef.current];
      newBlocks.splice(idx, 1, ...newBlocksToInsert);
      persistBlocks(newBlocks);
    } else if (focusedId) {
      const idx = blocksRef.current.findIndex(b => b.id === focusedId);
      const newBlocks = [...blocksRef.current];
      newBlocks.splice(idx + 1, 0, ...newBlocksToInsert);
      persistBlocks(newBlocks);
    } else {
      persistBlocks([...blocksRef.current, ...newBlocksToInsert]);
    }
  }, [isReadMode, persistBlocks]);

  useEffect(() => {
    const host = blocksHostRef.current;
    if (!host) return;
    host.addEventListener('paste', handleHostCapturePaste, true);
    return () => host.removeEventListener('paste', handleHostCapturePaste, true);
  }, [handleHostCapturePaste]);

  // Put the caret at the seam after React has re-rendered the merged blocks.
  //
  // Deliberately useEffect, NOT useLayoutEffect. Measured: this fired BEFORE
  // BlockRenderer's own content-sync effect (which imperatively writes
  // contentRef.current.innerHTML = block.content, since the content div has
  // no React children). React runs child effects before parent effects
  // within a commit, and useLayoutEffect always runs before useEffect — so a
  // parent useLayoutEffect here walked the STALE pre-merge DOM, set a caret
  // into a text node that was about to be destroyed, and the caret collapsed
  // to 0 when the child's useEffect replaced it moments later. useEffect
  // here (still before paint completes for the child's useEffect, since both
  // are useEffect and ordered child-first) fixes the ordering.
  useEffect(() => {
    const target = pendingCursor.current;
    const host = blocksHostRef.current;
    if (!target || !host) return;
    pendingCursor.current = null;
    restoreCursor(host, target.blockId, target.offset);
  }, [blocks]);

  // Keep activeBlockId synced to the real caret. Under the single editing
  // host, per-block onFocus/onBlur never fire (document.activeElement is
  // always the host), so caret position is the only truthful focus signal.
  useEffect(() => {
    const onSelectionChange = () => {
      const host = blocksHostRef.current;
      if (!host) return;
      const sel = window.getSelection();
      const anchorNode = sel?.anchorNode ?? null;
      const anchorEl = anchorNode
        ? (anchorNode.nodeType === Node.TEXT_NODE ? anchorNode.parentElement : anchorNode as HTMLElement)
        : null;
      const blockEl = anchorEl?.closest?.('[data-block-id]') as HTMLElement | null;
      const id = blockEl && host.contains(blockEl) ? (blockEl.dataset.blockId ?? null) : null;
      setActiveBlockId(prev => (prev === id ? prev : id));
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    // Only handle if clicking on the container background or an empty space
    const target = e.target as HTMLElement;
    const isEditorBg = target === editorRef.current || target.classList.contains('note-editor-bg');

    if (isEditorBg) {
      // Clear selection unless Shift or Ctrl/Cmd is held
      if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
        setSelectedBlockIds(new Set());
      }

      // Close popups when clicking on empty space
      setActiveOptionsMenu(null);
      setSlashMenu(null);
    }
  }, []);

  const handleDoubleClick = useCallback((e: React.MouseEvent) => {
    // Only trigger if clicking on the background container or empty space
    const target = e.target as HTMLElement;
    const isEditorBg = target.closest('.note-editor-bg') && !target.closest('[data-block-id]');

    if (isEditorBg) {
      const newBlock = createBlock('text', { style: 'body' });
      const newBlocks = [...blocksRef.current, newBlock];
      persistBlocks(newBlocks);

      // Auto-focus the new block
      setTimeout(() => {
        const newEl = document.querySelector(`[data-block-id="${newBlock.id}"] [data-block-content]`) as HTMLElement;
        if (newEl) {
          blocksHostRef.current?.focus();
          // Place cursor at the end
          const range = document.createRange();
          const sel = window.getSelection();
          range.selectNodeContents(newEl);
          range.collapse(false);
          sel?.removeAllRanges();
          sel?.addRange(range);
        }
      }, 50);
    }
  }, [persistBlocks]);

  // Ref, not the state value directly: this effect's listener is registered
  // once (mount-only deps) so a captured `slashMenu` would be a stale
  // closure frozen at its initial `null` — the listener must read the
  // CURRENT value every time it fires, not the value from when it mounted.
  const slashMenuRef = useRef(slashMenu);
  useEffect(() => {
    slashMenuRef.current = slashMenu;
  }, [slashMenu]);

  // Same rationale as slashMenuRef above: handleHostKeyDown reads this via
  // the ref (not the closed-over `mentionMenu` state) so it always sees the
  // current value rather than whatever it was when the callback was last
  // recreated.
  const mentionMenuRef = useRef(mentionMenu);
  useEffect(() => {
    mentionMenuRef.current = mentionMenu;
  }, [mentionMenu]);

  useEffect(() => {
    const handleDocumentMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;

      // Determine if we clicked inside a block container
      const clickedBlockEl = target.closest<HTMLElement>('[data-block-id]');
      const clickedInsideBlock = !!clickedBlockEl;

      // Determine if we clicked inside an active popup menu (like block options, slash command, or toolbar)
      const clickedInsidePopup = !!target.closest('.popup-glass-small') || !!target.closest('.popup-glass');

      // If clicking entirely outside any block and any popup menu (e.g. empty space), reset state
      if (!clickedInsideBlock && !clickedInsidePopup) {
        if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
          setSelectedBlockIds(new Set());
        }
        setActiveOptionsMenu(null);
        setSlashMenu(null);
        return;
      }

      // Handle Ctrl/Cmd click on block elements to toggle disjoint selection without selecting intermediate rows
      if (clickedInsideBlock && (e.ctrlKey || e.metaKey)) {
        const blockId = clickedBlockEl.dataset.blockId;
        if (blockId) {
          setActiveOptionsMenu(null);
          setSelectedBlockIds(prev => {
            const next = new Set(prev);
            if (next.has(blockId)) {
              next.delete(blockId);
            } else {
              next.add(blockId);
            }
            return next;
          });
        }
      }

      // Clicking a DIFFERENT block than the one the slash menu is anchored
      // to must also close it — "inside a block" alone isn't "outside the
      // menu": every ordinary block click passes clickedInsideBlock, so the
      // menu never closed on any block-to-block click before this check.
      const currentSlashMenu = slashMenuRef.current;
      if (!clickedInsidePopup && currentSlashMenu && clickedBlockEl?.dataset.blockId !== currentSlashMenu.blockId) {
        setSlashMenu(null);
      }
    };
    document.addEventListener('mousedown', handleDocumentMouseDown);
    return () => document.removeEventListener('mousedown', handleDocumentMouseDown);
  }, []);

  const selectedBlockIdsRef = useRef(selectedBlockIds);
  useEffect(() => {
    selectedBlockIdsRef.current = selectedBlockIds;
  }, [selectedBlockIds]);

  const handleMediaCellDrop = useCallback((source: any, location: any) => {
    const draggedInfo = draggedCellRef.current;
    if (!draggedInfo) return;
    draggedCellRef.current = null;

    const { sourceBlockId, cellIndex } = draggedInfo;
    const target = location.current.dropTargets[0];
    if (!target) return;

    const targetData = target.data;
    const targetType = targetData.type as string;

    if (targetType === 'media-cell-slot') {
      const blockId = targetData.blockId as string;
      const isAddButton = targetData.isAddButton as boolean;
      const targetIndex = targetData.cellIndex as number;
      // For add-button drops, treat as edge-less insert (appends to grid), not fill-empty
      const isEmpty = isAddButton ? false : (targetData.isEmpty as boolean);
      const edge = extractClosestEdge(targetData) as 'left' | 'right' | null;

      const sourceBlock = findBlockById(blocksRef.current, sourceBlockId);
      if (!sourceBlock) return;
      const sourceIsGrid = !!(sourceBlock.mediaItems && sourceBlock.mediaItems.length > 0);
      const items: any[] = sourceIsGrid
        ? sourceBlock.mediaItems!
        : [{ mediaUrl: sourceBlock.mediaUrl, mediaType: sourceBlock.mediaType, mediaCaption: sourceBlock.mediaCaption || '' }];
      const draggedItem = items[cellIndex];
      if (!draggedItem?.mediaUrl) return;

      let mutations = calculateMediaCellMutations(
        blocksRef.current,
        sourceBlockId, cellIndex,
        blockId, targetIndex,
        edge, isEmpty,
        items, draggedItem,
      );

      // For single-block sources (no mediaItems), post-process the source
      // mutation to clear direct media fields instead of setting mediaItems.
      if (!sourceIsGrid) {
        const srcIdx = mutations.findIndex(m => m.blockId === sourceBlockId);
        if (srcIdx !== -1) {
          const remaining = (mutations[srcIdx].updates.mediaItems as any[]) || [];
          if (remaining.length === 0) {
            mutations[srcIdx] = { blockId: sourceBlockId, updates: { mediaUrl: undefined, mediaType: undefined, mediaCaption: '' } };
          } else if (remaining.length === 1 && remaining[0]?.mediaUrl) {
            mutations[srcIdx] = {
              blockId: sourceBlockId,
              updates: {
                mediaUrl: remaining[0].mediaUrl,
                mediaType: remaining[0].mediaType,
                mediaCaption: remaining[0].mediaCaption || '',
                mediaItems: undefined,
              },
            };
          }
        }
      }

      if (mutations.length === 0) return;
      let next = blocksRef.current;
      for (const m of mutations) {
        next = updateBlockRecursive(next, m.blockId, m.updates);
      }
      persistBlocks(next);
      return;
    }

    // No cell-slot target — extract to new standalone block
    const blockTarget = location.current.dropTargets.find(
      (t: any) => t.data.type === 'note-block'
    );
    if (blockTarget) {
      const overId = blockTarget.data.blockId as string;
      if (!overId || sourceBlockId === overId) return;

      const sourceBlock = findBlockById(blocksRef.current, sourceBlockId);
      if (!sourceBlock) return;
      const sourceIsGrid = !!(sourceBlock.mediaItems && sourceBlock.mediaItems.length > 0);
      const items: any[] = sourceIsGrid
        ? sourceBlock.mediaItems!
        : [{ mediaUrl: sourceBlock.mediaUrl, mediaType: sourceBlock.mediaType, mediaCaption: sourceBlock.mediaCaption || '' }];
      const draggedItem = items[cellIndex];
      if (!draggedItem?.mediaUrl) return;

      const edge = extractClosestEdge(blockTarget.data) as string;

      // Remove from source
      const remaining = items.filter((_: any, i: number) => i !== cellIndex);
      let blocks = blocksRef.current;

      const sourceUpdates: Partial<EditorBlock> = sourceIsGrid
        ? (remaining.length < 2 && remaining[0]?.mediaUrl
            ? { mediaUrl: remaining[0].mediaUrl, mediaType: remaining[0].mediaType, mediaCaption: remaining[0].mediaCaption || '', mediaItems: undefined }
            : { mediaItems: remaining })
        : { mediaUrl: undefined, mediaType: undefined, mediaCaption: '' };

      blocks = updateBlockRecursive(blocks, sourceBlockId, sourceUpdates);

      // Create and insert new block
      const newBlock = createBlock('image', {
        mediaUrl: draggedItem.mediaUrl,
        mediaType: draggedItem.mediaType,
        mediaCaption: draggedItem.mediaCaption || '',
      });

      const targetIdx = blocks.findIndex((b: EditorBlock) => b.id === overId);
      if (targetIdx === -1) return;
      const insertIdx = edge === 'bottom' ? targetIdx + 1 : targetIdx;
      blocks.splice(insertIdx, 0, newBlock);

      persistBlocks([...blocks]);
    }
  }, [persistBlocks]);

  useEffect(() => {
    return monitorForElements({
      canMonitor: ({ source }) => source.data.type === 'note-block' || source.data.type === 'media-cell',
      onDragStart: ({ source }) => {
        if (source.data.type === 'media-cell') {
          draggedCellRef.current = {
            sourceBlockId: source.data.blockId as string,
            cellIndex: source.data.cellIndex as number,
          };
          window.getSelection()?.removeAllRanges();
          setIsDragging(true);
          return;
        }

        const id = source.data.blockId as string;
        setSelectedBlockIds(prev => {
          if (!prev.has(id)) {
            return new Set([id]);
          }
          return prev;
        });
        setActiveBlockId(id);
        setIsDragging(true);
        setActiveOptionsMenu(null);
        setSlashMenu(null);
        setEditingTagIndex(null);
        window.getSelection()?.removeAllRanges();
      },
      onDrop: ({ source, location }) => {
        setIsDragging(false);
        setActiveId(null);

        if (source.data.type === 'media-cell') {
          handleMediaCellDrop(source, location);
          return;
        }
        draggedCellRef.current = null;

        const target = location.current.dropTargets[0];
        if (!target) return;

        const activeId_val = source.data.blockId as string;
        const overId = target.data.blockId as string;
        if (!activeId_val || !overId || activeId_val === overId) return;

        const edge = extractClosestEdge(target.data);

        setBlocks(prev => {
          const movingIds = selectedBlockIdsRef.current.has(activeId_val)
            ? Array.from(selectedBlockIdsRef.current)
            : [activeId_val];

          const newBlocks = moveBlocksRecursive(prev, movingIds, overId, edge as any);
          setTimeout(() => persistBlocks(newBlocks), 0);
          return newBlocks;
        });
      }
    });
  }, [persistBlocks, handleMediaCellDrop]);

  const undo = useCallback(() => {
    if (historyIndex > 0) {
      const prevBlocks = history[historyIndex - 1];
      setHistoryIndex(historyIndex - 1);
      setBlocks(prevBlocks);
      updateEntityContent(entity.id, prevBlocks);
    }
  }, [history, historyIndex, entity.id, updateEntityContent]);

  const redo = useCallback(() => {
    if (historyIndex < history.length - 1) {
      const nextBlocks = history[historyIndex + 1];
      setHistoryIndex(historyIndex + 1);
      setBlocks(nextBlocks);
      updateEntityContent(entity.id, nextBlocks);
    }
  }, [history, historyIndex, entity.id, updateEntityContent]);

  const updateBlock = useCallback((id: string, updates: Partial<EditorBlock>) => {
    isUserModified.current = true;
    const next = updateBlockRecursive(blocksRef.current, id, updates);
    blocksRef.current = next;
    setBlocks(next);
  }, []);

  // Same as updateBlock but recorded in undo history. Use for STRUCTURAL
  // one-shot edits (row insert/remove/indent, markdown conversions).
  // Per-keystroke typing must keep using updateBlock — its history entry is
  // coalesced separately by the typing timer in handleHostInput.
  const persistBlockUpdate = useCallback((id: string, updates: Partial<EditorBlock>) => {
    persistBlocks(updateBlockRecursive(blocksRef.current, id, updates));
  }, [persistBlocks]);

  // Single-block edits: the browser applies its own default DOM edit (we did
  // NOT preventDefault for these in handleHostBeforeInput), so by the time
  // "input" fires the block's own contentEditable div already has the new
  // text. With the container as the single editing host, native "input"
  // targets the HOST, not the block div — BlockRenderer's own onInput never
  // fires — so persistence must happen here, or typed text is silently lost
  // on the next unrelated re-render.
  //
  // Cross-block edits are already fully handled (preventDefault + persist) in
  // handleHostBeforeInput, so this only needs to act when getBlockSelection
  // returns null (a single-block/collapsed selection).
  const handleHostInput = useCallback((e: React.FormEvent<HTMLDivElement>) => {
    if (isReadMode) return;
    const host = blocksHostRef.current;
    if (!host) return;

    const selection = getBlockSelection(host);
    if (selection) return;   // cross-block edit — handleHostBeforeInput already persisted it
    // NOTE: a selection spanning two rows of the SAME list also returns null
    // here, because both endpoints climb to the same [data-block-id] (the list
    // wrapper) in blockOf/getBlockSelection. Cross-row destructive edits are
    // therefore not intercepted by the merge path — consistent with nested
    // children being out of scope for Phase 1 (see mergeSelection.ts).

    const sel = window.getSelection();
    const anchorNode = sel?.anchorNode ?? null;
    const anchorEl = anchorNode?.nodeType === Node.TEXT_NODE ? anchorNode.parentElement : (anchorNode as HTMLElement | null);
    if (!anchorEl) return;

    // A list row is nested inside its list block's [data-block-id] wrapper —
    // check for the more specific target first, or typing in row 2 could
    // resolve to the list's own (wrong) block id.
    const rowEl = anchorEl.closest<HTMLElement>('[data-row-id]');
    let edited = false;
    if (rowEl && host.contains(rowEl)) {
      const rowId = rowEl.dataset.rowId;
      if (rowId) {
        updateBlock(rowId, { content: rowEl.innerHTML });
        edited = true;
      }
    } else {
      const blockEl = blockOf(anchorNode);
      if (blockEl && host.contains(blockEl)) {
        const blockId = blockEl.dataset.blockId;
        const contentEl = blockId ? blockEl.querySelector<HTMLElement>('[data-block-content]') : null;
        if (blockId && contentEl) {
          updateBlock(blockId, { content: contentEl.innerHTML });
          edited = true;
        }
      }
    }

    // Coalesced undo history: one entry per pause in typing, not per
    // keystroke, for BOTH rows and blocks. persistBlocks(blocksRef.current)
    // pushes the post-burst state; history[historyIndex] still holds the
    // pre-burst state at that moment because updateBlock (above) never
    // touches `history` — so the existing history/historyIndex mechanism
    // produces the correct undo step with no extra snapshot bookkeeping.
    if (edited) {
      if (typingHistoryTimer.current) clearTimeout(typingHistoryTimer.current);
      typingHistoryTimer.current = setTimeout(() => {
        persistBlocks(blocksRef.current);
      }, 600);
    }
  }, [isReadMode, updateBlock, persistBlocks]);

  const deleteBlock = useCallback((id: string) => {
    isUserModified.current = true;
    setDeletingIds(prev => [...prev, id]);
    setTimeout(() => {
      const current = blocksRef.current;
      if (current.length <= 1 && current.some(b => b.id === id)) {
        setDeletingIds(prev => prev.filter(x => x !== id));
        return;
      }
      const { list: newList, removed } = findAndRemoveBlock([...current], id);
      if (removed) {
        persistBlocks(newList);
      }
      setDeletingIds(prev => prev.filter(x => x !== id));
    }, 280);
  }, [persistBlocks]);

  const insertAfter = useCallback((afterId: string, forceType?: BlockType, openSlash: boolean = false, inside: boolean = false) => {
    const newBlock = createBlock(forceType || 'text');

    const insertRecursive = (list: EditorBlock[]): { newList: EditorBlock[], found: boolean } => {
      const idx = list.findIndex(b => b.id === afterId);
      if (idx !== -1) {
        const newList = [...list];
        const target = newList[idx];

        if (inside && target.children) {
          return {
            newList: list.map(b => b.id === afterId ? { ...b, children: [newBlock, ...(b.children || [])] } : b),
            found: true
          };
        }

        newList.splice(idx + 1, 0, newBlock);
        return { newList, found: true };
      }

      let foundInChild = false;
      const newList = list.map(b => {
        if (b.children) {
          const res = insertRecursive(b.children);
          if (res.found) foundInChild = true;
          return { ...b, children: res.newList };
        }
        return b;
      });

      return { newList, found: foundInChild };
    };

    const { newList, found } = insertRecursive([...blocksRef.current]);
    if (found) {
      persistBlocks(newList);
        setTimeout(() => {
          const el = document.querySelector(`[data-block-id="${newBlock.id}"] [data-block-content]`) as HTMLElement;
          if (el) {
            el.focus();
          const range = document.createRange();
          const sel = window.getSelection();
          range.selectNodeContents(el);
          range.collapse(false);
          sel?.removeAllRanges();
          sel?.addRange(range);
          if (openSlash) {
            const rect = el.getBoundingClientRect();
            setSlashMenu({ blockId: newBlock.id, position: { x: rect.left, y: rect.bottom + 4 } });
          }
        }
      }, 50);
    }
  }, [persistBlocks]);

  const handleSlash = useCallback((blockId: string, rect: DOMRect) => {
    setSlashMenu({
      blockId,
      position: { x: rect.left, y: rect.bottom + 4 },
    });
  }, []);

  const indentBlock = useCallback((id: string) => {
    const findAndIndent = (list: EditorBlock[]): { newList: EditorBlock[], found: boolean } => {
      const idx = list.findIndex(b => b.id === id);
      if (idx > 0) {
        const newList = [...list];
        const target = { ...newList[idx] };
        const prevSibling = { ...newList[idx - 1] };
        if (prevSibling.type !== 'divider') {
          newList.splice(idx, 1);
          prevSibling.children = [...(prevSibling.children || []), target];
          newList[idx - 1] = prevSibling;
          return { newList, found: true };
        }
      }
      let found = false;
      const newList = list.map(b => {
        if (!found && b.children) {
          const res = findAndIndent(b.children);
          if (res.found) {
            found = true;
            return { ...b, children: res.newList };
          }
        }
        return b;
      });
      return { newList, found };
    };
    const { newList, found } = findAndIndent(blocksRef.current);
    if (found) {
      persistBlocks(newList);
    }
  }, [persistBlocks]);

  const unindentBlock = useCallback((id: string) => {
    let found = false;
    const process = (list: EditorBlock[]): EditorBlock[] => {
      const localList: EditorBlock[] = [];
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (b.children) {
          const childIdx = b.children.findIndex(c => c.id === id);
          if (childIdx !== -1) {
            const child = b.children[childIdx];
            const newChildren = [...b.children];
            newChildren.splice(childIdx, 1);
            localList.push({ ...b, children: newChildren });
            localList.push(child);
            found = true;
            continue;
          }
          localList.push({ ...b, children: process(b.children) });
        } else {
          localList.push(b);
        }
      }
      return localList;
    };
    const newList = process(blocksRef.current);
    if (found) {
      persistBlocks(newList);
    }
  }, [persistBlocks]);

  const focusAtEnd = (el: HTMLElement) => {
    // Every call site reaches `el` through a setTimeout (10ms after a
    // structural blocks/rows update), so a fast follow-up keystroke can
    // remove that exact node from the DOM before this fires. Building a
    // Range against a detached node throws; isConnected is a cheap guard
    // against that race rather than a fix for a specific reproduced crash.
    if (!el.isConnected) return;
    el.focus();
    const range = document.createRange();
    const sel = window.getSelection();
    range.selectNodeContents(el);
    range.collapse(false);
    sel?.removeAllRanges();
    sel?.addRange(range);
  };

  // PROOF-OF-CONCEPT SCAFFOLD for relocating per-block keydown handling to the
  // single editing host. Same root cause as handleHostBeforeInput/handleHostInput:
  // once the container is the sole contentEditable host, per-block onKeyDown
  // never fires (keydown targets document.activeElement, which is the host).
  // This wires ONLY "/" opening the slash menu, as a proven pattern — the rest
  // of BlockRenderer's and ListBlock's keydown logic (markdown shortcuts, Enter,
  // Tab, Backspace) still needs the same relocation and is NOT done here.
  const handleHostKeyDown = useCallback((e: KeyboardEvent) => {
    if (isReadMode) return;
    const host = blocksHostRef.current;
    if (!host) return;

    // Undo/redo MUST be checked before any block/row resolution below — it
    // has to work even when the caret isn't in a resolvable position.
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (typingHistoryTimer.current) { clearTimeout(typingHistoryTimer.current); typingHistoryTimer.current = null; }
      if (e.shiftKey) redo(); else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      if (typingHistoryTimer.current) { clearTimeout(typingHistoryTimer.current); typingHistoryTimer.current = null; }
      redo();
      return;
    }

    // Ctrl+Enter: insert a new plain text block immediately after the
    // CURRENT TOP-LEVEL BLOCK, regardless of what's focused inside it — a
    // list row, a table cell, plain paragraph text, anything. This is the
    // escape hatch for "I'm inside a list and want a normal block below
    // it" without needing to empty a row first (previously the only way to
    // exit a list). Checked here, before the row-vs-block resolution split
    // below, because the answer is the same either way: resolve to the
    // nearest [data-block-id] ancestor. For a list row that's the list's
    // own wrapper (rows live nested inside it) — exactly the "parent
    // block" id insertAfter needs.
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      const selCE = window.getSelection();
      const anchorNodeCE = selCE?.anchorNode ?? null;
      const anchorElCE = anchorNodeCE?.nodeType === Node.TEXT_NODE ? anchorNodeCE.parentElement : (anchorNodeCE as HTMLElement | null);
      const targetBlockEl = anchorElCE?.closest<HTMLElement>('[data-block-id]');
      const targetBlockId = targetBlockEl?.dataset.blockId;
      if (targetBlockId && host.contains(targetBlockEl!)) {
        insertAfter(targetBlockId, 'text');
      }
      return;
    }

    const sel = window.getSelection();
    const anchorNode = sel?.anchorNode ?? null;
    const anchorEl = anchorNode?.nodeType === Node.TEXT_NODE ? anchorNode.parentElement : (anchorNode as HTMLElement | null);
    if (!anchorEl) return;

    // ROW LEVEL (Task 4)
    //
    // CRITICAL: this whole block MUST unconditionally `return` at the end
    // (see the `return;` right before the block-level section below), even
    // when no inner key branch matched. Without it, a keystroke inside a
    // list row that isn't handled here falls through into the block-level
    // logic, where `anchorEl.closest('[data-block-id]')` resolves to the
    // ROW'S PARENT LIST BLOCK (rows are nested inside the list's
    // [data-block-id] wrapper) — not a plain text block. Confirmed bug:
    // without the return, Backspace on a row fell through to the
    // block-level "delete empty block" logic, which found no
    // [data-block-content] inside the list wrapper (that marker only
    // exists on plain text blocks), read that as empty text, and deleted
    // the ENTIRE LIST BLOCK on an ordinary same-row text-clearing
    // Backspace. Verified via headless probe against the real app.
    const rowEl = anchorEl.closest<HTMLElement>('[data-row-id]');
    if (rowEl && host.contains(rowEl)) {
      const rowId = rowEl.dataset.rowId;
      const parentBlockEl = rowEl.closest<HTMLElement>('[data-block-id]');
      const parentBlockId = parentBlockEl?.dataset.blockId;
      if (rowId && parentBlockId) {
        const parentBlock = blocksRef.current.find(b => b.id === parentBlockId);
        if (parentBlock) {
          const isListLike = ['bulletList', 'numberedList', 'dashedList', 'checklist'].includes(parentBlock.type);
          if (isListLike) {
            const rows = flattenRows(parentBlock);
            const rowIndex = rows.findIndex(r => r.id === rowId);
            if (rowIndex !== -1) {
              const row = rows[rowIndex];

              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                const contentEl = rowEl;
                const contentText = contentEl.textContent ?? '';

                if (!contentText.trim()) {
                  if (row.depth > 0) {
                    const newRows = [...rows];
                    newRows[rowIndex] = { ...row, depth: row.depth - 1 };
                    const nested = nestRows(newRows, parentBlock.type);
                    persistBlockUpdate(parentBlockId, { content: nested.content, children: nested.children });
                  } else if (rowIndex === rows.length - 1) {
                    const newRows = rows.slice(0, rowIndex);
                    if (newRows.length === 0) {
                      insertAfter(parentBlockId, 'text');
                      const { list } = findAndRemoveBlock(blocksRef.current, parentBlockId);
                      persistBlocks(list);
                    } else {
                      const nested = nestRows(newRows, parentBlock.type);
                      persistBlockUpdate(parentBlockId, { content: nested.content, children: nested.children });
                      insertAfter(parentBlockId, 'text');
                    }
                  } else {
                    insertAfter(parentBlockId, 'text');
                  }
                  return;
                }

                const newRow = {
                  id: generateId(),
                  content: '',
                  checked: parentBlock.type === 'checklist' ? false : undefined,
                  depth: row.depth,
                };
                const newRows = [...rows.slice(0, rowIndex + 1), newRow, ...rows.slice(rowIndex + 1)];
                const nested = nestRows(newRows, parentBlock.type);
                persistBlockUpdate(parentBlockId, { content: nested.content, children: nested.children });
                
                setTimeout(() => {
                  // Row divs are passive (no contentEditable of their own —
                  // the host is the only editing surface), so a plain
                  // .focus() is a no-op and never actually moves the caret.
                  // The caret must be placed with an explicit Range, like
                  // every other row-to-row jump in this file (focusAtEnd).
                  // Without this, Enter on a row silently leaves the caret
                  // on the OLD row, and the very next keystroke — including
                  // simply continuing to type — lands there instead of in
                  // the new (apparently empty, actually just unfocused) row.
                  const newEl = host.querySelector<HTMLElement>(`[data-row-id="${newRow.id}"]`);
                  if (newEl) focusAtEnd(newEl);
                }, 10);
                return;
              }

              if (e.key === 'Tab') {
                e.preventDefault();
                if (e.shiftKey) {
                  if (row.depth === 0) return;
                  const newRows = [...rows];
                  newRows[rowIndex] = { ...row, depth: row.depth - 1 };
                  const nested = nestRows(newRows, parentBlock.type);
                  persistBlockUpdate(parentBlockId, { content: nested.content, children: nested.children });
                } else {
                  if (rowIndex === 0) return;
                  const maxDepth = rows[rowIndex - 1].depth + 1;
                  const newRows = [...rows];
                  newRows[rowIndex] = { ...row, depth: Math.min(row.depth + 1, maxDepth) };
                  const nested = nestRows(newRows, parentBlock.type);
                  persistBlockUpdate(parentBlockId, { content: nested.content, children: nested.children });
                }
                return;
              }

              if (e.key === 'Backspace') {
                const contentEl = rowEl;
                const text = contentEl.textContent ?? '';
                if (!text.trim()) {
                  e.preventDefault();
                  if (row.depth > 0) {
                    const newRows = [...rows];
                    newRows[rowIndex] = { ...row, depth: row.depth - 1 };
                    const nested = nestRows(newRows, parentBlock.type);
                    persistBlockUpdate(parentBlockId, { content: nested.content, children: nested.children });
                  } else if (rowIndex === 0 && rows.length === 1) {
                    insertAfter(parentBlockId, 'text');
                    const { list } = findAndRemoveBlock(blocksRef.current, parentBlockId);
                    persistBlocks(list);
                  } else if (rowIndex === 0) {
                    const newRows = rows.slice(1);
                    const nested = nestRows(newRows, parentBlock.type);
                    persistBlockUpdate(parentBlockId, { content: nested.content, children: nested.children });
                  } else {
                    const prevId = rows[rowIndex - 1].id;
                    const newRows = [...rows.slice(0, rowIndex), ...rows.slice(rowIndex + 1)];
                    const nested = nestRows(newRows, parentBlock.type);
                    persistBlockUpdate(parentBlockId, { content: nested.content, children: nested.children });
                    setTimeout(() => {
                      const prevEl = host.querySelector<HTMLElement>(`[data-row-id="${prevId}"]`);
                      if (prevEl) focusAtEnd(prevEl);
                    }, 10);
                  }
                  return;
                }

                const sel2 = window.getSelection();
                if (sel2?.rangeCount && sel2.getRangeAt(0).collapsed) {
                  const range = sel2.getRangeAt(0);
                  const testRange = document.createRange();
                  testRange.selectNodeContents(contentEl!);
                  testRange.setEnd(range.startContainer, range.startOffset);
                  if (testRange.toString().length === 0) {
                    e.preventDefault();
                    if (row.depth > 0) {
                      const newRows = [...rows];
                      newRows[rowIndex] = { ...row, depth: row.depth - 1 };
                      const nested = nestRows(newRows, parentBlock.type);
                      persistBlockUpdate(parentBlockId, { content: nested.content, children: nested.children });
                    } else if (rowIndex > 0) {
                      const prevRow = rows[rowIndex - 1];
                      const prevContent = prevRow.content || '';
                      const curContent = row.content || '';
                      const newContent = prevContent + curContent;
                      const mergedRows = [...rows.slice(0, rowIndex - 1), { ...prevRow, content: newContent }, ...rows.slice(rowIndex + 1)];
                      const nested = nestRows(mergedRows, parentBlock.type);
                      persistBlockUpdate(parentBlockId, { content: nested.content, children: nested.children });
                      setTimeout(() => {
                        const prevEl = host.querySelector<HTMLElement>(`[data-row-id="${prevRow.id}"]`);
                        if (prevEl) focusAtEnd(prevEl);
                      }, 10);
                    }
                    return;
                  }
                }
              }
            }
          }
          return; // parentBlock resolved but was not list-like — still a row, never fall through
        }
      }
      return; // rowId/parentBlockId resolved but no match above — never fall through to block logic
    }

    const blockEl = anchorEl.closest<HTMLElement>('[data-block-id]');
    if (!blockEl || !host.contains(blockEl)) return;
    const blockId = blockEl.dataset.blockId;
    if (!blockId) return;

    if (e.key === '/') {
      const contentEl = blockEl.querySelector<HTMLElement>('[data-block-content]');
      const text = contentEl?.textContent ?? '';
      // Matches the ORIGINAL per-block check (BlockRenderer.tsx, now removed):
      // only opens when the block is empty or already just "/" (avoids
      // re-triggering on every slash typed inside existing text).
      if (text === '' || text === '/') {
        setTimeout(() => {
          const rect = contentEl?.getBoundingClientRect();
          if (rect) handleSlash(blockId, rect);
        }, 10);
      }
    }

    // Unlike "/", "@" mentions must work ANYWHERE in a block's text (not
    // just when the block is empty), but only at a word boundary — otherwise
    // typing an email address like user@domain.com would pop the menu open
    // mid-word on every "@". Check the character immediately before the
    // caret (i.e. before the "@" that the browser is about to insert).
    if (e.key === '@') {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        const node = range.startContainer;
        const prevChar = node.nodeType === Node.TEXT_NODE && range.startOffset > 0
          ? (node.textContent || '')[range.startOffset - 1]
          : '';
        if (prevChar === '' || /\s/.test(prevChar)) {
          setTimeout(() => {
            const s = window.getSelection();
            if (!s || s.rangeCount === 0) return;
            const caretRect = s.getRangeAt(0).getBoundingClientRect();
            setMentionMenu({
              blockId,
              position: { x: caretRect.left, y: caretRect.bottom + 6 },
            });
          }, 10);
        }
      }
    }

    // Close the mention menu when the user backspaces past the "@" or types
    // a space while the query is still empty — mirrors Notion-style
    // "@"-mention dismissal. Read via refs (mentionMenuRef/mentionQueryRef)
    // since this callback isn't recreated on every mentionMenu/mentionQuery
    // change.
    const currentMentionMenu = mentionMenuRef.current;
    if (currentMentionMenu && (e.key === ' ' || (e.key === 'Backspace' && !mentionQueryRef.current))) {
      setMentionMenu(null);
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      const block = blocksRef.current.find(b => b.id === blockId);
      if (!block) return;
      const isListLike = ['bulletList', 'numberedList', 'dashedList', 'checklist'].includes(block.type);
      if (isListLike) return; // handled by the row-level Enter logic (Task 4)

      e.preventDefault();
      insertAfter(blockId, 'text');
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) unindentBlock(blockId);
      else indentBlock(blockId);
      return;
    }

    if (e.key === 'Backspace') {
      const contentEl = blockEl.querySelector<HTMLElement>('[data-block-content]');
      const text = contentEl?.textContent ?? '';
      if (!text.trim()) {
        e.preventDefault();
        
        const prevBlockEl = blockEl.previousElementSibling as HTMLElement | null;
        const targetFocusId = prevBlockEl?.dataset?.blockId;

        const isFirstBlock = blocksRef.current.length > 0 && blocksRef.current[0].id === blockId;
        if (!isFirstBlock) {
          const { list, removed } = findAndRemoveBlock(blocksRef.current, blockId);
          if (removed) {
            persistBlocks(list);
            if (targetFocusId) {
              setTimeout(() => {
                const el = host.querySelector<HTMLElement>(`[data-block-id="${targetFocusId}"] [data-block-content]`);
                if (el) focusAtEnd(el);
              }, 10);
            }
          }
        }
        return;
      }

      // Non-empty block, caret at its very start → merge into the previous
      // block ourselves ("first block wins", caret at the seam). Without
      // this preventDefault the browser natively merges two React-owned
      // divs and the DOM desyncs from the store permanently.
      const selB = window.getSelection();
      if (contentEl && selB?.rangeCount && selB.getRangeAt(0).collapsed) {
        const r = selB.getRangeAt(0);
        const test = document.createRange();
        test.selectNodeContents(contentEl);
        test.setEnd(r.startContainer, r.startOffset);
        if (test.toString().length === 0) {
          e.preventDefault();
          const idx = blocksRef.current.findIndex(b => b.id === blockId);
          if (idx > 0) {
            const prev = blocksRef.current[idx - 1];
            const cur = blocksRef.current[idx];
            if (prev.type === 'divider') {
              // Backspace against a divider deletes the divider.
              pendingCursor.current = { blockId: cur.id, offset: 0 };
              persistBlocks(blocksRef.current.filter(b => b.id !== prev.id));
            } else if ((prev.type === 'text' || prev.type === 'quote') && (cur.type === 'text' || cur.type === 'quote')) {
              const prevEl = host.querySelector<HTMLElement>(`[data-block-id="${prev.id}"] [data-block-content]`);
              const prevLen = (prevEl?.textContent ?? '').length;
              const merged = blocksRef.current.slice();
              merged[idx - 1] = { ...prev, content: prev.content + cur.content };
              merged.splice(idx, 1);
              pendingCursor.current = { blockId: prev.id, offset: prevLen };
              persistBlocks(merged);
            } else if (
              (cur.type === 'text' || cur.type === 'quote') &&
              ['bulletList', 'numberedList', 'dashedList', 'checklist'].includes(prev.type)
            ) {
              // Backspace at the start of a paragraph whose PREVIOUS block is
              // a list: append this block's content onto the list's LAST
              // row, matching "first block wins" for text-to-text but
              // mirrored — here the LIST is first in document order, so the
              // list's own content survives and the paragraph's content is
              // what gets appended into it. Previously this whole branch
              // fell through the unconditional "swallow the key" comment
              // below and did nothing at all — reproduced live: Backspace
              // (and the symmetric Delete case) at a text<->list boundary
              // silently no-op'd every time.
              const rows = flattenRows(prev);
              const lastRow = rows[rows.length - 1];
              const lastRowLen = (lastRow.content ?? '').length;
              const newRows = rows.slice();
              newRows[newRows.length - 1] = { ...lastRow, content: (lastRow.content ?? '') + cur.content };
              const nested = nestRows(newRows, prev.type as BlockType);
              const merged = blocksRef.current.slice();
              merged[idx - 1] = { ...prev, content: nested.content, checked: nested.checked, children: nested.children };
              merged.splice(idx, 1);
              pendingCursor.current = { blockId: lastRow.id, offset: lastRowLen };
              persistBlocks(merged);
            }
            // Other neighbor types (media, tables): swallow the key. No
            // merge yet — text<->text and text<->list are the two cases
            // this codebase's users have actually hit; media/table merges
            // are a separate, larger design question (what does merging
            // TEXT into a TABLE CELL even mean?) deferred until requested.
          }
          return;
        }
      }
      return;
    }

    if (e.key === 'Delete') {
      const contentEl = blockEl.querySelector<HTMLElement>('[data-block-content]');
      const selD = window.getSelection();
      if (contentEl && selD?.rangeCount && selD.getRangeAt(0).collapsed) {
        const r = selD.getRangeAt(0);
        const test = document.createRange();
        test.selectNodeContents(contentEl);
        test.setStart(r.startContainer, r.startOffset);
        if (test.toString().length === 0) {
          // Caret at the very end of this block → forward-merge next block in.
          e.preventDefault();
          const idx = blocksRef.current.findIndex(b => b.id === blockId);
          if (idx !== -1 && idx < blocksRef.current.length - 1) {
            const cur = blocksRef.current[idx];
            const next = blocksRef.current[idx + 1];
            if (next.type === 'divider') {
              persistBlocks(blocksRef.current.filter(b => b.id !== next.id));
            } else if ((cur.type === 'text' || cur.type === 'quote') && (next.type === 'text' || next.type === 'quote')) {
              const curLen = (contentEl.textContent ?? '').length;
              const merged = blocksRef.current.slice();
              merged[idx] = { ...cur, content: cur.content + next.content };
              merged.splice(idx + 1, 1);
              pendingCursor.current = { blockId: cur.id, offset: curLen };
              persistBlocks(merged);
            } else if (
              (cur.type === 'text' || cur.type === 'quote') &&
              ['bulletList', 'numberedList', 'dashedList', 'checklist'].includes(next.type)
            ) {
              // Delete at the true end of a paragraph whose NEXT block is a
              // list: pull the list's FIRST row's content up onto the end
              // of this paragraph, then remove just that first row from the
              // list (the list block itself survives with one fewer row,
              // unless it only had one row — mirrors "empty row removal"
              // elsewhere in this file). Symmetric to the Backspace case
              // above; same previously-silent no-op this fixes.
              const curLen = (contentEl.textContent ?? '').length;
              const rows = flattenRows(next);
              const firstRow = rows[0];
              const remainingRows = rows.slice(1);
              const merged = blocksRef.current.slice();
              merged[idx] = { ...cur, content: cur.content + (firstRow.content ?? '') };
              if (remainingRows.length === 0) {
                merged.splice(idx + 1, 1);
              } else {
                const nested = nestRows(remainingRows, next.type as BlockType);
                merged[idx + 1] = { ...next, content: nested.content, checked: nested.checked, children: nested.children };
              }
              pendingCursor.current = { blockId: cur.id, offset: curLen };
              persistBlocks(merged);
            }
          }
          return;
        }
      }
      return;
    }

    if (e.key === ' ') {
      const contentEl = blockEl.querySelector<HTMLElement>('[data-block-content]');
      const text = contentEl?.textContent ?? '';

      const transform = (updates: Partial<EditorBlock>) => {
        e.preventDefault();
        if (contentEl) contentEl.innerHTML = '';
        persistBlockUpdate(blockId, { content: '', ...updates });
      };

      if (text === '#') return transform({ type: 'text', style: 'title' });
      if (text === '##') return transform({ type: 'text', style: 'heading' });
      if (text === '###') return transform({ type: 'text', style: 'subheading' });
      if (text === '-' || text === '*') return transform({ type: 'bulletList' });
      if (text === '1.') return transform({ type: 'numberedList' });
      if (text === '[]') return transform({ type: 'checklist', checked: false });
      if (text === '"' || text === '>') return transform({ type: 'quote' });
      if (text === '```') return transform({ type: 'text', style: 'mono' });
      if (text === '---') return transform({ type: 'divider' });
      if (text === '/table' || text === '|') return transform({ type: 'table', tableData: [['', '', ''], ['', '', ''], ['', '', '']] });
    }
  }, [isReadMode, handleSlash, undo, redo, persistBlockUpdate, insertAfter, indentBlock, unindentBlock, entity.id, persistBlocks]);

  useEffect(() => {
    const host = blocksHostRef.current;
    if (!host) return;
    host.addEventListener('keydown', handleHostKeyDown);
    return () => host.removeEventListener('keydown', handleHostKeyDown);
  }, [handleHostKeyDown]);



  const handleOpenMenu = useCallback((blockId: string, position: { x: number; y: number }, shiftKey?: boolean, ctrlKey?: boolean) => {
    if (shiftKey) {
      setActiveOptionsMenu(null);
      setSelectedBlockIds(prev => {
        const next = new Set(prev);
        const anchorId = Array.from(prev).pop() || activeBlockId;

        if (anchorId && anchorId !== blockId) {
          const getFlattenedIds = (list: EditorBlock[]): string[] => {
            let res: string[] = [];
            for (const b of list) {
              res.push(b.id);
              if (b.children && !b.isFolded) {
                res = res.concat(getFlattenedIds(b.children));
              }
            }
            return res;
          };

          const allIds = getFlattenedIds(blocksRef.current);
          const startIdx = allIds.indexOf(anchorId);
          const endIdx = allIds.indexOf(blockId);

          if (startIdx !== -1 && endIdx !== -1) {
            const min = Math.min(startIdx, endIdx);
            const max = Math.max(startIdx, endIdx);
            for (let i = min; i <= max; i++) {
              next.add(allIds[i]);
            }
          } else {
            if (next.has(blockId)) next.delete(blockId);
            else next.add(blockId);
          }
        } else {
          if (next.has(blockId)) next.delete(blockId);
          else next.add(blockId);
        }
        return next;
      });
    } else if (ctrlKey) {
      setActiveOptionsMenu(null);
      setSelectedBlockIds(prev => {
        const next = new Set(prev);
        if (next.has(blockId)) {
          next.delete(blockId);
        } else {
          next.add(blockId);
        }
        return next;
      });
    } else {
      setActiveOptionsMenu(prev => {
        if (prev?.blockId === blockId) {
          return null;
        }
        return { blockId, position };
      });
      setSelectedBlockIds(new Set([blockId]));
    }
  }, [activeBlockId]);

  const insertBlock = useCallback((type: BlockType, extra?: Record<string, unknown>) => {
    if (!slashMenu) return;

    if (type === 'link') {
      const blockId = slashMenu.blockId;
      const el = document.querySelector(`[data-block-id="${blockId}"] [data-block-content]`) as HTMLElement;
      if (el) {
        blocksHostRef.current?.focus();
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          const node = range.startContainer;
          const offset = range.startOffset;
          if (node.nodeType === Node.TEXT_NODE) {
            const text = node.textContent || "";
            const lastSlashIdx = text.lastIndexOf('/', offset);
            if (lastSlashIdx !== -1) {
              range.setStart(node, lastSlashIdx);
              range.setEnd(node, offset);
              range.deleteContents();
            }
          }

          const a = document.createElement('a');
          // The marketing site (not the app) — this chip is shown to whoever
          // reads the note, so it should land on the public landing page.
          const url = 'https://flowr.website';
          const label = 'flowr.website';
          a.href = url;
          a.className = 'inline-link-btn px-2 py-0.5 mx-1 inline-flex items-center gap-1.5 bg-panel hover:bg-[var(--bone-5)] rounded-full text-[11px] font-bold font-sans text-[var(--bone-70)] hover:text-[var(--bone-100)] no-underline select-none border border-[var(--bone-10)] align-baseline';
          a.setAttribute('contenteditable', 'false');
          a.setAttribute('data-url', url);
          a.setAttribute('data-label', label);

          const faviconUrl = `https://www.google.com/s2/favicons?domain=flowr.website&sz=32`;
          a.innerHTML = `<span class="w-3.5 h-3.5 flex items-center justify-center shrink-0 overflow-hidden rounded-[4px] pointer-events-none"><img src="${faviconUrl}" class="w-3 h-3 object-contain select-none opacity-80" alt="" /></span><span class="font-medium pointer-events-none">${label}</span>`;

          range.insertNode(a);

          const space = document.createTextNode('\u00A0');
          range.setStartAfter(a);
          range.collapse(true);
          range.insertNode(space);

          range.setStartAfter(space);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
        }

        // Save the updated HTML block content
        updateBlock(blockId, { content: el.innerHTML });
      }
      setSlashMenu(null);
      return;
    }

    // Preserve the original block's id (matches turnIntoBlock, the other
    // place a block's type gets swapped in place) rather than minting a new
    // one via createBlock. A new id meant the block the user was looking at
    // and the block now in the array were different objects: nothing here
    // ever restored focus/caret afterward, so the browser's leftover
    // selection state (pointing at whatever DOM happened to still exist)
    // decided where typed text went — reproduced landing in an unrelated
    // sibling block.
    const targetBlockId = slashMenu.blockId;
    const replaceRecursive = (list: EditorBlock[]): EditorBlock[] => {
      return list.map(b => {
        if (b.id === targetBlockId) {
          return { ...createBlock(type, extra), id: targetBlockId };
        }
        if (b.children) {
          return { ...b, children: replaceRecursive(b.children) };
        }
        return b;
      });
    };

    const newBlocks = replaceRecursive(blocksRef.current);
    persistBlocks(newBlocks);
    setSlashMenu(null);

    setTimeout(() => {
      const el = blocksHostRef.current?.querySelector<HTMLElement>(
        `[data-block-id="${targetBlockId}"] [data-block-content], [data-row-id="${targetBlockId}"]`
      );
      if (el) focusAtEnd(el);
    }, 10);
  }, [slashMenu, persistBlocks, updateBlock]);

  // Modeled on insertBlock's `type === 'link'` branch above: delete the
  // typed "@query" trigger text, insert a pill anchor at the caret, restore
  // the caret after it, then save the block's updated HTML via updateBlock.
  const insertMention = useCallback((item: { id: string; title: string; type: string }) => {
    if (!mentionMenu) return;
    const blockId = mentionMenu.blockId;
    const el = document.querySelector(`[data-block-id="${blockId}"] [data-block-content]`) as HTMLElement;
    if (!el) { setMentionMenu(null); return; }

    blocksHostRef.current?.focus();
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      const node = range.startContainer;
      const offset = range.startOffset;
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || "";
        const lastAtIdx = text.lastIndexOf('@', offset);
        if (lastAtIdx !== -1) {
          range.setStart(node, lastAtIdx);
          range.setEnd(node, offset);
          range.deleteContents();
        }
      }

      const a = document.createElement('a');
      // href stays "#" (not the real flowr: target) so the browser's native
      // status-bar link preview never shows the raw entity id on hover —
      // the actual reference lives in data-mention-ref instead.
      a.href = '#';
      a.setAttribute('data-mention-ref', `flowr:${item.type}:${item.id}`);
      a.setAttribute('data-mention', '1');
      a.className = 'entity-pill';
      a.setAttribute('contenteditable', 'false');
      a.textContent = item.title;
      range.insertNode(a);

      const space = document.createTextNode(' ');
      range.setStartAfter(a);
      range.collapse(true);
      range.insertNode(space);
      range.setStartAfter(space);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    }

    updateBlock(blockId, { content: el.innerHTML });
    setMentionMenu(null);
  }, [mentionMenu, updateBlock]);

  const duplicateBlock = useCallback((id: string) => {
    const idx = blocksRef.current.findIndex(b => b.id === id);
    if (idx === -1) return;
    const clone = { ...blocksRef.current[idx], id: generateId() };
    const newBlocks = [...blocksRef.current];
    newBlocks.splice(idx + 1, 0, clone);
    persistBlocks(newBlocks);
  }, [persistBlocks]);

  const moveToTop = useCallback((id: string) => {
    const idx = blocksRef.current.findIndex(b => b.id === id);
    if (idx <= 0) return;
    const block = blocksRef.current[idx];
    const newBlocks = blocksRef.current.filter(b => b.id !== id);
    newBlocks.unshift({ ...block, pinned: true });
    persistBlocks(newBlocks);
  }, [persistBlocks]);

  // Resolves the current DOM selection to the ordered list of top-level
  // blocks it touches (whole blocks — a selection starting/ending mid-block
  // still pulls in that block in full, see 2026-07-18 design decision).
  // Returns null when the selection doesn't cross a block boundary, so the
  // caller can fall back to native copy for plain in-block text selection.
  const resolveSelectedBlocks = useCallback((): EditorBlock[] | null => {
    const host = blocksHostRef.current;
    if (!host) return null;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!host.contains(range.commonAncestorContainer)) return null;

    const touched = blocksRef.current.filter(b => {
      const el = host.querySelector<HTMLElement>(`[data-block-id="${b.id}"]`);
      return el ? range.intersectsNode(el) : false;
    });
    if (touched.length < 2) return null;
    return touched;
  }, []);  // changed deps from [blocks] to []

  const handleCopy = useCallback((e: React.ClipboardEvent) => {
    const touched = resolveSelectedBlocks();
    if (!touched) return; // let native copy handle single-block/plain text selection
    e.preventDefault();
    e.clipboardData.setData('text/plain', blocksToMarkdown(touched));
    e.clipboardData.setData('text/html', blocksToHtml(touched));
  }, [resolveSelectedBlocks]);

  const handleCut = useCallback((e: React.ClipboardEvent) => {
    const touched = resolveSelectedBlocks();
    if (!touched) return; // let native cut handle single-block/plain text selection
    e.preventDefault();
    e.clipboardData.setData('text/plain', blocksToMarkdown(touched));
    e.clipboardData.setData('text/html', blocksToHtml(touched));
    const touchedIds = new Set(touched.map(b => b.id));
    persistBlocks(blocksRef.current.filter(b => !touchedIds.has(b.id)));
  }, [resolveSelectedBlocks, persistBlocks]);

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    const items = e.clipboardData.items;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const file = items[i].getAsFile();
        if (file) {
          const focusedEl = document.activeElement as HTMLElement;
          const blockEl = focusedEl.closest('[data-block-id]');
          const afterId = blockEl?.getAttribute('data-block-id');
          const afterBlock = afterId ? blocksRef.current.find(b => b.id === afterId) : undefined;
          const isEmptyMediaBlock = afterBlock && (afterBlock.type === 'image' || afterBlock.type === 'video') && !afterBlock.mediaUrl;
          const reader = new FileReader();
          reader.onload = (event) => {
            const dataUrl = event.target?.result as string;
            if (isEmptyMediaBlock && afterId) {
              updateBlock(afterId, { mediaUrl: dataUrl, type: 'image' });
              return;
            }
            const newBlock = createBlock('image', { mediaUrl: dataUrl });
            if (afterId) {
              persistBlocks(blocksRef.current.flatMap(b => b.id === afterId ? [b, newBlock] : [b]));
            } else {
              persistBlocks([...blocksRef.current, newBlock]);
            }
          };
          reader.readAsDataURL(file);
          e.preventDefault();
          return;
        }
      }
    }

    const text = e.clipboardData.getData('text');
    const isImageLink = text.match(/\.(jpeg|jpg|gif|png|webp)$/i);
    const isVideoLink = text.match(/(youtube\.com|youtu\.be|vimeo\.com|mp4|webm|ogg)/i);

    if (isImageLink || isVideoLink) {
      const type = isImageLink ? 'image' : 'video';
      const focusedEl = document.activeElement as HTMLElement;
      const blockEl = focusedEl.closest('[data-block-id]');
      const afterId = blockEl?.getAttribute('data-block-id');

      if (afterId) {
        const block = blocksRef.current.find(b => b.id === afterId);
        const isEmptyTextBlock = block && block.type === 'text' && !block.content.trim();
        const isEmptyMediaBlock = block && (block.type === 'image' || block.type === 'video') && !block.mediaUrl;
        if (isEmptyTextBlock || isEmptyMediaBlock) {
          e.preventDefault();
          updateBlock(afterId, { type: type as any, mediaUrl: text, content: '' });
          return;
        }
      }
    }

    const target = e.target as HTMLElement;
    if (target.isContentEditable) {
      e.preventDefault();
      // Markdown paste and multi-line plain-text paste are both handled
      // upstream by handleHostCapturePaste (native capture-phase 'paste'
      // listener, registered below), which runs — and calls
      // stopPropagation — before this bubble-phase React handler ever
      // sees the event. Only single-line plain text reaches here.
      const plainText = e.clipboardData.getData('text/plain');
      document.execCommand('insertText', false, plainText);
    }
  }, [persistBlocks, updateBlock]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const files = e.dataTransfer.files;
    if (files.length > 0 && files[0].type.startsWith('image/')) {
      const targetEl = e.target as HTMLElement;
      const blockEl = targetEl.closest('[data-block-id]');
      const targetId = blockEl?.getAttribute('data-block-id');
      const targetBlock = targetId ? blocksRef.current.find(b => b.id === targetId) : undefined;
      const isEmptyMediaBlock = targetBlock && (targetBlock.type === 'image' || targetBlock.type === 'video') && !targetBlock.mediaUrl;

      const reader = new FileReader();
      reader.onload = (event) => {
        const dataUrl = event.target?.result as string;
        if (isEmptyMediaBlock && targetId) {
          updateBlock(targetId, { mediaUrl: dataUrl, type: 'image' });
          return;
        }
        const newBlock = createBlock('image', { mediaUrl: dataUrl });
        persistBlocks([...blocksRef.current, newBlock]);
      };
      reader.readAsDataURL(files[0]);
    }
  }, [persistBlocks, updateBlock]);

  const turnIntoBlock = useCallback((id: string, type: BlockType, extra?: Record<string, unknown>) => {
    const isList = ['bulletList', 'dashedList', 'numberedList', 'checklist'].includes(type);

    const updateRecursive = (list: EditorBlock[]): EditorBlock[] => {
      return list.map(b => {
        if (b.id === id) {
          return {
            ...b,
            type,
            style: isList ? 'body' : ((extra?.style as BlockStyle) ?? (type === 'text' ? 'body' : b.style)),
            content: (extra?.content as string) ?? b.content,
            children: undefined,
            checked: type === 'checklist' ? false : undefined,
          };
        }
        if (b.children) return { ...b, children: updateRecursive(b.children) };
        return b;
      });
    };

    const newBlocks = updateRecursive(blocksRef.current);
    persistBlocks(newBlocks);
  }, [persistBlocks]);


  const activeBlock = useMemo(() => {
    if (!activeBlockId) return undefined;
    return findBlockById(blocks, activeBlockId);
  }, [blocks, activeBlockId, findBlockById]);

  const slashQuery = useMemo(() => {
    if (!slashMenu) return '';
    const block = findBlockById(blocks, slashMenu.blockId);
    if (!block) return '';
    const text = block.content.replace(/<[^>]*>/g, '');
    const lastSlash = text.lastIndexOf('/');
    if (lastSlash === -1) return '';
    return text.substring(lastSlash + 1);
  }, [slashMenu, blocks]);

  const mentionQuery = useMemo(() => {
    if (!mentionMenu) return '';
    const el = document.querySelector(`[data-block-id="${mentionMenu.blockId}"] [data-block-content]`);
    const text = el?.textContent ?? '';
    const lastAt = text.lastIndexOf('@');
    if (lastAt === -1) return '';
    return text.substring(lastAt + 1);
  }, [mentionMenu, blocks]);

  // Read by handleHostKeyDown's Backspace-closes-the-menu check, which isn't
  // recreated on every mentionQuery change (see mentionMenuRef above).
  const mentionQueryRef = useRef(mentionQuery);
  useEffect(() => {
    mentionQueryRef.current = mentionQuery;
  }, [mentionQuery]);

  const changeBlockStyle = useCallback((style: BlockStyle) => {
    if (activeBlock) {
      const isList = ['bulletList', 'dashedList', 'numberedList', 'checklist'].includes(activeBlock.type);
      if (isList) return;
      updateBlock(activeBlock.id, { style });
    }
  }, [activeBlock, updateBlock]);

  const changeAlign = useCallback((align: 'left' | 'center' | 'right' | 'justify') => {
    if (activeBlock) {
      updateBlock(activeBlock.id, { align });
    }
  }, [activeBlock, updateBlock]);

  const convertToList = useCallback((type: 'bulletList' | 'dashedList' | 'numberedList') => {
    if (activeBlock) {
      updateBlock(activeBlock.id, { type, style: 'body' });
    }
  }, [activeBlock, updateBlock]);

  const handleTitleBlur = () => {
    const value = (titleRef.current?.textContent ?? '').trim();
    if (value !== entity.title) {
      renameEntity(entity.id, value || "Untitled");
    }
    setEditingEntityId(null);
  };

  const handleAddTag = () => {
    addEmptyTag(entity.id);
    setEditingTagIndex((entity.tags ?? []).length);
  };

  const formatDate = (date: string | number) => {
    return new Date(date).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const handleBlockFocus = useCallback((id: string) => {
    setActiveBlockId(id);
    setSelectedBlockIds(new Set());
  }, []);

  const getListCounter = useCallback((blockId: string, siblings: EditorBlock[]): number => {
    let count = 0;
    for (const b of siblings) {
      if (b.type === 'numberedList') count++;
      else count = 0;
      if (b.id === blockId) return count;
    }
    return 1;
  }, []);

  const renderBlocksRecursive = (list: EditorBlock[], depth: number = 0): React.ReactNode[] => {
    return list.flatMap((block, idx) => {
      const rendered = [
        <BlockRenderer
          key={block.id}
          block={block}
          index={idx}
          depth={depth}
          onUpdate={persistBlockUpdate}
          onDelete={deleteBlock}
          onIndent={indentBlock}
          onUnindent={unindentBlock}
          onInsertAfter={insertAfter}
          onSlash={handleSlash}
          onOpenMenu={handleOpenMenu}
          onFocus={handleBlockFocus}
          isSelected={selectedBlockIds.has(block.id)}
          isActive={activeBlockId === block.id}
          listNumber={block.type === 'numberedList' ? getListCounter(block.id, list) : undefined}
          slashMenuOpen={slashMenu?.blockId === block.id}
          menuOpen={activeOptionsMenu?.blockId === block.id}
          isDraggingGlobal={isDragging}
          isReadOnly={isReadMode}
        />
      ];
      const isListBlock = ['bulletList', 'numberedList', 'dashedList', 'checklist'].includes(block.type);
      if (!isListBlock && block.children && block.children.length > 0 && !block.isFolded) {
        rendered.push(
          <div key={`${block.id}-children`} className="pl-8">
            {renderBlocksRecursive(block.children, depth + 1)}
          </div>
        );
      }
      return rendered;
    });
  };

  // Pre-compute fold-filtered blocks and rendered tree.
  // This useMemo skips the recursive JSX creation when only non-block state
  // (menus, drag state, selection) changes.
  const { filteredBlocks, renderedTree } = useMemo(() => {
    const getLevel = (block: EditorBlock) => {
      if (block.type !== 'text') return 4;
      switch (block.style) {
        case 'title': return 1;
        case 'heading': return 2;
        case 'subheading': return 3;
        default: return 4;
      }
    };
    let currentFoldLevel = Infinity;
    const filtered = blocks.filter((block) => {
      const level = getLevel(block);
      if (level <= currentFoldLevel) currentFoldLevel = Infinity;
      const isVisible = currentFoldLevel === Infinity;
      if (block.isFolded && currentFoldLevel === Infinity) currentFoldLevel = level;
      return isVisible;
    });
    return {
      filteredBlocks: filtered,
      renderedTree: renderBlocksRecursive(filtered),
    };
  }, [
    blocks,
    persistBlockUpdate, deleteBlock, indentBlock, unindentBlock,
    insertAfter, handleSlash, handleOpenMenu, handleBlockFocus,
    selectedBlockIds, activeBlockId, slashMenu, activeOptionsMenu,
    isDragging, isReadMode, getListCounter,
  ]);

  return (
    <div
      ref={editorRef}
      className={cn(
        "flex-1 flex flex-col relative note-editor-bg",
        !splitViewActive && "overflow-hidden"
      )}
      onMouseDown={handleMouseDown}
      onDoubleClick={handleDoubleClick}
      onCopy={handleCopy}
      onCut={handleCut}
      onPaste={handlePaste}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      dir="ltr"
      style={{ direction: 'ltr' }}
    >
      {/* Top right corner control buttons (Read/Edit mode and Options menu) */}
      {!splitViewActive && (
        <div className="absolute top-4 right-6 z-40 flex items-center gap-1.5 [-webkit-app-region:no-drag]">
          <Tooltip content={isReadMode ? "Switch to Edit Mode" : "Switch to Reading Mode"}>
            <button
              onClick={() => setReadMode(entity.id, !isReadMode)}
              className="flex items-center justify-center w-8 h-8 rounded-[var(--radius-medium)] text-[var(--bone-100)] opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)] border border-transparent transition-all cursor-pointer"
            >
              {isReadMode ? (
                <BookOpen className="w-4 h-4" />
              ) : (
                <Pencil className="w-4 h-4" />
              )}
            </button>
          </Tooltip>

          <Tooltip content="More Options">
            <button
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                setOptionsMenuPos({ x: rect.left - 150, y: rect.bottom + 6 });
              }}
              className="flex items-center justify-center w-8 h-8 rounded-[var(--radius-medium)] text-[var(--bone-100)] opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)] border border-transparent transition-all cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </Tooltip>
        </div>
      )}

      <ScrollWrapper isSplit={splitViewActive}>
        <div
          className={cn(
            "mx-auto py-8 editor-content-container note-editor-bg",
            "max-w-[850px]",
            splitViewActive ? "pl-[80px] pr-10" : "px-4",
            isDragging && "dragging-active-content",
            entity.fontFamily === 'sans' && "font-sans [--font-display:var(--font-sans)] tracking-wide"
          )}
          dir="ltr"
          style={{ direction: 'ltr' }}
          data-dragging={isDragging}
        >
          <div className="flex flex-col items-center gap-4 mb-4">
            <div
              onDoubleClick={(e) => e.stopPropagation()}
              className="flex flex-col w-full bg-[var(--bone-2)] border border-border rounded-3xl widget-shadow overflow-hidden transition-none"
            >
              <div
                className="pr-9 py-6 group relative transition-none duration-0"
                style={{ paddingLeft: '44px' }}
              >
                <div className="flex items-start justify-between w-full">
                  {isLoading ? (
                    <Skeleton className="h-14 w-3/4 rounded-lg bg-[var(--bone-5)]" />
                  ) : (
                    <h1
                      ref={titleRef}
                      contentEditable={isEditingTitle}
                      suppressContentEditableWarning
                      onDoubleClick={(e) => { e.stopPropagation(); setEditingEntityId(entity.id, 'view'); }}
                      onBlur={handleTitleBlur}
                      onKeyDown={e => {
                        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && isEditingTitle) {
                          // The title isn't a block (no data-block-id, lives
                          // outside blocksHostRef entirely) — there's no
                          // "afterId" to reuse insertAfter with. Insert a
                          // fresh text block at the very front of the array
                          // instead.
                          e.preventDefault();
                          const newBlock = createBlock('text');
                          persistBlocks([newBlock, ...blocks]);
                          setTimeout(() => {
                            const el = document.querySelector(`[data-block-id="${newBlock.id}"] [data-block-content]`) as HTMLElement;
                            if (el) focusAtEnd(el);
                          }, 50);
                          return;
                        }
                        if (e.key === 'Enter' && isEditingTitle) {
                          e.preventDefault();
                          e.currentTarget.blur();
                        }
                        if (e.key === 'Escape' && isEditingTitle) {
                          e.currentTarget.textContent = entity.title;
                          setEditingEntityId(null);
                        }
                      }}
                      className={cn(
                        "text-[40px] font-display outline-none cursor-text select-text text-foreground flex-1 break-words leading-tight block transition-none duration-0 transform-none",
                        entity.fontFamily === 'sans' ? "font-semibold" : "font-medium"
                      )}
                    >
                      {entity.title}
                    </h1>
                  )}
                  {!isReadMode && !isLoading && (
                    <button
                      onClick={() => setEditingEntityId(entity.id, 'view')}
                      className="opacity-0 group-hover:opacity-40 hover:!opacity-100 p-2 rounded-md hover:bg-hover text-[var(--bone-100)] transition-all mt-4"
                    >
                      <Pencil className="w-5 h-5" />
                    </button>
                  )}
                </div>
              </div>

              <div
                className="pr-9 py-5 bg-transparent flex items-start justify-between"
                style={{ paddingLeft: '44px' }}
              >
                <div className="flex items-start gap-x-12 gap-y-4 flex-wrap">
                  <div className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold tracking-wider text-muted-foreground uppercase opacity-50 leading-none">Last Modified</span>
                    <div className="h-6 flex items-center">
                      <span className="text-xs font-semibold text-foreground/80 whitespace-nowrap leading-none">
                        {formatDate(entity.lastModified)}
                      </span>
                    </div>
                  </div>

                  <div className="w-px h-8 bg-border/50 shrink-0 self-center" />

                  <div className="flex flex-col gap-1 flex-1 min-w-0">
                    <span className="text-[10px] font-bold tracking-wider text-muted-foreground uppercase opacity-50 leading-none">Tags</span>
                    <div className="h-6 flex items-center gap-2 flex-wrap min-h-0">
                      {(entity.tags ?? []).map((tag, idx) => (
                        <TagItem
                          key={`tag-${idx}-${tag}`}
                          tag={tag}
                          index={idx}
                          isEditing={editingTagIndex === idx}
                          onEdit={setEditingTagIndex}
                          onDelete={(t: string) => removeTagFromEntity(entity.id, t)}
                          onUpdate={(oldTag: string, newTag: string) => updateTagInEntity(entity.id, oldTag, newTag)}
                          allTags={allUniqueTags}
                          disabled={isReadMode}
                        />
                      ))}

                      {!isReadMode && (
                        <button
                          onClick={handleAddTag}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium text-[var(--bone-40)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-all"
                        >
                          <Plus strokeWidth={2} className="w-3 h-3" />
                          <span>New</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div
            ref={blocksHostRef}
            contentEditable={!isReadMode}
            suppressContentEditableWarning
            onInput={handleHostInput}
            className="space-y-2 min-h-[50vh] note-editor-bg outline-none"
          >
            <div className="flex flex-col note-editor-bg">
              {isLoading ? (
                <div className="flex flex-col gap-4 py-4">
                  {[...Array(8)].map((_, i) => (
                    <Skeleton
                      key={i}
                      className={cn(
                        "h-5 rounded bg-[var(--bone-5)]",
                        i % 3 === 0 ? "w-full" : i % 3 === 1 ? "w-3/4" : "w-5/6",
                        i === 0 && "h-8 w-1/3 mb-4"
                      )}
                    />
                  ))}
                </div>
              ) : filteredBlocks.length === 0 ? (
                <div
                  className="py-20 text-center cursor-text  group opacity-0 "
                  onClick={() => persistBlocks([createBlock('text')])}
                >
                  <p className="text-[var(--bone-60)] text-lg font-light tracking-wide group-hover:text-accent/50 ">
                    This note is empty. Click anywhere to start writing...
                  </p>
                  <div className="mt-4 w-12 h-[1px] bg-gradient-to-r from-transparent via-accent/20 to-transparent mx-auto" />
                </div>
              ) : (
                renderedTree
              )}
            </div>
          </div>
          <div
            className={cn("h-32 note-editor-bg", !isReadMode ? "cursor-text" : "cursor-default")}
            onClick={() => {
              if (isReadMode) return;
              // Only create a new block if there is no active selection and no open menus
              if (selectedBlockIds.size > 0 || activeOptionsMenu || slashMenu) {
                setSelectedBlockIds(new Set());
                setActiveOptionsMenu(null);
                setSlashMenu(null);
                return;
              }
              const newBlock = createBlock('text', { style: 'body' });
              persistBlocks([...blocks, newBlock]);
              setTimeout(() => {
                const el = document.querySelector(`[data-block-id="${newBlock.id}"] [data-block-content]`) as HTMLElement;
                if (el) {
                  blocksHostRef.current?.focus();
                  const range = document.createRange();
                  const sel = window.getSelection();
                  range.selectNodeContents(el);
                  range.collapse(false);
                  sel?.removeAllRanges();
                  sel?.addRange(range);
                }
              }, 50);
            }}
          />
        </div>
      </ScrollWrapper>



      {slashMenu && (
        <Portal>
          <SlashCommandMenu
            position={slashMenu.position}
            search={slashQuery}
            onClose={() => setSlashMenu(null)}
            onInsertBlock={insertBlock}
            activeBlockStyle={blocks.find(b => b.id === slashMenu.blockId)?.style}
          />
        </Portal>
      )}
      {mentionMenu && (
        <Portal>
          <MentionMenu
            position={mentionMenu.position}
            search={mentionQuery}
            onClose={() => setMentionMenu(null)}
            onSelect={insertMention}
          />
        </Portal>
      )}
      {activeOptionsMenu && (
        <Portal>
          <BlockOptionsMenu
            entityId={entity.id}
            block={findBlockById(blocks, activeOptionsMenu.blockId)!}
            position={activeOptionsMenu.position}
            onClose={() => setActiveOptionsMenu(null)}
            onUpdate={persistBlockUpdate}
            onDelete={deleteBlock}
            onDuplicate={duplicateBlock}
            onMoveToTop={moveToTop}
            onTurnInto={turnIntoBlock}
          />
        </Portal>
      )}
      {optionsMenuPos && (
        <Portal>
          <div
            className="fixed inset-0 z-[9998]"
            onClick={() => setOptionsMenuPos(null)}
          />
          <div
            className="fixed z-[9999] popup-glass-small backdrop-blur-xl min-w-[180px] flex flex-col gap-[2px]"
            style={{
              top: optionsMenuPos.y,
              left: optionsMenuPos.x
            }}
            onClick={(e) => e.stopPropagation()}
            onMouseLeave={() => setShowExportMenu(false)}
          >
            <button
              onClick={() => {
                toggleFavorite(entity.id);
                setOptionsMenuPos(null);
              }}
              className="popup-item flex items-center gap-2 w-full text-left"
            >
              <Star className={cn("w-3.5 h-3.5", favoriteIds.includes(entity.id) ? "fill-accent text-accent" : "text-[var(--bone-40)]")} />
              <span>{favoriteIds.includes(entity.id) ? "Unpin from sidebar" : "Pin to sidebar"}</span>
            </button>

            <button
              onClick={() => {
                setEditingEntityId(entity.id, 'view');
                setOptionsMenuPos(null);
              }}
              className="popup-item flex items-center gap-2 w-full text-left"
            >
              <Pencil className="w-3.5 h-3.5 text-[var(--bone-40)]" />
              <span>Rename</span>
            </button>

            <button
              onClick={() => {
                navigator.clipboard.writeText(window.location.href);
                setOptionsMenuPos(null);
              }}
              className="popup-item flex items-center gap-2 w-full text-left"
            >
              <Link className="w-3.5 h-3.5 text-[var(--bone-40)]" />
              <span>Copy link</span>
            </button>

            <div
              onClick={(e) => {
                e.stopPropagation();
                const isSans = entity.fontFamily === 'sans';
                updateEntityMeta(entity.id, { fontFamily: isSans ? 'serif' : 'sans' });
              }}
              className="popup-item flex items-center justify-between w-full text-left cursor-pointer select-none"
            >
              <div className="flex items-center gap-2">
                <Type className="w-3.5 h-3.5 text-[var(--bone-40)]" />
                <span>Sans font</span>
              </div>
              <Toggle
                checked={entity.fontFamily === 'sans'}
                onChange={() => {}}
                size="sm"
                className="pointer-events-none"
              />
            </div>

            <button
              onClick={() => {
                duplicateEntity(entity.id);
                setOptionsMenuPos(null);
              }}
              className="popup-item flex items-center gap-2 w-full text-left"
            >
              <Copy className="w-3.5 h-3.5 text-[var(--bone-40)]" />
              <span>Duplicate</span>
            </button>

            <div
              className="relative"
              onMouseEnter={() => setShowExportMenu(true)}
            >
              <button
                className="popup-item flex items-center justify-between w-full text-left"
                onClick={() => setShowExportMenu(true)}
              >
                <div className="flex items-center gap-2">
                  <Download className="w-3.5 h-3.5 text-[var(--bone-40)]" />
                  <span>Export</span>
                </div>
                <ChevronRight className="w-3 h-3 text-[var(--bone-40)]" />
              </button>

              {showExportMenu && (
                <div className="absolute right-[calc(100%+4px)] top-0 z-[10000] popup-glass-small backdrop-blur-xl min-w-[140px] flex flex-col gap-[2px]">
                  <button
                    onClick={() => {
                      openModal({ kind: 'pdfExport', entityId: entity.id, entityTitle: entity.title, blocks });
                      setOptionsMenuPos(null);
                      setShowExportMenu(false);
                    }}
                    className="popup-item flex items-center gap-2 w-full text-left"
                  >
                    <FileText className="w-3.5 h-3.5 text-[var(--bone-40)]" />
                    <span>PDF (.pdf)</span>
                  </button>
                  <button
                    onClick={() => {
                      const mdContent = blocksToMarkdown(blocks);
                      const blob = new Blob([mdContent], { type: 'text/markdown' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${entity.title || 'Untitled'}.md`;
                      a.click();
                      URL.revokeObjectURL(url);
                      setOptionsMenuPos(null);
                      setShowExportMenu(false);
                    }}
                    className="popup-item flex items-center gap-2 w-full text-left"
                  >
                    <FileCode className="w-3.5 h-3.5 text-[var(--bone-40)]" />
                    <span>Markdown (.md)</span>
                  </button>

                  <div className="popup-divider" />

                  <button
                    onClick={() => {
                      // Remove markdown styling for a cleaner plain text file, but keep structural newlines
                      const txtContent = blocksToMarkdown(blocks)
                        .replace(/\*\*(.*?)\*\*/g, '$1') // remove bold
                        .replace(/\*(.*?)\*/g, '$1') // remove italic
                        .replace(/`(.*?)`/g, '$1') // remove code
                        .replace(/\[(.*?)\]\((.*?)\)/g, '$1 ($2)') // clean links
                        .replace(/\[pill:(.*?)\]\((.*?)\)/g, '$1 ($2)'); // clean pill links

                      const blob = new Blob([txtContent], { type: 'text/plain' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${entity.title || 'Untitled'}.txt`;
                      a.click();
                      URL.revokeObjectURL(url);
                      setOptionsMenuPos(null);
                      setShowExportMenu(false);
                    }}
                    className="popup-item flex items-center gap-2 w-full text-left"
                  >
                    <FileText className="w-3.5 h-3.5 text-[var(--bone-40)]" />
                    <span>Text (.txt)</span>
                  </button>
                  <button
                    onClick={() => {
                      // We will need to implement actual image export, for now just basic handler
                      import('html-to-image').then((htmlToImage) => {
                        const node = document.getElementById('note-editor-container');
                        if (node) {
                          htmlToImage.toPng(node).then((dataUrl) => {
                            const a = document.createElement('a');
                            a.href = dataUrl;
                            a.download = `${entity.title || 'Untitled'}.png`;
                            a.click();
                          });
                        }
                      });
                      setOptionsMenuPos(null);
                      setShowExportMenu(false);
                    }}
                    className="popup-item flex items-center gap-2 w-full text-left"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-[var(--bone-40)]" />
                    <span>Image (.png)</span>
                  </button>
                  <button
                    onClick={() => {
                      const jsonContent = JSON.stringify({ title: entity.title, blocks }, null, 2);
                      const blob = new Blob([jsonContent], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${entity.title || 'Untitled'}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                      setOptionsMenuPos(null);
                      setShowExportMenu(false);
                    }}
                    className="popup-item flex items-center gap-2 w-full text-left"
                  >
                    <FileJson className="w-3.5 h-3.5 text-[var(--bone-40)]" />
                    <span>JSON (.json)</span>
                  </button>
                  <button
                    onClick={() => {
                      const htmlContent = `<html><head><title>${entity.title}</title></head><body>` + blocks.map(b => `<p>${b.content}</p>`).join('') + `</body></html>`;
                      const blob = new Blob([htmlContent], { type: 'text/html' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${entity.title || 'Untitled'}.html`;
                      a.click();
                      URL.revokeObjectURL(url);
                      setOptionsMenuPos(null);
                      setShowExportMenu(false);
                    }}
                    className="popup-item flex items-center gap-2 w-full text-left"
                  >
                    <Globe className="w-3.5 h-3.5 text-[var(--bone-40)]" />
                    <span>HTML (.html)</span>
                  </button>
                </div>
              )}
            </div>

            <div className="popup-divider" />

            <button
              onClick={() => {
                openModal({ kind: 'deleteConfirm', entityId: entity.id });
                setOptionsMenuPos(null);
              }}
              className="popup-item flex items-center gap-2 w-full text-left text-red-500 hover:text-red-400 hover:bg-red-500/10"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </Portal>
      )}
      <SelectionToolbar
        editorRef={editorRef}
        isReadOnly={isReadMode}
        disjointTextRanges={disjointTextRanges}
        setDisjointTextRanges={setDisjointTextRanges}
        forceHide={Boolean(activeOptionsMenu || slashMenu || mentionMenu)}
      />
    </div>
  );
}

