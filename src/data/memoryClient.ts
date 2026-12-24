/** Browser client for /api/vault/memories and /api/memory/*. */

import type { MemoryActivityEntry, MemoryProposal, MemoryRecord, MemorySettingsState, SkillProposal } from '@/lib/memory/types';
import type { MemoryGroupDef } from '@/lib/memory/groups';
import type { EffectiveMemoryBudget } from '@/lib/memory/budget';

export interface MemoryReviewState {
  queued: number;
  lastReviewedAt: Record<string, string>;
}

export interface MemoryListResponse {
  memories: MemoryRecord[];
  groups: MemoryGroupDef[];
  pending: MemoryProposal[];
  /** Skill proposals from the background review — always Pending until approved (5m.5b). */
  pendingSkills: SkillProposal[];
  activity: MemoryActivityEntry[];
  review: MemoryReviewState;
  settings: MemorySettingsState;
}

export interface PromptSegments {
  systemAndTools: number;
  vaultGuide: number;
  instructions: number;
  skills: number;
  memories: number;
  dynamic: number;
}

export interface MemoryStatusResponse {
  settings: MemorySettingsState;
  personalization: { instructions: string; about_you: string };
  model: { provider: string; model: string; contextWindow: number };
  budget: EffectiveMemoryBudget;
  used: { core: number; total: number; coreLimit: number };
  segments: PromptSegments;
  stats: {
    total: number;
    active: number;
    temporary: number;
    archived: number;
    groups: number;
    newThisWeek: number;
    expiringSoon: number;
  };
  pending: { count: number };
  review: MemoryReviewState;
  recentActivity: MemoryActivityEntry[];
}

export interface MemoryInput {
  title: string;
  body: string;
  group?: string;
  tags?: string[];
  priority?: MemoryRecord['priority'];
  pinned?: boolean;
  scope?: MemoryRecord['scope'];
  lifecycle?: MemoryRecord['lifecycle'];
  links?: MemoryRecord['links'];
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`invalid response from ${path} (${res.status})`);
  }
  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `request failed: ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export const memoryClient = {
  list: () => api<MemoryListResponse>('/api/vault/memories'),
  status: (contextWindow?: number) =>
    api<MemoryStatusResponse>(`/api/memory/status${contextWindow ? `?contextWindow=${Math.floor(contextWindow)}` : ''}`),
  create: (input: MemoryInput) =>
    api<{ memory: MemoryRecord }>('/api/vault/memories', { method: 'POST', body: JSON.stringify(input) }),
  update: (id: string, patch: Partial<MemoryInput> & { status?: MemoryRecord['status'] }) =>
    api<{ memory: MemoryRecord }>(`/api/vault/memories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  remove: (id: string) =>
    api<{ ok: true }>(`/api/vault/memories/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  approvePending: (id: string, edits?: Partial<MemoryProposal>) =>
    api<{ ok: true }>(`/api/vault/memories/pending`, {
      method: 'POST',
      body: JSON.stringify({ id, action: 'approve', ...(edits ? { edits } : {}) }),
    }),
  editPending: (id: string, edits: Partial<MemoryProposal>) =>
    api<{ proposal: MemoryProposal }>('/api/vault/memories/pending', {
      method: 'POST',
      body: JSON.stringify({ id, action: 'edit', edits }),
    }),
  discardPending: (id: string) =>
    api<{ ok: true; discarded: MemoryProposal }>('/api/vault/memories/pending', {
      method: 'POST',
      body: JSON.stringify({ id, action: 'discard' }),
    }),
  ask: (message: string, targetMemoryId?: string) =>
    api<{ proposals: MemoryProposal[]; message: string }>('/api/memory/ask', {
      method: 'POST',
      body: JSON.stringify({ message, ...(targetMemoryId ? { target_memory_id: targetMemoryId } : {}) }),
    }),
  addGroup: (name: string) =>
    api<{ groups: MemoryGroupDef[] }>('/api/vault/memories/groups', {
      method: 'POST',
      body: JSON.stringify({ action: 'add', name }),
    }),
  removeGroup: (id: string) =>
    api<{ groups: MemoryGroupDef[]; moved: number }>('/api/vault/memories/groups', {
      method: 'POST',
      body: JSON.stringify({ action: 'remove', id }),
    }),
};

/** Estimate memory tokens live in the editor (matches server ~4 chars/token). */
export function estimateDraftTokens(title: string, body: string): number {
  return Math.ceil(((title ?? '').length + 2 + (body ?? '').length) / 4);
}

export function formatMemoryTokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k` : String(n);
}
