import type { UpdateNotePatch, UpdateTaskPatch, TreeEntry } from '@/lib/vault/repo';
import type { VaultEvent } from '@/lib/vault/watch';
import type { AppState, AppTask, EditorBlock, Entity } from '@/data/store.types';
import type { CanvasUpdatePatch } from '@/lib/vault/canvasFormat';
import { documentFromCanvasFile, scenePatchFromDocument } from '@/lib/canvas/engine/adapter';
import {
  canvasEngineIds,
  getCanvasEngine,
  hydrateCanvasEngine,
  onCanvasEngineChange,
  peekCanvasEngine,
  remapCanvasEngine,
  removeCanvasEngine,
} from '@/lib/canvas/engine/registry';
import { newId } from '@/lib/vault/schemas';
import { useStore } from './store';
import {
  vaultClient,
  subscribeVaultEvents,
  type CanvasEntity,
  type VaultBootstrap,
} from './vaultClient';
import {
  appTaskDiff,
  appTaskToCreateInput,
  applyCanvasBackground,
  buildTaskBody,
  canvasBackgroundOf,
  folderEntityId,
  folderPathForTitle,
  folderPathOf,
  parentPathOf,
  taskToAppTask,
  treeToEntities,
} from './vaultMappers';

/**
 * Vault ↔ store synchronisation (Task 2.3).
 *
 * - `hydrateFromVault()` fills the store from /api/vault (the files are the truth).
 * - `startVaultSync()` subscribes to the store and mirrors every content change
 *   back to the vault API (debounced). It never mutates UI state — it only reads
 *   the store and calls the API — so UI actions keep their original logic.
 * - `startVaultEvents()` applies external file changes (SSE) to the store.
 */

const WRITE_DEBOUNCE_MS = 800;
const SYSTEM_ENTITY_IDS = new Set(['dashboard', 'chat', 'tracker', 'settings', 'brain', 'routines']);

let hydrating = false;
let ownWriteDepth = 0;
let unsubscribeStore: (() => void) | null = null;
let unsubscribeEvents: (() => void) | null = null;
let unsubscribeEngines: (() => void) | null = null;

let prevEntities = new Map<string, Entity>();
let prevTasks = new Map<string, AppTask>();
let prevCanvasFingerprints = new Map<string, string>();

const pending = new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => Promise<void> | void }>();

function logError(context: string, err: unknown): void {
  console.error(`[vaultSync] ${context}:`, err instanceof Error ? err.message : err);
}

function byId(entities: Entity[]): Map<string, Entity> {
  return new Map(entities.map((e) => [e.id, e]));
}

function schedule(key: string, run: () => Promise<void> | void, delay = WRITE_DEBOUNCE_MS): void {
  const existing = pending.get(key);
  if (existing) clearTimeout(existing.timer);
  // always call the newest closure, so a flush sees the live store state
  const timer = setTimeout(() => {
    pending.delete(key);
    Promise.resolve()
      .then(run)
      .catch((err) => logError(key, err));
  }, delay);
  pending.set(key, { timer, run });
}

function cancel(key: string): void {
  const p = pending.get(key);
  if (p) {
    clearTimeout(p.timer);
    pending.delete(key);
  }
}

// ───────────────────────────── hydration ─────────────────────────────

function resetSnapshots(): void {
  const state = useStore.getState();
  prevEntities = new Map(state.entities.map((e) => [e.id, e]));
  prevTasks = new Map(state.tasks.map((t) => [t.id, t]));
  prevCanvasFingerprints = new Map();
}

type StorePatch = Partial<AppState> | ((state: AppState) => Partial<AppState>);

function setStoreQuietly(patch: StorePatch): void {
  ownWriteDepth++;
  try {
    useStore.setState(patch as Partial<AppState>);
  } finally {
    ownWriteDepth--;
  }
}

/**
 * Load the vault into the store. Safe to call again after initialisation.
 * Returns the bootstrap payload so callers (first-run wizard) can inspect `vault.exists`.
 */
