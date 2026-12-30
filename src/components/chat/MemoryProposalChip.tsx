'use client';

import { useState } from 'react';
import { Check, LibraryBig, Loader2, X } from 'lucide-react';
import { Tooltip } from '@/components/layout/Tooltip';
import type { MemoryProposal } from '@/lib/memory/types';
import { memoryClient } from '@/data/memoryClient';
import { useStore } from '@/data/store';

/**
 * Compact in-chat chip for background memory proposals from the latest reply.
 * Approve / Discard inline; Edit opens the Pending area on the Memory page.
 */
export function MemoryProposalChip({
  proposals,
  onChanged,
}: {
  proposals: MemoryProposal[];
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());

  const visible = proposals.filter((p) => !dismissed.has(p.id));
  if (!visible.length) return null;

  const approve = async (id: string) => {
    setBusy(id);
    setDismissed((prev) => new Set(prev).add(id));
    try {
      await memoryClient.approvePending(id);
      onChanged();
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('flowr:memory-updated'));
    } catch {
      setDismissed((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    } finally {
      setBusy(null);
    }
  };

  const discard = async (id: string) => {
    setBusy(id);
    setDismissed((prev) => new Set(prev).add(id));
    try {
      await memoryClient.discardPending(id);
      onChanged();
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('flowr:memory-updated'));
    } catch {
      setDismissed((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setBusy(null);
    } finally {
      setBusy(null);
    }
  };

  const openMemory = () => {
    useStore.getState().setActiveEntityId('brain');
  };

  return (
    <div className="w-fit max-w-full rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-3.5 py-3">
      <div className="flex items-center gap-2.5">
        <Tooltip content="Open Memory">
          <button
            type="button"
            onClick={openMemory}
            aria-label="Open Memory"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-6)] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
          >
            <LibraryBig className="h-4 w-4" strokeWidth={2} />
          </button>
        </Tooltip>
        <div className="min-w-0 flex-1 text-[13px] font-medium leading-snug text-[var(--bone-100)]">
          Flowr wants to remember {proposals.length === 1 ? 'this' : `${proposals.length} things`}
        </div>
      </div>
      <div className="mt-2 flex flex-col gap-1.5">
        {visible.slice(0, 4).map((p) => (
          <div key={p.id} className="flex items-center gap-2">
            <Tooltip content={p.body || p.title}>
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-normal leading-snug text-[var(--bone-70)]">
                {p.op === 'create' ? p.title : `${p.op === 'forget' ? 'Forget' : p.op === 'archive' ? 'Archive' : p.op === 'merge' ? 'Merge' : 'Update'}: ${p.title}`}
              </span>
            </Tooltip>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void discard(p.id)}
                aria-label={`Discard ${p.title}`}
                className="btn-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-60 hover:bg-[var(--hover-bg)] hover:opacity-100 disabled:opacity-35"
              >
                <X className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void approve(p.id)}
                aria-label={`Approve ${p.title}`}
                className="btn-pop inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-[8px] bg-[var(--brand-blue)] px-2 text-[11.5px] font-medium text-white hover:brightness-110 disabled:opacity-40"
              >
                {busy === p.id ? <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2} /> : <Check className="h-3 w-3" strokeWidth={2} />}
                Approve
              </button>
            </div>
          </div>
        ))}
      </div>
      {visible.length > 4 ? (
        <div className="mt-2 text-[11.5px] font-normal text-[var(--bone-35)]">
          +{visible.length - 4} more on the Memory page
        </div>
      ) : null}
    </div>
  );
}
