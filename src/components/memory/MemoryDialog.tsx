'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowUp,
  Bookmark,
  Calendar,
  Check,
  Flag,
  Folder,
  Globe,
  Loader2,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Portal } from '@/components/layout/Portal';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/settings/kit';
import { AIAvatar } from '@/components/assistant/components/AIAvatar';
import { usageBarFillClass } from '@/lib/usageBarColor';
import type { MemoryGroupDef } from '@/lib/memory/groups';
import type { MemoryRecord } from '@/lib/memory/types';
import { estimateDraftTokens } from '@/data/memoryClient';
import {
  endDateInputValue,
  endDateIsoFromInput,
  groupColor,
  memoryPercent,
  priorityMeta,
  todayInput,
  type PriorityUi,
} from './memoryUi';

export interface MemoryDialogInput {
  title: string;
  body: string;
  group: string;
  tags: string[];
  priority: PriorityUi;
  pinned: boolean;
  scope: MemoryRecord['scope'];
  lifecycle: MemoryRecord['lifecycle'];
}

export interface MemoryDialogProps {
  memory: MemoryRecord | null;
  groups: MemoryGroupDef[];
  perMemoryLimit: number;
  defaultGroup?: string;
  onSave: (input: MemoryDialogInput, id?: string) => Promise<void>;
  onDelete?: (memory: MemoryRecord) => void;
  onArchive?: (memory: MemoryRecord, nextStatus: 'active' | 'archived') => Promise<void>;
  onAskChange?: (memory: MemoryRecord, message: string) => Promise<{ proposals: unknown[]; message: string }>;
  onClose: () => void;
}

const ICON_ROW = 'h-3.5 w-3.5 shrink-0 text-[var(--bone-100)] opacity-35';
const PILL = 'inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[11px] font-medium leading-none border-none outline-none cursor-pointer transition-[filter] hover:brightness-110';
const MENU = 'popup-glass-small !p-1 !rounded-[12px] flex flex-col gap-[2px] w-auto min-w-[150px] z-[460]';
const MENU_ITEM =
  'w-full px-3 py-1.5 rounded-[8px] text-left text-[13px] font-medium flex items-center gap-2.5 cursor-pointer border-none outline-none transition-none';

