'use client';

import { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Check,
  Clock,
  Pencil,
  Pin,
  PinOff,
  Save,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { MemoryRecord } from '@/lib/memory/types';
import type { MemoryGroupDef } from '@/lib/memory/groups';
import { memoryClient, estimateDraftTokens, formatMemoryTokens } from '@/data/memoryClient';
import { Select, Switch } from '@/components/settings/kit';

const INPUT =
  'h-8 w-full rounded-[8px] bg-[var(--bone-6)] px-2.5 text-[12.5px] font-normal text-[var(--bone-100)] placeholder:text-[var(--bone-35)] outline-none transition-colors hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)]';
const AREA =
  'w-full resize-y rounded-[8px] bg-[var(--bone-6)] px-2.5 py-2 text-[12.5px] leading-relaxed text-[var(--bone-100)] placeholder:text-[var(--bone-35)] outline-none transition-colors hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)]';
const ICON_BTN =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] disabled:opacity-35';

function daysUntil(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.ceil((t - Date.now()) / 86_400_000);
}

function expiryLabel(m: MemoryRecord): string | null {
  if (!m.lifecycle?.temporary) return null;
  const d = daysUntil(m.lifecycle.active_until);
  if (d === null) return 'Temporary';
  if (d <= 0) return 'Expires today';
  return `Expires in ${d} day${d === 1 ? '' : 's'}`;
}

const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
  { value: 'core', label: 'Core' },
];