export async function hydrateFromVault(): Promise<VaultBootstrap> {
  const boot = await vaultClient.bootstrap();
  hydrating = true;
  try {
    if (!boot.vault.exists || !boot.config) {
      useStore.setState({ vaultInfo: boot.vault, vaultReady: true });
      resetSnapshots();
      return boot;
    }

    const entities = treeToEntities(boot.tree);
    const tasks = boot.tasks.map(taskToAppTask);

    // note bodies: the tree only carries titles — fetch each note's blocks
    const notes = entities.filter((e) => e.type === 'note');
    const noteDocs = await Promise.all(notes.map((n) => vaultClient.getNote(n.id).catch(() => null)));
    noteDocs.forEach((note, i) => {
      if (!note) return;
      const idx = entities.findIndex((e) => e.id === notes[i].id);
      if (idx !== -1) {
        entities[idx] = { ...entities[idx], content: note.blocks, markdown: note.markdown, tags: note.tags, icon: note.icon, title: note.title };
      }
    });

    // canvas documents → per-canvas engine stores (v2 files; legacy v1 files are upgraded by parseCanvas)
    const canvases = entities.filter((e) => e.type === 'canvas');
    const scenes = await Promise.all(canvases.map((c) => vaultClient.getCanvas(c.id).catch(() => null)));
    const liveCanvasIds = new Set<string>();
    scenes.forEach((scene, i) => {
      const ent = canvases[i];
      if (!scene) return;
      const idx = entities.findIndex((e) => e.id === ent.id);
      if (idx !== -1) entities[idx] = applyCanvasBackground(ent, scene.background);
      const engine = hydrateCanvasEngine(documentFromCanvasFile(scene));
      liveCanvasIds.add(ent.id);
      prevCanvasFingerprints.set(ent.id, JSON.stringify(scenePatchFromDocument(engine.getState().toDocument())));
    });
    for (const existing of canvasEngineIds()) {
      if (!liveCanvasIds.has(existing)) removeCanvasEngine(existing);
    }

    const current = useStore.getState();
    const idSet = new Set(entities.map((e) => e.id));
    const validSelection = (id: string | null): string | null =>
      id && (idSet.has(id) || SYSTEM_ENTITY_IDS.has(id)) ? id : null;
    const openTabIds = current.openTabIds.filter((id) => idSet.has(id) || SYSTEM_ENTITY_IDS.has(id));
    const activeTabId = validSelection(current.activeTabId) ?? 'dashboard';
    const activeEntityId = validSelection(current.activeEntityId) ?? activeTabId;
    const nextLeft = validSelection(current.splitViewLeftId);
    const nextRight = validSelection(current.splitViewRightId);
    // Keep an active split across re-hydrates: the chat store re-hydrates after every reply, and
    // forcing splitViewActive off here closed the side pane the moment the agent finished. A vault
    // switch still drops it — the old column ids are no longer valid, so keepSplit is false.
    const keepSplit = current.splitViewActive && (nextLeft !== null || nextRight !== null);

    useStore.setState({
      entities,
      tasks,
      vaultInfo: boot.vault,
      vaultReady: true,
      favoriteIds: current.favoriteIds.filter((id) => idSet.has(id)),
      recentEntityIds: current.recentEntityIds.filter((id) => idSet.has(id)),
      openTabIds,
      activeTabId,
      activeEntityId,
      splitViewActive: keepSplit,
      splitViewLeftId: nextLeft,
      splitViewRightId: nextRight,
    });
    resetSnapshots();
    return boot;
  } finally {
    hydrating = false;
  }
}

// ───────────────────────────── store → vault ─────────────────────────────

// notes/canvases/tasks created by legacy UI actions may carry generateId() ids
// ("e<ts>_<n>"); the file format wants n_/c_/t_ + 8 hex, so a create with a
// foreign id writes the vault id and renames the in-store entity to match.
const vaultIdFor = (prefix: 'n' | 'c' | 't', id: string): string =>
  new RegExp(`^${prefix}_[0-9a-f]{8}$`).test(id) ? id : newId(prefix);

function remapEntityId(oldId: string, nextId: string): void {
  remapCanvasEngine(oldId, nextId);
  const swap = (id: string | null): string | null => (id === oldId ? nextId : id);
  setStoreQuietly((s) => ({
    entities: s.entities.map((e) => ({
      ...e,
      id: e.id === oldId ? nextId : e.id,
      parentId: e.parentId === oldId ? nextId : e.parentId,
    })),
    openTabIds: s.openTabIds.map((t) => (t === oldId ? nextId : t)),
    activeTabId: swap(s.activeTabId),
    activeEntityId: swap(s.activeEntityId),
    splitViewLeftId: swap(s.splitViewLeftId),
    splitViewRightId: swap(s.splitViewRightId),
    favoriteIds: s.favoriteIds.map((f) => (f === oldId ? nextId : f)),
    recentEntityIds: s.recentEntityIds.map((r) => (r === oldId ? nextId : r)),
  }));
}

