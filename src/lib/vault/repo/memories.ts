import { promises as fs } from 'node:fs';
import { parseMd, serializeMd } from '../frontmatter';
import { MemoryFrontmatter, MemoryGroup, newId, type MemoryGroup as MemoryGroupType } from '../schemas';
import { absPath, nowIso, readText, uniquePath, type RepoContext } from './util';
import { DEFAULT_MEMORY_GROUPS } from '@/lib/memory/groups';
import { memoryTokens, sanitizeMemoryTitle, sanitizeTags } from '@/lib/memory/validate';
import type { MemoryRecord } from '@/lib/memory/types';

const MEM_DIR = 'memories';
const GROUPS_FILE = 'memories/.groups.json';

export interface CreateMemoryInput {
  id?: string;
  title: string;
  body?: string;
  group?: string;
  tags?: string[];
  priority?: MemoryFrontmatter['priority'];
  pinned?: boolean;
  scope?: MemoryFrontmatter['scope'];
  lifecycle?: MemoryFrontmatter['lifecycle'];
  source?: MemoryFrontmatter['source'];
  links?: MemoryFrontmatter['links'];
  created?: string;
  updated?: string;
}

export type MemoryPatch = Partial<
  Pick<
    MemoryFrontmatter,
    | 'title'
    | 'group'
    | 'tags'
    | 'priority'
    | 'pinned'
    | 'scope'
    | 'lifecycle'
    | 'status'
    | 'source'
    | 'links'
    | 'last_confirmed'
    | 'last_used'
    | 'use_count'
  >
> & { body?: string };

function assertLifecycle(lifecycle: MemoryFrontmatter['lifecycle']): void {
  if (!lifecycle?.temporary) return;
  const until = lifecycle.active_until;
  if (!until || !Number.isFinite(Date.parse(until))) {
    throw new Error('temporary memories need an end date');
  }
}

