import type { MemoryFrontmatter, FlowrConfig } from '@/lib/vault/schemas';
import type { MemoryBudgetPreset } from './budget';
import type { MemoryGroupDef } from './groups';

/** A memory as the UI and API see it. */
export interface MemoryRecord extends MemoryFrontmatter {
  /** Vault-relative path (`memories/<slug>.md`). */
  path: string;
  body: string;
  /** Estimated tokens of the rendered memory (title + body). */
  tokens: number;
}

export interface MemoryProposal {
  id: string;
  op: 'create' | 'update' | 'merge' | 'archive' | 'forget';
  /** For update/merge/archive/forget. */
  target_id?: string | null;
  title: string;
  body: string;
  group: string;
  tags: string[];
  priority: MemoryFrontmatter['priority'];
  pinned: boolean;
  scope: MemoryFrontmatter['scope'];
  lifecycle: MemoryFrontmatter['lifecycle'];
  reason: string;
  chat_id?: string | null;
  created_at: string;
}

export interface MemoryActivityEntry {
  id: string;
  at: string;
  action: 'created' | 'updated' | 'merged' | 'archived' | 'forgotten' | 'expired' | 'approved' | 'discarded' | 'edited';
  title: string;
  memory_id?: string | null;
  chat_id?: string | null;
  detail?: string;
}

export interface MemoryPendingFile {
  proposals: MemoryProposal[];
}

export interface MemorySettingsState {
  saving: 'off' | 'low' | 'default' | 'often';
  ask_before: boolean;
  suggest_related: boolean;
  budget_preset: MemoryBudgetPreset;
  total_tokens: number;
  per_memory_tokens: number;
  background_model: 'auto' | { provider: FlowrConfig['model']['provider']; model: string };
  temporary_ttl_days: number;
}

export interface MemoryGroupFile {
  groups: MemoryGroupDef[];
}

export interface PendingCounts {
  pending: number;
  byChat: Record<string, number>;
}

export type MemorySourceScope = MemoryFrontmatter['scope'];