function remapTaskId(oldId: string, nextId: string): void {
  setStoreQuietly((s) => ({
    tasks: s.tasks.map((t) => (t.id === oldId ? { ...t, id: nextId } : t)),
    // Keep the open inspector pointing at the same task — otherwise the panel keeps
    // thinking it is a new draft and re-creates the task on every keystroke.
    ...(s.activeTaskId === oldId ? { activeTaskId: nextId } : {}),
    selectedTaskIds: s.selectedTaskIds.map((id) => (id === oldId ? nextId : id)),
  }));
}

function applyPathToEntity(id: string, path: string): void {
  if (useStore.getState().entities.find((e) => e.id === id)?.filePath === path) return;
  setStoreQuietly((s) => ({
    entities: s.entities.map((e) => (e.id === id ? { ...e, filePath: path } : e)),
  }));
}

function notePatchBetween(e: Entity, prev: Entity): UpdateNotePatch {
  const patch: UpdateNotePatch = {};
  if (e.title !== prev.title) patch.title = e.title;
  if (e.markdown !== prev.markdown) {
    patch.markdown = e.markdown ?? '';
  } else if (e.content !== prev.content && JSON.stringify(e.content ?? []) !== JSON.stringify(prev.content ?? [])) {
    patch.blocks = e.content ?? [];
  }
  const tags = (e.tags ?? []).filter((t) => t && t.trim());
  const prevTags = (prev.tags ?? []).filter((t) => t && t.trim());
  if (e.tags !== prev.tags && JSON.stringify(tags) !== JSON.stringify(prevTags)) patch.tags = tags;
  if ((e.icon ?? null) !== (prev.icon ?? null)) patch.icon = e.icon ?? '';
  return patch;
}

/**
 * Called by the solid-page editor after its direct raw-Markdown PATCH succeeds:
 * update the store + vaultSync snapshot for the body only, leaving title/tags
 * metadata diffs for the normal store-to-vault mirror to flush.
 */
export function recordNoteWrite(
  id: string,
  note: { markdown: string; blocks?: EditorBlock[]; path?: string },
): void {
  const current = useStore.getState().entities.find((e) => e.id === id);
  if (!current) return;
  const nextEntity: Entity = {
    ...current,
    markdown: note.markdown,
    ...(note.blocks !== undefined ? { content: note.blocks } : {}),
    ...(note.path ? { filePath: note.path } : {}),
    lastModified: Date.now(),
  };
  setStoreQuietly((s) => ({
    entities: s.entities.map((e) => (e.id === id ? nextEntity : e)),
    lastSaved: Date.now(),
  }));
  const prev = prevEntities.get(id) ?? current;
  prevEntities.set(id, {
    ...prev,
    markdown: note.markdown,
    ...(note.blocks !== undefined ? { content: note.blocks } : {}),
    ...(note.path ? { filePath: note.path } : {}),
  });
}

async function flushNote(id: string): Promise<void> {
  const state = useStore.getState();
  const e = state.entities.find((x) => x.id === id);
  const prev = prevEntities.get(id);
  if (!e || !prev || e.type !== 'note') return;
  const patch = notePatchBetween(e, prev);
  if (Object.keys(patch).length === 0) {
    prevEntities.set(id, e);
    return;
  }
  const res = await vaultClient.updateNote(id, patch);
  applyPathToEntity(id, res.path);
  let sent: Entity = { ...e, filePath: res.path };
  // Metadata-only PATCHes return the same body; legacy block edits may have
  // normalized Markdown server-side — keep the store's raw body in step with it.
  if (res.markdown !== undefined && res.markdown !== e.markdown) {
    const synced: Entity = {
      ...e,
      filePath: res.path,
      markdown: res.markdown,
      ...(res.blocks !== undefined ? { content: res.blocks } : {}),
    };
    sent = synced;
    setStoreQuietly((s) => ({
      entities: s.entities.map((x) => (x.id === id ? synced : x)),
    }));
  }
  prevEntities.set(id, sent);
  // edits made while the request was in flight are written on the next pass
  const latest = useStore.getState().entities.find((x) => x.id === id);
  if (latest && Object.keys(notePatchBetween(latest, sent)).length > 0) {
    schedule(`note:${id}`, () => flushNote(id));
  }
}

