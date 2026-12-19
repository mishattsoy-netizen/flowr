import { promises as fs } from 'node:fs';
import { parseMd, serializeMd } from '../frontmatter';
import { BrainNodeFrontmatter, newId } from '../schemas';
import { docFromFile } from '../index';
import { absPath, nowIso, readText, relDirname, uniquePath, type RepoContext } from './util';
import type { BrainEdge, BrainGraph, BrainNode, CreateBrainNodeInput, UpdateBrainNodePatch } from './types';

function indexBrainNode(ctx: RepoContext, rel: string, raw: string): void {
  try {
    const doc = docFromFile(rel, raw, Date.now());
    if (doc) ctx.index.upsertDoc(doc);
  } catch {
    // written; rebuild will flag as broken
  }
}

export function brainOps(ctx: RepoContext) {
  async function listBrains(): Promise<string[]> {
    try {
      const ents = await fs.readdir(absPath(ctx, 'brain'), { withFileTypes: true });
      return ents
        .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
        .map((e) => e.name)
        .sort();
    } catch {
      return [];
    }
  }

  async function readNode(pathRel: string): Promise<BrainNode> {
    const raw = await readText(ctx, pathRel);
    if (raw === null) throw new Error(`brain node not found: ${pathRel}`);
    const { data, body } = parseMd(raw, BrainNodeFrontmatter, pathRel);
    return { ...data, path: pathRel, content: body };
  }

  async function findNodePath(id: string): Promise<string | null> {
    return ctx.index.listDocs('brain').find((d) => d.id === id && !d.broken)?.path ?? null;
  }

  async function listNodes(brain: string): Promise<BrainNode[]> {
    const out: BrainNode[] = [];
    for (const d of ctx.index.listDocs('brain')) {
      if (d.broken || !d.path.startsWith(`brain/${brain}/`)) continue;
      try {
        out.push(await readNode(d.path));
      } catch {
        // skip unreadable node
      }
    }
    return out;
  }

  async function getBrainGraph(brain: string): Promise<BrainGraph> {
    const nodes = await listNodes(brain);
    const edges: BrainEdge[] = [];
    for (const n of nodes) {
      for (const link of n.links ?? []) {
        edges.push({
          id: `${n.id}__${link.to}`,
          from: n.id,
          to: link.to,
          label: link.label ?? '',
          from_side: link.from_side ?? null,
          to_side: link.to_side ?? null,
        });
      }
    }
    return { nodes, edges };
  }

  async function addBrainNode(brain: string, input: CreateBrainNodeInput): Promise<BrainNode> {
    if (!/^[A-Za-z0-9_-]+$/.test(brain)) throw new Error(`invalid brain name: ${brain}`);
    const rel = await uniquePath(ctx, `brain/${brain}`, input.label, '.md');
    const now = nowIso();
    const fm = BrainNodeFrontmatter.parse({
      id: newId('b'),
      type: input.type,
      label: input.label,
      priority: input.priority ?? 0,
      pinned: input.pinned ?? false,
      enabled: input.enabled ?? true,
      position: input.position ?? null,
      links: input.links ?? [],
      ...(input.tag_name ? { tag_name: input.tag_name } : {}),
      ...(input.tag_color ? { tag_color: input.tag_color } : {}),
      ...(input.ref ? { ref: input.ref } : {}),
      ...(input.section_id ? { section_id: input.section_id } : {}),
      created_by: 'user',
      created: now,
      updated: now,
    });
    const content = input.content ?? '';
    const raw = serializeMd(fm, content);
    await ctx.writer.write(rel, raw);
    indexBrainNode(ctx, rel, raw);
    return { ...fm, path: rel, content };
  }

  async function updateBrainNode(id: string, patch: UpdateBrainNodePatch): Promise<BrainNode> {
    const path = await findNodePath(id);
    if (!path) throw new Error(`brain node not found: ${id}`);
    const cur = await readNode(path);
    const now = nowIso();
    const next: BrainNode = { ...cur, updated: now };
    if (patch.label !== undefined) next.label = patch.label;
    if (patch.content !== undefined) next.content = patch.content;
    if (patch.priority !== undefined) next.priority = patch.priority;
    if (patch.pinned !== undefined) next.pinned = patch.pinned;
    if (patch.enabled !== undefined) next.enabled = patch.enabled;
    if (patch.position !== undefined) next.position = patch.position;
    if (patch.links !== undefined) next.links = patch.links;
    if (patch.tag_name !== undefined) next.tag_name = patch.tag_name;
    if (patch.tag_color !== undefined) next.tag_color = patch.tag_color;
    if (patch.ref !== undefined) next.ref = patch.ref;
    if (patch.section_id !== undefined) next.section_id = patch.section_id;
    if (patch.active_from !== undefined) next.active_from = patch.active_from;
    if (patch.active_until !== undefined) next.active_until = patch.active_until;

    let target = path;
    if (patch.label !== undefined && patch.label !== cur.label) {
      target = await uniquePath(ctx, relDirname(path), patch.label, '.md', path);
    }
    const { path: _path, content, ...fm } = next;
    const raw = serializeMd(fm, content);
    await ctx.writer.write(target, raw);
    if (target !== path) {
      await ctx.writer.remove(path);
      ctx.index.removeDoc(id);
    }
    indexBrainNode(ctx, target, raw);
    return { ...next, path: target };
  }

  async function removeBrainNode(id: string): Promise<void> {
    const path = await findNodePath(id);
    if (!path) throw new Error(`brain node not found: ${id}`);
    const folder = relDirname(path);
    await ctx.writer.remove(path);
    ctx.index.removeDoc(id);

    // drop links that pointed at the removed node
    const now = nowIso();
    for (const d of ctx.index.listDocs('brain')) {
      if (d.broken || d.path === path || !d.path.startsWith(`${folder}/`)) continue;
      try {
        const node = await readNode(d.path);
        if (!(node.links ?? []).some((l) => l.to === id)) continue;
        const links = (node.links ?? []).filter((l) => l.to !== id);
        const { path: _path, content, ...fm } = { ...node, links, updated: now };
        const raw = serializeMd(fm, content);
        await ctx.writer.write(d.path, raw);
        indexBrainNode(ctx, d.path, raw);
      } catch {
        // leave unreadable nodes untouched
      }
    }
  }

  async function linkNodes(
    fromId: string,
    toId: string,
    opts: { label?: string; from_side?: 'top' | 'right' | 'bottom' | 'left'; to_side?: 'top' | 'right' | 'bottom' | 'left' } = {},
  ): Promise<BrainNode> {
    const path = await findNodePath(fromId);
    if (!path) throw new Error(`brain node not found: ${fromId}`);
    const node = await readNode(path);
    if ((node.links ?? []).some((l) => l.to === toId)) return node;
    const links = [
      ...(node.links ?? []),
      { to: toId, label: opts.label ?? '', from_side: opts.from_side ?? null, to_side: opts.to_side ?? null },
    ];
    return updateBrainNode(fromId, { links });
  }

  async function unlinkNodes(fromId: string, toId: string): Promise<BrainNode> {
    const path = await findNodePath(fromId);
    if (!path) throw new Error(`brain node not found: ${fromId}`);
    const node = await readNode(path);
    const links = (node.links ?? []).filter((l) => l.to !== toId);
    return updateBrainNode(fromId, { links });
  }

  return { listBrains, getBrainGraph, addBrainNode, updateBrainNode, removeBrainNode, linkNodes, unlinkNodes };
}

export type BrainOps = ReturnType<typeof brainOps>;