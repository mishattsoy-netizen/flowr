import { newId } from '@/lib/vault/schemas';
import type { VaultRepo } from '@/lib/vault/repo';
import type { MemoryRecord, MemoryProposal } from './types';
import type { CreateMemoryInput, MemoryPatch } from '@/lib/vault/repo/memories';
import { appendActivity } from './activity';
import { fitMemoryBody, looksLikeSecret, sanitizeMemoryTitle, sanitizeTags } from './validate';
import { removePendingProposal } from './store';
import { clampInt, MEMORY_PER_MEMORY_RANGE } from './budget';

export interface ApplyMemoryResult {
  action: 'created' | 'updated' | 'archived' | 'forgotten';
  memory?: MemoryRecord;
  title: string;
}

function clipBody(body: string, perMemoryTokens: number): string {
  return fitMemoryBody(body, clampInt(perMemoryTokens, MEMORY_PER_MEMORY_RANGE.min, MEMORY_PER_MEMORY_RANGE.max));
}

/** Apply one memory op (user add, approved proposal, or direct background write). */
export async function applyMemoryOp(
  repo: VaultRepo,
  perMemoryTokens: number,
  op: MemoryProposal['op'],
  data: Partial<MemoryProposal> & { title: string; body?: string },
  meta: { created_by: 'user' | 'agent' | 'import'; chat_id?: string | null },
): Promise<ApplyMemoryResult> {
  const title = sanitizeMemoryTitle(data.title ?? '');
  const bodyRaw = (data.body ?? '').trim();
  if (op === 'forget' || op === 'archive') {
    const target = data.target_id ? await repo.getMemory(data.target_id) : null;
    if (!target) throw new Error('memory not found');
    if (op === 'forget') {
      await repo.deleteMemory(target.id);
      return { action: 'forgotten', title: target.title };
    }
    const memory = await repo.updateMemory(target.id, { status: 'archived' });
    return { action: 'archived', memory, title: memory.title };
  }
  if (!title && op !== 'update' && op !== 'merge') throw new Error('title is required');
  if (looksLikeSecret(`${title}\n${bodyRaw}`)) throw new Error('content looks like a secret and was not saved');

  if (op === 'create') {
    const input: CreateMemoryInput = {
      title,
      body: clipBody(bodyRaw, perMemoryTokens),
      group: data.group ?? 'Other',
      tags: sanitizeTags(data.tags ?? []),
      priority: data.priority ?? 'normal',
      pinned: data.pinned ?? false,
      scope: data.scope ?? { type: 'global', id: null },
      lifecycle: data.lifecycle ?? { temporary: false, active_from: null, active_until: null },
      source: { created_by: meta.created_by, chat_id: meta.chat_id ?? null, note_paths: [] },
    };
    const memory = await repo.createMemory(input);
    return { action: 'created', memory, title: memory.title };
  }

  // update / merge
  const targetId = data.target_id;
  if (!targetId) throw new Error('target memory is required');
  const target = await repo.getMemory(targetId);
  if (!target) throw new Error('memory not found');
  const patch: MemoryPatch = {
    ...(title ? { title } : {}),
    body: clipBody(bodyRaw || target.body, perMemoryTokens),
    ...(data.group ? { group: data.group } : {}),
    ...(data.tags ? { tags: sanitizeTags(data.tags) } : {}),
    ...(data.priority ? { priority: data.priority } : {}),
    ...(typeof data.pinned === 'boolean' ? { pinned: data.pinned } : {}),
    ...(data.scope ? { scope: data.scope } : {}),
    // Never clear an existing end date just because a rewrite op omitted temporary info.
    ...(data.lifecycle?.temporary === true ? { lifecycle: data.lifecycle } : {}),
    status: target.status,
  };
  const memory = await repo.updateMemory(target.id, patch);
  return { action: 'updated', memory, title: memory.title };
}

function proposalToInput(proposal: MemoryProposal, overrides?: Partial<MemoryProposal>) {
  const merged = { ...proposal, ...overrides };
  return {
    title: merged.title,
    body: merged.body,
    group: merged.group,
    tags: merged.tags,
    priority: merged.priority,
    pinned: merged.pinned,
    scope: merged.scope,
    lifecycle: merged.lifecycle,
  };
}