async function flushCanvas(id: string): Promise<void> {
  const state = useStore.getState();
  const e = state.entities.find((x) => x.id === id);
  const prev = prevEntities.get(id);
  if (!e || !prev || e.type !== 'canvas') return;
  const patch: CanvasUpdatePatch = {};
  if (e.title !== prev.title) patch.title = e.title;
  if (JSON.stringify(canvasBackgroundOf(e)) !== JSON.stringify(canvasBackgroundOf(prev))) {
    patch.background = canvasBackgroundOf(e);
  }
  const engine = peekCanvasEngine(id);
  const flushedRevision = engine ? engine.getState().revision : 0;
  const scene = engine ? scenePatchFromDocument(engine.getState().toDocument()) : null;
  const fp = scene ? JSON.stringify(scene) : (prevCanvasFingerprints.get(id) ?? '');
  if (scene && prevCanvasFingerprints.get(id) !== fp) {
    patch.pages = scene.pages;
    patch.activePageId = scene.activePageId;
    patch.camera = scene.camera;
  }
  if (Object.keys(patch).length === 0) {
    prevEntities.set(id, e);
    return;
  }
  let res: Awaited<ReturnType<typeof vaultClient.updateCanvas>>;
  try {
    res = await vaultClient.updateCanvas(id, patch);
  } catch (err) {
    // Transient failure (server restart, index rebuild, offline): retry with backoff instead of
    // dropping the change — otherwise the engine's save dot sticks on "saving" forever.
    const msg = String(err instanceof Error ? err.message : err);
    if (!/not found/i.test(msg) && !/\b404\b/.test(msg)) {
      schedule(`canvas:${id}`, () => flushCanvas(id), 2500);
    }
    throw err;
  }
  applyPathToEntity(id, res.path);
  prevCanvasFingerprints.set(id, fp);
  prevEntities.set(id, { ...e, filePath: res.path });
  if (engine && patch.pages) engine.getState().setSavedRevision(flushedRevision);
  // Edited again while the write was in flight → schedule another flush.
  const live = peekCanvasEngine(id);
  if (live && JSON.stringify(scenePatchFromDocument(live.getState().toDocument())) !== fp) {
    schedule(`canvas:${id}`, () => flushCanvas(id));
  }
}

async function flushTask(id: string): Promise<void> {
  const state = useStore.getState();
  const t = state.tasks.find((x) => x.id === id);
  const prev = prevTasks.get(id);
  if (!t || !prev) return;
  const patch = appTaskDiff(t, prev);
  if (Object.keys(patch).length === 0) {
    prevTasks.set(id, t);
    return;
  }
  await vaultClient.updateTask(id, patch as UpdateTaskPatch);
  prevTasks.set(id, t);
  const latest = useStore.getState().tasks.find((x) => x.id === id);
  if (latest && Object.keys(appTaskDiff(latest, t)).length > 0) schedule(`task:${id}`, () => flushTask(id));
}

async function createEntityInVault(e: Entity, entitiesById: Map<string, Entity>): Promise<void> {
  if (e.type === 'note') {
    const vaultId = vaultIdFor('n', e.id);
    const res = await vaultClient.createNote({
      id: vaultId,
      title: e.title || 'Untitled',
      parentPath: parentPathOf(e, entitiesById),
      blocks: e.content ?? [],
      tags: (e.tags ?? []).filter((t) => t && t.trim()),
      icon: e.icon,
    });
    if (vaultId !== e.id) {
      remapEntityId(e.id, vaultId);
      prevEntities.delete(e.id);
    }
    applyPathToEntity(vaultId, res.path);
    prevEntities.set(vaultId, { ...e, id: vaultId, filePath: res.path });
  } else if (e.type === 'canvas') {
    const vaultId = vaultIdFor('c', e.id);
    const res = await vaultClient.createCanvas({ id: vaultId, title: e.title || 'Untitled', parentPath: parentPathOf(e, entitiesById) });
    if (vaultId !== e.id) {
      remapEntityId(e.id, vaultId);
      prevEntities.delete(e.id);
      prevCanvasFingerprints.delete(e.id);
    }
    applyPathToEntity(vaultId, res.path);
    prevEntities.set(vaultId, { ...e, id: vaultId, filePath: res.path });
    const engine = getCanvasEngine(vaultId);
    if (engine.getState().blocks.length === 0) engine.getState().hydrate(documentFromCanvasFile(res));
    prevCanvasFingerprints.set(vaultId, JSON.stringify(scenePatchFromDocument(engine.getState().toDocument())));
  }
}

