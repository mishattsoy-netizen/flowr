import { promises as fs } from 'node:fs';
import path from 'node:path';
import { getVault, type VaultService } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';
import {
  DEFAULT_BRAIN,
  DEFAULT_BRAIN_CONFIG,
  compileVaultBrain,
  readBrainMeta,
  toCanvasNode,
  writeBrainMeta,
} from '@/lib/vault/brain';
import type { CreateBrainNodeInput, UpdateBrainNodePatch } from '@/lib/vault/repo';

export const dynamic = 'force-dynamic';

/** URL-safe folder name for a brain ("My Trading" → "my-trading"). */
function slugBrain(title: string): string {
  const s = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return s || 'brain';
}

function brainDir(svc: VaultService, brain: string): string {
  return path.join(svc.vaultDir, 'brain', brain);
}

async function resolveBrain(svc: VaultService, requested?: string | null) {
  const names = await svc.repo.listBrains();
  const meta = await readBrainMeta(svc.vaultDir);
  const fallback = names.includes(DEFAULT_BRAIN) ? DEFAULT_BRAIN : (names[0] ?? DEFAULT_BRAIN);
  const def = meta.default && names.includes(meta.default) ? meta.default : fallback;
  const brain = requested && names.includes(requested) ? requested : def;
  return { brain, names, meta, def };
}

/** Full brain state for the canvas UI (nodes/edges/budget/compiled preview/brains list). */
async function buildState(svc: VaultService, requested?: string | null) {
  const { brain, names, meta, def } = await resolveBrain(svc, requested);
  const graph = await svc.repo.getBrainGraph(brain);
  const compiled = await compileVaultBrain(svc.repo, brain, DEFAULT_BRAIN_CONFIG);
  const tree = svc.repo.listTree();
  const availableWorkspaces = tree
    .filter((t) => t.kind === 'folder' && t.parent === 'notes')
    .map((t) => ({ id: t.title, title: t.title }));
  const brains = names.map((id) => {
    const entry = meta.brains?.[id] ?? {};
    return {
      id,
      title: entry.title || id,
      description: entry.description ?? null,
      is_default: id === def,
      icon: entry.icon ?? null,
    };
  });
  return {
    brainId: brain,
    brains,
    nodes: graph.nodes.map(toCanvasNode),
    edges: graph.edges.map((e) => ({
      id: e.id,
      from_node: e.from,
      to_node: e.to,
      label: e.label ?? '',
      from_side: e.from_side ?? null,
      to_side: e.to_side ?? null,
    })),
    compiledPreview: compiled.compiled,
    deletedNodes: [] as unknown[],
    availableWorkspaces,
    budget: {
      used: compiled.tokenCount,
      limit: DEFAULT_BRAIN_CONFIG.token_limit,
      dropped: compiled.droppedNodeIds,
      broken: compiled.brokenNodeIds,
    },
    perNodeTokens: compiled.perNodeTokens,
    perNodeCap: DEFAULT_BRAIN_CONFIG.per_node_cap,
    expiredNodeIds: compiled.expiredNodeIds ?? [],
  };
}

export async function GET(req: Request): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    const url = new URL(req.url);
    const requested = url.searchParams.get('brain_id') ?? url.searchParams.get('brain');
    if (url.searchParams.get('nodes_only') === 'true') {
      const { brain } = await resolveBrain(svc, requested);
      const graph = await svc.repo.getBrainGraph(brain);
      return ok({ brainId: brain, nodes: graph.nodes.map(toCanvasNode) });
    }
    return ok(await buildState(svc, requested));
  } catch (err) {
    return fromError(err);
  }
}

