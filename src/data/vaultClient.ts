import type { CanvasFile, CanvasUpdatePatch } from '@/lib/vault/canvasFormat';
import type { FlowrConfig } from '@/lib/vault/schemas';
import type { VaultEvent } from '@/lib/vault/watch';
import type {
  ChatEntity,
  ChatSummary,
  CreateNoteInput,
  CreateTaskInput,
  NoteEntity,
  PageEntity,
  PageSummary,
  CreatePageInput,
  UpdatePagePatch,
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
  dir?: string;
  path?: string;
  source?: 'bundled' | 'user' | 'agent';
  bundle?: string | null;
  enabled?: boolean;
  vital?: boolean;
  files?: string[];
}

/** A skill shipped with the app in the bundled library (GET /api/vault/skills/library). */
export interface LibrarySkillInfo {
  name: string;
  description: string;
  bundle: string;
  version: string;
  vital?: boolean;
  dir: string;
}

/** A skill's SKILL.md text (GET /api/vault/skills/file). */
export interface SkillContentInfo {
  name: string;
  description: string;
  path: string;
  source: 'vault' | 'library';
  vital: boolean;
  content: string;
}

export interface LibraryBundleInfo {
  bundle: string;
  skills: LibrarySkillInfo[];
}

export type SkillAction = 'add' | 'add_bundle' | 'remove' | 'enable' | 'disable';

export type DesignAction = 'add' | 'remove' | 'set_default';

export type ProfileAction = 'archive' | 'restore' | 'remove' | 'create';

export type MaintenanceCategoryId = 'empty_notes' | 'duplicate_notes' | 'stale_notes' | 'unused_assets' | 'old_chats' | 'old_tasks';

export interface MaintenanceItem {
  path: string;
  title: string;
  reason: string;
  bytes?: number;
  keepPath?: string;
}

export interface MaintenanceCategory {
  id: MaintenanceCategoryId;
  label: string;
  description: string;
  count: number;
  bytes: number;
  items: MaintenanceItem[];
}

export interface MaintenanceAudit {
  generatedAt: string;
  healthy: boolean;
  totalItems: number;
  totalBytes: number;
  categories: MaintenanceCategory[];
}

export interface MaintenanceRun {
  at: string;
  archivedTo: string;
  moved: number;
  categories: Array<{ id: MaintenanceCategoryId; label: string; moved: number; paths: string[] }>;
}

export interface MaintenanceState {
  audit: MaintenanceAudit;
  lastRun: MaintenanceRun | null;
}

/** Context profile in the vault (profiles/<slug>/PROFILE.md). */
export interface ProfileInfo {
  slug: string;
  name: string;
  description: string;
  tags: string[];
  status: 'active' | 'archived';
  created: string | null;
  updated: string | null;
  path: string;
  chars: number;
  body: string;
}

/** Installed design system in the vault (design/<slug>/). */
export interface DesignSystemInfo {
  slug: string;
  name: string;
  description: string;
  tags: string[];
  source: string;
  isDefault: boolean;
  files: string[];
  path: string;
}

/** Shipped design system in Flowr's library, with its install state. */
export interface DesignLibraryInfo {
  slug: string;
  name: string;
  description: string;
  tags: string[];
  default: boolean;
  installed: boolean;
}

