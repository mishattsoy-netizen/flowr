import { promises as fs } from 'node:fs';
import path from 'node:path';
import { compileBrainDocument } from '@/lib/agent/brainCompiler';
import type { CompiledBrain, CompileEdge, CompileNode } from '@/lib/agent/brainTypes';
import { blocksToMarkdown } from '@/lib/editor/markdownBlocks';
import type { BrainNode, VaultRepo } from './repo';

/** The default brain folder name (`brain/main/`). */
export const DEFAULT_BRAIN = 'main';

/** Local vault has no paid tiers — one default budget (kept at the old free-tier values). */
export const DEFAULT_BRAIN_CONFIG = { token_limit: 2000, per_node_cap: 1000 } as const;
export type BrainCompileConfig = { token_limit: number; per_node_cap: number };

/** Normalise a workspace ref ("Flowr", "notes/Flowr", "notes/Flowr/") to the top-level folder name. */
function workspaceFolder(ref: string): string {
  return ref.replace(/\\/g, '/').replace(/^notes\//, '').replace(/\/+$/, '').split('/')[0] ?? '';
}

/**
 * Read `brain/<brain>/*.md` nodes and resolve their refs to vault content,
 * producing the pure-compiler input (CompileNode[] + CompileEdge[]).
 * - entity node → ref is a note id; missing note → resolved: null (broken)
 * - workspace node → ref is a top-level folder under notes/; missing folder → broken
 * - memory/section nodes carry their own content/label (resolved stays null)
 */
export async function loadCompileNodes(
  repo: VaultRepo,
  brain: string = DEFAULT_BRAIN,
): Promise<{ nodes: CompileNode[]; edges: CompileEdge[] }> {
  const graph = await repo.getBrainGraph(brain);
  const tree = repo.listTree();
  const tasks = await repo.listTasks();

  const noteCache = new Map<string, CompileNode['resolved']>();
  async function resolveEntity(ref: string): Promise<CompileNode['resolved']> {
    if (noteCache.has(ref)) return noteCache.get(ref)!;
    let resolved: CompileNode['resolved'] = null;
    try {
      const ent = await repo.getEntity(ref);
      if (ent && 'blocks' in ent) {
        resolved = { title: ent.title, markdown: blocksToMarkdown(ent.blocks) };
      }
    } catch {
      resolved = null;
    }
    noteCache.set(ref, resolved);
    return resolved;
  }

  const nodes: CompileNode[] = [];
  for (const n of graph.nodes) {
    let resolved: CompileNode['resolved'] = null;
    if (n.type === 'entity' && n.ref) {
      resolved = await resolveEntity(n.ref);
    } else if (n.type === 'workspace' && n.ref) {
      const folder = workspaceFolder(n.ref);
      const folderPath = `notes/${folder}`;
      const ws = tree.find((t) => t.kind === 'folder' && t.path === folderPath);
      if (ws) {
        const direct = tree.filter((t) => t.parent === folderPath && (t.kind === 'note' || t.kind === 'canvas'));
        const all = tree.filter(
          (t) => (t.kind === 'note' || t.kind === 'canvas') && t.path.startsWith(`${folderPath}/`),
        );
        resolved = {
          title: ws.title,
          markdown: '',
          description: null,
          noteCount: all.length,
          taskCount: tasks.filter((t) => t.workspace === folder).length,
          childTitles: direct.slice(0, 11).map((c) => c.title),
        };
      }
    }
    nodes.push({
      id: n.id,
      type: n.type,
      label: n.label ?? null,
      content: n.content ?? null,
      section_id: n.section_id ?? null,
      priority: n.priority ?? 0,
      pinned: n.pinned ?? false,
      enabled: n.enabled ?? true,
      created_at: n.created,
      updated_at: n.updated,
      tag_name: n.tag_name ?? null,
      active_from: n.active_from ?? null,
      active_until: n.active_until ?? null,
      resolved,
    });
  }

  const edges: CompileEdge[] = graph.edges.map((e) => ({
    from_node: e.from,
    to_node: e.to,
    label: e.label ?? '',
  }));
  return { nodes, edges };
}

const EMPTY_COMPILED: CompiledBrain = {
  compiled: '',
  tokenCount: 0,
  droppedNodeIds: [],
  brokenNodeIds: [],
  perNodeTokens: {},
  expiredNodeIds: [],
};

/** Compile one brain folder into its [BRAIN] prompt block (budget enforced). */
export async function compileVaultBrain(
  repo: VaultRepo,
  brain: string = DEFAULT_BRAIN,
  config: BrainCompileConfig = DEFAULT_BRAIN_CONFIG,
  now: Date = new Date(),
): Promise<CompiledBrain> {
  const { nodes, edges } = await loadCompileNodes(repo, brain);
  if (nodes.length === 0) return { ...EMPTY_COMPILED, droppedNodeIds: [], brokenNodeIds: [], perNodeTokens: {} };
  return compileBrainDocument(
    nodes,
    edges,
    { tier: 'local', token_limit: config.token_limit, per_node_cap: config.per_node_cap },
    now,
  );
}

/** The prompt section for a brain; '' when the brain is empty or everything was dropped. */
export async function buildBrainPromptSection(
  repo: VaultRepo,
  brain: string = DEFAULT_BRAIN,
  config: BrainCompileConfig = DEFAULT_BRAIN_CONFIG,
  now: Date = new Date(),
): Promise<string> {
  const res = await compileVaultBrain(repo, brain, config, now);
  return res.tokenCount === 0 ? '' : res.compiled;
}

// ---- brain metadata (icon, description, default brain) — `brain/.meta.json` ----

export interface BrainMetaEntry {
  title?: string | null;
  icon?: string | null;
  description?: string | null;
}
export interface BrainMetaFile {
  default?: string;
  brains?: Record<string, BrainMetaEntry>;
}

function metaPath(vaultDir: string): string {
  return path.join(vaultDir, 'brain', '.meta.json');
}

export async function readBrainMeta(vaultDir: string): Promise<BrainMetaFile> {
  try {
    const raw = await fs.readFile(metaPath(vaultDir), 'utf8');
    const data = JSON.parse(raw) as BrainMetaFile;
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

export async function writeBrainMeta(vaultDir: string, meta: BrainMetaFile): Promise<void> {
  await fs.mkdir(path.join(vaultDir, 'brain'), { recursive: true });
  await fs.writeFile(metaPath(vaultDir), JSON.stringify(meta, null, 2) + '\n', 'utf8');
}

// ---- canvas UI mapping (the Brain canvas components speak the old snake_case shape) ----

export interface CanvasBrainNode {
  id: string;
  type: BrainNode['type'];
  ref_id: string | null;
  content: string | null;
  label: string | null;
  section_id: string | null;
  priority: number;
  pinned: boolean;
  enabled: boolean;
  position: { x: number; y: number } | null;
  created_by: 'user' | 'bot';
  created_at: string;
  updated_at: string;
  tag_color: string | null;
  tag_name: string | null;
  active_from: string | null;
  active_until: string | null;
}

export function toCanvasNode(n: BrainNode): CanvasBrainNode {
  return {
    id: n.id,
    type: n.type,
    ref_id: n.ref ?? null,
    content: n.content ?? null,
    label: n.label ?? null,
    section_id: n.section_id ?? null,
    priority: n.priority ?? 0,
    pinned: !!n.pinned,
    enabled: !!n.enabled,
    position: n.position ?? null,
    created_by: n.created_by ?? 'user',
    created_at: n.created,
    updated_at: n.updated,
    tag_color: n.tag_color ?? null,
    tag_name: n.tag_name ?? null,
    active_from: n.active_from ?? null,
    active_until: n.active_until ?? null,
  };
}