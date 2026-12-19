import type { TreeEntry } from '@/lib/vault/repo';
import type { TaskEntity } from '@/lib/vault/repo';
import type { CanvasFile } from '@/lib/vault/canvasFormat';
import type { AppTask, EditorBlock, Entity, Space, SubTask } from '@/data/store.types';
import type { CanvasEntity } from './vaultClient';
import { slugify } from '@/lib/vault/schemas';

/**
 * Pure mappers between vault files (TreeEntry / TaskEntity / CanvasEntity) and
 * the store's shapes (Entity / AppTask / EditorBlock). No I/O in here.
 */

export const VAULT_SPACE_ID = 'vault';

export const VAULT_SPACE: Space = {
  id: VAULT_SPACE_ID,
  name: 'Vault',
  type: 'personal',
  ownerId: null,
  createdAt: 0,
  lastModified: 0,
  syncMode: 'local-only',
  isDefault: true,
};

export const folderEntityId = (path: string) => `folder:${path}`;

function parentIdForVaultParent(parent: string | null): string | null {
  // "notes" itself is the root container, not an entity
  if (!parent || parent === 'notes') return null;
  return folderEntityId(parent);
}

/** Vault tree → sidebar entities. Top-level folders become `workspace` entities. */
export function treeToEntities(tree: TreeEntry[], now: number = Date.now()): Entity[] {
  const base = {
    pairedEntityId: null,
    syncMode: 'local-only' as const,
    spaceId: VAULT_SPACE_ID,
    lastModified: now,
  };
  const out: Entity[] = [];
  let order = 0;
  for (const t of tree) {
    if (t.kind === 'folder') {
      const isWorkspace = t.parent === 'notes' || !t.parent;
      out.push({
        ...base,
        id: folderEntityId(t.path),
        title: t.title,
        type: isWorkspace ? 'workspace' : 'folder',
        parentId: parentIdForVaultParent(t.parent),
        sortOrder: order++,
        filePath: t.path,
      });
    } else if (t.kind === 'note') {
      out.push({
        ...base,
        id: t.id ?? `note:${t.path}`,
        title: t.title,
        type: 'note',
        parentId: parentIdForVaultParent(t.parent),
        sortOrder: order++,
        content: [],
        filePath: t.path,
      });
    } else {
      out.push({
        ...base,
        id: t.id ?? `canvas:${t.path}`,
        title: t.title,
        type: 'canvas',
        parentId: parentIdForVaultParent(t.parent),
        sortOrder: order++,
        filePath: t.path,
      });
    }
  }
  return out;
}