function tint(color: string): { backgroundColor: string; color: string } {
  return { backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`, color };
}

export function MemoryDialog({
  memory,
  groups,
  perMemoryLimit,
  defaultGroup,
  onSave,
  onDelete,
  onArchive,
  onAskChange,
  onClose,
}: MemoryDialogProps) {
  const isNew = !memory;
  const [today] = useState(todayInput);
  const [title, setTitle] = useState(memory?.title ?? '');
  const [body, setBody] = useState(memory?.body ?? '');
  const [group, setGroup] = useState(() => {
    if (memory?.group) return memory.group;
    if (defaultGroup && groups.some((g) => g.name === defaultGroup)) return defaultGroup;
    return groups[0]?.name ?? 'Other';
  });
  const [priority, setPriority] = useState<PriorityUi>(() => priorityMeta(memory?.priority ?? 'normal').value);
  const [pinned, setPinned] = useState(memory?.pinned ?? false);
  const [tagsText, setTagsText] = useState(memory?.tags.join(', ') ?? '');
  const [temporary, setTemporary] = useState(!!memory?.lifecycle?.temporary);
  const [endDate, setEndDate] = useState(() => endDateInputValue(memory?.lifecycle?.active_until));
  const [scopeType, setScopeType] = useState<MemoryRecord['scope']['type']>(memory?.scope?.type ?? 'global');
  const [scopeId, setScopeId] = useState(memory?.scope?.id ?? '');

  const [busy, setBusy] = useState<'save' | 'archive' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [request, setRequest] = useState('');
  const [asking, setAsking] = useState(false);
  const [requestNotice, setRequestNotice] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);

  const [priorityOpen, setPriorityOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [scopeOpen, setScopeOpen] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (priorityOpen || groupOpen || tagsOpen || scopeOpen) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, priorityOpen, groupOpen, tagsOpen, scopeOpen]);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(240, Math.max(78, el.scrollHeight))}px`;
  }, [body]);

  const tokens = estimateDraftTokens(title, body);
  const pct = memoryPercent(tokens, perMemoryLimit);
  const over = tokens > perMemoryLimit;
  const prio = priorityMeta(priority);
  const groupTone = groupColor(group, groups);
  const tagList = tagsText.split(',').map((t) => t.trim()).filter(Boolean);
  const archived = memory?.status === 'archived';
  const groupOptions = (() => {
    const names = groups.map((g) => g.name);
    if (group && !names.includes(group)) return [...groups, { id: 'legacy', name: group }];
    return groups;
  })();

  const save = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return setError('Give this memory a title.');
    if (over) return setError(`Too long — ${tokens - perMemoryLimit} tokens over the per-memory limit.`);
    if (temporary && !endDate) return setError('Choose an end date for a temporary memory.');
    const untilIso = temporary ? endDateIsoFromInput(endDate) : null;
    if (temporary && !untilIso) return setError('Choose a valid end date for a temporary memory.');
    if (temporary && untilIso) {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      if (Date.parse(untilIso) < start.getTime()) return setError('The end date must be today or later.');
    }
    if (scopeType !== 'global' && !scopeId.trim()) {
      return setError(scopeType === 'workspace' ? 'Name the workspace this memory applies to.' : 'Enter the folder this memory applies to.');
    }
    setBusy('save');
    setError(null);
    try {
      await onSave(
        {
          title: cleanTitle,
          body,
          group,
          tags: tagList,
          priority,
          pinned,
          scope: { type: scopeType, id: scopeType === 'global' ? null : scopeId.trim() },
          lifecycle: {
            temporary,
            active_from: memory?.lifecycle?.active_from ?? null,
            active_until: temporary ? untilIso : null,
          },
        },
        memory?.id,
      );
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save memory');
      setBusy(null);
    }
  };

  const archive = async () => {
    if (!memory || !onArchive) return;
    setBusy('archive');
    setError(null);
    try {
      await onArchive(memory, archived ? 'active' : 'archived');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update memory');
      setBusy(null);
    }
  };

  const askChange = async () => {
    const message = request.trim();
    if (!memory || !onAskChange || !message || asking) return;
    setAsking(true);
    setRequestError(null);
    setRequestNotice(null);
    try {
      const res = await onAskChange(memory, message);
      setRequest('');
      setRequestNotice(
        res.proposals.length > 0
          ? 'Change suggested — find it in Pending on the Memory page to approve or discard.'
          : res.message || 'Nothing to change.',
      );
    } catch (e) {
      setRequestError(e instanceof Error ? e.message : 'Ask Flowr failed');
    } finally {
      setAsking(false);
    }
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-[400] flex items-center justify-center p-5">
        <div className="absolute inset-0 bg-black/55" onClick={onClose} />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={memory ? 'Edit memory' : 'New memory'}
          className="flowr-popup-card relative flex max-h-[min(720px,calc(100vh-40px))] w-full max-w-[420px] flex-col overflow-y-auto rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] shadow-[0_24px_60px_rgba(0,0,0,0.5)]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Usage bar + chrome — same hierarchy as the canvas node details card. */}
          <div className="flex items-center gap-2 px-3.5 pb-2 pt-3">
            <div className="flex min-w-0 flex-1 items-center gap-2" title={`${tokens} of ${perMemoryLimit} tokens`}>
              <span className={cn('shrink-0 text-[10px] font-semibold tabular-nums', over ? 'text-red-400' : 'text-[var(--bone-70)]')}>
                {pct}%
              </span>
              <div
                role="progressbar"
                aria-label="Memory size"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                className="h-[4px] flex-1 overflow-hidden rounded-full bg-[rgba(217,217,217,0.10)]"
              >
                <div className={cn('h-full rounded-full transition-all duration-300', usageBarFillClass(pct))} style={{ width: `${pct}%` }} />
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              title="Close"
              className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-35 transition-opacity hover:bg-[var(--hover-bg)] hover:opacity-100"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>

          {/* Title + memory text */}
          <div className="px-3.5 pb-1">
            <input
              autoFocus={isNew}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              aria-label="Memory title"
              placeholder="Memory title"
              className="w-full border-none bg-transparent p-0 font-display text-[22px] leading-[1.2] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-30)]"
            />
          </div>
          <div className="px-3.5 pb-3">
            <textarea
              ref={bodyRef}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              aria-label="Memory content"
              placeholder="What should Flowr remember?"
              className="w-full resize-none overflow-hidden border-none bg-transparent p-0 text-[13px] leading-[1.55] text-[var(--bone-70)] outline-none placeholder:text-[var(--bone-30)]"
            />
            {over && <div className="mt-1 text-[11.5px] leading-[1.45] text-[#E0796F]">Too long — {tokens - perMemoryLimit} tokens over the limit.</div>}
          </div>

          <div className="mx-3.5 h-px bg-[var(--bone-10)]" />

          {/* Field rows */}
          <div className="flex flex-col px-3.5 py-2">
            {/* Importance */}
            <div className="flex min-h-9 items-center gap-2.5 py-0.5">
              <Flag className={ICON_ROW} strokeWidth={2} />
              <span className="flex-1 text-[13px] text-[var(--bone-70)]">Importance</span>
              <Popover open={priorityOpen} onOpenChange={setPriorityOpen}>
                <PopoverTrigger asChild>
                  <button type="button" className={cn(PILL, prio.className)}>
                    <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', prio.dotClass)} />
                    {prio.label}
                  </button>
                </PopoverTrigger>
                <PopoverContent className={MENU} align="end" sideOffset={4}>
                  {(['high', 'normal', 'low'] as const).map((opt) => {
                    const meta = priorityMeta(opt);
                    const active = priority === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setPriority(opt);
                          setPriorityOpen(false);
                        }}
                        className={cn(MENU_ITEM, active ? meta.className : 'text-[var(--bone-70)] hover:bg-[var(--hover-bg)]')}
                      >
                        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', meta.dotClass)} />
                        <span>{meta.label}</span>
                        {active && <Check className="ml-auto h-3 w-3 shrink-0 opacity-60" strokeWidth={2} />}
                      </button>
                    );
                  })}
                </PopoverContent>
              </Popover>
            </div>

            {/* Group */}
            <div className="flex min-h-9 items-center gap-2.5 py-0.5">
              <Folder className={ICON_ROW} strokeWidth={2} />
              <span className="flex-1 text-[13px] text-[var(--bone-70)]">Group</span>
              <Popover open={groupOpen} onOpenChange={setGroupOpen}>
                <PopoverTrigger asChild>
                  <button type="button" className={PILL} style={tint(groupTone)}>
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: groupTone }} />
                    <span className="max-w-[170px] truncate">{group}</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent className={MENU} align="end" sideOffset={4}>
                  {groupOptions.map((g) => {
                    const color = groupColor(g.name, groups);
                    const active = group === g.name;
                    return (
                      <button
                        key={g.id || g.name}
                        type="button"
                        onClick={() => {
                          setGroup(g.name);
                          setGroupOpen(false);
                        }}
                        className={cn(MENU_ITEM, active ? 'bg-[var(--bone-10)] text-[var(--bone-100)]' : 'text-[var(--bone-70)] hover:bg-[var(--hover-bg)]')}
                      >
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                        <span className="truncate">{g.name}</span>
                        {active && <Check className="ml-auto h-3 w-3 shrink-0 opacity-60" strokeWidth={2} />}
                      </button>
                    );
                  })}
                </PopoverContent>
              </Popover>
            </div>

            {/* Always include (formerly pinned/core profile) */}
            <div className="flex items-center gap-2.5 py-1">
              <Bookmark className={ICON_ROW} strokeWidth={2} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] leading-snug text-[var(--bone-70)]">Always include</span>
                <span className="block text-[11px] leading-[1.35] text-[var(--bone-35)]">Goes into every conversation</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={pinned}
                aria-label="Always include"
                onClick={() => setPinned((v) => !v)}
                className="shrink-0"
              >
                <Switch checked={pinned} />
              </button>
            </div>

            {/* Temporary + end date */}
            <div className="flex items-center gap-2.5 py-1">
              <Calendar className={ICON_ROW} strokeWidth={2} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] leading-snug text-[var(--bone-70)]">Temporary</span>
                <span className="block text-[11px] leading-[1.35] text-[var(--bone-35)]">Only for a trip, event or short period</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={temporary}
                aria-label="Temporary memory"
                onClick={() => setTemporary((v) => !v)}
                className="shrink-0"
              >
                <Switch checked={temporary} />
              </button>
            </div>
            {temporary && (
              <div className="flex min-h-9 items-center gap-2.5 py-0.5">
                <Calendar className={ICON_ROW} strokeWidth={2} />
                <span className="flex-1 text-[13px] text-[var(--bone-70)]">Ends on</span>
                <input
                  type="date"
                  aria-label="Ends on"
                  min={today}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-8 rounded-[8px] bg-[var(--bone-6)] px-2.5 text-[11.5px] font-medium text-[var(--bone-90)] outline-none transition-colors [color-scheme:dark] hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)]"
                />
              </div>
            )}

            {/* Tags */}
            <div className="flex min-h-9 items-center gap-2.5 py-0.5">
              <Tag className={ICON_ROW} strokeWidth={2} />
              <span className="flex-1 text-[13px] text-[var(--bone-70)]">Tags</span>
              <Popover open={tagsOpen} onOpenChange={setTagsOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      PILL,
                      tagList.length
                        ? ''
                        : 'bg-[var(--bone-10)] text-[var(--bone-60)] hover:text-[var(--bone-100)]',
                    )}
                    style={tagList.length ? tint('#14B8A6') : undefined}
                  >
                    <span className="max-w-[150px] truncate">
                      {tagList.length ? `${tagList[0]}${tagList.length > 1 ? ` +${tagList.length - 1}` : ''}` : 'None'}
                    </span>
                  </button>
                </PopoverTrigger>
                <PopoverContent className="popup-glass-small !w-[220px] !p-1.5 !rounded-[12px] z-[460]" align="end" sideOffset={4}>
                  <input
                    autoFocus
                    aria-label="Tags"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="Separate with commas"
                    className="h-8 w-full rounded-[8px] bg-[var(--bone-6)] px-2.5 text-[12px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]"
                  />
                  <div className="mt-1.5 px-1 text-[11px] leading-[1.4] text-[var(--bone-35)]">Optional shortcuts for finding this memory.</div>
                </PopoverContent>
              </Popover>
            </div>

            {/* Applies to */}
            <div className="flex min-h-9 items-center gap-2.5 py-0.5">
              <Globe className={ICON_ROW} strokeWidth={2} />
              <span className="flex-1 text-[13px] text-[var(--bone-70)]">Applies to</span>
              <Popover open={scopeOpen} onOpenChange={setScopeOpen}>
                <PopoverTrigger asChild>
                  <button type="button" className={cn(PILL, 'bg-[var(--bone-10)] text-[var(--bone-70)] hover:text-[var(--bone-100)]')}>
                    {scopeType === 'global' ? 'Everywhere' : scopeType === 'workspace' ? 'One workspace' : 'One folder'}
                  </button>
                </PopoverTrigger>
                <PopoverContent className={MENU} align="end" sideOffset={4}>
                  {([
                    { value: 'global', label: 'Everywhere' },
                    { value: 'workspace', label: 'One workspace' },
                    { value: 'folder', label: 'One folder' },
                  ] as const).map((opt) => {
                    const active = scopeType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setScopeType(opt.value);
                          setScopeOpen(false);
                        }}
                        className={cn(MENU_ITEM, active ? 'bg-[var(--bone-10)] text-[var(--bone-100)]' : 'text-[var(--bone-70)] hover:bg-[var(--hover-bg)]')}
                      >
                        <span className="truncate">{opt.label}</span>
                        {active && <Check className="ml-auto h-3 w-3 shrink-0 opacity-60" strokeWidth={2} />}
                      </button>
                    );
                  })}
                </PopoverContent>
              </Popover>
            </div>
            {scopeType !== 'global' && (
              <div className="flex min-h-9 items-center gap-2.5 py-0.5">
                <Folder className={ICON_ROW} strokeWidth={2} />
                <span className="flex-1 text-[13px] text-[var(--bone-70)]">{scopeType === 'workspace' ? 'Workspace' : 'Folder'}</span>
                <input
                  aria-label={scopeType === 'workspace' ? 'Workspace name' : 'Folder path'}
                  value={scopeId}
                  onChange={(e) => setScopeId(e.target.value)}
                  placeholder={scopeType === 'workspace' ? 'Workspace name' : 'notes/Workspace/Group'}
                  className="h-8 w-[170px] rounded-[8px] bg-[var(--bone-6)] px-2.5 text-[11.5px] font-medium text-[var(--bone-90)] outline-none placeholder:text-[var(--bone-35)] hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)]"
                />
              </div>
            )}
          </div>

          {/* Ask Flowr to change this specific memory */}
          {memory && onAskChange && (
            <div className="px-3.5 pb-2">
              <div className="flex items-center gap-2 rounded-[10px] bg-[var(--bone-6)] p-1 pl-2.5">
                <AIAvatar className="h-4 w-4 shrink-0" />
                <input
                  aria-label="Ask Flowr to change this memory"
                  value={request}
                  onChange={(e) => setRequest(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void askChange();
                    }
                  }}
                  disabled={asking}
                  placeholder="Ask Flowr to change this memory…"
                  className="min-w-0 flex-1 bg-transparent py-1.5 text-[12.5px] font-normal text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)] disabled:opacity-60"
                />
                <button
                  type="button"
                  aria-label="Send memory change request"
                  title="Send request"
                  disabled={asking || !request.trim()}
                  onClick={() => void askChange()}
                  className="btn-pop flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--brand-blue)] text-white transition-[filter,opacity] duration-150 hover:brightness-110 disabled:pointer-events-none disabled:opacity-35"
                >
                  {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} /> : <ArrowUp className="h-3.5 w-3.5" strokeWidth={2} />}
                </button>
              </div>
              {requestNotice && <div className="mt-1.5 px-1 text-[11.5px] leading-[1.45] text-[var(--bone-60)]">{requestNotice}</div>}
              {requestError && <div className="mt-1.5 px-1 text-[11.5px] leading-[1.45] text-[#E0796F]">{requestError}</div>}
            </div>
          )}

          {error && <div className="px-4 pb-1 text-[12px] leading-relaxed text-[#E0796F]">{error}</div>}

          {/* Footer actions */}
          <div className="flex items-center gap-2 px-3.5 pb-3.5 pt-1">
            {memory && (
              <>
                {onArchive && (
                  <button
                    type="button"
                    title={archived ? 'Restore memory' : 'Archive memory'}
                    aria-label={archived ? 'Restore memory' : 'Archive memory'}
                    disabled={busy !== null}
                    onClick={() => void archive()}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] disabled:opacity-40"
                  >
                    {archived ? <ArchiveRestore className="h-4 w-4" strokeWidth={2} /> : <Archive className="h-4 w-4" strokeWidth={2} />}
                  </button>
                )}
                {onDelete && (
                  <button
                    type="button"
                    title="Delete memory"
                    aria-label="Delete memory"
                    disabled={busy !== null}
                    onClick={() => {
                      onDelete(memory);
                      onClose();
                    }}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[#E0796F] disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={2} />
                  </button>
                )}
              </>
            )}
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={busy !== null}
                className="inline-flex h-9 items-center justify-center rounded-[10px] bg-[var(--bone-10)] px-3.5 text-[13px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={busy !== null}
                className="btn-pop inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--brand-blue)] px-3.5 text-[13px] font-medium text-white transition-[filter,opacity] duration-150 hover:brightness-110 disabled:pointer-events-none disabled:opacity-40"
              >
                {busy === 'save' ? <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} /> : <Check className="h-3.5 w-3.5" strokeWidth={2} />}
                {busy === 'save' ? 'Saving…' : isNew ? 'Add memory' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}