export async function approvePendingProposal(
  repo: VaultRepo,
  vaultDir: string,
  perMemoryTokens: number,
  id: string,
  edits?: Partial<MemoryProposal>,
): Promise<ApplyMemoryResult> {
  const { readPending } = await import('./store');
  const file = await readPending(vaultDir);
  const found = file.proposals.find((p) => p.id === id);
  if (!found) throw new Error('pending proposal not found');
  const merged: MemoryProposal = { ...found, ...edits, id: found.id, op: found.op };
  const data = { ...proposalToInput(merged), target_id: found.target_id ?? (edits?.target_id ?? null) };
  const res = await applyMemoryOp(repo, perMemoryTokens, found.op, data, {
    created_by: 'agent',
    chat_id: merged.chat_id ?? null,
  });
  await removePendingProposal(vaultDir, id);
  await appendActivity(vaultDir, {
    action: found.op === 'forget' ? 'forgotten' : found.op === 'archive' ? 'archived' : found.op === 'create' ? 'created' : found.op === 'merge' ? 'merged' : 'updated',
    title: res.title || merged.title,
    memory_id: res.memory?.id ?? found.target_id ?? null,
    chat_id: merged.chat_id ?? null,
    detail: edits ? 'Approved with edits' : 'Approved from Pending',
  });
  return res;
}

export async function discardPendingProposal(repo: VaultRepo, vaultDir: string, id: string): Promise<MemoryProposal> {
  const found = await removePendingProposal(vaultDir, id);
  if (!found) throw new Error('pending proposal not found');
  await appendActivity(vaultDir, {
    action: 'discarded',
    title: found.title,
    memory_id: found.target_id ?? null,
    chat_id: found.chat_id ?? null,
    detail: found.reason,
  });
  void repo;
  return found;
}

/** Turn raw review ops into validated proposals for the pending file. */
export function normalizeProposal(
  raw: Record<string, unknown>,
  opts: { chatId?: string | null; perMemoryTokens: number },
): MemoryProposal | null {
  const opRaw = typeof raw.op === 'string' ? raw.op : '';
  const op = (['create', 'update', 'merge', 'archive', 'forget'] as const).find((o) => o === opRaw);
  if (!op) return null;
  const title = sanitizeMemoryTitle(typeof raw.title === 'string' ? raw.title : '');
  const body = typeof raw.body === 'string' ? raw.body : '';
  const targetId = typeof raw.target_id === 'string' && raw.target_id.trim() ? raw.target_id.trim() : null;
  if (op !== 'archive' && op !== 'forget' && !title) return null;
  if (op !== 'archive' && op !== 'forget' && !body.trim()) return null;
  if (op !== 'create' && !targetId) return null;
  if (looksLikeSecret(`${title}\n${body}`)) return null;
  const now = new Date().toISOString();
  const ttlDays = typeof raw.ttl_days === 'number' && Number.isFinite(raw.ttl_days) ? Math.max(1, Math.min(365, Math.round(raw.ttl_days))) : null;
  const lifecycleRaw = raw.lifecycle && typeof raw.lifecycle === 'object' ? (raw.lifecycle as Record<string, unknown>) : {};
  const temporary = lifecycleRaw.temporary === true || ttlDays !== null;
  const activeUntil =
    typeof lifecycleRaw.active_until === 'string' && Number.isFinite(Date.parse(lifecycleRaw.active_until))
      ? lifecycleRaw.active_until
      : ttlDays !== null
        ? new Date(Date.now() + ttlDays * 86_400_000).toISOString()
        : null;
  if (temporary && !activeUntil) return null;
  const scopeRaw = raw.scope && typeof raw.scope === 'object' ? (raw.scope as Record<string, unknown>) : {};
  const scopeRawType = scopeRaw.type;
  const scopeType =
    scopeRawType === 'top-folder' || scopeRawType === 'workspace' ? 'top-folder'
    : scopeRawType === 'subfolder' || scopeRawType === 'folder' ? 'subfolder'
    : 'global';
  const priority = raw.priority === 'low' || raw.priority === 'high' || raw.priority === 'core' ? raw.priority : 'normal';
  return {
    id: newId('p'),
    op,
    target_id: targetId,
    title: title || (typeof raw.title === 'string' ? raw.title : 'Untitled'),
    body: clipBody(body, opts.perMemoryTokens),
    group: typeof raw.group === 'string' && raw.group.trim() ? raw.group.trim().slice(0, 40) : 'Other',
    tags: sanitizeTags(raw.tags),
    priority,
    pinned: raw.pinned === true,
    scope: { type: scopeType, id: typeof scopeRaw.id === 'string' ? scopeRaw.id : null },
    lifecycle: {
      temporary,
      active_from: typeof lifecycleRaw.active_from === 'string' ? lifecycleRaw.active_from : null,
      active_until: activeUntil,
    },
    reason: typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 240) : '',
    chat_id: opts.chatId ?? null,
    created_at: now,
  };
}