async function deleteEntityInVault(e: Entity, deletedFolders: string[]): Promise<void> {
  if (e.filePath && deletedFolders.some((f) => e.filePath === f || e.filePath!.startsWith(`${f}/`))) return; // covered by folder delete
  if (e.type === 'note' || e.type === 'canvas') {
    if (!e.filePath) return; // never reached the disk
    if (e.type === 'note') await vaultClient.deleteEntity(e.id);
    else await vaultClient.deleteCanvas(e.id);
  } else if (e.type === 'folder' && e.filePath?.startsWith('notes/')) {
    deletedFolders.push(e.filePath);
    await vaultClient.deleteEntity(e.filePath);
  }
}

function applyFolderRename(folderId: string, from: string, to: string): void {
  void folderId;
  const state = useStore.getState();
  const changed: Entity[] = [];
  const entities = state.entities.map((e) => {
    const p = e.filePath;
    if (p && (p === from || p.startsWith(`${from}/`))) {
      const next = { ...e, filePath: to + p.slice(from.length) };
      changed.push(next);
      return next;
    }
    return e;
  });
  if (changed.length) setStoreQuietly({ entities });
  for (const c of changed) prevEntities.set(c.id, c);
}

/** A group/workspace was renamed (or moved): rename its folder on disk to match. */
function syncFolderEntity(e: Entity, prev: Entity, entitiesById: Map<string, Entity>): void {
  const prevPath = prev.filePath;
  if (!prevPath) {
    prevEntities.set(e.id, e);
    return;
  }
  // The folder dir is being created (or was just created) — keep its known path in the snapshot.
  if (!e.filePath) {
    prevEntities.set(e.id, { ...e, filePath: prevPath });
    return;
  }
  if (e.title === prev.title && e.parentId === prev.parentId) {
    prevEntities.set(e.id, e);
    return;
  }
  const desired = folderPathForTitle(e, entitiesById);
  if (desired === prevPath) {
    prevEntities.set(e.id, e);
    return;
  }
  prevEntities.set(e.id, { ...e, filePath: desired });
  void vaultClient
    .renameFolder(prevPath, desired)
    .then((res) => applyFolderRename(e.id, prevPath, res.path))
    .catch((err) => {
      logError(`rename folder ${e.id}`, err);
      const current = useStore.getState().entities.find((x) => x.id === e.id);
      prevEntities.set(e.id, { ...(current ?? e), filePath: prevPath });
    });
}

function diffEntities(entities: Entity[]): void {
  const entitiesById = byId(entities);
  const currentIds = new Set<string>();

  for (const e of entities) {
    currentIds.add(e.id);
    const prev = prevEntities.get(e.id);
    if (!prev) {
      if (e.type === 'folder') {
        // New group/workspace → real directory on disk so Explorer/Finder mirrors the sidebar.
        const desired = folderPathOf(e, entitiesById);
        prevEntities.set(e.id, { ...e, filePath: desired });
        void vaultClient
          .createFolder(desired)
          .then(() => applyPathToEntity(e.id, desired))
          .catch((err) => {
            logError(`create folder ${e.id}`, err);
            prevEntities.set(e.id, e);
          });
        continue;
      }
      prevEntities.set(e.id, e);
      if (e.type === 'note' || e.type === 'canvas') {
        void createEntityInVault(e, entitiesById).catch((err) => logError(`create ${e.id}`, err));
      }
      continue;
    }
    if (prev === e) continue;
    if (e.type === 'note') {
      if (Object.keys(notePatchBetween(e, prev)).length > 0) schedule(`note:${e.id}`, () => flushNote(e.id));
      else prevEntities.set(e.id, e);
    } else if (e.type === 'canvas') {
      const bgChanged = JSON.stringify(canvasBackgroundOf(e)) !== JSON.stringify(canvasBackgroundOf(prev));
      if (e.title !== prev.title || bgChanged) schedule(`canvas:${e.id}`, () => flushCanvas(e.id));
      else prevEntities.set(e.id, e);
    } else if (e.type === 'folder') {
      syncFolderEntity(e, prev, entitiesById);
    } else {
      prevEntities.set(e.id, e);
    }
  }

  // removed entities (folders first, deepest path last so a folder delete covers its children)
  const removed = [...prevEntities.values()].filter((p) => !currentIds.has(p.id));
  if (!removed.length) return;
  removed.sort((a, b) => (a.filePath ?? '').length - (b.filePath ?? '').length);
  const deletedFolders: string[] = [];
  for (const p of removed) {
    prevEntities.delete(p.id);
    cancel(`note:${p.id}`);
    cancel(`canvas:${p.id}`);
    prevCanvasFingerprints.delete(p.id);
    void deleteEntityInVault(p, deletedFolders).catch((err) => logError(`delete ${p.id}`, err));
  }
}