/** URL of a design system preview file (installed vault copy, falling back to the shipped library). */
export function designFileUrl(slug: string, file = 'preview.html'): string {
  return `/api/vault/design/files/${encodeURIComponent(slug)}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

export interface SkillActionResponse {
  ok: boolean;
  installed?: string[];
  message?: string;
  skills: LocalSkillInfo[];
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

export interface VaultListing {
  path: string;
  name: string;
  active: boolean;
  isDefault: boolean;
  exists: boolean;
  valid: boolean;
  /** 'allow' = the agent may work in this vault without asking (trusted allowlist); 'ask' = approval card first. */
  agentAccess: 'ask' | 'allow';
}

export interface VaultRegistryState {
  vaults: VaultListing[];
  activePath: string;
  defaultPath: string | null;
  /** Which vault opens at app start: last opened or the default vault. */
  openOnStart?: 'last' | 'default';
  /** Set by create / switch: the vault that was just opened. */
  path?: string;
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
    throw Object.assign(new Error(message), { status: res.status });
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
  // interactive pages (.page.html)
  listPages: () => api<{ pages: PageSummary[] }>('/api/vault/pages'),
  getPage: (id: string) => api<PageEntity>(`/api/vault/pages/${enc(id)}`),
  createPage: (input: CreatePageInput) => api<PageEntity>('/api/vault/pages', json('POST', input)),
  updatePage: (id: string, patch: UpdatePagePatch) => api<PageEntity>(`/api/vault/pages/${enc(id)}`, json('PATCH', patch)),
  /** Default design system tokens.css for the sandboxed renderer. */
  getDesignTokens: () => api<{ slug: string | null; css: string }>('/api/vault/design/tokens'),
  updateNote: (id: string, patch: UpdateNotePatch) => api<NoteEntity>(`/api/vault/notes/${enc(id)}`, json('PATCH', patch)),
  moveEntity: (id: string, parentPath: string) =>
    api<{ id: string; path: string }>(`/api/vault/notes/${enc(id)}`, json('PATCH', { parentPath })),
  deleteEntity: (idOrPath: string) => api<{ ok: true }>(`/api/vault/notes/${enc(idOrPath)}`, { method: 'DELETE' }),

  /** Trash a plain file inside the vault (assets/…, documents/…; agent delete card kind "file"). */
  deleteVaultFile: (path: string) => api<{ ok: true; path: string }>('/api/files/delete', json('POST', { path })),

  // canvases
  createCanvas: (input: { id?: string; title: string; parentPath?: string }) =>
    api<CanvasEntity>('/api/vault/canvases', json('POST', input)),
  getCanvas: (id: string) => api<CanvasEntity>(`/api/vault/canvases/${enc(id)}`),
  updateCanvas: (id: string, patch: CanvasUpdatePatch) =>
    api<CanvasEntity>(`/api/vault/canvases/${enc(id)}`, json('PATCH', patch)),
  deleteCanvas: (id: string) => api<{ ok: true }>(`/api/vault/canvases/${enc(id)}`, { method: 'DELETE' }),

  // tasks
  listTasks: () => api<{ tasks: TaskEntity[] }>('/api/vault/tasks'),
  createTask: (input: CreateTaskInput) => api<TaskEntity>('/api/vault/tasks', json('POST', input)),
  getTask: (id: string) => api<TaskEntity>(`/api/vault/tasks/${enc(id)}`),
  updateTask: (id: string, patch: UpdateTaskPatch) => api<TaskEntity>(`/api/vault/tasks/${enc(id)}`, json('PATCH', patch)),
  deleteTask: (id: string) => api<{ ok: true }>(`/api/vault/tasks/${enc(id)}`, { method: 'DELETE' }),

  // chats
  listChats: () => api<{ chats: ChatSummary[] }>('/api/vault/chats'),
  // brain / memory nodes
  removeBrainNode: (id: string) =>
    api<{ ok: true }>('/api/vault/brain', json('POST', { action: 'remove_node', node_id: id })),
  createChat: (input: { title?: string; model?: string; provider?: string; modelId?: string; sessionMode?: 'chat' | 'code'; projectRoot?: string; projectName?: string } = {}) =>
    api<ChatEntity>('/api/vault/chats', json('POST', input)),
  getChat: (id: string) => api<ChatEntity>(`/api/vault/chats/${enc(id)}`),
  appendTurn: (id: string, turn: { role: 'user' | 'assistant'; content: string; toolLog?: string }) =>
    api<ChatEntity>(`/api/vault/chats/${enc(id)}`, json('POST', turn)),
  renameChat: (id: string, title: string) => api<ChatEntity>(`/api/vault/chats/${enc(id)}`, json('PATCH', { title })),
  setChatFavorite: (id: string, favorite: boolean) => api<ChatEntity>(`/api/vault/chats/${enc(id)}`, json('PATCH', { favorite })),
  /** Assign/move a Code session to a project folder; root:null returns it to Unsorted. */
  setChatProject: (id: string, project: { root: string | null; name?: string | null }) =>
    api<ChatEntity>(`/api/vault/chats/${enc(id)}`, json('PATCH', { projectRoot: project.root, ...(project.name !== undefined ? { projectName: project.name } : {}) })),
  setChatModel: (id: string, model: { provider: string; model: string; label: string }) =>
    api<ChatEntity>(`/api/vault/chats/${enc(id)}`, json('PATCH', { model })),
  /** Slice 5k.7: create a branch chat from a turn (user edit) or an older reply (retry branch). */
  createBranch: (input: { chatId: string; turnIndex: number; replacementText?: string }) =>
    api<{ chatId: string; title: string; prompt: string }>('/api/ai/chat/branch', json('POST', input)),
  deleteChat: (id: string) => api<{ ok: true }>(`/api/vault/chats/${enc(id)}`, { method: 'DELETE' }),

  // skills (Plugins → Skills)
  listSkills: () => api<{ skills: LocalSkillInfo[] }>('/api/vault/skills'),
  skillLibrary: () => api<{ bundles: LibraryBundleInfo[]; skills: LibrarySkillInfo[] }>('/api/vault/skills/library'),
  skillAction: (body: { action: SkillAction; name?: string; bundle?: string }) =>
    api<SkillActionResponse>('/api/vault/skills', json('POST', body)),
  skillContent: (name: string, file = 'SKILL.md') =>
    api<SkillContentInfo>(`/api/vault/skills/file?name=${encodeURIComponent(name)}&file=${encodeURIComponent(file)}`),

  designAction: (body: { action: DesignAction; slug: string }) =>
    api<{ ok: true; slug: string; systems: DesignSystemInfo[]; library: DesignLibraryInfo[] }>(
      '/api/vault/design',
      json('POST', body),
    ),
  getDesignSystems: () => api<{ systems: DesignSystemInfo[]; library: DesignLibraryInfo[] }>('/api/vault/design'),

  // profiles (Plugins → Profiles + agent profile tools)
  listProfiles: () => api<{ profiles: ProfileInfo[] }>('/api/vault/profiles'),
  profileAction: (body: { action: ProfileAction; slug: string }) =>
    api<{ ok: true; slug: string; profiles: ProfileInfo[] }>('/api/vault/profiles', json('POST', body)),

  // maintenance
  getMaintenance: () => api<MaintenanceState>('/api/vault/maintenance'),
  runMaintenance: (categories: MaintenanceCategoryId[]) =>
    api<{ ok: true; run: MaintenanceRun; audit: MaintenanceAudit; lastRun: MaintenanceRun | null }>(
      '/api/vault/maintenance',
      json('POST', { categories }),
    ),
  rebuildIndex: () => api<{ indexed: number; broken: number }>('/api/vault/rebuild', { method: 'POST' }),
  stats: () => api<VaultStats>('/api/vault/stats'),
  flush: () => api<{ ok: true }>('/api/vault/flush', { method: 'POST' }),

  // multi-vault registry (Settings → System / vault switcher)
  listVaults: () => api<VaultRegistryState>('/api/vaults'),
  addVault: (path: string) => api<VaultRegistryState>('/api/vaults', json('POST', { action: 'add', path })),
  createVault: (path: string) => api<VaultRegistryState>('/api/vaults', json('POST', { action: 'create', path })),
  switchVault: (path: string) => api<VaultRegistryState>('/api/vaults', json('POST', { action: 'switch', path })),
  setDefaultVault: (path: string) => api<VaultRegistryState>('/api/vaults', json('POST', { action: 'set-default', path })),
  removeVault: (path: string) => api<VaultRegistryState>('/api/vaults', json('POST', { action: 'remove', path })),
  deleteVault: (path: string) => api<VaultRegistryState>('/api/vaults', json('POST', { action: 'delete', path })),
  setOpenOnStart: (mode: 'last' | 'default') => api<VaultRegistryState>('/api/vaults', json('POST', { action: 'set-open-on-start', mode })),
  setVaultAgentAccess: (path: string, allowed: boolean) =>
    api<VaultRegistryState>('/api/vaults', json('POST', { action: 'set-agent-access', path, allowed })),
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

/** Window event fired after the vault list or default vault changed (dialogs → Settings / switcher). */
export const VAULTS_CHANGED_EVENT = 'flowr:vaults-changed';

export function notifyVaultsChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(VAULTS_CHANGED_EVENT));
}

/** Activate a vault on the server and reload the app into it. */
export async function switchVaultAndReload(path: string): Promise<void> {
  await vaultClient.switchVault(path);
  if (typeof window !== 'undefined') window.location.reload();
}