export function MemoryCard({
  memory,
  groups,
  perMemoryLimit,
  view,
  onChanged,
  onRequestDelete,
}: {
  memory: MemoryRecord;
  groups: MemoryGroupDef[];
  perMemoryLimit: number;
  view: 'cards' | 'grid';
  onChanged: () => Promise<void> | void;
  onRequestDelete: (memory: MemoryRecord) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState(memory.title);
  const [body, setBody] = useState(memory.body);
  const [group, setGroup] = useState(memory.group);
  const [priority, setPriority] = useState<MemoryRecord['priority']>(memory.priority);
  const [pinned, setPinned] = useState(memory.pinned);
  const [tagsText, setTagsText] = useState(memory.tags.join(', '));
  const [temporary, setTemporary] = useState(!!memory.lifecycle?.temporary);
  const [ttlDays, setTtlDays] = useState(() => Math.max(1, daysUntil(memory.lifecycle?.active_until) ?? 30));
  const [scopeType, setScopeType] = useState<MemoryRecord['scope']['type']>(memory.scope?.type ?? 'global');
  const [scopeId, setScopeId] = useState(memory.scope?.id ?? '');

  const archived = memory.status === 'archived';
  const expiry = expiryLabel(memory);
  const draftTokens = estimateDraftTokens(title, body);
  const overLimit = draftTokens > perMemoryLimit;

  const groupOptions = useMemo(() => {
    const names = groups.map((g) => g.name);
    if (!names.includes(memory.group)) names.push(memory.group);
    return names.map((n) => ({ value: n, label: n }));
  }, [groups, memory.group]);

  const resetDraft = () => {
    setTitle(memory.title);
    setBody(memory.body);
    setGroup(memory.group);
    setPriority(memory.priority);
    setPinned(memory.pinned);
    setTagsText(memory.tags.join(', '));
    setTemporary(!!memory.lifecycle?.temporary);
    setTtlDays(Math.max(1, daysUntil(memory.lifecycle?.active_until) ?? 30));
    setScopeType(memory.scope?.type ?? 'global');
    setScopeId(memory.scope?.id ?? '');
    setError(null);
  };

  const patch = async (p: Parameters<typeof memoryClient.update>[1]) => {
    setBusy(true);
    setError(null);
    try {
      await memoryClient.update(memory.id, p);
      await onChanged();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = async () => {
    if (!title.trim()) {
      setError('Title is required.');
      return;
    }
    if (overLimit) {
      setError(`This memory is over the ${perMemoryLimit}-token limit — shorten it first.`);
      return;
    }
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const activeUntil = temporary ? new Date(Date.now() + Math.max(1, ttlDays) * 86_400_000).toISOString() : null;
    const ok = await patch({
      title: title.trim(),
      body,
      group,
      priority,
      pinned,
      tags,
      scope: { type: scopeType, id: scopeType === 'global' ? null : scopeId.trim() || null },
      lifecycle: { temporary, active_from: memory.lifecycle?.active_from ?? null, active_until: activeUntil },
    });
    if (ok) setEditing(false);
  };

  const actions = (
    <div className="flex shrink-0 items-center gap-0.5">
      <button
        type="button"
        className={cn(ICON_BTN, !editing && '')}
        title={editing ? 'Close editor' : 'Edit memory'}
        aria-label={editing ? 'Close editor' : 'Edit memory'}
        onClick={() => {
          if (editing) {
            setEditing(false);
            resetDraft();
          } else {
            resetDraft();
            setEditing(true);
          }
        }}
        disabled={busy}
      >
        {editing ? <X className="h-3.5 w-3.5" strokeWidth={2} /> : <Pencil className="h-3.5 w-3.5" strokeWidth={2} />}
      </button>
      <button
        type="button"
        className={cn(ICON_BTN, memory.pinned && 'text-[var(--brand-blue)]')}
        title={memory.pinned ? 'Unpin from core profile' : 'Pin to core profile'}
        aria-label={memory.pinned ? 'Unpin from core profile' : 'Pin to core profile'}
        onClick={() => void patch({ pinned: !memory.pinned })}
        disabled={busy}
      >
        {memory.pinned ? <Pin className="h-3.5 w-3.5" strokeWidth={2} /> : <PinOff className="h-3.5 w-3.5" strokeWidth={2} />}
      </button>
      <button
        type="button"
        className={ICON_BTN}
        title={archived ? 'Restore memory' : 'Archive memory'}
        aria-label={archived ? 'Restore memory' : 'Archive memory'}
        onClick={() => void patch({ status: archived ? 'active' : 'archived' })}
        disabled={busy}
      >
        {archived ? <ArchiveRestore className="h-3.5 w-3.5" strokeWidth={2} /> : <Archive className="h-3.5 w-3.5" strokeWidth={2} />}
      </button>
      <button
        type="button"
        className={cn(ICON_BTN, 'hover:text-[#E5484D]')}
        title="Delete memory"
        aria-label="Delete memory"
        onClick={() => onRequestDelete(memory)}
        disabled={busy}
      >
        <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
      </button>
    </div>
  );

  const badges = (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <span className="inline-flex h-[21px] max-w-full items-center gap-1 rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-70)]">
        {memory.group}
      </span>
      {memory.priority !== 'normal' && (
        <span
          className={cn(
            'inline-flex h-[21px] items-center rounded-[6px] px-1.5 text-[11.5px] font-normal leading-none',
            memory.priority === 'core'
              ? 'bg-[color-mix(in_srgb,var(--brand-blue)_18%,transparent)] text-[var(--brand-blue)]'
              : memory.priority === 'high'
                ? 'bg-[#D9A441]/15 text-[#D9A441]'
                : 'bg-[var(--bone-6)] text-[var(--bone-60)]',
          )}
        >
          {memory.priority === 'core' ? 'Core' : memory.priority === 'high' ? 'High priority' : 'Low priority'}
        </span>
      )}
      {memory.pinned && (
        <span className="inline-flex h-[21px] items-center gap-1 rounded-[6px] bg-[color-mix(in_srgb,var(--brand-blue)_14%,transparent)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--brand-blue)]">
          <Pin className="h-3 w-3" strokeWidth={2} /> Pinned
        </span>
      )}
      {expiry && (
        <span className="inline-flex h-[21px] items-center gap-1 rounded-[6px] bg-[#D9A441]/15 px-1.5 text-[11.5px] font-normal leading-none text-[#D9A441]">
          <Clock className="h-3 w-3" strokeWidth={2} /> {archived ? 'Temporary · archived' : expiry}
        </span>
      )}
      {archived && (
        <span className="inline-flex h-[21px] items-center rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-60)]">
          Archived
        </span>
      )}
      {memory.source?.created_by === 'agent' && (
        <span className="inline-flex h-[21px] items-center rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-60)]">
          Learned by Flowr
        </span>
      )}
    </div>
  );

  const tagsRow =
    memory.tags.length > 0 ? (
      <div className="flex flex-wrap items-center gap-1.5">
        <Tag className="h-3 w-3 text-[var(--bone-35)]" strokeWidth={2} />
        {memory.tags.map((t) => (
          <span
            key={t}
            className="inline-flex h-[20px] items-center rounded-[6px] bg-[var(--bone-3)] px-1.5 text-[11px] font-normal leading-none text-[var(--bone-60)]"
          >
            {t}
          </span>
        ))}
      </div>
    ) : null;

  if (editing) {
    return (
      <article
        className={cn(
          'rounded-[16px] border border-[var(--bone-15)] bg-[var(--surface-nested)] p-4',
          view === 'grid' && 'h-full',
        )}
      >
        <div className="flex flex-col gap-2.5">
          <input
            aria-label="Memory title"
            className={INPUT}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Memory title"
            maxLength={120}
          />
          <textarea
            aria-label="Memory content"
            className={cn(AREA, 'min-h-[108px]')}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="What should Flowr remember?"
          />
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <div className="mb-1 text-[11.5px] font-normal text-[var(--bone-60)]">Group</div>
              <Select value={group} onChange={setGroup} options={groupOptions} ariaLabel="Group" />
            </div>
            <div>
              <div className="mb-1 text-[11.5px] font-normal text-[var(--bone-60)]">Priority</div>
              <Select
                value={priority}
                onChange={(v) => setPriority(v as MemoryRecord['priority'])}
                options={PRIORITY_OPTIONS}
                ariaLabel="Priority"
              />
            </div>
          </div>
          <div>
            <div className="mb-1 text-[11.5px] font-normal text-[var(--bone-60)]">Tags</div>
            <input
              aria-label="Tags"
              className={INPUT}
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="comma, separated, tags"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <div className="mb-1 text-[11.5px] font-normal text-[var(--bone-60)]">Applies to</div>
              <Select
                value={scopeType}
                onChange={(v) => setScopeType(v as MemoryRecord['scope']['type'])}
                options={[
                  { value: 'global', label: 'Everywhere' },
                  { value: 'workspace', label: 'One workspace' },
                  { value: 'folder', label: 'One folder' },
                ]}
                ariaLabel="Scope"
              />
            </div>
            {scopeType !== 'global' ? (
              <div>
                <div className="mb-1 text-[11.5px] font-normal text-[var(--bone-60)]">
                  {scopeType === 'workspace' ? 'Workspace name' : 'Folder path'}
                </div>
                <input
                  aria-label={scopeType === 'workspace' ? 'Workspace name' : 'Folder path'}
                  className={INPUT}
                  value={scopeId}
                  onChange={(e) => setScopeId(e.target.value)}
                  placeholder={scopeType === 'workspace' ? 'e.g. Flowr' : 'notes/Flowr/Research'}
                />
              </div>
            ) : (
              <div className="flex items-end pb-1 text-[11.5px] font-normal text-[var(--bone-35)]">
                Used in every chat when relevant.
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button
              type="button"
              role="switch"
              aria-checked={pinned}
              onClick={() => setPinned((v) => !v)}
              className="inline-flex items-center gap-2 text-[12.5px] font-normal text-[var(--bone-90)]"
            >
              <Switch checked={pinned} />
              Pin to core profile
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={temporary}
              onClick={() => setTemporary((v) => !v)}
              className="inline-flex items-center gap-2 text-[12.5px] font-normal text-[var(--bone-90)]"
            >
              <Switch checked={temporary} />
              Temporary
            </button>
            {temporary && (
              <label className="inline-flex items-center gap-2 text-[12.5px] font-normal text-[var(--bone-60)]">
                Expires in
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={ttlDays}
                  onChange={(e) => setTtlDays(Math.max(1, Math.min(365, Number(e.target.value) || 1)))}
                  aria-label="Expires in days"
                  className="h-7 w-[62px] rounded-[8px] bg-[var(--bone-6)] px-2 text-[12.5px] tabular-nums text-[var(--bone-100)] outline-none"
                />
                days
              </label>
            )}
          </div>
          <div className="flex items-center justify-between gap-3 pt-0.5">
            <div className={cn('text-[11.5px] font-normal tabular-nums', overLimit ? 'text-[#E5484D]' : 'text-[var(--bone-35)]')}>
              {formatMemoryTokens(draftTokens)} / {formatMemoryTokens(perMemoryLimit)} tokens
              {overLimit ? ' · too long' : ''}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  resetDraft();
                }}
                disabled={busy}
                className="inline-flex h-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void saveDraft()}
                disabled={busy || overLimit}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-medium text-white transition-[filter] hover:brightness-110 disabled:pointer-events-none disabled:opacity-40"
              >
                {busy ? <Check className="h-3.5 w-3.5 animate-pulse" strokeWidth={2} /> : <Save className="h-3.5 w-3.5" strokeWidth={2} />}
                Save
              </button>
            </div>
          </div>
          {error && <div className="text-[12px] leading-relaxed text-[#E0796F]">{error}</div>}
        </div>
      </article>
    );
  }

  if (view === 'grid') {
    return (
      <article
        className={cn(
          'flex h-full flex-col rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4 transition-colors hover:border-[var(--bone-15)]',
          archived && 'opacity-65',
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">{badges}</div>
          {actions}
        </div>
        <h3 className="mt-2.5 line-clamp-2 text-[14px] font-medium leading-snug text-[var(--bone-100)]">{memory.title}</h3>
        <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
          {memory.body || 'No description yet.'}
        </p>
        <div className="mt-auto flex items-end justify-between gap-2 pt-3">
          {tagsRow ?? <span />}
          <span className="shrink-0 text-[11.5px] font-normal tabular-nums text-[var(--bone-35)]">
            {memory.tokens} / {perMemoryLimit} tokens
          </span>
        </div>
        {error && <div className="mt-1.5 text-[12px] leading-relaxed text-[#E0796F]">{error}</div>}
      </article>
    );
  }

  // Horizontal card — one per row.
  return (
    <article
      className={cn(
        'flex flex-col gap-3 rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-4 py-3.5 transition-colors hover:border-[var(--bone-15)] sm:flex-row sm:items-start',
        archived && 'opacity-65',
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {badges}
          <div className="sm:hidden">{actions}</div>
        </div>
        <h3 className="mt-2 text-[14px] font-medium leading-snug text-[var(--bone-100)]">{memory.title}</h3>
        <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
          {memory.body || 'No description yet.'}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {tagsRow}
          <span className="text-[11.5px] font-normal tabular-nums text-[var(--bone-35)]">
            {memory.tokens} / {perMemoryLimit} tokens
          </span>
        </div>
        {error && <div className="mt-1.5 text-[12px] leading-relaxed text-[#E0796F]">{error}</div>}
      </div>
      <div className="hidden shrink-0 items-center sm:flex">{actions}</div>
    </article>
  );
}
