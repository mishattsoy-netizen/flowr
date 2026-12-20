'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Archive,
  Check,
  LayoutGrid,
  LayoutList,
  Pencil,
  Plus,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { SearchField } from '@/components/ui/search-field';
import { Segmented, Select } from '@/components/settings/kit';
import { Popup, PopupButton } from '@/components/ui/popup';
import { AIAvatar } from '@/components/assistant/components/AIAvatar';
import { BrainCanvasPage } from '@/components/brain/canvas/BrainCanvasPage';
import { useStore } from '@/data/store';
import {
  memoryClient,
  formatMemoryTokens,
  type MemoryListResponse,
  type MemoryStatusResponse,
} from '@/data/memoryClient';
import type { MemoryProposal, MemoryRecord } from '@/lib/memory/types';
import type { MemoryGroupDef } from '@/lib/memory/groups';
import { MEMORY_BUDGET_PRESET_LABELS } from '@/lib/memory/budget';
import { MemoryCard } from './MemoryCard';
import { NewMemoryCard } from './NewMemoryCard';
import { MemorySettingsPanel } from './MemorySettingsPanel';
import { BudgetBar, BUDGET_COLORS } from './BudgetBar';

type View = 'cards' | 'grid' | 'map';
const VIEWS: Array<{ value: View; label: string }> = [
  { value: 'cards', label: 'Cards' },
  { value: 'grid', label: 'Grid' },
  { value: 'map', label: 'Map' },
];

const OP_LABELS: Record<MemoryProposal['op'], string> = {
  create: 'New memory',
  update: 'Update',
  merge: 'Merge',
  archive: 'Archive',
  forget: 'Forget',
};

const inputCls =
  'h-8 w-full rounded-[8px] bg-[var(--bone-6)] px-2.5 text-[12.5px] font-normal text-[var(--bone-100)] placeholder:text-[var(--bone-35)] outline-none transition-colors hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)]';
const areaCls =
  'w-full resize-y rounded-[8px] bg-[var(--bone-6)] px-2.5 py-2 text-[12.5px] leading-relaxed text-[var(--bone-100)] placeholder:text-[var(--bone-35)] outline-none transition-colors hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)]';

function PendingCard({
  proposal,
  groups,
  busy,
  onApprove,
  onDiscard,
  onSaveEdit,
}: {
  proposal: MemoryProposal;
  groups: MemoryGroupDef[];
  busy: boolean;
  onApprove: (p: MemoryProposal, edits?: Partial<MemoryProposal>) => void;
  onDiscard: (p: MemoryProposal) => void;
  onSaveEdit: (p: MemoryProposal, edits: Partial<MemoryProposal>) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(proposal.title);
  const [body, setBody] = useState(proposal.body);
  const [group, setGroup] = useState(proposal.group);
  const canEditText = proposal.op !== 'archive' && proposal.op !== 'forget';
  const groupOptions = useMemo(() => {
    const names = groups.map((g) => g.name);
    if (!names.includes(proposal.group)) names.push(proposal.group);
    return names.map((n) => ({ value: n, label: n }));
  }, [groups, proposal.group]);

  const reset = () => {
    setTitle(proposal.title);
    setBody(proposal.body);
    setGroup(proposal.group);
  };

  const saveEdit = async () => {
    if (canEditText && !title.trim()) return;
    const ok = await onSaveEdit(proposal, canEditText ? { title: title.trim(), body, group } : {});
    if (ok) setEditing(false);
  };

  return (
    <article className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={cn(
            'inline-flex h-[21px] items-center rounded-[6px] px-1.5 text-[11.5px] font-normal leading-none',
            proposal.op === 'create'
              ? 'bg-[color-mix(in_srgb,var(--brand-blue)_16%,transparent)] text-[var(--brand-blue)]'
              : proposal.op === 'forget' || proposal.op === 'archive'
                ? 'bg-[#E5484D]/15 text-[#E0796F]'
                : 'bg-[#D9A441]/15 text-[#D9A441]',
          )}
        >
          {OP_LABELS[proposal.op]}
        </span>
        <span className="inline-flex h-[21px] items-center rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-60)]">
          {proposal.chat_id ? 'From chat' : 'Ask Flowr'}
        </span>
        {proposal.priority !== 'normal' && (
          <span className="inline-flex h-[21px] items-center rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-70)]">
            {proposal.priority === 'core' ? 'Core' : proposal.priority === 'high' ? 'High priority' : 'Low priority'}
          </span>
        )}
      </div>

      {editing ? (
        <div className="mt-3 flex flex-col gap-2.5">
          {canEditText && (
            <>
              <input aria-label="Pending memory title" className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
              <textarea
                aria-label="Pending memory content"
                className={cn(areaCls, 'min-h-[92px]')}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
              <div className="w-[220px] max-w-full">
                <Select value={group} onChange={setGroup} options={groupOptions} ariaLabel="Group" />
              </div>
            </>
          )}
          {!canEditText && (
            <p className="text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
              Flowr wants to {proposal.op} “{proposal.title}”. Only the decision can be changed here.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                reset();
                setEditing(false);
              }}
              className="inline-flex h-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void saveEdit()}
              className="inline-flex h-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
            >
              Save changes
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onApprove(proposal, canEditText ? { title: title.trim(), body, group } : undefined)}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-medium text-white transition-[filter] hover:brightness-110 disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2} />
              Approve
            </button>
          </div>
        </div>
      ) : (
        <>
          <h3 className="mt-2 text-[14px] font-medium leading-snug text-[var(--bone-100)]">{proposal.title}</h3>
          {proposal.body && (
            <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-[1.55] text-[var(--bone-60)]">{proposal.body}</p>
          )}
          {proposal.reason && <p className="mt-1.5 text-[11.5px] leading-[1.5] text-[var(--bone-35)]">{proposal.reason}</p>}
          <div className="mt-3 flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => onDiscard(proposal)}
              className="inline-flex h-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
            >
              Discard
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                reset();
                setEditing(true);
              }}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
              Edit
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onApprove(proposal)}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-medium text-white transition-[filter] hover:brightness-110 disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2} />
              Approve
            </button>
          </div>
        </>
      )}
    </article>
  );
}