export function memoriesOps(ctx: RepoContext) {
  interface GroupFileState {
    custom: MemoryGroupType[];
    removed: string[];
  }

  async function readGroupFile(): Promise<GroupFileState> {
    let raw: string | null = null;
    try {
      raw = await fs.readFile(absPath(ctx, GROUPS_FILE), 'utf8');
    } catch {
      raw = null;
    }
    let custom: MemoryGroupType[] = [];
    let removed: string[] = [];
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        const obj = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as { groups?: unknown; removed?: unknown }) : null;
        const arr = Array.isArray(parsed) ? parsed : obj?.groups;
        if (Array.isArray(arr)) {
          custom = arr
            .map((g) => MemoryGroup.safeParse(g))
            .filter((r) => r.success)
            .map((r) => (r as { success: true; data: MemoryGroupType }).data)
            .filter((g) => !DEFAULT_MEMORY_GROUPS.some((d) => d.id === g.id || d.name === g.name));
        }
        if (obj && Array.isArray(obj.removed)) {
          removed = obj.removed.filter((x): x is string => typeof x === 'string');
        }
      } catch {
        custom = [];
        removed = [];
      }
    }
    return { custom, removed };
  }

  async function writeGroupFile(state: GroupFileState): Promise<MemoryGroupType[]> {
    const clean: MemoryGroupType[] = [];
    for (const g of state.custom) {
      const name = typeof g.name === 'string' ? g.name.trim().slice(0, 40) : '';
      if (!name) continue;
      if (DEFAULT_MEMORY_GROUPS.some((d) => d.name.toLowerCase() === name.toLowerCase())) continue;
      const id = (g.id ?? name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'group';
      if (clean.some((c) => c.id === id) || DEFAULT_MEMORY_GROUPS.some((d) => d.id === id)) continue;
      clean.push({ id, name, ...(typeof g.order === 'number' ? { order: g.order } : {}) });
    }
    const removed = state.removed.filter((id) => DEFAULT_MEMORY_GROUPS.some((d) => d.id === id));
    await ctx.writer.write(GROUPS_FILE, JSON.stringify({ groups: clean, removed }, null, 2) + '\n');
    return listGroups();
  }

  async function listGroups(): Promise<MemoryGroupType[]> {
    const { custom, removed } = await readGroupFile();
    const hidden = new Set(removed);
    const defaults = DEFAULT_MEMORY_GROUPS.filter((d) => !hidden.has(d.id));
    return [...defaults, ...custom].sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  }

  async function saveGroups(groups: Array<{ id?: string; name: string; order?: number }>): Promise<MemoryGroupType[]> {
    const { removed } = await readGroupFile();
    return writeGroupFile({ custom: groups.map((g) => ({ id: g.id && g.id.trim() ? g.id : g.name, name: g.name, ...(g.order !== undefined ? { order: g.order } : {}) })), removed });
  }

  async function addGroup(nameInput: string): Promise<MemoryGroupType[]> {
    const name = nameInput.trim().slice(0, 40);
    if (!name) throw new Error('group name is required');
    const state = await readGroupFile();
    const current = await listGroups();
    if (current.some((g) => g.name.toLowerCase() === name.toLowerCase())) throw new Error('already exists');
    const defaultHit = DEFAULT_MEMORY_GROUPS.find((d) => d.name.toLowerCase() === name.toLowerCase() || d.id.toLowerCase() === name.toLowerCase());
    if (defaultHit) {
      if (state.removed.includes(defaultHit.id)) {
        state.removed = state.removed.filter((id) => id !== defaultHit.id);
        return writeGroupFile(state);
      }
      throw new Error('already exists');
    }
    if (state.custom.length >= 20) throw new Error('group limit reached (20 custom groups)');
    state.custom = [...state.custom, { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'group', name, order: 100 + state.custom.length }];
    return writeGroupFile(state);
  }

  async function removeGroup(idOrName: string): Promise<{ groups: MemoryGroupType[]; moved: number }> {
    const key = idOrName.trim().toLowerCase();
    if (!key) throw new Error('group is required');
    const state = await readGroupFile();
    const current = await listGroups();
    const hit = current.find((g) => g.id.toLowerCase() === key || g.name.toLowerCase() === key);
    if (!hit) throw new Error('group not found');
    if (hit.id === 'other' || hit.name.toLowerCase() === 'other') {
      throw new Error('Other is the fallback group and cannot be removed');
    }
    let moved = 0;
    for (const m of await listMemories()) {
      if (m.group.toLowerCase() === hit.name.toLowerCase()) {
        await updateMemory(m.id, { group: 'Other' });
        moved += 1;
      }
    }
    const isDefault = DEFAULT_MEMORY_GROUPS.some((d) => d.id === hit.id);
    if (isDefault) {
      state.removed = [...new Set([...state.removed, hit.id])];
    } else {
      state.custom = state.custom.filter((g) => g.id !== hit.id);
    }
    const groups = await writeGroupFile(state);
    return { groups, moved };
  }

  async function readMemoryFile(rel: string): Promise<MemoryRecord | null> {
    const raw = await readText(ctx, rel);
    if (raw === null) return null;
    const { data, body } = parseMd(raw, MemoryFrontmatter, rel);
    const cleanBody = body.trim();
    return { ...data, path: rel, body: cleanBody, tokens: memoryTokens(data.title, cleanBody) };
  }

  async function listMemories(): Promise<MemoryRecord[]> {
    let names: string[] = [];
    try {
      names = (await fs.readdir(absPath(ctx, MEM_DIR), { withFileTypes: true }))
        .filter((e) => e.isFile() && e.name.endsWith('.md') && !e.name.startsWith('.'))
        .map((e) => e.name);
    } catch {
      return [];
    }
    const out: MemoryRecord[] = [];
    for (const name of names.sort()) {
      try {
        const rec = await readMemoryFile(`${MEM_DIR}/${name}`);
        if (rec) out.push(rec);
      } catch {
        // skip unreadable memory file; never break the whole list
      }
    }
    return out;
  }

  async function getMemory(id: string): Promise<MemoryRecord | null> {
    for (const rec of await listMemories()) if (rec.id === id) return rec;
    return null;
  }

  async function createMemory(input: CreateMemoryInput): Promise<MemoryRecord> {
    const title = sanitizeMemoryTitle(input.title);
    if (!title) throw new Error('title is required');
    const existing = await listMemories();
    if (existing.some((m) => m.title.toLowerCase() === title.toLowerCase())) {
      throw new Error('already exists');
    }
    const rel = await uniquePath(ctx, MEM_DIR, title, '.md');
    const now = nowIso();
    const fm = MemoryFrontmatter.parse({
      id: input.id && /^m_[0-9a-f]{8}$/.test(input.id) ? input.id : newId('m'),
      title,
      group: (input.group ?? 'Other').trim() || 'Other',
      tags: sanitizeTags(input.tags ?? []),
      priority: input.priority ?? 'normal',
      pinned: input.pinned ?? false,
      scope: input.scope ?? { type: 'global', id: null },
      lifecycle: input.lifecycle ?? { temporary: false, active_from: null, active_until: null },
      status: 'active',
      source: input.source ?? { created_by: 'user', chat_id: null, note_paths: [] },
      links: input.links ?? [],
      created: input.created ?? now,
      updated: input.updated ?? now,
      last_confirmed: input.source?.created_by === 'user' ? (input.created ?? now) : null,
      use_count: 0,
    });
    assertLifecycle(fm.lifecycle);
    const body = (input.body ?? '').replace(/\r\n/g, '\n').trim();
    const raw = serializeMd(fm, body);
    await ctx.writer.write(rel, raw);
    return { ...fm, path: rel, body, tokens: memoryTokens(fm.title, body) };
  }

  async function updateMemory(id: string, patch: MemoryPatch): Promise<MemoryRecord> {
    const cur = await getMemory(id);
    if (!cur) throw new Error(`memory not found: ${id}`);
    const now = nowIso();
    const next: MemoryRecord = {
      ...cur,
      ...patch,
      updated: now,
      ...(patch.source ? { source: { ...cur.source, ...patch.source } } : {}),
      ...(patch.scope ? { scope: { ...cur.scope, ...patch.scope } } : {}),
      ...(patch.lifecycle ? { lifecycle: { ...cur.lifecycle, ...patch.lifecycle } } : {}),
    };
    if (patch.title !== undefined) {
      const title = sanitizeMemoryTitle(patch.title);
      if (!title) throw new Error('title is required');
      next.title = title;
    }
    if (patch.tags !== undefined) next.tags = sanitizeTags(patch.tags);
    if (patch.body !== undefined) next.body = patch.body.replace(/\r\n/g, '\n').trim();
    if (patch.lifecycle !== undefined || 'lifecycle' in patch) assertLifecycle(next.lifecycle);
    next.tokens = memoryTokens(next.title, next.body);

    let target = cur.path;
    if (next.title !== cur.title) {
      const folder = cur.path.slice(0, cur.path.lastIndexOf('/'));
      target = await uniquePath(ctx, folder, next.title, '.md', cur.path);
    }
    const { path: _path, body, tokens: _tokens, ...fm } = next;
    const raw = serializeMd({ ...fm, updated: now }, body);
    await ctx.writer.write(target, raw);
    if (target !== cur.path) await ctx.writer.remove(cur.path);
    return { ...next, path: target, updated: now };
  }

  async function deleteMemory(id: string): Promise<void> {
    const cur = await getMemory(id);
    if (!cur) throw new Error(`memory not found: ${id}`);
    await ctx.writer.remove(cur.path);
  }

  return {
    listMemories,
    getMemory,
    createMemory,
    updateMemory,
    deleteMemory,
    listGroups,
    saveGroups,
    addGroup,
    removeGroup,
  };
}

export type MemoriesOps = ReturnType<typeof memoriesOps>;
