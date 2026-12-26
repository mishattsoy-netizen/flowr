'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Archive,
  BookOpen,
  Brain,
  ChevronRight,
  Clock,
  Check,
  LayoutGrid,
  LayoutList,
  Palette,
  Pencil,
  Plus,
  Settings,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/Skeleton';
import { SearchField } from '@/components/ui/search-field';
import { Segmented, Select } from '@/components/settings/kit';
import { Popup, PopupButton } from '@/components/ui/popup';
import { Tooltip } from '@/components/layout/Tooltip';
import { AIAvatar } from '@/components/assistant/components/AIAvatar';
import { useStore } from '@/data/store';
import { useChatStore } from '@/data/chatStore';
import { useComposerDraft } from '@/data/composerDraft';
import { vaultClient, designFileUrl, type DesignSystemInfo, type ProfileInfo } from '@/data/vaultClient';
import {
  memoryClient,
  formatMemoryTokens,
  type MemoryListResponse,
  type MemoryStatusResponse,
} from '@/data/memoryClient';
import type { MemoryProposal, MemoryRecord, SkillProposal } from '@/lib/memory/types';
import type { MemoryGroupDef } from '@/lib/memory/groups';
import { MEMORY_BUDGET_PRESET_LABELS } from '@/lib/memory/budget';
import { MemoryCard } from './MemoryCard';
import { MemoryDialog, type MemoryDialogInput } from './MemoryDialog';
import { MemorySettingsPanel } from './MemorySettingsPanel';
import { BudgetBar, BUDGET_COLORS } from './BudgetBar';
import { groupColor } from './memoryUi';
import { ProfilesPanel, PROFILES_CACHE_KEY } from './ProfilesPanel';
import { RoutinesPanel } from './RoutinesPanel';
import { readUiCache, writeUiCache } from '@/lib/ui/swrCache';

type MemoryTab = 'memories' | 'profiles' | 'designs' | 'routines';

const CACHE_KEYS = {
  list: 'memory.list',
  status: 'memory.status',
  designs: 'memory.designs',
} as const;

/** Segmented tab label — same pattern as the Plugins tabs: icon, name, dimmed count. */
function MemoryTabLabel({ icon: Icon, label, count }: { icon: typeof Brain; label: string; count: number }) {
  return (
    <span className="flex w-full items-center justify-center gap-1.5">
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
      <span className="truncate">{label}</span>
      <span className="shrink-0 text-[11px] leading-none tabular-nums text-[var(--bone-35)]">{count}</span>
    </span>
  );
}

