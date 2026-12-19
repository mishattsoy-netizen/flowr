import type { CanvasFile } from '@/lib/vault/canvasFormat';
import type { FlowrConfig } from '@/lib/vault/schemas';
import type { VaultEvent } from '@/lib/vault/watch';
import type {
  BrainGraph,
  ChatEntity,
  ChatSummary,
  CreateNoteInput,
  CreateTaskInput,
  NoteEntity,
  TaskEntity,
  TreeEntry,
  UpdateNotePatch,
  UpdateTaskPatch,
} from '@/lib/vault/repo';

/**
 * Browser-side client for the vault API (/api/vault/*). The vault files are the
 * only source of truth: the store hydrates from `bootstrap()` and every change
 * goes back through these calls. No vault/node code is imported at runtime
 * (types only), so this file is safe for the client bundle.
 */

export interface VaultInfo {
  path: string;
  name: string;
  exists: boolean;
}

export interface LocalSkillInfo {
  name: string;
  description: string;
}

export interface VaultBootstrap {
  vault: VaultInfo;
  config: FlowrConfig | null;
  tree: TreeEntry[];
  tasks: TaskEntity[];
  brains: string[];
  chats: ChatSummary[];
  skills: LocalSkillInfo[];
  plugins: LocalSkillInfo[];
}

export interface VaultInspect {
  path: string;
  exists: boolean;
  isDirectory: boolean;
  isVault: boolean;
  isEmpty: boolean;
  entryCount: number;
}

export interface CanvasEntity {
  id: string;
  title: string;
  path: string;
  background: CanvasFile['background'];
  scene: CanvasFile['scene'];
}

export type BrainNodePatch = Record<string, unknown>;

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
    const message =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `request failed: ${res.status}`;
    throw new Error(message);
  }
  return data as T;
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
const enc = encodeURIComponent;

export interface VaultStats {
  vaultBytes: number;
  indexBytes: number;
  freeBytes: number;
  totalBytes: number;
}

export const vaultClient = {
  bootstrap: () => api<VaultBootstrap>('/api/vault'),
  initVault: (path: string) => api<VaultBootstrap>('/api/vault', json('POST', { action: 'init', path })),
  inspectVault: (path: string) => api<VaultInspect>(`/api/vault/inspect?path=${enc(path)}`),

  // folders (groups/workspaces on disk)
  createFolder: (path: string) => api<{ path: string }>('/api/vault/folders', json('POST', { path })),
  renameFolder: (from: string, to: string) => api<{ path: string }>('/api/vault/folders', json('PATCH', { from, to })),

  // notes
  createNote: (input: CreateNoteInput) => api<NoteEntity>('/api/vault/notes', json('POST', input)),
  getNote: (id: string) => api<NoteEntity>(`/api/vault/notes/${enc(id)}`),
  updateNote: (id: string, patch: UpdateNotePatch) => api<NoteEntity>(`/api/vault/notes/${enc(id)}`, json('PATCH', patch)),
  moveEntity: (id: string, parentPath: string) =>
    api<{ id: string; path: string }>(`/api/vault/notes/${enc(id)}`, json('PATCH', { parentPath })),
  deleteEntity: (idOrPath: string) => api<{ ok: true }>(`/api/vault/notes/${enc(idOrPath)}`, { method: 'DELETE' }),

  // canvases
  createCanvas: (input: { id?: string; title: string; parentPath?: string }) =>
    api<CanvasEntity>('/api/vault/canvases', json('POST', input)),
  getCanvas: (id: string) => api<CanvasEntity>(`/api/vault/canvases/${enc(id)}`),
  updateCanvas: (id: string, patch: { title?: string; elements?: Record<string, unknown>[]; background?: CanvasFile['background'] }) =>
    api<CanvasEntity>(`/api/vault/canvases/${enc(id)}`, json('PATCH', patch)),
  deleteCanvas: (id: string) => api<{ ok: true }>(`/api/vault/canvases/${enc(id)}`, { method: 'DELETE' }),

  // tasks
  listTasks: () => api<{ tasks: TaskEntity[] }>('/api/vault/tasks'),
  createTask: (input: CreateTaskInput) => api<TaskEntity>('/api/vault/tasks', json('POST', input)),
  getTask: (id: string) => api<TaskEntity>(`/api/vault/tasks/${enc(id)}`),
  updateTask: (id: string, patch: UpdateTaskPatch) => api<TaskEntity>(`/api/vault/tasks/${enc(id)}`, json('PATCH', patch)),
  deleteTask: (id: string) => api<{ ok: true }>(`/api/vault/tasks/${enc(id)}`, { method: 'DELETE' }),

  // brain
  getBrainGraph: (brain = 'main') => api<BrainGraph>(`/api/vault/brain?brain=${enc(brain)}`),
  brainAction: <T = unknown>(payload: Record<string, unknown>) => api<T>('/api/vault/brain', json('POST', payload)),

  // chats
  listChats: () => api<{ chats: ChatSummary[] }>('/api/vault/chats'),
  createChat: (input: { title?: string; model?: string; workspace?: string } = {}) =>
    api<ChatEntity>('/api/vault/chats', json('POST', input)),
  getChat: (id: string) => api<ChatEntity>(`/api/vault/chats/${enc(id)}`),
  appendTurn: (id: string, turn: { role: 'user' | 'assistant'; content: string; toolLog?: string }) =>
    api<ChatEntity>(`/api/vault/chats/${enc(id)}`, json('POST', turn)),
  renameChat: (id: string, title: string) => api<ChatEntity>(`/api/vault/chats/${enc(id)}`, json('PATCH', { title })),
  deleteChat: (id: string) => api<{ ok: true }>(`/api/vault/chats/${enc(id)}`, { method: 'DELETE' }),

  // maintenance
  rebuildIndex: () => api<{ indexed: number; broken: number }>('/api/vault/rebuild', { method: 'POST' }),
  stats: () => api<VaultStats>('/api/vault/stats'),
  flush: () => api<{ ok: true }>('/api/vault/flush', { method: 'POST' }),
};

/**
 * Subscribe to vault file events (SSE). Returns a close function.
 * `onStatus` reports connection open/closed so the UI can show an offline dot.
 */
export function subscribeVaultEvents(
  onEvent: (e: VaultEvent) => void,
  onStatus?: (connected: boolean) => void,
): () => void {
  const es = new EventSource('/api/vault/events');
  es.onmessage = (msg) => {
    try {
      onEvent(JSON.parse(msg.data) as VaultEvent);
    } catch {
      // ignore malformed frames
    }
  };
  es.onopen = () => onStatus?.(true);
  es.onerror = () => onStatus?.(false);
  return () => es.close();
}