/** Vault folder path (notes/…) for an entity's parent — where a new file goes. */
export function parentPathOf(entity: Pick<Entity, 'parentId'>, byId: Map<string, Entity>): string {
  const chain: Entity[] = [];
  let cur = entity.parentId ? byId.get(entity.parentId) : undefined;
  while (cur) {
    chain.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  const isFolderish = (e: Entity) => e.type === 'folder' || e.type === 'workspace';
  // nearest ancestor with a known vault path wins; deeper folder entities are slugged below it
  for (let i = chain.length - 1; i >= 0; i--) {
    const a = chain[i];
    if (isFolderish(a) && a.filePath) {
      const nested = chain.slice(i + 1).filter(isFolderish).map((x) => slugify(x.title));
      return [a.filePath, ...nested].join('/');
    }
  }
  const segs = chain.filter(isFolderish).map((x) => slugify(x.title));
  return segs.length ? `notes/${segs.join('/')}` : 'notes';
}

/** Vault folder path for a folder/workspace entity itself. */
export function folderPathOf(entity: Entity, byId: Map<string, Entity>): string {
  if (entity.filePath) return entity.filePath;
  return `${parentPathOf(entity, byId)}/${slugify(entity.title || 'folder')}`;
}

/** Disk path a folder/workspace should have for its current title + parent (ignores its own stale filePath). */
export function folderPathForTitle(entity: Pick<Entity, 'parentId' | 'title'>, byId: Map<string, Entity>): string {
  return `${parentPathOf(entity, byId)}/${slugify(entity.title || 'folder')}`;
}

export function applyCanvasBackground(entity: Entity, background: CanvasFile['background']): Entity {
  const next: Entity = { ...entity };
  if (background.color !== undefined) next.canvasBgColor = background.color;
  if (background.opacity !== undefined) next.canvasBgOpacity = background.opacity;
  if (background.pattern !== undefined) next.canvasPattern = background.pattern;
  if (background.patternOpacity !== undefined) next.canvasPatternOpacity = background.patternOpacity;
  if (background.patternColor !== undefined) next.canvasPatternColor = background.patternColor;
  return next;
}

export function canvasBackgroundOf(entity: Entity): CanvasFile['background'] {
  const bg: CanvasFile['background'] = {};
  if (entity.canvasBgColor !== undefined) bg.color = entity.canvasBgColor;
  if (entity.canvasBgOpacity !== undefined) bg.opacity = entity.canvasBgOpacity;
  if (entity.canvasPattern !== undefined) bg.pattern = entity.canvasPattern;
  if (entity.canvasPatternOpacity !== undefined) bg.patternOpacity = entity.canvasPatternOpacity;
  if (entity.canvasPatternColor !== undefined) bg.patternColor = entity.canvasPatternColor;
  return bg;
}

/** Excalidraw-style opaque elements → store canvas blocks (canvasId tags them to their canvas). */
export function sceneToBlocks(entityId: string, elements: Record<string, unknown>[]): EditorBlock[] {
  return elements.map((el) => ({ ...el, canvasId: entityId }) as unknown as EditorBlock);
}

/** Store canvas blocks → vault elements (canvasId is the file link, not scene data). */
export function blocksToElements(blocks: EditorBlock[]): Record<string, unknown>[] {
  return blocks.map((b) => {
    const { canvasId: _canvasId, ...rest } = b as unknown as Record<string, unknown>;
    return rest;
  });
}

export function canvasEntityToStoreEntity(c: CanvasEntity, base: Entity): Entity {
  return applyCanvasBackground(base, c.background);
}

// ───────────────────────────── tasks ─────────────────────────────

const CHECK_RE = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/;

function smallHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Markdown task body → prose description + checklist subtasks. */
export function parseTaskBody(body: string): { description: string; subtasks: SubTask[] } {
  const desc: string[] = [];
  const subtasks: SubTask[] = [];
  let idx = 0;
  for (const line of body.replace(/\r\n/g, '\n').split('\n')) {
    const m = CHECK_RE.exec(line);
    if (m) {
      const text = m[2].trim();
      subtasks.push({ id: `st_${idx++}_${smallHash(text)}`, text, completed: m[1].toLowerCase() === 'x' });
    } else desc.push(line);
  }
  return { description: desc.join('\n').trim(), subtasks };
}

/** Prose description + checklist subtasks → markdown task body. */
export function buildTaskBody(t: Pick<AppTask, 'description' | 'note' | 'subtasks'>): string {
  const parts: string[] = [];
  const desc = (t.description ?? t.note ?? '').trim();
  if (desc) parts.push(desc);
  for (const st of t.subtasks ?? []) parts.push(`- [${st.completed ? 'x' : ' '}] ${st.text}`);
  return parts.join('\n');
}

export function taskToAppTask(t: TaskEntity): AppTask {
  const { description, subtasks } = parseTaskBody(t.body);
  return {
    id: t.id,
    title: t.title,
    completed: t.status === 'done',
    lastModified: Date.parse(t.updated) || Date.now(),
    dueDate: t.due ?? undefined,
    endDate: t.end_date ?? undefined,
    includeTime: t.include_time ?? undefined,
    reminder: t.reminder ?? undefined,
    priority: t.priority ?? null,
    tag: t.tag ?? undefined,
    color: t.color ?? undefined,
    difficulty: t.difficulty ?? undefined,
    status: t.status,
    position: t.position ?? null,
    createdAt: Date.parse(t.created) || undefined,
    completedAt: t.completed_at ? Date.parse(t.completed_at) || undefined : undefined,
    description: description || undefined,
    subtasks: subtasks.length ? subtasks : undefined,
    entityId: null,
    spaceId: VAULT_SPACE_ID,
    syncMode: 'local-only',
  };
}

export function appTaskToCreateInput(t: AppTask, id: string) {
  return {
    id,
    title: t.title.trim() || 'Untitled task',
    status: t.status ?? (t.completed ? ('done' as const) : ('todo' as const)),
    priority: t.priority ?? null,
    due: t.dueDate ?? null,
    end_date: t.endDate ?? null,
    tag: t.tag ?? null,
    body: buildTaskBody(t),
  };
}

/** Only the fields that actually changed since `prev`. */
export function appTaskDiff(t: AppTask, prev: AppTask) {
  const patch: Record<string, unknown> = {};
  if (t.title !== prev.title) patch.title = t.title;
  if (t.completed !== prev.completed) patch.done = t.completed;
  else if (t.status !== prev.status) patch.status = t.status;
  if ((t.priority ?? null) !== (prev.priority ?? null)) patch.priority = t.priority ?? null;
  if ((t.dueDate ?? null) !== (prev.dueDate ?? null)) patch.due = t.dueDate ?? null;
  if ((t.endDate ?? null) !== (prev.endDate ?? null)) patch.end_date = t.endDate ?? null;
  if ((t.tag ?? null) !== (prev.tag ?? null)) patch.tag = t.tag ?? null;
  const body = buildTaskBody(t);
  if (body !== buildTaskBody(prev)) patch.body = body;
  return patch;
}
