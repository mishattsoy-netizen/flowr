'use client';

import { useState } from 'react';
import { Save } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { MemoryGroupDef } from '@/lib/memory/groups';
import { memoryClient, estimateDraftTokens, formatMemoryTokens } from '@/data/memoryClient';
import { Select, Switch } from '@/components/settings/kit';

const INPUT =
  'h-8 w-full rounded-[8px] bg-[var(--bone-6)] px-2.5 text-[12.5px] font-normal text-[var(--bone-100)] placeholder:text-[var(--bone-35)] outline-none transition-colors hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)]';
const AREA =
  'w-full resize-y rounded-[8px] bg-[var(--bone-6)] px-2.5 py-2 text-[12.5px] leading-relaxed text-[var(--bone-100)] placeholder:text-[var(--bone-35)] outline-none transition-colors hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)]';

export function NewMemoryCard({
  groups,
  perMemoryLimit,
  defaultGroup,
  onSaved,
  onCancel,
}: {
  groups: MemoryGroupDef[];
  perMemoryLimit: number;
  defaultGroup?: string;
  onSaved: () => Promise<void> | void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [group, setGroup] = useState(defaultGroup && groups.some((g) => g.name === defaultGroup) ? defaultGroup : (groups[0]?.name ?? 'Other'));
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'core'>('normal');
  const [pinned, setPinned] = useState(false);
  const [tagsText, setTagsText] = useState('');
  const [temporary, setTemporary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tokens = estimateDraftTokens(title, body);
  const over = tokens > perMemoryLimit;

  const save = async () => {
    if (!title.trim()) {
      setError('Title is required.');
      return;
    }
    if (over) {
      setError(`This memory is over the ${perMemoryLimit}-token limit — shorten it first.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await memoryClient.create({
        title: title.trim(),
        body,
        group,
        priority,
        pinned,
        tags: tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        lifecycle: { temporary, active_from: null, active_until: temporary ? new Date(Date.now() + 30 * 86_400_000).toISOString() : null },
      });
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save memory');
      setBusy(false);
    }
  };

  return (
    <article className="rounded-[16px] border border-[var(--bone-15)] bg-[var(--surface-nested)] p-4">
      <div className="flex flex-col gap-2.5">
        <input
          aria-label="New memory title"
          className={INPUT}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What should Flowr remember?"
          maxLength={120}
          autoFocus
        />
        <textarea
          aria-label="New memory content"
          className={cn(AREA, 'min-h-[96px]')}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="A short, specific fact or preference — one idea per memory."
        />
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <div className="mb-1 text-[11.5px] font-normal text-[var(--bone-60)]">Group</div>
            <Select value={group} onChange={setGroup} options={groups.map((g) => ({ value: g.name, label: g.name }))} ariaLabel="Group" />
          </div>
          <div>
            <div className="mb-1 text-[11.5px] font-normal text-[var(--bone-60)]">Priority</div>
            <Select
              value={priority}
              onChange={(v) => setPriority(v as typeof priority)}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'normal', label: 'Normal' },
                { value: 'high', label: 'High' },
                { value: 'core', label: 'Core' },
              ]}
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
            Temporary (30 days)
          </button>
        </div>
        <div className="flex items-center justify-between gap-3 pt-0.5">
          <div className={cn('text-[11.5px] font-normal tabular-nums', over ? 'text-[#E5484D]' : 'text-[var(--bone-35)]')}>
            {formatMemoryTokens(tokens)} / {formatMemoryTokens(perMemoryLimit)} tokens
            {over ? ' · too long' : ''}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="inline-flex h-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy || over}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-medium text-white transition-[filter] hover:brightness-110 disabled:pointer-events-none disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" strokeWidth={2} />
              {busy ? 'Saving…' : 'Add memory'}
            </button>
          </div>
        </div>
        {error && <div className="text-[12px] leading-relaxed text-[#E0796F]">{error}</div>}
      </div>
    </article>
  );
}