function nodeInput(body: Record<string, unknown>): CreateBrainNodeInput {
  const type = (body.type as CreateBrainNodeInput['type']) ?? 'memory';
  const content = typeof body.content === 'string' ? body.content : undefined;
  const label =
    typeof body.label === 'string' && body.label.trim()
      ? body.label
      : type === 'memory'
        ? (content ?? '').slice(0, 60)
        : '';
  const input: CreateBrainNodeInput = { type, label };
  if (content !== undefined) input.content = content;
  if (typeof body.ref_id === 'string' && body.ref_id) input.ref = body.ref_id;
  else if (typeof body.ref === 'string' && body.ref) input.ref = body.ref;
  if (typeof body.priority === 'number') input.priority = body.priority;
  if (typeof body.pinned === 'boolean') input.pinned = body.pinned;
  if (typeof body.enabled === 'boolean') input.enabled = body.enabled;
  const pos = body.position as { x: number; y: number } | null | undefined;
  if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') input.position = { x: pos.x, y: pos.y };
  if (typeof body.tag_name === 'string' && body.tag_name) input.tag_name = body.tag_name;
  if (typeof body.tag_color === 'string' && body.tag_color) input.tag_color = body.tag_color;
  if (typeof body.section_id === 'string' && body.section_id) input.section_id = body.section_id;
  return input;
}

const PATCH_KEYS = [
  'label',
  'content',
  'priority',
  'pinned',
  'enabled',
  'position',
  'tag_name',
  'tag_color',
  'section_id',
  'active_from',
  'active_until',
] as const;

function nodePatch(raw: Record<string, unknown>): UpdateBrainNodePatch {
  const patch: Record<string, unknown> = {};
  for (const k of PATCH_KEYS) {
    if (raw[k] !== undefined) patch[k] = raw[k];
  }
  if (raw.ref_id !== undefined) patch.ref = raw.ref_id;
  else if (raw.ref !== undefined) patch.ref = raw.ref;
  if (raw.links !== undefined) patch.links = raw.links;
  return patch as UpdateBrainNodePatch;
}

