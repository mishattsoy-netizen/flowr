'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowUp,
  Bookmark,
  Calendar as CalendarIcon,
  Check,
  ChevronRight,
  Flag,
  Folder,
  Globe,
  Info,
  Loader2,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Portal } from '@/components/layout/Portal';
import { Tooltip } from '@/components/layout/Tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Switch } from '@/components/settings/kit';
import { AIAvatar } from '@/components/assistant/components/AIAvatar';
import { usageBarFillClass } from '@/lib/usageBarColor';
import type { MemoryGroupDef } from '@/lib/memory/groups';
import type { MemoryRecord } from '@/lib/memory/types';
import { estimateDraftTokens } from '@/data/memoryClient';
import {
  dateFromInputValue,
  endDateInputValue,
  endDateIsoFromInput,
  formatMemoryDate,
  groupColor,
  memoryPercent,
  priorityMeta,
  startDateIsoFromInput,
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

const TILE = 'flex flex-col gap-1.5 rounded-[12px] bg-[var(--bone-5)] px-3.5 py-2.5';
const TILE_LABEL = 'inline-flex w-fit max-w-full items-center gap-2 text-[12px] leading-none text-[var(--bone-60)]';
const TILE_ICON = 'flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[var(--bone-100)] opacity-35';
const PILL_FILL =
  'flex h-[34px] w-full items-center justify-between gap-2 rounded-[8px] px-3 text-[12.5px] font-medium leading-none border-none outline-none cursor-pointer transition-[filter] hover:brightness-110';
const MENU = 'popup-glass-small !p-1 !rounded-[12px] flex flex-col gap-[2px] w-auto min-w-[160px] z-[460]';
const MENU_ITEM =
  'w-full px-3 py-1.5 rounded-[8px] text-left text-[13px] font-medium flex items-center gap-2.5 cursor-pointer border-none outline-none transition-none';
const DATE_BTN =
  'inline-flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium transition-colors outline-none hover:brightness-110';

function tint(color: string): { backgroundColor: string; color: string } {
  return { backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`, color };
}

/** Flowr's custom calendar popover used for temporary memory dates. */
function DateField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  align = 'end',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(false);
  const selected = value ? dateFromInputValue(value) : undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          className={cn(DATE_BTN, value ? 'text-[var(--bone-90)]' : 'text-[var(--bone-35)]')}
        >
          <span className="truncate">{value ? formatMemoryDate(`${value}T12:00:00`) : placeholder}</span>
          <CalendarIcon className="h-3.5 w-3.5 shrink-0 opacity-50" strokeWidth={2} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="popup-glass-small !w-[264px] !p-0 !rounded-[12px] overflow-hidden border border-[var(--bone-6)] shadow-[0_8px_30px_rgba(0,0,0,0.5)] z-[460]"
        align={align}
        sideOffset={6}
      >
        <Calendar
          selected={selected}
          onSelect={(d) => {
            if (!d) return;
            onChange(endDateInputValue(d.toISOString()));
            setOpen(false);
          }}
          className="w-full"
          showToday={false}
        />
        <div className="flex items-center justify-between border-t border-[var(--bone-6)] px-3 py-2">
          <button
            type="button"
            onClick={() => {
              onChange('');
              setOpen(false);
            }}
            className="rounded-[6px] px-2 py-1 text-[11.5px] font-medium text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => {
              onChange(todayInput());
              setOpen(false);
            }}
            className="rounded-[6px] px-2 py-1 text-[11.5px] font-medium text-[var(--brand-blue)] transition-colors hover:bg-[var(--hover-bg)]"
          >
            Today
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ParamTile({
  icon,
  label,
  hint,
  className,
  inline = false,
  children,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  className?: string;
  inline?: boolean;
  children: ReactNode;
}) {
  const labelNode = (
    <span className="inline-flex items-center gap-1.5">
      {label}
      {hint ? <Info className="h-3 w-3 opacity-45" strokeWidth={2} /> : null}
    </span>
  );
  return (
    <div
      className={cn(
        inline
          ? 'flex min-h-[44px] items-center justify-between gap-2 rounded-[12px] bg-[var(--bone-5)] px-3.5 py-2'
          : TILE,
        className,
      )}
    >
      <div className={TILE_LABEL}>
        <span className={TILE_ICON}>{icon}</span>
        {hint ? (
          <Tooltip content={hint}>
            <span className="inline-flex cursor-default items-center">{labelNode}</span>
          </Tooltip>
        ) : (
          labelNode
        )}
      </div>
      <div className={cn(inline ? 'flex shrink-0 items-center' : 'flex flex-1 items-center')}>{children}</div>
    </div>
  );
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
  const [startDate, setStartDate] = useState(() => endDateInputValue(memory?.lifecycle?.active_from));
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
    const next = Math.min(260, Math.max(84, el.scrollHeight));
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > 260 ? 'auto' : 'hidden';
  }, [body]);

  const tokens = estimateDraftTokens(title, body);
  const pct = memoryPercent(tokens, perMemoryLimit);
  const over = tokens > perMemoryLimit;
  const prio = priorityMeta(priority);
  const groupTone = groupColor(group, groups);
  const tagList = tagsText.split(',').map((t) => t.trim()).filter(Boolean);
  const shownTags = tagList.slice(0, 3).join(', ');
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
    if (temporary && startDate && endDate && endDate < startDate) {
      return setError('The end date must be after the start date.');
    }
    const untilIso = temporary ? endDateIsoFromInput(endDate) : null;
    if (temporary && !untilIso) return setError('Choose a valid end date for a temporary memory.');
    const fromIso = temporary && startDate ? startDateIsoFromInput(startDate) : null;
    if (temporary && startDate && !fromIso) return setError('Choose a valid start date.');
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
            active_from: fromIso,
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
      <div className="fixed inset-0 z-[400] flex items-center justify-center p-3">
        <div className="absolute inset-0 bg-black/55" onClick={onClose} />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={memory ? 'Edit memory' : 'New memory'}
          className="flowr-popup-card relative flex max-h-[min(860px,calc(100vh-24px))] w-full max-w-[500px] flex-col overflow-y-auto rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] shadow-[0_24px_60px_rgba(0,0,0,0.5)]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Usage bar + chrome */}
          <div className="flex items-center gap-2.5 px-4 pb-2.5 pt-3">
            <Tooltip content={`${tokens} of ${perMemoryLimit} tokens`}>
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <span className={cn('shrink-0 text-[11px] font-semibold tabular-nums', over ? 'text-red-400' : 'text-[var(--bone-70)]')}>
                  {pct}%
                </span>
                <div
                  role="progressbar"
                  aria-label="Memory size"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct}
                  className="h-[5px] flex-1 overflow-hidden rounded-full bg-[rgba(217,217,217,0.10)]"
                >
                  <div className={cn('h-full rounded-full transition-all duration-300', usageBarFillClass(pct))} style={{ width: `${pct}%` }} />
                </div>
              </div>
            </Tooltip>
            {memory && (
              <span className="shrink-0 whitespace-nowrap text-[11px] font-normal text-[var(--bone-35)]">
                Edited {formatMemoryDate(memory.updated)}
              </span>
            )}
            <Tooltip content="Close">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-35 transition-[opacity,background-color] hover:bg-[var(--hover-bg)] hover:opacity-100"
              >
                <X className="h-4 w-4" strokeWidth={2} />
              </button>
            </Tooltip>
          </div>

          {/* Title + memory text — boxed sections */}
          <div className="px-4 pb-2.5">
            <div className="rounded-[12px] bg-[var(--bone-6)] px-3.5 py-2 transition-colors focus-within:bg-[var(--bone-10)]">
              <input
                autoFocus={isNew}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                aria-label="Memory title"
                placeholder="Memory title"
                className="w-full border-none bg-transparent p-0 text-[22px] font-medium leading-[1.3] tracking-[-0.01em] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-30)]"
              />
            </div>
            <div className="mt-2 rounded-[12px] bg-[var(--bone-6)] px-3.5 py-2.5 transition-colors focus-within:bg-[var(--bone-10)]">
              <textarea
                ref={(el) => {
                  bodyRef.current = el;
                  if (!el) return;
                  el.style.height = 'auto';
                  const next = Math.min(260, Math.max(96, el.scrollHeight));
                  el.style.height = `${next}px`;
                  el.style.overflowY = el.scrollHeight > 260 ? 'auto' : 'hidden';
                }}
                rows={3}
                style={{ minHeight: 84 }}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                aria-label="Memory content"
                placeholder="What should Flowr remember?"
                className="w-full resize-none overflow-hidden border-none bg-transparent p-0 text-[13.5px] leading-[1.6] text-[var(--bone-70)] outline-none placeholder:text-[var(--bone-30)]"
              />
            </div>
            {over && <div className="mt-1.5 px-1 text-[12px] leading-[1.45] text-[#E5484D]">Too long — {tokens - perMemoryLimit} tokens over the limit.</div>}
          </div>

          <div className="mx-4 h-px bg-[var(--bone-10)]" />

          {/* Parameter tiles */}
          <div className="px-4 pb-2.5 pt-2.5">
            <div className="grid grid-cols-2 gap-2">
              <ParamTile icon={<Flag className="h-3.5 w-3.5" strokeWidth={2} />} label="Importance">
                <Popover open={priorityOpen} onOpenChange={setPriorityOpen}>
                  <PopoverTrigger asChild>
                    <button type="button" className={cn(PILL_FILL, prio.className)}>
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', prio.dotClass)} />
                        <span className="truncate">{prio.label}</span>
                      </span>
                      <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 opacity-45 transition-transform', priorityOpen && 'rotate-90')} strokeWidth={2} />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className={MENU} align="start" sideOffset={4}>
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
              </ParamTile>

              <ParamTile icon={<Folder className="h-3.5 w-3.5" strokeWidth={2} />} label="Group">
                <Popover open={groupOpen} onOpenChange={setGroupOpen}>
                  <PopoverTrigger asChild>
                    <button type="button" className={PILL_FILL} style={tint(groupTone)}>
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: groupTone }} />
                        <span className="truncate">{group}</span>
                      </span>
                      <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 opacity-45 transition-transform', groupOpen && 'rotate-90')} strokeWidth={2} />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className={MENU} align="start" sideOffset={4}>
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
              </ParamTile>

              <ParamTile icon={<Tag className="h-3.5 w-3.5" strokeWidth={2} />} label="Tags">
                <Popover open={tagsOpen} onOpenChange={setTagsOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className={cn(PILL_FILL, !tagList.length && 'bg-[var(--bone-10)] text-[var(--bone-60)] hover:text-[var(--bone-100)]')}
                      style={tagList.length ? tint('#06B6D4') : undefined}
                    >
                      <span className="truncate">
                        {tagList.length
                          ? `${shownTags}${tagList.length > 3 ? ` +${tagList.length - 3}` : ''}`
                          : 'None'}
                      </span>
                      <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 opacity-45 transition-transform', tagsOpen && 'rotate-90')} strokeWidth={2} />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="popup-glass-small !w-[240px] !p-2 !rounded-[12px] z-[460]" align="start" sideOffset={4}>
                    <input
                      autoFocus
                      aria-label="Tags"
                      value={tagsText}
                      onChange={(e) => setTagsText(e.target.value)}
                      placeholder="Separate with commas"
                      className="h-9 w-full rounded-[8px] bg-[var(--bone-6)] px-3 text-[12.5px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]"
                    />
                    <div className="mt-1.5 px-1 text-[11px] leading-[1.4] text-[var(--bone-35)]">Optional shortcuts for finding this memory.</div>
                  </PopoverContent>
                </Popover>
              </ParamTile>

              <ParamTile icon={<Globe className="h-3.5 w-3.5" strokeWidth={2} />} label="Applies to">
                <Popover open={scopeOpen} onOpenChange={setScopeOpen}>
                  <PopoverTrigger asChild>
                    <button type="button" className={cn(PILL_FILL, 'bg-[var(--bone-10)] text-[var(--bone-70)] hover:text-[var(--bone-100)]')}>
                      <span className="truncate">
                        {scopeType === 'global' ? 'Everywhere' : scopeType === 'workspace' ? 'One workspace' : 'One folder'}
                      </span>
                      <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 opacity-45 transition-transform', scopeOpen && 'rotate-90')} strokeWidth={2} />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className={MENU} align="start" sideOffset={4}>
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
              </ParamTile>

              {scopeType !== 'global' && (
                <ParamTile
                  icon={<Folder className="h-3.5 w-3.5" strokeWidth={2} />}
                  label={scopeType === 'workspace' ? 'Workspace' : 'Folder'}
                  className="col-span-2"
                >
                  <input
                    aria-label={scopeType === 'workspace' ? 'Workspace name' : 'Folder path'}
                    value={scopeId}
                    onChange={(e) => setScopeId(e.target.value)}
                    placeholder={scopeType === 'workspace' ? 'Workspace name' : 'notes/Workspace/Group'}
                    className="h-9 w-full rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium text-[var(--bone-90)] outline-none placeholder:text-[var(--bone-35)]"
                  />
                </ParamTile>
              )}

              <ParamTile
                icon={<Bookmark className="h-3.5 w-3.5" strokeWidth={2} />}
                label="Always include"
                hint="Goes into every conversation"
                inline
              >
                <button
                  type="button"
                  role="switch"
                  aria-checked={pinned}
                  aria-label="Always include"
                  onClick={() => setPinned((v) => !v)}
                  className="flex items-center"
                >
                  <Switch checked={pinned} />
                </button>
              </ParamTile>

              <ParamTile
                icon={<CalendarIcon className="h-3.5 w-3.5" strokeWidth={2} />}
                label="Temporary"
                hint="Only for a trip, event or short period"
                inline
              >
                <button
                  type="button"
                  role="switch"
                  aria-checked={temporary}
                  aria-label="Temporary memory"
                  onClick={() => setTemporary((v) => !v)}
                  className="flex items-center"
                >
                  <Switch checked={temporary} />
                </button>
              </ParamTile>
            </div>

            {temporary && (
              <div className="mt-2 rounded-[12px] bg-[var(--bone-5)] px-3.5 py-2.5">
                <div className={TILE_LABEL}>
                  <span className={TILE_ICON}>
                    <CalendarIcon className="h-3.5 w-3.5" strokeWidth={2} />
                  </span>
                  <span>Temporary dates</span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <div>
                    <div className="mb-1 flex items-center gap-1 text-[11px] leading-none text-[var(--bone-45)]">
                      Starts <span className="text-[var(--bone-30)]">optional</span>
                    </div>
                    <DateField value={startDate} onChange={setStartDate} placeholder="Add start date" ariaLabel="Starts" align="start" />
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] leading-none text-[var(--bone-45)]">Ends on</div>
                    <DateField value={endDate} onChange={setEndDate} placeholder="Choose end date" ariaLabel="Ends on" align="end" />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Ask Flowr to change this specific memory */}
          {memory && onAskChange && (
            <div className="px-4 pb-2">
              <div className="flex items-center gap-2.5 rounded-[12px] bg-[var(--bone-6)] p-1 pl-3">
                <AIAvatar className="h-5 w-5 shrink-0" />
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
                  className="min-w-0 flex-1 bg-transparent py-1 text-[13px] font-normal text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)] disabled:opacity-60"
                />
                <Tooltip content="Send request">
                  <button
                    type="button"
                    aria-label="Send memory change request"
                    disabled={asking || !request.trim()}
                    onClick={() => void askChange()}
                    className="btn-pop flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--brand-blue)] text-white transition-[filter,opacity] duration-150 hover:brightness-110 disabled:pointer-events-none disabled:opacity-35"
                  >
                    {asking ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} /> : <ArrowUp className="h-4 w-4" strokeWidth={2} />}
                  </button>
                </Tooltip>
              </div>
              {requestNotice && <div className="mt-1.5 px-1 text-[12px] leading-[1.45] text-[var(--bone-60)]">{requestNotice}</div>}
              {requestError && <div className="mt-1.5 px-1 text-[12px] leading-[1.45] text-[#E5484D]">{requestError}</div>}
            </div>
          )}

          {error && <div className="px-5 pb-1.5 text-[12.5px] leading-relaxed text-[#E5484D]">{error}</div>}

          {/* Footer actions */}
          <div className="flex items-center gap-2 px-4 pb-3 pt-1">
            {memory && (
              <>
                {onArchive && (
                  <Tooltip content={archived ? 'Restore memory' : 'Archive memory'}>
                    <button
                      type="button"
                      aria-label={archived ? 'Restore memory' : 'Archive memory'}
                      disabled={busy !== null}
                      onClick={() => void archive()}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] disabled:opacity-40"
                    >
                      {archived ? <ArchiveRestore className="h-4 w-4" strokeWidth={2} /> : <Archive className="h-4 w-4" strokeWidth={2} />}
                    </button>
                  </Tooltip>
                )}
                {onDelete && (
                  <Tooltip content="Delete memory">
                    <button
                      type="button"
                      aria-label="Delete memory"
                      disabled={busy !== null}
                      onClick={() => {
                        onDelete(memory);
                        onClose();
                      }}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-60)] transition-colors delete-hover disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={2} />
                    </button>
                  </Tooltip>
                )}
              </>
            )}
            <div className="ml-auto flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={busy !== null}
                className="inline-flex h-10 items-center justify-center rounded-[10px] bg-[var(--bone-10)] px-4 text-[13.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={busy !== null}
                className="btn-pop inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--brand-blue)] px-4 text-[13.5px] font-medium text-white transition-[filter,opacity] duration-150 hover:brightness-110 disabled:pointer-events-none disabled:opacity-40"
              >
                {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} /> : <Check className="h-4 w-4" strokeWidth={2} />}
                {busy === 'save' ? 'Saving…' : isNew ? 'Add memory' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}