function diffTasks(tasks: AppTask[]): void {
  const currentIds = new Set<string>();
  for (const t of tasks) {
    currentIds.add(t.id);
    const prev = prevTasks.get(t.id);
    if (!prev) {
      prevTasks.set(t.id, t);
      const vaultId = vaultIdFor('t', t.id);
      void vaultClient
        .createTask(appTaskToCreateInput(t, vaultId))
        .then(() => {
          if (vaultId !== t.id) {
            remapTaskId(t.id, vaultId);
            const latest = useStore.getState().tasks.find((x) => x.id === vaultId);
            prevTasks.delete(t.id);
            prevTasks.set(vaultId, latest ?? { ...t, id: vaultId });
          }
        })
        .catch((err) => logError(`create task ${t.id}`, err));
      continue;
    }
    if (prev === t) continue;
    if (Object.keys(appTaskDiff(t, prev)).length > 0) schedule(`task:${t.id}`, () => flushTask(t.id));
    else prevTasks.set(t.id, t);
  }
  for (const [id, p] of [...prevTasks]) {
    if (currentIds.has(id)) continue;
    prevTasks.delete(id);
    cancel(`task:${id}`);
    if (p.description || p.subtasks?.length) {
      // tasks that were only in memory never reached disk — nothing to delete
    }
    void vaultClient.deleteTask(id).catch(() => {
      // already gone from the vault (e.g. task created and deleted before the create landed)
    });
  }
}

function diffState(): void {
  const state = useStore.getState();
  diffEntities(state.entities);
  diffTasks(state.tasks);
}

/** Mirror every store content change back to the vault. Returns a stop function. */
export function startVaultSync(): () => void {
  unsubscribeStore?.();
  resetSnapshots();
  unsubscribeStore = useStore.subscribe(() => {
    if (hydrating || ownWriteDepth > 0) return;
    diffState();
  });
  unsubscribeEngines?.();
  unsubscribeEngines = onCanvasEngineChange((id) => {
    const state = useStore.getState();
    if (!state.entities.some((e) => e.id === id && e.type === 'canvas')) return;
    schedule(`canvas:${id}`, () => flushCanvas(id), 400);
  });
  return () => {
    unsubscribeStore?.();
    unsubscribeStore = null;
    unsubscribeEngines?.();
    unsubscribeEngines = null;
    for (const p of pending.values()) clearTimeout(p.timer);
    pending.clear();
  };
}

// ───────────────────────────── vault → store (SSE) ─────────────────────────────

function applyRemoteEntity(next: Entity, parentPath: string | null): void {
  setStoreQuietly((s) => {
    const existing = s.entities.find((e) => e.id === next.id);
    if (existing) {
      if (existing.filePath !== next.filePath) {
        // path changed (external rename/move) — update in place
      }
      return { entities: s.entities.map((e) => (e.id === next.id ? { ...e, ...next } : e)) };
    }
    // new entity from disk — make sure its ancestor folders exist as folder entities
    const extra: Entity[] = [];
    if (parentPath && parentPath !== 'notes') {
      const segs = parentPath.split('/').slice(1); // drop "notes"
      let acc = 'notes';
      for (let i = 0; i < segs.length; i++) {
        acc = `${acc}/${segs[i]}`;
        const fid = folderEntityId(acc);
        if (s.entities.some((e) => e.id === fid) || extra.some((e) => e.id === fid)) continue;
        extra.push({
          id: fid,
          title: segs[i],
          type: 'folder',
          parentId: i === 0 ? null : folderEntityId(acc.split('/').slice(0, -1).join('/')),
          lastModified: Date.now(),
          pairedEntityId: null,
          syncMode: 'local-only',
          filePath: acc,
        });
      }
    }
    return { entities: [...s.entities, ...extra, next] };
  });
  prevEntities.set(next.id, next);
}

function notifyWindowEvent(name: string): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(name));
}