export async function POST(req: Request): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    const body = await readJson<Record<string, unknown>>(req);
    const action = String(body.action ?? '');
    const requestedBrain =
      (typeof body.brain_id === 'string' && body.brain_id) ||
      (typeof body.brain === 'string' && body.brain) ||
      null;

    switch (action) {
      case 'list_brains': {
        const { names, meta, def } = await resolveBrain(svc, requestedBrain);
        return ok({
          brains: names.map((id) => ({
            id,
            title: meta.brains?.[id]?.title || id,
            description: meta.brains?.[id]?.description ?? null,
            is_default: id === def,
            icon: meta.brains?.[id]?.icon ?? null,
          })),
        });
      }
      case 'add_node': {
        const { brain } = await resolveBrain(svc, requestedBrain);
        const node = await svc.repo.addBrainNode(brain, nodeInput(body));
        return ok({ id: node.id, node: toCanvasNode(node) }, 201);
      }
      case 'update_node': {
        const id = String(body.node_id ?? body.id ?? '');
        const raw = (body.updates ?? body.patch ?? {}) as Record<string, unknown>;
        const node = await svc.repo.updateBrainNode(id, nodePatch(raw));
        return ok({ id: node.id, node: toCanvasNode(node) });
      }
      case 'remove_node':
      case 'delete_memory_node': {
        await svc.repo.removeBrainNode(String(body.node_id ?? body.id ?? ''));
        return ok({ ok: true });
      }
      case 'restore_node':
        return ok({ ok: true });
      case 'connect': {
        const from = String(body.from ?? body.from_node ?? '');
        const to = String(body.to ?? body.to_node ?? '');
        const node = await svc.repo.linkNodes(from, to, {
          label: typeof body.label === 'string' ? body.label : undefined,
          from_side: body.from_side as 'top' | 'right' | 'bottom' | 'left' | undefined,
          to_side: body.to_side as 'top' | 'right' | 'bottom' | 'left' | undefined,
        });
        return ok({ id: `${from}__${to}`, from_node: from, to_node: to, node: toCanvasNode(node) });
      }
      case 'disconnect': {
        let from = typeof body.from === 'string' ? body.from : '';
        let to = typeof body.to === 'string' ? body.to : '';
        if (!from && typeof body.edge_id === 'string' && body.edge_id.includes('__')) {
          [from, to] = body.edge_id.split('__');
        }
        if (!from || !to) return fail(400, 'from/to required');
        await svc.repo.unlinkNodes(from, to);
        return ok({ ok: true });
      }
      case 'update_edge': {
        const edgeId = String(body.edge_id ?? '');
        if (!edgeId.includes('__')) return fail(400, 'edge_id required');
        const [from, to] = edgeId.split('__');
        const { brain } = await resolveBrain(svc, requestedBrain);
        const graph = await svc.repo.getBrainGraph(brain);
        const node = graph.nodes.find((n) => n.id === from);
        if (!node) return fail(404, 'edge not found');
        const links = (node.links ?? []).map((l) =>
          l.to === to
            ? {
                ...l,
                label: typeof body.label === 'string' ? body.label : l.label,
                from_side:
                  body.from_side !== undefined
                    ? (body.from_side as 'top' | 'right' | 'bottom' | 'left' | null)
                    : l.from_side,
                to_side:
                  body.to_side !== undefined ? (body.to_side as 'top' | 'right' | 'bottom' | 'left' | null) : l.to_side,
              }
            : l,
        );
        await svc.repo.updateBrainNode(from, { links });
        return ok({ ok: true });
      }
      case 'create_brain': {
        const title = String(body.title ?? '').trim() || 'brain';
        const { names, meta } = await resolveBrain(svc, null);
        let id = slugBrain(title);
        if (names.includes(id)) {
          let i = 2;
          while (names.includes(`${id}-${i}`)) i++;
          id = `${id}-${i}`;
        }
        await fs.mkdir(brainDir(svc, id), { recursive: true });
        meta.brains = { ...(meta.brains ?? {}), [id]: { ...(meta.brains?.[id] ?? {}), title } };
        await writeBrainMeta(svc.vaultDir, meta);
        svc.repo.rebuildIndex();
        return ok({ id, brain: id }, 201);
      }
      case 'update_brain': {
        const { brain, names, meta, def } = await resolveBrain(svc, requestedBrain);
        const entry = { ...(meta.brains?.[brain] ?? {}) };
        let finalId = brain;
        if (typeof body.icon === 'string') entry.icon = body.icon;
        if (typeof body.description === 'string') entry.description = body.description;
        if (typeof body.title === 'string' && body.title.trim()) {
          const title = body.title.trim();
          entry.title = title;
          const slug = slugBrain(title);
          if (slug !== brain && !names.includes(slug)) {
            await fs.rename(brainDir(svc, brain), brainDir(svc, slug));
            delete meta.brains?.[brain];
            finalId = slug;
            if (def === brain) meta.default = slug;
          }
        }
        meta.brains = { ...(meta.brains ?? {}), [finalId]: entry };
        await writeBrainMeta(svc.vaultDir, meta);
        if (finalId !== brain) svc.repo.rebuildIndex();
        return ok({ id: finalId, ok: true });
      }
      case 'delete_brain': {
        const { brain, names, meta } = await resolveBrain(svc, requestedBrain);
        if (names.length <= 1) return fail(400, 'cannot delete the only brain');
        await fs.rm(brainDir(svc, brain), { recursive: true, force: true });
        if (meta.brains) delete meta.brains[brain];
        if (meta.default === brain) meta.default = names.includes(DEFAULT_BRAIN) ? DEFAULT_BRAIN : names.find((n) => n !== brain);
        await writeBrainMeta(svc.vaultDir, meta);
        svc.repo.rebuildIndex();
        return ok({ ok: true });
      }
      case 'set_default_brain': {
        const { brain, meta } = await resolveBrain(svc, requestedBrain);
        meta.default = brain;
        await writeBrainMeta(svc.vaultDir, meta);
        return ok({ ok: true });
      }
      case 'switch_active_brain':
      case 'set_brain_only':
      case 'set_workspace_description':
      case 'reset_brain_usage':
        return ok({ ok: true });
      case 'brain_usage_stats':
        return ok({ requests: 0, activeDays: 0, streak: 0, calendar: [] });
      case 'brain_tags': {
        const tags = new Set<string>();
        for (const b of await svc.repo.listBrains()) {
          const graph = await svc.repo.getBrainGraph(b);
          for (const n of graph.nodes) if (n.tag_name?.trim()) tags.add(n.tag_name.trim());
        }
        return ok({ tags: [...tags].sort() });
      }
      default:
        return fail(400, 'unknown action');
    }
  } catch (err) {
    return fromError(err);
  }
}