function DesignCard({ system }: { system: DesignSystemInfo }) {
  const hasPreview = system.files.includes('preview.html');
  return (
    <article className="flex flex-col overflow-hidden rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] transition-colors hover:border-[var(--bone-15)]">
      <div className="relative h-[176px] shrink-0 overflow-hidden border-b border-[var(--bone-10)] bg-[var(--bone-3)]">
        {hasPreview ? (
          <iframe
            src={designFileUrl(system.slug)}
            title={`${system.slug} preview`}
            aria-hidden="true"
            tabIndex={-1}
            loading="lazy"
            sandbox="allow-same-origin"
            className="pointer-events-none origin-top-left border-0"
            style={{ width: 720, height: 290, transform: 'scale(0.61)' }}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-[var(--bone-35)]">
            <Palette className="h-7 w-7" strokeWidth={1.5} />
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[14px] font-medium leading-snug text-[var(--bone-100)]">{system.name}</span>
          {system.isDefault ? (
            <span className="inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded-[5px] bg-[var(--bone-6)] px-1.5 text-[10.5px] font-medium uppercase leading-none tracking-[0.04em] text-[var(--bone-60)]">
              Default
            </span>
          ) : null}
        </div>
        <div className="mt-1 truncate font-mono text-[11px] leading-none text-[var(--bone-35)]">design/{system.slug}</div>
        <p className="mt-2.5 flex-1 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">{system.description || 'No description.'}</p>
        {system.tags.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1">
            {system.tags.slice(0, 4).map((t) => (
              <span key={t} className="rounded-[5px] bg-[var(--bone-6)] px-1.5 py-0.5 text-[10.5px] leading-none text-[var(--bone-60)]">
                {t}
              </span>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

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

  const startEdit = () => {
    setTitle(proposal.title);
    setBody(proposal.body);
    setGroup(proposal.group);
    setEditing(true);
  };

  const saveEdit = async () => {
    if (!title.trim()) return;
    const ok = await onSaveEdit(proposal, { title: title.trim(), body, group });
    if (ok) setEditing(false);
  };

  return (
    <>
      <article className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              'inline-flex h-[21px] items-center pt-[1px] rounded-[6px] px-1.5 text-[11.5px] font-normal leading-none',
              proposal.op === 'create'
                ? 'bg-[var(--tone-blue-soft)] text-[var(--brand-blue)]'
                : proposal.op === 'forget' || proposal.op === 'archive'
                  ? 'bg-[var(--tone-red-soft)] text-[#CC3925]'
                  : 'bg-[var(--tone-amber-soft)] text-[#D9A441]',
            )}
          >
            {OP_LABELS[proposal.op]}
          </span>
          <span className="inline-flex h-[21px] items-center pt-[1px] gap-1 rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-60)]">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: groupColor(proposal.group, groups) }} />
            {proposal.group}
          </span>
          <span className="inline-flex h-[21px] items-center pt-[1px] rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-60)]">
            {proposal.chat_id ? 'From chat' : 'Ask Flowr'}
          </span>
        </div>
        <h3 className="mt-2 text-[14px] font-medium leading-snug text-[var(--bone-100)]">{proposal.title}</h3>
        {proposal.body && <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-[1.55] text-[var(--bone-60)]">{proposal.body}</p>}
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
          {canEditText && (
            <button
              type="button"
              disabled={busy}
              onClick={startEdit}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
              Edit
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => onApprove(proposal)}
            className="btn-pop inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-medium text-white transition-[filter,opacity] duration-150 hover:brightness-110 disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" strokeWidth={2} />
            Approve
          </button>
        </div>
      </article>

      {editing && (
        <Popup
          icon={<Pencil className="text-[var(--brand-blue)]" strokeWidth={1.75} />}
          title="Edit suggestion"
          description="Flowr suggested this change. Adjust the wording before approving it."
          width={460}
          onClose={() => setEditing(false)}
          actions={
            <>
              <PopupButton variant="secondary" onClick={() => setEditing(false)} disabled={busy}>
                Cancel
              </PopupButton>
              <PopupButton variant="primary" onClick={() => void saveEdit()} disabled={busy || !title.trim()}>
                {busy ? 'Saving…' : 'Save changes'}
              </PopupButton>
            </>
          }
        >
          <div className="flex flex-col gap-2.5">
            <input aria-label="Pending memory title" className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
            <textarea
              aria-label="Pending memory content"
              className={cn(areaCls, 'min-h-[96px]')}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <div className="w-[220px] max-w-full">
              <Select value={group} onChange={setGroup} options={groupOptions} ariaLabel="Group" />
            </div>
          </div>
        </Popup>
      )}
    </>
  );
}

function SkillPendingCard({
  proposal,
  busy,
  onApprove,
  onDiscard,
}: {
  proposal: SkillProposal;
  busy: boolean;
  onApprove: (p: { id: string }) => void;
  onDiscard: (p: { id: string }) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const lines = proposal.body.split('\n');
  const preview = expanded ? proposal.body : lines.slice(0, 7).join('\n');
  const truncated = lines.length > 7;
  return (
    <article className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex h-[21px] items-center gap-1 rounded-[6px] bg-[var(--tone-blue-soft)] px-1.5 pt-[1px] text-[11.5px] font-normal leading-none text-[var(--brand-blue)]">
          <BookOpen className="h-3 w-3" strokeWidth={2} />
          New skill
        </span>
        <span className="inline-flex h-[21px] items-center rounded-[6px] bg-[var(--bone-6)] px-1.5 pt-[1px] font-mono text-[11px] font-normal leading-none text-[var(--bone-60)]">
          {proposal.name}
        </span>
        <span className="inline-flex h-[21px] items-center pt-[1px] rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-60)]">
          {proposal.chat_id ? 'From chat' : 'Background review'}
        </span>
      </div>
      <h3 className="mt-2 text-[14px] font-medium leading-snug text-[var(--bone-100)]">{proposal.description}</h3>
      <p className="mt-1.5 text-[11.5px] leading-[1.5] text-[var(--bone-35)]">
        Approving adds it to Plugins → Skills as “By Flowr” — you can enable, edit or remove it there.
      </p>
      <pre className="mt-2 max-h-[190px] overflow-auto whitespace-pre-wrap rounded-[8px] bg-[var(--bone-2)] p-2.5 font-mono text-[11px] leading-[1.5] text-[var(--bone-60)]">
        {preview}
      </pre>
      {truncated ? (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1.5 text-[11.5px] text-[var(--brand-blue)] transition-opacity hover:opacity-80"
        >
          {expanded ? 'Show less' : 'Show full instructions'}
        </button>
      ) : null}
      {proposal.reason ? <p className="mt-1.5 text-[11.5px] leading-[1.5] text-[var(--bone-35)]">{proposal.reason}</p> : null}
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
          onClick={() => onApprove(proposal)}
          className="btn-pop inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-medium text-white transition-[filter,opacity] duration-150 hover:brightness-110 disabled:opacity-40"
        >
          <Check className="h-3.5 w-3.5" strokeWidth={2} />
          Approve
        </button>
      </div>
    </article>
  );
}

export function MemoryPage() {
  // Seed from the last render so opening the page paints content immediately;
  // the effects below still refetch and quietly replace it with fresh data.
  const [data, setData] = useState<MemoryListResponse | null>(() => readUiCache<MemoryListResponse>(CACHE_KEYS.list));
  const [status, setStatus] = useState<MemoryStatusResponse | null>(() => readUiCache<MemoryStatusResponse>(CACHE_KEYS.status));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Memories / Designs tab is local UI state — always opens on Memories.
  const [tab, setTab] = useState<MemoryTab>('memories');
  const [routineCount, setRoutineCount] = useState(0);
  const [routineAddNonce, setRoutineAddNonce] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!addOpen) return;
    const onDown = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) setAddOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); setAddOpen(false); }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [addOpen]);
  const [profileCount, setProfileCount] = useState(
    () => readUiCache<ProfileInfo[]>(PROFILES_CACHE_KEY)?.length ?? 0,
  );
  useEffect(() => {
    const onCount = (e: Event) => {
      const n = (e as CustomEvent).detail;
      if (typeof n === 'number') setProfileCount(n);
    };
    window.addEventListener('flowr:profiles-updated', onCount);
    void vaultClient
      .listProfiles()
      .then((p) => {
        setProfileCount(p.profiles.length);
        writeUiCache(PROFILES_CACHE_KEY, p.profiles);
      })
      .catch(() => {});
    return () => window.removeEventListener('flowr:profiles-updated', onCount);
  }, []);
  const [designs, setDesigns] = useState<DesignSystemInfo[] | null>(
    () => readUiCache<DesignSystemInfo[]>(CACHE_KEYS.designs),
  );
  const [designError, setDesignError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [pendingBusy, setPendingBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ask, setAsk] = useState('');
  const [asking, setAsking] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editMemory, setEditMemory] = useState<MemoryRecord | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MemoryRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const selfMemoryEventRef = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const [list, st] = await Promise.all([memoryClient.list(), memoryClient.status()]);
      setData(list);
      setStatus(st);
      writeUiCache(CACHE_KEYS.list, list);
      writeUiCache(CACHE_KEYS.status, st);
      setError(null);
      if (typeof window !== 'undefined') {
        selfMemoryEventRef.current += 1;
        window.dispatchEvent(new Event('flowr:memory-updated'));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load memories');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Installed design systems (vault design/<slug>/) — listed on the Designs tab.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await vaultClient.getDesignSystems();
        if (!alive) return;
        setDesigns(res.systems);
        writeUiCache(CACHE_KEYS.designs, res.systems);
        setDesignError(null);
      } catch (e) {
        if (!alive) return;
        setDesigns([]);
        setDesignError(e instanceof Error ? e.message : "Couldn't load designs.");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // External writes (chat tool saves, background review finishing, other pages) and focus refresh the page.
  useEffect(() => {
    const onUpdated = () => {
      if (selfMemoryEventRef.current > 0) {
        selfMemoryEventRef.current -= 1;
        return;
      }
      void refresh();
    };
    const onFocus = () => void refresh();
    window.addEventListener('flowr:memory-updated', onUpdated);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('flowr:memory-updated', onUpdated);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  // Poll while the background review queue is still working so pending items appear immediately.
  const reviewQueued = data?.review.queued ?? 0;
  useEffect(() => {
    if (!reviewQueued) return;
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => window.clearInterval(timer);
  }, [reviewQueued, refresh]);

  const openPersonalization = () => {
    useStore.getState().openModal({ kind: 'settings', tab: 'personalization' });
  };

  const openCreate = () => {
    setEditMemory(null);
    setCreating(true);
  };

  const openEdit = (memory: MemoryRecord) => {
    setCreating(false);
    setEditMemory(memory);
  };

  const saveDialog = async (input: MemoryDialogInput, id?: string) => {
    if (id) await memoryClient.update(id, input);
    else await memoryClient.create(input);
    setNotice('Memory saved.');
    await refresh();
  };

  const archiveDialog = async (memory: MemoryRecord, nextStatus: 'active' | 'archived') => {
    await memoryClient.update(memory.id, { status: nextStatus });
    setNotice(nextStatus === 'archived' ? 'Memory archived.' : 'Memory restored.');
    await refresh();
  };

  const askChange = async (memory: MemoryRecord, message: string) => {
    const res = await memoryClient.ask(message, memory.id);
    await refresh();
    return res;
  };

  const removePendingLocally = (prev: MemoryListResponse | null, id: string): MemoryListResponse | null =>
    prev
      ? {
          ...prev,
          pending: prev.pending.filter((x) => x.id !== id),
          pendingSkills: (prev.pendingSkills ?? []).filter((x) => x.id !== id),
        }
      : prev;

  const approvePending = async (p: { id: string }, edits?: Partial<MemoryProposal>, noticeText = 'Memory saved.') => {
    // Optimistic: the pending card disappears immediately; refresh syncs the approved memory or skill.
    const before = data;
    setData((prev) => removePendingLocally(prev, p.id));
    setActionError(null);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('flowr:memory-updated'));
    try {
      await memoryClient.approvePending(p.id, edits);
      setNotice(noticeText);
      await refresh();
    } catch (e) {
      setData(before);
      setActionError(e instanceof Error ? e.message : 'Could not approve');
    }
  };

  const discardPending = async (p: { id: string }) => {
    // Optimistic: discard feels instant; rollback only if the request actually fails.
    const before = data;
    setData((prev) => removePendingLocally(prev, p.id));
    setPendingBusy(p.id);
    setActionError(null);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('flowr:memory-updated'));
    try {
      await memoryClient.discardPending(p.id);
      await refresh();
    } catch (e) {
      setData(before);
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
        setNotice(`${res.proposals.length} suggestion${res.proposals.length === 1 ? '' : 's'} added to Pending — approve, edit or discard below.`);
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

  const memories = useMemo(() => data?.memories ?? [], [data?.memories]);
  const storage = useMemo(() => {
    let core = 0;
    let relevant = 0;
    for (const m of memories) {
      if (m.status !== 'active') continue;
      if (m.pinned || m.priority === 'core') core += m.tokens;
      else relevant += m.tokens;
    }
    return { core, relevant, total: core + relevant };
  }, [memories]);
  const q = query.trim().toLowerCase();
  const visible = useMemo(() => {
    const prio: Record<MemoryRecord['priority'], number> = { core: 0, high: 1, normal: 2, low: 3 };
    return memories
      .filter((m) => (showArchived ? true : m.status !== 'archived'))
      .filter((m) => {
        if (!q) return true;
        return `${m.title}\n${m.body}\n${m.group}\n${m.tags.join(' ')}`.toLowerCase().includes(q);
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || prio[a.priority] - prio[b.priority] || (b.updated ?? '').localeCompare(a.updated ?? ''));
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
  const showFromYou = !q;

  const budget = status?.budget;
  const budgetPresetLabel =
    MEMORY_BUDGET_PRESET_LABELS.find((p) => p.value === (status?.settings.budget_preset ?? data?.settings.budget_preset))?.label ?? 'Default';
  const budgetUsedPct = budget ? Math.min(100, Math.round((storage.total / Math.max(1, budget.effective)) * 100)) : 0;
  const coreShown = budget ? Math.min(storage.core, budget.effective) : 0;
  const memorySegments = budget
    ? [
        {
          key: 'core',
          label: 'Always included',
          tokens: coreShown,
          color: BUDGET_COLORS.memoryCore,
        },
        {
          key: 'retrieved',
          label: 'When relevant',
          tokens: Math.min(storage.relevant, Math.max(0, budget.effective - coreShown)),
          color: BUDGET_COLORS.memoryRetrieved,
        },
      ]
    : [];

  const header = (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-[30px] leading-[1.1] tracking-[-0.01em] text-[var(--bone-100)]">Memory</h1>
        <p className="mt-1.5 text-[13.5px] leading-[1.5] text-[var(--bone-60)]">What Flowr remembers about you — edit or delete anything here.</p>
      </div>
    </header>
  );

  const tabOptions: Array<{ value: MemoryTab; label: React.ReactNode }> = [
    { value: 'memories', label: <MemoryTabLabel icon={Brain} label="Memories" count={memories.length} /> },
    { value: 'profiles', label: <MemoryTabLabel icon={Users} label="Profiles" count={profileCount} /> },
    { value: 'designs', label: <MemoryTabLabel icon={Palette} label="Designs" count={designs?.length ?? 0} /> },
    { value: 'routines', label: <MemoryTabLabel icon={Clock} label="Routines" count={routineCount} /> },
  ];

  const shownDesigns = useMemo(() => {
    const list = designs ?? [];
    if (!q) return list;
    return list.filter((d) => `${d.name}\n${d.description ?? ''}\n${(d.tags ?? []).join(' ')}`.toLowerCase().includes(q));
  }, [designs, q]);

  // Profiles / Designs: straight to a fresh chat with a preset prompt in the composer.
  const startChatWithPrompt = (prompt: string) => {
    useChatStore.getState().newChat();
    useStore.getState().setActiveEntityId('chat');
    useComposerDraft.getState().requestDraft(prompt);
  };
  const primaryLabel = tab === 'memories' ? 'New memory' : tab === 'profiles' ? 'New profile' : tab === 'routines' ? 'New routine' : 'New design system';
  const primaryAction = () => {
    if (tab === 'memories') { openCreate(); return; }
    if (tab === 'profiles') { startChatWithPrompt('Create new profile: '); return; }
    if (tab === 'routines') { setRoutineAddNonce((n) => n + 1); return; }
    startChatWithPrompt('Create new design system: ');
  };

  const toolbar = (
    <div className="mt-4 flex flex-wrap items-center gap-2.5">
      <SearchField
        size="sm"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={tab === 'memories' ? 'Search memories…' : tab === 'profiles' ? 'Search profiles…' : tab === 'routines' ? 'Search routines…' : 'Search designs…'}
        aria-label={tab === 'memories' ? 'Search memories' : tab === 'profiles' ? 'Search profiles' : tab === 'routines' ? 'Search routines' : 'Search designs'}
        className="min-w-0 flex-1"
      />
      <Segmented<MemoryTab> ariaLabel="Memory view" value={tab} onChange={setTab} options={tabOptions} />
      {tab === 'memories' && (
        <>
          <Tooltip content="Memory settings">
            <button
              type="button"
              aria-label="Memory settings"
              onClick={() => setSettingsOpen(true)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-10)] text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-15)] hover:text-[var(--bone-100)]"
            >
              <Settings className="h-4 w-4" strokeWidth={2} />
            </button>
          </Tooltip>
        </>
      )}
      {tab === 'memories' ? (
        <div ref={addMenuRef} className="relative shrink-0">
          <button
            type="button"
            aria-label="Add memory"
            aria-haspopup="menu"
            aria-expanded={addOpen}
            onClick={() => setAddOpen((v) => !v)}
            className={cn(
              'btn-pop inline-flex h-8 shrink-0 items-center justify-center gap-0.5 rounded-[8px] bg-[var(--brand-blue)] px-2.5 text-[13.5px] font-medium text-white transition-[filter] duration-150 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]',
              addOpen && 'brightness-110',
            )}
          >
            <Plus className="h-4 w-4 shrink-0" strokeWidth={2} />
            <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 transition-transform duration-150', addOpen && 'rotate-90')} strokeWidth={2} />
          </button>
          {addOpen ? (
            <div role="menu" data-popup-state="open" data-popup-motion="down-right" className="flowr-menu absolute right-0 top-[calc(100%+6px)] z-30 w-[210px]">
              <button
                type="button"
                role="menuitem"
                onClick={() => { setAddOpen(false); openCreate(); }}
                className="flowr-menu-item"
              >
                <Plus className="h-4 w-4 shrink-0 text-[var(--bone-60)]" strokeWidth={2} />
                Add memory
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => { setAddOpen(false); startChatWithPrompt('Create a new memory about: '); }}
                className="flowr-menu-item"
              >
                <AIAvatar className="h-4 w-4 shrink-0" />
                Create with AI
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <button
          type="button"
          onClick={primaryAction}
          className="btn-pop inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-[8px] bg-[var(--brand-blue)] px-2.5 text-[13.5px] font-medium text-white transition-[filter] duration-150 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]"
        >
          <Plus className="h-4 w-4" strokeWidth={2} />
          {primaryLabel}
        </button>
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-background">
      <div className="flowr-settings-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1080px] px-10 py-8">
          {header}
          {toolbar}

          {tab === 'routines' ? (
            <RoutinesPanel query={query} createNonce={routineAddNonce} onCount={setRoutineCount} />
          ) : tab === 'profiles' ? (
            <div className="mt-6">
              <ProfilesPanel query={query} />
            </div>
          ) : tab === 'designs' ? (
            <>
              {designError && (
                <div className="mt-5 flex items-start gap-2 rounded-[12px] border border-[var(--tone-red-border)] bg-[var(--tone-red-soft)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[#CC3925]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                  {designError}
                </div>
              )}
              {designs === null ? (
                <section className="mt-6" aria-busy="true" aria-label="Loading designs">
                  <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                    <h2 className="text-[15px] font-semibold text-[var(--bone-90)]">Designs</h2>
                    <Skeleton className="h-3 w-44 rounded-[6px]" />
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {[0, 1, 2].map((i) => (
                      <div
                        key={i}
                        className="overflow-hidden rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)]"
                      >
                        <Skeleton className="h-[176px] w-full rounded-none" />
                        <div className="p-4">
                          <Skeleton className="h-4 w-1/2 rounded-[6px]" />
                          <Skeleton className="mt-2 h-3 w-1/3 rounded-[6px]" />
                          <Skeleton className="mt-3 h-3 w-full rounded-[6px]" />
                          <Skeleton className="mt-1.5 h-3 w-4/5 rounded-[6px]" />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ) : (
                <section className="mt-6">
                  <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                    <h2 className="text-[15px] font-semibold text-[var(--bone-90)]">Designs</h2>
                    <span className="text-[12px] font-normal text-[var(--bone-35)]">
                      {designs.length} {designs.length === 1 ? 'design system' : 'design systems'} · manage in Plugins → Design
                    </span>
                  </div>
                  {shownDesigns.length === 0 ? (
                    <div className="rounded-[16px] border border-[var(--bone-6)] bg-[var(--bone-2)] px-5 py-10 text-center">
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-[8px] bg-[var(--bone-6)] text-[var(--bone-60)]">
                        <Palette className="h-4 w-4" strokeWidth={2} />
                      </div>
                      <div className="mt-3 text-[14px] font-medium text-[var(--bone-90)]">No designs yet</div>
                      <div className="mx-auto mt-1 max-w-[440px] text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
                        {q ? 'No designs match this search.' : 'Install a design system in Plugins → Design to reuse its tokens and rules in documents, slides and pages.'}
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-3">
                      {shownDesigns.map((d) => (
                        <DesignCard key={d.slug} system={d} />
                      ))}
                    </div>
                  )}
                </section>
              )}
            </>
          ) : (
            <>
          {error && (
            <div className="mt-5 flex items-start justify-between gap-3 rounded-[12px] border border-[var(--tone-red-border)] bg-[var(--tone-red-soft)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[#CC3925]">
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
            <div className="mt-5" aria-busy="true" aria-label="Loading memories">
              <Skeleton className="h-[52px] w-full rounded-[14px]" />
              <div className="mt-5 grid grid-cols-3 gap-3">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div
                    key={i}
                    className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4"
                  >
                    <div className="flex items-center gap-1.5">
                      <Skeleton className="h-4 w-1/2 rounded-[6px]" />
                      <Skeleton className="h-[18px] w-14 rounded-[5px]" />
                    </div>
                    <Skeleton className="mt-2.5 h-3 w-full rounded-[6px]" />
                    <Skeleton className="mt-1.5 h-3 w-5/6 rounded-[6px]" />
                    <Skeleton className="mt-1.5 h-3 w-2/3 rounded-[6px]" />
                    <Skeleton className="mt-4 h-3 w-1/3 rounded-[6px]" />
                  </div>
                ))}
              </div>
            </div>
          ) : data ? (
            <>
              {/* Ask Flowr — visible card rather than a hidden strip */}
              <form onSubmit={(e) => void submitAsk(e)} className="mt-5 rounded-[14px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-2 pl-2.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-6)]">
                    <AIAvatar className="h-4 w-4" />
                  </div>
                  <input
                    aria-label="Ask Flowr to change your memories"
                    value={ask}
                    onChange={(e) => setAsk(e.target.value)}
                    placeholder="Ask Flowr to change your memories — rename, merge or forget…"
                    className="min-w-0 flex-1 bg-transparent py-2 text-[13px] font-normal text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]"
                  />
                  <button
                    type="submit"
                    disabled={asking || !ask.trim()}
                    className="btn-pop inline-flex h-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-medium text-white transition-[filter,opacity] duration-150 hover:brightness-110 disabled:pointer-events-none disabled:opacity-35"
                  >
                    {asking ? 'Asking…' : 'Ask Flowr'}
                  </button>
                </div>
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
                <div className="mt-2 flex items-start gap-2 px-1 text-[12.5px] leading-relaxed text-[#CC3925]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                  {actionError}
                </div>
              )}

              {/* Memory budget */}
              {status && budget && (
                <section className="mt-5 rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">Memory budget</h2>
                      <span className="inline-flex h-[21px] items-center pt-[1px] rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-70)]">
                        {budgetPresetLabel}
                        {status.settings.budget_preset !== 'custom' ? ` · ${formatMemoryTokens(status.settings.total_tokens)}` : ''}
                      </span>
                      {budget.clamped && (
                        <span className="inline-flex h-[21px] items-center pt-[1px] rounded-[6px] bg-[var(--tone-amber-soft)] px-1.5 text-[11.5px] font-normal leading-none text-[#D9A441]">
                          Clamped on this model
                        </span>
                      )}
                    </div>
                    <Tooltip content={`${storage.total} of ${budget.effective} tokens saved in memory`}>
                      <div className="text-[12.5px] font-normal tabular-nums text-[var(--bone-60)]">
                        <span className="font-medium text-[var(--bone-90)]">{budgetUsedPct}%</span> used
                      </div>
                    </Tooltip>
                  </div>
                  <BudgetBar segments={memorySegments} total={budget.effective} ariaLabel="Memory budget usage" className="mt-3" />
                  <p className="mt-2 text-[11.5px] leading-[1.5] text-[var(--bone-35)]">
                    Always included memories go into every chat. The rest are stored as When relevant and added when they match your message.
                  </p>
                  {budget.clamped && (
                    <p className="mt-1 text-[11.5px] leading-[1.5] text-[#D9A441]">
                      Using {formatMemoryTokens(budget.effective)} instead of {formatMemoryTokens(budget.configured)} on this model — 60% of the window stays free for chat.
                    </p>
                  )}
                </section>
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

              {/* Pending proposals — memories from the review / ask, and skills Flowr proposes to write */}
              {(data.pending.length > 0 || (data.pendingSkills ?? []).length > 0) && (
                <section className="mt-6">
                  <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                    <h2 className="text-[15px] font-semibold text-[var(--bone-90)]">Pending</h2>
                    <span className="text-[12px] font-normal text-[var(--bone-35)]">
                      {data.pending.length + (data.pendingSkills ?? []).length} waiting for your review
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
                    {(data.pendingSkills ?? []).map((s) => (
                      <SkillPendingCard
                        key={s.id}
                        proposal={s}
                        busy={pendingBusy === s.id}
                        onApprove={(p) => void approvePending(p, undefined, 'Skill added — find it in Plugins → Skills.')}
                        onDiscard={(p) => void discardPending(p)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* From you — user-authored personalization, quiet and read-only here */}
              {showFromYou && (
                <section className="mt-6">
                  <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                    <h2 className="text-[15px] font-semibold text-[var(--bone-90)]">From you</h2>
                    <span className="text-[12px] font-normal text-[var(--bone-35)]">Written by you · edit in Personalization</span>
                  </div>
                  {fromYouHasContent ? (
                    <div className="grid gap-3 md:grid-cols-2">
                      <article className="flex flex-col rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex h-[21px] items-center pt-[1px] rounded-[6px] bg-[var(--tone-blue-soft)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--brand-blue)]">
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
                          <span className="inline-flex h-[21px] items-center pt-[1px] rounded-[6px] bg-[var(--tone-blue-soft)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--brand-blue)]">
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
                    <div className="flex items-center gap-4 rounded-[16px] border border-[var(--bone-6)] bg-[var(--bone-2)] px-4 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium leading-snug text-[var(--bone-60)]">Nothing written by you yet</div>
                        <div className="mt-0.5 text-[12px] leading-[1.5] text-[var(--bone-35)]">
                          Add your own details and instructions in Personalization — kept separate from what Flowr learns.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={openPersonalization}
                        className="inline-flex h-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-6)] px-3 text-[12.5px] font-medium text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-90)]"
                      >
                        Open Personalization
                      </button>
                    </div>
                  )}
                </section>
              )}

              {/* Grouped memories */}
              {grouped.map(([groupName, items]) => (
                <section key={groupName} className="mt-6">
                  <div className="mb-2 flex items-baseline gap-3 px-1">
                    <h2 className="inline-flex items-center gap-2 text-[15px] font-semibold leading-snug text-[var(--bone-90)]">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: groupColor(groupName, data.groups) }} />
                      {groupName}
                      <span className="text-[12px] font-normal text-[var(--bone-35)]">
                        {items.length} {items.length === 1 ? 'memory' : 'memories'}
                      </span>
                    </h2>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {items.map((m) => (
                      <MemoryCard
                        key={m.id}
                        memory={m}
                        perMemoryLimit={perMemoryLimit}
                        view="grid"
                        onOpen={openEdit}
                        onRequestDelete={setDeleteTarget}
                      />
                    ))}
                  </div>
                </section>
              ))}

              {visible.length === 0 && (
                <div className="mt-6 rounded-[16px] border border-[var(--bone-6)] bg-[var(--bone-2)] px-5 py-10 text-center">
                  {memories.length === 0 ? (
                    <>
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-[8px] bg-[var(--bone-6)] text-[var(--bone-60)]">
                        <LayoutList className="h-4 w-4" strokeWidth={2} />
                      </div>
                      <div className="mt-3 text-[14px] font-medium text-[var(--bone-90)]">No memories yet</div>
                      <div className="mx-auto mt-1 max-w-[440px] text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
                        Flowr learns as you chat — or add one yourself. Turn on Always include for memories you want in every chat.
                      </div>
                      <button
                        type="button"
                        onClick={openCreate}
                        className="btn-pop mt-4 inline-flex h-8 items-center justify-center gap-1 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-medium text-white transition-[filter] hover:brightness-110"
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
                      <div className="mt-3 text-[14px] font-medium text-[var(--bone-90)]">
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
                <section className="mt-8 border-t border-[var(--bone-6)] pt-4">
                  <h2 className="px-1 text-[14px] font-medium text-[var(--bone-60)]">Recent activity</h2>
                  <ul className="mt-1 flex flex-col">
                    {data.activity.slice(0, 8).map((a) => (
                      <li key={a.id} className="flex items-baseline gap-3 px-1 py-2 text-[12.5px] leading-[1.5]">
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
            </>
          )}
        </div>
      </div>

      {settingsOpen && data && (
        <MemorySettingsPanel
          settings={data.settings}
          status={status}
          groups={data.groups}
          onClose={() => setSettingsOpen(false)}
          onChanged={refresh}
        />
      )}

      {(creating || editMemory) && data && (
        <MemoryDialog
          key={editMemory?.id ?? 'new'}
          memory={editMemory}
          groups={data.groups}
          perMemoryLimit={perMemoryLimit}
          onSave={saveDialog}
          onDelete={(m) => setDeleteTarget(m)}
          onArchive={archiveDialog}
          onAskChange={askChange}
          onClose={() => {
            setCreating(false);
            setEditMemory(null);
          }}
        />
      )}

      {deleteTarget && (
        <Popup
          tone="danger"
          icon={<Trash2 className="text-[#CC3925]" strokeWidth={1.75} />}
          title={`Delete “${deleteTarget.title}”?`}
          description="This memory moves to your computer’s Recycle Bin / Trash. You can restore it from there."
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