async function handleFileChanged(e: Extract<VaultEvent, { type: 'file_changed' }>): Promise<void> {
  const kind = 'kind' in e ? e.kind : null;
  if (kind === 'memory' || e.path.startsWith('memories/')) {
    notifyWindowEvent('flowr:memory-updated');
    return;
  }
  if (kind === 'brain' || e.path.startsWith('brain/')) {
    notifyWindowEvent('flowr:brain-updated');
    return;
  }
  if (kind === 'page') {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('flowr:page-updated', { detail: { id: e.id } }));
    }
    return;
  }
  if (kind === 'note' && e.id) {
    const note = await vaultClient.getNote(e.id).catch(() => null);
    if (!note) return;
    const base: Entity = {
      id: note.id,
      title: note.title,
      type: 'note',
      parentId: parentPathId(note.path),
      lastModified: Date.parse(note.updated) || Date.now(),
      icon: note.icon,
      tags: note.tags,
      content: note.blocks,
      markdown: note.markdown,
      pairedEntityId: null,
      syncMode: 'local-only',
      filePath: note.path,
    };
    applyRemoteEntity(base, parentDir(note.path));
  } else if (kind === 'canvas' && e.id) {
    const c = await vaultClient.getCanvas(e.id).catch(() => null);
    if (!c) return;
    const base: Entity = {
      id: c.id,
      title: c.title,
      type: 'canvas',
      parentId: parentPathId(c.path),
      lastModified: Date.now(),
      pairedEntityId: null,
      syncMode: 'local-only',
      filePath: c.path,
    };
    const ent = applyCanvasBackground(base, c.background);
    applyRemoteEntity(ent, parentDir(c.path));
    // S8.3: an external write (the design agent's tools) must never clobber unsaved local edits
    // inside the flush debounce. A dirty engine keeps its state; the board shows a notice with
    // a manual reload instead. A clean engine rehydrates from the file as before.
    const liveEngine = peekCanvasEngine(c.id);
    const live = liveEngine?.getState();
    if (liveEngine && live && live.hydrated && live.revision !== live.savedRevision) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('flowr:canvas-remote-dirty', { detail: { id: c.id, title: c.title } }));
      }
      return;
    }
    const engine = hydrateCanvasEngine(documentFromCanvasFile(c));
    prevCanvasFingerprints.set(c.id, JSON.stringify(scenePatchFromDocument(engine.getState().toDocument())));
  } else if (kind === 'task' && e.id) {
    const t = await vaultClient.getTask(e.id).catch(() => null);
    if (!t) return;
    const mapped = taskToAppTask(t);
    setStoreQuietly((s) => {
      const exists = s.tasks.some((x) => x.id === mapped.id);
      return { tasks: exists ? s.tasks.map((x) => (x.id === mapped.id ? mapped : x)) : [...s.tasks, mapped] };
    });
    prevTasks.set(mapped.id, mapped);
  }
}

function parentDir(rel: string): string | null {
  const i = rel.lastIndexOf('/');
  return i === -1 ? null : rel.slice(0, i);
}

function parentPathId(rel: string): string | null {
  const dir = parentDir(rel);
  if (!dir || dir === 'notes') return null;
  return folderEntityId(dir);
}