function MiniStat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-[12px] bg-[var(--bone-3)] px-3.5 py-3">
      <div className="text-[18px] font-medium leading-none tabular-nums text-[var(--bone-100)]">{value}</div>
      <div className="mt-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-60)]">{label}</div>
    </div>
  );
}

export function MemoryPage() {
  const [data, setData] = useState<MemoryListResponse | null>(null);
  const [status, setStatus] = useState<MemoryStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('cards');
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [pendingBusy, setPendingBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ask, setAsk] = useState('');
  const [asking, setAsking] = useState(false);
  const [creating, setCreating] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MemoryRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [list, st] = await Promise.all([memoryClient.list(), memoryClient.status()]);
      setData(list)
      setStatus(st)
      setError(null)
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('flowr:memory-updated'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load memories');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openPersonalization = () => {
    useStore.getState().openModal({ kind: 'settings', tab: 'personalization' });
  };

  const approvePending = async (p: MemoryProposal, edits?: Partial<MemoryProposal>) => {
    setPendingBusy(p.id);
    setActionError(null);
    try {
      await memoryClient.approvePending(p.id, edits);
      setNotice('Memory saved.');
      await refresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not approve');
    } finally {
      setPendingBusy(null);
    }
  };

  const discardPending = async (p: MemoryProposal) => {
    setPendingBusy(p.id);
    setActionError(null);
    try {
      await memoryClient.discardPending(p.id);
      await refresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not discard');
    } finally {
      setPendingBusy(null);
    }
  };

  const savePendingEdit = async (p: MemoryProposal, edits: Partial<MemoryProposal>): Promise<boolean> => {
    setPendingBusy(p.id);
    setActionError(null);
    try {
      await memoryClient.editPending(p.id, edits);
      await refresh();
      return true;
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not save');
      return false;
    } finally {
      setPendingBusy(null);
    }
  };

  const submitAsk = async (e: FormEvent) => {
    e.preventDefault();
    const message = ask.trim();
    if (!message || asking) return;
    setAsking(true);
    setNotice(null);
    setActionError(null);
    try {
      const res = await memoryClient.ask(message);
      setAsk('');
      if (res.proposals.length > 0) {
        setNotice(
          `${res.proposals.length} proposal${res.proposals.length === 1 ? '' : 's'} added to Pending — approve, edit or discard below.`,
        );
      } else {
        setNotice(res.message || 'Nothing to change — no memories were edited.');
      }
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Ask Flowr failed');
    } finally {
      setAsking(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await memoryClient.remove(deleteTarget.id);
      setDeleteTarget(null);
      await refresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not delete');
    } finally {
      setDeleting(false);
    }
  };

  const memories = useMemo(() => data?.memories ?? [], [data?.memories])
  const q = query.trim().toLowerCase()
  const visible = useMemo(() => {
    const prio: Record<MemoryRecord['priority'], number> = { core: 0, high: 1, normal: 2, low: 3 };
    return memories
      .filter((m) => (showArchived ? true : m.status !== 'archived'))
      .filter((m) => {
        if (!q) return true;
        return `${m.title}\n${m.body}\n${m.group}\n${m.tags.join(' ')}`.toLowerCase().includes(q);
      })
      .sort(
        (a, b) =>
          Number(b.pinned) - Number(a.pinned) ||
          prio[a.priority] - prio[b.priority] ||
          (b.updated ?? '').localeCompare(a.updated ?? ''),
      );
  }, [memories, q, showArchived]);

  const grouped = useMemo(() => {
    const groups = data?.groups ?? [];
    const order = new Map(groups.map((g, i) => [g.name, g.order ?? i]));
    const sections = new Map<string, MemoryRecord[]>();
    for (const m of visible) {
      const arr = sections.get(m.group) ?? [];
      arr.push(m);
      sections.set(m.group, arr);
    }
    return [...sections.entries()].sort((a, b) => (order.get(a[0]) ?? 999) - (order.get(b[0]) ?? 999));
  }, [visible, data?.groups]);

  const perMemoryLimit = data?.settings.per_memory_tokens ?? status?.budget.perMemory ?? 300;
  const personalization = status?.personalization;
  const fromYouHasContent = !!(personalization?.about_you?.trim() || personalization?.instructions?.trim());
  const showFromYou = !q && view !== 'map';

  const budget = status?.budget;
  const budgetPresetLabel =
    MEMORY_BUDGET_PRESET_LABELS.find((p) => p.value === (status?.settings.budget_preset ?? data?.settings.budget_preset))?.label ?? 'Default';
  const memorySegments = budget
    ? [
        {
          key: 'core',
          label: 'Core profile',
          tokens: Math.min(status!.used.core, budget.effective),
          color: BUDGET_COLORS.memoryCore,
        },
        {
          key: 'retrieved',
          label: 'On demand',
          tokens: Math.min(Math.max(0, status!.used.total - status!.used.core), Math.max(0, budget.effective - status!.used.core)),
          color: BUDGET_COLORS.memoryRetrieved,
        },
      ]
    : [];

  const header = (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-[30px] leading-[1.1] tracking-[-0.01em] text-[var(--bone-100)]">Memory</h1>
        <p className="mt-1.5 max-w-[620px] text-[13.5px] leading-[1.5] text-[var(--bone-60)]">
          What Flowr has learned about you, your preferences and how you like to work. Everything here is a plain file you can edit or delete.
        </p>
      </div>
    </header>
  );

  const toolbar = (
    <div className="mt-4 flex flex-wrap items-center gap-2.5">
      <SearchField
        size="sm"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search memories…"
        aria-label="Search memories"
        className="min-w-0 flex-1"
      />
      <Segmented<View> ariaLabel="Memory view" value={view} onChange={setView} options={VIEWS} />
      <button
        type="button"
        aria-label="Memory settings"
        title="Memory settings"
        onClick={() => setSettingsOpen(true)}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-10)] text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-15)] hover:text-[var(--bone-100)]"
      >
        <Settings className="h-4 w-4" strokeWidth={2} />
      </button>
      <button
        type="button"
        onClick={() => {
          setCreating(true);
          setView((v) => (v === 'map' ? 'cards' : v));
        }}
        className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-[8px] bg-[var(--brand-blue)] px-2.5 text-[13.5px] font-medium text-white transition-[background-color,filter] duration-150 ease-out hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]"
      >
        <Plus className="h-4 w-4" strokeWidth={2} />
        New memory
      </button>
    </div>
  );

  if (view === 'map' && data) {
    return (
      <div className="flex h-full min-h-0 w-full flex-col bg-background">
        <div className="shrink-0">
          <div className="mx-auto w-full max-w-[1080px] px-10 pb-4 pt-7">{header}{toolbar}</div>
        </div>
        <div className="min-h-0 flex-1">
          <BrainCanvasPage />
        </div>
        {settingsOpen && (
          <MemorySettingsPanel
            settings={data.settings}
            status={status}
            onClose={() => setSettingsOpen(false)}
            onChanged={refresh}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-background">
      <div className="flowr-settings-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1080px] px-10 py-9">
          {header}
          {toolbar}

          {error && (
            <div className="mt-5 flex items-start justify-between gap-3 rounded-[12px] border border-[#E5484D]/25 bg-[#E5484D]/10 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[#E0796F]">
              <span className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                {error}
              </span>
              <button type="button" onClick={() => void refresh()} className="shrink-0 font-medium text-[var(--bone-90)] hover:text-[var(--bone-100)]">
                Retry
              </button>
            </div>
          )}

          {loading && !data ? (
            <div className="mt-10 rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] px-5 py-10 text-center text-[13px] text-[var(--bone-60)]">
              Loading memories…
            </div>
          ) : data ? (
            <>
              <form onSubmit={(e) => void submitAsk(e)} className="mt-4 flex items-center gap-2 rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-1.5 pl-3">
                <AIAvatar className="h-4 w-4" />
                <input
                  aria-label="Ask Flowr to change your memories"
                  value={ask}
                  onChange={(e) => setAsk(e.target.value)}
                  placeholder="Ask Flowr to change a memory — “forget my old address”, “merge these two”, “what do you know about my design taste?”"
                  className="min-w-0 flex-1 bg-transparent py-2 text-[13px] font-normal text-[var(--bone-100)] placeholder:text-[var(--bone-35)] outline-none"
                />
                <button
                  type="submit"
                  disabled={asking || !ask.trim()}
                  className="inline-flex h-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:pointer-events-none disabled:opacity-35"
                >
                  {asking ? 'Asking…' : 'Ask'}
                </button>
              </form>
              {notice && (
                <div className="mt-2 flex items-start justify-between gap-3 px-1 text-[12.5px] leading-relaxed text-[var(--bone-60)]">
                  <span>{notice}</span>
                  <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice" className="shrink-0 text-[var(--bone-35)] hover:text-[var(--bone-90)]">
                    <X className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                </div>
              )}
              {actionError && (
                <div className="mt-2 flex items-start gap-2 px-1 text-[12.5px] leading-relaxed text-[#E0796F]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                  {actionError}
                </div>
              )}

              {/* Budget + stats */}
              {status && budget && (
                <section className="mt-6 rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">Memory budget</h2>
                      <span className="inline-flex h-[21px] items-center rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-70)]">
                        {budgetPresetLabel}
                        {status.settings.budget_preset !== 'custom' ? ` · ${formatMemoryTokens(status.settings.total_tokens)}` : ''}
                      </span>
                      {budget.clamped && (
                        <span className="inline-flex h-[21px] items-center gap-1 rounded-[6px] bg-[#D9A441]/15 px-1.5 text-[11.5px] font-normal leading-none text-[#D9A441]">
                          Clamped on this model
                        </span>
                      )}
                    </div>
                    <div className="text-[12.5px] font-medium tabular-nums text-[var(--bone-90)]">
                      {formatMemoryTokens(status.used.total)} / {formatMemoryTokens(budget.effective)} tokens used
                      <span className="ml-1.5 font-normal text-[var(--bone-35)]">in the prompt now</span>
                    </div>
                  </div>
                  <BudgetBar segments={memorySegments} total={budget.effective} ariaLabel="Memory budget usage" className="mt-3" />
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] leading-[1.5] font-normal text-[var(--bone-60)]">
                    <span>
                      Core profile <span className="font-medium tabular-nums text-[var(--bone-90)]">{formatMemoryTokens(status.used.core)} / {formatMemoryTokens(budget.coreLimit)}</span>
                    </span>
                    <span>
                      Per memory limit <span className="font-medium tabular-nums text-[var(--bone-90)]">{formatMemoryTokens(status.settings.per_memory_tokens)} tokens</span>
                    </span>
                    <span>
                      Model window <span className="font-medium tabular-nums text-[var(--bone-90)]">{formatMemoryTokens(budget.contextWindow)}</span>
                    </span>
                    {budget.clamped ? (
                      <span className="text-[#D9A441]">
                        Your {formatMemoryTokens(budget.configured)} budget is clamped to {formatMemoryTokens(budget.effective)} — Flowr keeps 60% of the window for chat.
                      </span>
                    ) : (
                      <span>On-demand memories fill the rest as they become relevant.</span>
                    )}
                  </div>
                </section>
              )}

              {status && (
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <MiniStat value={String(status.stats.active)} label="Active memories" />
                  <MiniStat value={String(status.stats.groups)} label="Groups" />
                  <MiniStat value={String(status.stats.temporary)} label="Temporary" />
                  <MiniStat value={String(status.stats.newThisWeek)} label="New this week" />
                </div>
              )}

              {status && status.stats.archived > 0 && (
                <div className="mt-2 flex justify-end px-1">
                  <button
                    type="button"
                    onClick={() => setShowArchived((v) => !v)}
                    className="inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2 text-[12px] font-normal text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                  >
                    <Archive className="h-3.5 w-3.5" strokeWidth={2} />
                    {showArchived ? `Hide archived (${status.stats.archived})` : `Show archived (${status.stats.archived})`}
                  </button>
                </div>
              )}

              {/* Pending proposals */}
              {data.pending.length > 0 && (
                <section className="mt-6">
                  <div className="mb-2 flex items-baseline justify-between gap-3 px-4">
                    <h2 className="text-[17px] font-semibold text-[var(--bone-90)]">Pending</h2>
                    <span className="text-[12px] font-normal text-[var(--bone-35)]">
                      {data.pending.length} waiting for your review
                    </span>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    {data.pending.map((p) => (
                      <PendingCard
                        key={p.id}
                        proposal={p}
                        groups={data.groups}
                        busy={pendingBusy === p.id}
                        onApprove={(proposal, edits) => void approvePending(proposal, edits)}
                        onDiscard={(proposal) => void discardPending(proposal)}
                        onSaveEdit={savePendingEdit}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* From you — user-authored personalization, read-only here */}
              {showFromYou && (
                <section className="mt-6">
                  <div className="mb-2 flex items-baseline justify-between gap-3 px-4">
                    <h2 className="text-[17px] font-semibold text-[var(--bone-90)]">From you</h2>
                    <span className="text-[12px] font-normal text-[var(--bone-35)]">Written by you · edit in Personalization</span>
                  </div>
                  {fromYouHasContent ? (
                    <div className="grid gap-3 md:grid-cols-2">
                      <article className="flex flex-col rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex h-[21px] items-center rounded-[6px] bg-[color-mix(in_srgb,var(--brand-blue)_14%,transparent)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--brand-blue)]">
                            About you
                          </span>
                          <button
                            type="button"
                            onClick={openPersonalization}
                            className="text-[11.5px] font-medium text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
                          >
                            Edit
                          </button>
                        </div>
                        <p className="mt-2.5 line-clamp-4 whitespace-pre-wrap text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
                          {personalization?.about_you?.trim() || 'Not added yet.'}
                        </p>
                      </article>
                      <article className="flex flex-col rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex h-[21px] items-center rounded-[6px] bg-[color-mix(in_srgb,var(--brand-blue)_14%,transparent)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--brand-blue)]">
                            Custom instructions
                          </span>
                          <button
                            type="button"
                            onClick={openPersonalization}
                            className="text-[11.5px] font-medium text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
                          >
                            Edit
                          </button>
                        </div>
                        <p className="mt-2.5 line-clamp-4 whitespace-pre-wrap text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
                          {personalization?.instructions?.trim() || 'Not added yet.'}
                        </p>
                      </article>
                    </div>
                  ) : (
                    <div className="flex items-center gap-4 rounded-[16px] border border-dashed border-[var(--bone-12)] bg-[var(--bone-2)] px-5 py-4">
                      <div className="min-w-0 flex-1">
                        <div className="text-[13.5px] font-medium leading-snug text-[var(--bone-100)]">Nothing written by you yet</div>
                        <div className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
                          Tell Flowr who you are and how it should talk to you — kept separate from what it learns on its own.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={openPersonalization}
                        className="inline-flex h-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)]"
                      >
                        Open Personalization
                      </button>
                    </div>
                  )}
                </section>
              )}

              {/* New memory form */}
              {creating && (
                <section className="mt-6">
                  <div className="mb-2 px-4 text-[17px] font-semibold text-[var(--bone-90)]">New memory</div>
                  <NewMemoryCard
                    groups={data.groups}
                    perMemoryLimit={perMemoryLimit}
                    onSaved={async () => {
                      setCreating(false);
                      setNotice('Memory saved.');
                      await refresh();
                    }}
                    onCancel={() => setCreating(false)}
                  />
                </section>
              )}

              {/* Grouped memories */}
              {grouped.map(([groupName, items]) => (
                <section key={groupName} className="mt-7">
                  <div className="mb-2 flex items-baseline justify-between gap-3 px-4">
                    <h2 className="text-[17px] font-semibold text-[var(--bone-90)]">{groupName}</h2>
                    <span className="text-[12px] font-normal text-[var(--bone-35)]">
                      {items.length} {items.length === 1 ? 'memory' : 'memories'}
                    </span>
                  </div>
                  {view === 'grid' ? (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {items.map((m) => (
                        <MemoryCard
                          key={m.id}
                          memory={m}
                          groups={data.groups}
                          perMemoryLimit={perMemoryLimit}
                          view="grid"
                          onChanged={refresh}
                          onRequestDelete={setDeleteTarget}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2.5">
                      {items.map((m) => (
                        <MemoryCard
                          key={m.id}
                          memory={m}
                          groups={data.groups}
                          perMemoryLimit={perMemoryLimit}
                          view="cards"
                          onChanged={refresh}
                          onRequestDelete={setDeleteTarget}
                        />
                      ))}
                    </div>
                  )}
                </section>
              ))}

              {visible.length === 0 && !creating && (
                <div className="mt-7 rounded-[16px] border border-dashed border-[var(--bone-12)] bg-[var(--bone-2)] px-5 py-10 text-center">
                  {memories.length === 0 ? (
                    <>
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-[8px] bg-[var(--bone-6)] text-[var(--bone-60)]">
                        <LayoutList className="h-4 w-4" strokeWidth={2} />
                      </div>
                      <div className="mt-3 text-[14px] font-medium text-[var(--bone-100)]">No memories yet</div>
                      <div className="mx-auto mt-1 max-w-[440px] text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
                        Flowr learns as you chat — or add one yourself. Pin the important ones to always include them in the core profile.
                      </div>
                      <button
                        type="button"
                        onClick={() => setCreating(true)}
                        className="mt-4 inline-flex h-8 items-center justify-center gap-1 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-medium text-white transition-[filter] hover:brightness-110"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                        Add your first memory
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-[8px] bg-[var(--bone-6)] text-[var(--bone-60)]">
                        <LayoutGrid className="h-4 w-4" strokeWidth={2} />
                      </div>
                      <div className="mt-3 text-[14px] font-medium text-[var(--bone-100)]">
                        {q ? `No memories match “${query.trim()}”` : 'No memories to show'}
                      </div>
                      <div className="mt-1 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
                        Try another word{showArchived ? '' : ' or show archived memories'}.
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setQuery('');
                          setShowArchived(false);
                        }}
                        className="mt-3 inline-flex h-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)]"
                      >
                        Clear filters
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Activity */}
              {data.activity.length > 0 && (
                <section className="mt-9 border-t border-[var(--bone-6)] pt-5">
                  <h2 className="px-4 text-[14px] font-medium text-[var(--bone-90)]">Recent activity</h2>
                  <ul className="mt-1 flex flex-col">
                    {data.activity.slice(0, 8).map((a) => (
                      <li key={a.id} className="flex items-baseline gap-3 px-4 py-2 text-[12.5px] leading-[1.5]">
                        <span className="w-[92px] shrink-0 text-[11.5px] font-normal tabular-nums text-[var(--bone-35)]">
                          {new Date(a.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="font-medium text-[var(--bone-90)]">{a.title}</span>
                          <span className="text-[var(--bone-60)]">
                            {' '}
                            — {a.action}
                            {a.detail ? ` · ${a.detail}` : ''}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          ) : null}
        </div>
      </div>

      {settingsOpen && data && (
        <MemorySettingsPanel
          settings={data.settings}
          status={status}
          onClose={() => setSettingsOpen(false)}
          onChanged={refresh}
        />
      )}

      {deleteTarget && (
        <Popup
          icon={<Trash2 className="text-[#e0796f]" strokeWidth={1.75} />}
          title={`Delete “${deleteTarget.title}”?`}
          description="This memory will be removed from your vault. This can't be undone."
          onClose={() => (deleting ? undefined : setDeleteTarget(null))}
          width={440}
          actions={
            <>
              <PopupButton variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>
                Cancel
              </PopupButton>
              <PopupButton variant="danger" onClick={() => void confirmDelete()} disabled={deleting}>
                {deleting ? 'Deleting…' : 'Delete'}
              </PopupButton>
            </>
          }
        />
      )}
    </div>
  );
}
