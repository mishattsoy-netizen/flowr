import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepo, initVault, type VaultRepo } from './repo';
import {
  buildBrainPromptSection,
  compileVaultBrain,
  loadCompileNodes,
  readBrainMeta,
  toCanvasNode,
  writeBrainMeta,
  DEFAULT_BRAIN_CONFIG,
} from './brain';

let vaultDir: string;
let repo: VaultRepo;

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-brain-'));
  await initVault(vaultDir);
  repo = createRepo(vaultDir, { debounceMs: 5 });
});

afterEach(async () => {
  await repo.close();
  await fs.rm(vaultDir, { recursive: true, force: true });
});

describe('brain compile from vault files', () => {
  it('resolves note + folder refs (including legacy workspace brain nodes), keeps memory content and flags broken refs', async () => {
    const note = await repo.createNote({
      title: 'Work',
      parentPath: 'notes/Flowr',
      blocks: [{ id: 'b1', type: 'text', content: 'Ship the local vault', style: 'body' } as never],
    });
    await repo.createTask({ title: 'Write docs', workspace: 'Flowr' });

    const ws = await repo.addBrainNode('main', { type: 'folder', label: 'Flowr Folder', ref: 'Flowr', priority: 1 });
    const ent = await repo.addBrainNode('main', { type: 'entity', label: 'Work note', ref: note.id, priority: 1 });
    const mem = await repo.addBrainNode('main', {
      type: 'memory',
      label: 'Tone',
      content: 'Always answer briefly',
      priority: 2,
    });
    const broken = await repo.addBrainNode('main', { type: 'entity', label: 'Gone', ref: 'n_00000000', priority: 2 });
    const section = await repo.addBrainNode('main', { type: 'section', label: 'Rules', priority: 0 });
    await repo.updateBrainNode(mem.id, { section_id: section.id });
    await repo.linkNodes(ent.id, mem.id, { label: 'applies to' });

    const { nodes, edges } = await loadCompileNodes(repo, 'main');
    expect(nodes).toHaveLength(5);
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({ from_node: ent.id, to_node: mem.id, label: 'applies to' });

    const wsNode = nodes.find((n) => n.id === ws.id)!;
    expect(wsNode.resolved?.title).toBe('Flowr');
    expect(wsNode.resolved?.noteCount).toBe(1);
    expect(wsNode.resolved?.taskCount).toBe(1);
    expect(wsNode.resolved?.childTitles).toContain('Work');

    const entNode = nodes.find((n) => n.id === ent.id)!;
    expect(entNode.resolved?.title).toBe('Work');
    expect(entNode.resolved?.markdown).toContain('Ship the local vault');

    const brokenNode = nodes.find((n) => n.id === broken.id)!;
    expect(brokenNode.resolved).toBeNull();

    const res = await compileVaultBrain(repo, 'main');
    expect(res.compiled.startsWith('[BRAIN]')).toBe(true);
    expect(res.compiled).toContain('Ship the local vault');
    expect(res.compiled).toContain('Always answer briefly');
    expect(res.compiled).toContain('## Rules');
    expect(res.compiled).toContain('Folder "Flowr"');
    expect(res.compiled).toContain('applies to');
    expect(res.brokenNodeIds).toEqual([broken.id]);
    expect(res.droppedNodeIds).toEqual([]);
    expect(res.perNodeTokens[mem.id]).toBeGreaterThan(0);
  });

  it('drops low-priority nodes under budget pressure but never pinned ones', async () => {
    const low = await repo.addBrainNode('main', {
      type: 'memory',
      label: 'Low',
      content: 'x'.repeat(400),
      priority: 3,
    });
    const pinned = await repo.addBrainNode('main', {
      type: 'memory',
      label: 'Pinned',
      content: 'y'.repeat(400),
      priority: 0,
      pinned: true,
    });

    const res = await compileVaultBrain(repo, 'main', { token_limit: 50, per_node_cap: 1000 });
    expect(res.droppedNodeIds).toContain(low.id);
    expect(res.droppedNodeIds).not.toContain(pinned.id);
    expect(res.compiled).toContain('Pinned');
    expect(res.compiled).not.toContain('xxxx');
  });

  it('returns an empty section for an empty brain', async () => {
    const section = await buildBrainPromptSection(repo, 'main');
    expect(section).toBe('');
    const res = await compileVaultBrain(repo, 'main');
    expect(res.tokenCount).toBe(0);
  });

  it('keeps an over-budget node list deterministic across calls', async () => {
    await repo.addBrainNode('main', { type: 'memory', label: 'A', content: 'alpha', priority: 1 });
    await repo.addBrainNode('main', { type: 'memory', label: 'B', content: 'beta', priority: 2 });
    const a = await compileVaultBrain(repo, 'main', DEFAULT_BRAIN_CONFIG);
    const b = await compileVaultBrain(repo, 'main', DEFAULT_BRAIN_CONFIG);
    expect(a.compiled).toBe(b.compiled);
  });
});

describe('canvas shape mapping', () => {
  it('maps a vault brain node to the snake_case canvas node shape', async () => {
    const n = await repo.addBrainNode('main', {
      type: 'memory',
      label: 'Tone',
      content: 'brief',
      position: { x: 10, y: 20 },
      tag_name: 'style',
    });
    const c = toCanvasNode(n);
    expect(c).toMatchObject({
      id: n.id,
      type: 'memory',
      label: 'Tone',
      content: 'brief',
      position: { x: 10, y: 20 },
      tag_name: 'style',
      ref_id: null,
      pinned: false,
      enabled: true,
      created_at: n.created,
      updated_at: n.updated,
    });
  });
});

describe('brain meta file', () => {
  it('round-trips brain meta json', async () => {
    expect(await readBrainMeta(vaultDir)).toEqual({});
    await writeBrainMeta(vaultDir, { default: 'main', brains: { main: { icon: '🧠' } } });
    expect(await readBrainMeta(vaultDir)).toEqual({ default: 'main', brains: { main: { icon: '🧠' } } });
  });
});