function handleFileRemoved(e: Extract<VaultEvent, { type: 'file_removed' }>): void {
  const { path, id, kind } = e;
  if (kind === 'memory' || path.startsWith('memories/')) {
    notifyWindowEvent('flowr:memory-updated');
    return;
  }
  if (kind === 'brain' || path.startsWith('brain/')) {
    notifyWindowEvent('flowr:brain-updated');
    return;
  }
  if (kind === 'task' || (path.startsWith('tasks/') && path.endsWith('.md'))) {
    const slug = (path.split('/').pop() ?? '').replace(/\.md$/, '');
    const matchTask = (t: AppTask) => (!!id && t.id === id) || t.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') === slug;
    const state = useStore.getState();
    const removedTaskIds = new Set(state.tasks.filter(matchTask).map((t) => t.id));
    if (id) removedTaskIds.add(id);
    for (const tid of removedTaskIds) {
      cancel(`task:${tid}`);
      prevTasks.delete(tid);
    }
    setStoreQuietly((s) => ({
      tasks: s.tasks.filter((t) => !removedTaskIds.has(t.id)),
      selectedTaskIds: s.selectedTaskIds.filter((tid) => !removedTaskIds.has(tid)),
      activeTaskId: s.activeTaskId && removedTaskIds.has(s.activeTaskId) ? null : s.activeTaskId,
      taskContextMenu: s.taskContextMenu && removedTaskIds.has(s.taskContextMenu.taskId) ? null : s.taskContextMenu,
    }));
    return;
  }
  const state = useStore.getState();
  const removed = state.entities.filter(
    (ent) => ent.filePath === path || (!!id && ent.id === id) || (!!ent.filePath && ent.filePath.startsWith(`${path}/`)),
  );
  const removedIds = new Set(removed.map((ent) => ent.id));
  if (id) removedIds.add(id);
  for (const rid of removedIds) {
    cancel(`note:${rid}`);
    cancel(`canvas:${rid}`);
    prevEntities.delete(rid);
    prevCanvasFingerprints.delete(rid);
    removeCanvasEngine(rid);
  }
  // Any removed page that is currently open (tab, active view or split column) becomes a tombstone
  // so the workspace shows "This page was deleted" instead of a generic empty state.
  const openIds = new Set(
    [
      state.activeEntityId,
      state.activeTabId,
      state.splitViewLeftId,
      state.splitViewRightId,
    ].filter((v): v is string => !!v),
  );
  const tombstones = removed.filter(
    (ent) => openIds.has(ent.id) && (ent.type === 'note' || ent.type === 'canvas' || ent.type === 'folder'),
  );
  setStoreQuietly((s) => {
    const deletedPages = { ...s.deletedPages };
    for (const ent of tombstones) {
      deletedPages[ent.id] = { id: ent.id, title: ent.title, type: ent.type, ...(ent.filePath ? { path: ent.filePath } : {}) };
    }
    const removedActive = state.activeEntityId && removedIds.has(state.activeEntityId) && tombstoneIds(tombstones).has(state.activeEntityId);
    return {
      entities: s.entities.filter((ent) => !removedIds.has(ent.id) && ent.filePath !== path && !(ent.filePath && ent.filePath.startsWith(`${path}/`))),
      favoriteIds: s.favoriteIds.filter((fid) => !removedIds.has(fid)),
      recentEntityIds: s.recentEntityIds.filter((rid) => !removedIds.has(rid)),
      openTabIds: removedActive ? s.openTabIds : s.openTabIds.filter((tid) => !removedIds.has(tid)),
      deletedPages,
    };
  });
}

function tombstoneIds(list: Entity[]): Set<string> {
  return new Set(list.map((ent) => ent.id));
}

/**
 * Apply external vault changes (SSE) to the store. `onBroken` is called when a
 * file on disk fails to parse (surface it as a toast).
 */
export function startVaultEvents(
  opts: {
    onBroken?: (message: string, path: string) => void;
    /** Chat markdown files live in chatStore (not the entity store) — forward their events there. */
    onChatFileEvent?: (e: Extract<VaultEvent, { type: 'file_changed' | 'file_removed' }>) => void;
  } = {},
): () => void {
  unsubscribeEvents?.();
  unsubscribeEvents = subscribeVaultEvents((e) => {
    if (hydrating) return;
    if (e.type === 'file_broken') {
      opts.onBroken?.(e.error, e.path);
      return;
    }
    if ((e.type === 'file_removed' || e.type === 'file_changed') && e.path.startsWith('chats/') && e.path.endsWith('.md')) {
      opts.onChatFileEvent?.(e);
      return;
    }
    if (e.type === 'file_removed') {
      handleFileRemoved(e);
      return;
    }
    void handleFileChanged(e).catch((err) => logError('event', err));
  });
  return () => {
    unsubscribeEvents?.();
    unsubscribeEvents = null;
  };
}

/** Force-reload a canvas engine from its vault file (the "board changed on disk" notice's Reload button). */
export async function reloadCanvasFromVault(id: string): Promise<boolean> {
  const c = await vaultClient.getCanvas(id).catch(() => null);
  if (!c) return false;
  const engine = hydrateCanvasEngine(documentFromCanvasFile(c));
  prevCanvasFingerprints.set(c.id, JSON.stringify(scenePatchFromDocument(engine.getState().toDocument())));
  const ent = useStore.getState().entities.find((x) => x.id === id);
  if (ent) prevEntities.set(id, { ...ent });
  return true;
}

/** Flush pending debounced writes right now (used before closing the window). */
export async function flushVaultSync(): Promise<void> {
  const runs = [...pending.entries()];
  for (const [key, p] of runs) {
    clearTimeout(p.timer);
    pending.delete(key);
    try {
      await p.run();
    } catch (err) {
      logError(key, err);
    }
  }
}

export { buildTaskBody, folderPathOf };
export type { CanvasEntity, TreeEntry };