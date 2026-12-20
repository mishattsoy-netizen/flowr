'use client';

import { Bookmark, Calendar, Flag, Pencil, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip } from '@/components/layout/Tooltip';
import { usageBarFillClass } from '@/lib/usageBarColor';
import type { MemoryRecord } from '@/lib/memory/types';
import { expiryLabel, formatMemoryDate, memoryPercent } from './memoryUi';

const ICON_BTN =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]';
const DELETE_BTN =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-60)] transition-colors hover:bg-[#E5484D]/10 hover:text-[#E0796F]';

export function MemoryCard({
  memory,
  perMemoryLimit,
  view,
  onOpen,
  onRequestDelete,
}: {
  memory: MemoryRecord;
  perMemoryLimit: number;
  view: 'cards' | 'grid';
  onOpen: (memory: MemoryRecord) => void;
  onRequestDelete: (memory: MemoryRecord) => void;
}) {
  const archived = memory.status === 'archived';
  const expiry = expiryLabel(memory);
  const pct = memoryPercent(memory.tokens, perMemoryLimit);
  const highPriority = memory.priority === 'high' || memory.priority === 'core';
  const edited = formatMemoryDate(memory.updated);

  const actions = (
    <div className="flex shrink-0 items-center gap-0.5">
      <Tooltip content="Edit memory">
        <button
          type="button"
          aria-label="Edit memory"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(memory);
          }}
          className={ICON_BTN}
        >
          <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </Tooltip>
      <Tooltip content="Delete memory">
        <button
          type="button"
          aria-label="Delete memory"
          onClick={(e) => {
            e.stopPropagation();
            onRequestDelete(memory);
          }}
          className={DELETE_BTN}
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </Tooltip>
    </div>
  );

  const badges = (
    <>
      {highPriority && (
        <span className="inline-flex h-[21px] items-center gap-1 rounded-[6px] bg-red-500/15 px-1.5 text-[11.5px] font-normal leading-none text-red-400">
          <Flag className="h-3 w-3" strokeWidth={2} />
          High priority
        </span>
      )}
      {memory.pinned && (
        <span className="inline-flex h-[21px] items-center gap-1 rounded-[6px] bg-[color-mix(in_srgb,var(--brand-blue)_14%,transparent)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--brand-blue)]">
          <Bookmark className="h-3 w-3" strokeWidth={2} />
          Always included
        </span>
      )}
      {expiry && (
        <span
          className={cn(
            'inline-flex h-[21px] items-center gap-1 rounded-[6px] px-1.5 text-[11.5px] font-normal leading-none',
            expiry.ended ? 'bg-[var(--bone-6)] text-[var(--bone-60)]' : 'bg-[#D9A441]/15 text-[#D9A441]',
          )}
        >
          <Calendar className="h-3 w-3" strokeWidth={2} />
          {expiry.text}
        </span>
      )}
      {archived && (
        <span className="inline-flex h-[21px] items-center rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-60)]">
          Archived
        </span>
      )}
    </>
  );
  const hasBadges = highPriority || memory.pinned || !!expiry || archived;

  const usage = (
    <Tooltip content={`${memory.tokens} of ${perMemoryLimit} tokens`}>
      <span
        aria-label={`${pct}% of the per-memory size limit`}
        className="inline-flex shrink-0 items-center gap-1.5"
      >
        <span className="h-[3px] w-[44px] overflow-hidden rounded-full bg-[var(--bone-10)]">
          <span
            className={cn('block h-full rounded-full transition-[width] duration-300', usageBarFillClass(pct))}
            style={{ width: `${pct}%` }}
          />
        </span>
        <span className={cn('text-[11px] font-normal tabular-nums', pct >= 80 ? 'text-red-400' : pct >= 60 ? 'text-amber-400' : 'text-[var(--bone-35)]')}>
          {pct}%
        </span>
      </span>
    </Tooltip>
  );

  const titleButton = (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(memory);
      }}
      className="block max-w-full rounded-[6px] text-left text-[15.5px] font-medium leading-snug text-[var(--bone-100)] outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--bone-30)]"
    >
      {memory.title}
    </button>
  );

  const editedAt = memory.updated ? (
    <span className="text-[11px] font-normal leading-none text-[var(--bone-35)]">Edited {edited}</span>
  ) : null;

  if (view === 'grid') {
    return (
      <article
        onClick={() => onOpen(memory)}
        className={cn(
          'flex h-full cursor-pointer flex-col rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4 transition-colors hover:border-[var(--bone-15)]',
          archived && 'opacity-65',
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">{badges}</div>
          {actions}
        </div>
        <div className={cn('min-w-0', hasBadges ? 'mt-2' : 'mt-0.5')}>{titleButton}</div>
        {memory.body && (
          <p className="mt-1.5 line-clamp-4 whitespace-pre-wrap text-[12.5px] leading-[1.55] text-[var(--bone-60)]">{memory.body}</p>
        )}
        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          {editedAt ?? <span />}
          {usage}
        </div>
      </article>
    );
  }

  return (
    <article
      onClick={() => onOpen(memory)}
      className={cn(
        'flex cursor-pointer items-start gap-4 rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-4 py-3.5 transition-colors hover:border-[var(--bone-15)]',
        archived && 'opacity-65',
      )}
    >
      <div className="min-w-0 flex-1">
        {hasBadges && <div className="mb-1.5 flex flex-wrap items-center gap-1.5">{badges}</div>}
        <div className="min-w-0">{titleButton}</div>
        {memory.body && (
          <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-[12.5px] leading-[1.55] text-[var(--bone-60)]">{memory.body}</p>
        )}
        {editedAt && <div className="mt-2">{editedAt}</div>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2.5">
        {actions}
        {usage}
      </div>
    </article>
  );
}
