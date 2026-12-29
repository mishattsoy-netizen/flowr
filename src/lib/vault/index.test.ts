import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { openIndex, SCHEMA_VERSION, type VaultIndex } from './index';
import { serializeMd } from './frontmatter';
import { NoteFrontmatter, TaskFrontmatter } from './schemas';
import { serializeCanvas } from './canvasFormat';

let vaultDir: string;
let idx: VaultIndex;

const write = async (rel: string, content: string) => {
  const abs = path.join(vaultDir, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, content, 'utf8');
};

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-index-'));
  idx = openIndex(vaultDir);
});

afterEach(async () => {
  idx.close();
  await fs.rm(vaultDir, { recursive: true, force: true });
});

const doc = (over: Partial<Parameters<VaultIndex['upsertDoc']>[0]> = {}) => ({
  id: 'n_1',
  path: 'notes/Alpha.md',
  kind: 'note' as const,
  title: 'Alpha',
  body: '',
  tags: [] as string[],
  updated: 1000,
  ...over,
});

describe('upsert / search / remove', () => {
  it('finds a doc by body and by title, and ranks title hits first', () => {
    idx.upsertDoc(doc({ id: 'n_body', path: 'notes/body.md', title: 'Notes', body: 'all about flowr vaults' }));
    idx.upsertDoc(doc({ id: 'n_title', path: 'notes/title.md', title: 'Flowr design', body: 'unrelated words' }));
    idx.upsertDoc(doc({ id: 'n_other', path: 'notes/other.md', title: 'Cooking', body: 'pasta and flowr sauce' }));

    const hits = idx.search('flowr');
    expect(hits.map((h) => h.id)[0]).toBe('n_title');
    expect(hits.map((h) => h.id).sort()).toEqual(['n_body', 'n_other', 'n_title']);
    expect(hits[0]).toMatchObject({ path: 'notes/title.md', kind: 'note', title: 'Flowr design' });
    expect(hits.find((h) => h.id === 'n_body')!.snippet).toContain('flowr');
  });

  it('matches prefixes and multiple terms', () => {
    idx.upsertDoc(doc({ id: 'n_1', path: 'notes/a.md', title: 'Vault format', body: 'markdown frontmatter on disk' }));
    idx.upsertDoc(doc({ id: 'n_2', path: 'notes/b.md', title: 'Vault sync', body: 'git remote push' }));
    expect(idx.search('vau').map((h) => h.id).sort()).toEqual(['n_1', 'n_2']);
    expect(idx.search('vault git').map((h) => h.id)).toEqual(['n_2']);
  });

  it('updates a doc in place (search sees the new text, old text is gone)', () => {
    idx.upsertDoc(doc({ id: 'n_1', title: 'Old title', body: 'alpha text' }));
    idx.upsertDoc(doc({ id: 'n_1', title: 'New title', body: 'beta text', updated: 2000 }));
    expect(idx.search('alpha')).toEqual([]);
    expect(idx.search('beta').map((h) => h.id)).toEqual(['n_1']);
    expect(idx.search('old')).toEqual([]);
    expect(idx.listDocs('note')).toHaveLength(1);
    expect(idx.listDocs('note')[0].title).toBe('New title');
  });

  it('removes a doc from search, listing and the tree', () => {
    idx.upsertDoc(doc({ id: 'n_1', path: 'notes/ws/Alpha.md', title: 'Alpha' }));
    expect(idx.search('alpha')).toHaveLength(1);
    idx.removeDoc('n_1');
    expect(idx.search('alpha')).toEqual([]);
    expect(idx.listDocs()).toEqual([]);
    expect(idx.listTreePaths().some((t) => t.path === 'notes/ws/Alpha.md')).toBe(false);
  });

  it('search is safe on hostile queries and falls back to LIKE for 1-char queries', () => {
    idx.upsertDoc(doc({ id: 'n_1', title: 'Alpha', body: 'a body' }));
    expect(idx.search('')).toEqual([]);
    expect(idx.search('   ')).toEqual([]);
    expect(() => idx.search('"unclosed OR NOT (')).not.toThrow();
    expect(idx.search('a').map((h) => h.id)).toEqual(['n_1']);
    expect(() => idx.search('100%_done')).not.toThrow();
  });

  it('listDocs filters by kind and never returns broken docs as healthy', () => {
    idx.upsertDoc(doc({ id: 'n_1', kind: 'note' }));
    idx.upsertDoc(doc({ id: 't_1', path: 'tasks/t.md', kind: 'task', title: 'Task' }));
    idx.upsertDoc(doc({ id: 'broken:x', path: 'notes/bad.md', kind: 'note', title: 'bad', broken: true }));
    expect(idx.listDocs('task').map((d) => d.id)).toEqual(['t_1']);
    expect(idx.listDocs()).toHaveLength(3);
    expect(idx.listDocs().find((d) => d.id === 'broken:x')!.broken).toBe(true);
    expect(idx.search('task').map((h) => h.id)).toEqual(['t_1']);
  });

  it('getMeta / setMeta persist across close and reopen', () => {
    expect(idx.getMeta('schema_version')).toBe(SCHEMA_VERSION);
    expect(idx.getMeta('missing')).toBeNull();
    idx.setMeta('vault_id', 'v_123');
    idx.close();
    idx = openIndex(vaultDir);
    expect(idx.getMeta('vault_id')).toBe('v_123');
  });
});

describe('tree maintenance', () => {
  it('derives folder rows and follows id-based renames', () => {
    idx.upsertDoc(doc({ id: 'n_1', path: 'notes/ws/deep/Alpha.md' }));
    const paths = idx.listTreePaths();
    expect(paths).toContainEqual({ path: 'notes', parent: null });
    expect(paths).toContainEqual({ path: 'notes/ws', parent: 'notes' });
    expect(paths).toContainEqual({ path: 'notes/ws/deep', parent: 'notes/ws' });
    expect(paths).toContainEqual({ path: 'notes/ws/deep/Alpha.md', parent: 'notes/ws/deep' });

    idx.upsertDoc(doc({ id: 'n_1', path: 'notes/ws/Beta.md' }));
    const after = idx.listTreePaths();
    expect(after.some((t) => t.path === 'notes/ws/deep/Alpha.md')).toBe(false);
    expect(after.some((t) => t.path === 'notes/ws/deep')).toBe(false); // empty folder pruned
    expect(after).toContainEqual({ path: 'notes/ws/Beta.md', parent: 'notes/ws' });
  });
});

describe('rebuildFromVault', () => {
  async function makeVault() {
    await write(
      'notes/ws/Alpha.md',
      serializeMd(
        NoteFrontmatter.parse({
          id: 'n_alpha1',
          title: 'Alpha Flowr',
          tags: ['flowr', 'vault'],
          created: '2026-12-19T10:00:00Z',
          updated: '2026-12-19T11:00:00Z',
        }),
        '# Intro\n\nThe **vault** is a folder of files.\n',
      ),
    );
    await write('notes/ws/Broken.md', '---\nid: n_broken\n---\n\nno title here\n');
    await write(
      'tasks/t_first.md',
      serializeMd(
        TaskFrontmatter.parse({
          id: 't_first1',
          title: 'Ship vault core',
          created: '2026-12-19T10:00:00Z',
          updated: '2026-12-19T10:00:00Z',
        }),
        'Checklist item\n',
      ),
    );
    await write(
      'notes/ws/Canvas.flowr.json',
      serializeCanvas({
        formatVersion: 3,
        id: 'c_canvas1',
        title: 'System Map',
        background: {},
        scene: {
          pages: [
            {
              id: 'c_canvas1:page-1',
              name: 'Page 1',
              shapes: [{ id: 'txt1', type: 'text', content: 'brainstorm nodes' }],
              bindings: [],
            },
          ],
          activePageId: 'c_canvas1:page-1',
          camera: { x: 0, y: 0, scale: 1 },
        },
      }),
    );
    await write('flowr.yaml', 'version: 1\n');
    await write('skills/deep-research/SKILL.md', '---\nname: deep-research\ndescription: Research skill\n---\n\n# Deep research\n');
    await write('.flowr/index.sqlite-wal', 'ignored');
    await write('notes/ws/readme.txt', 'not an indexed file kind');
  }

  it('indexes notes, tasks, canvases, skills and config; records broken files without crashing', async () => {
    await makeVault();
    const result = idx.rebuildFromVault();
    expect(result.broken).toBe(1);
    expect(result.indexed).toBe(5);

    const byId = new Map(idx.listDocs().map((d) => [d.id, d]));
    expect(byId.get('n_alpha1')).toMatchObject({ kind: 'note', title: 'Alpha Flowr', broken: false });
    expect(byId.get('t_first1')).toMatchObject({ kind: 'task', title: 'Ship vault core' });
    expect(byId.get('c_canvas1')).toMatchObject({ kind: 'canvas', title: 'System Map' });
    expect(byId.get('broken:notes/ws/Broken.md')).toMatchObject({ kind: 'note', broken: true, path: 'notes/ws/Broken.md' });
    expect([...byId.values()].some((d) => d.kind === 'config')).toBe(true);
    expect([...byId.values()].some((d) => d.kind === 'skill' && d.title === 'deep-research')).toBe(true);
    expect(byId.get('n_alpha1')!.tags).toEqual(['flowr', 'vault']);

    // note body is plain text (markdown formatting stripped), canvas text elements are searchable
    expect(idx.search('vault').map((h) => h.id)).toContain('n_alpha1');
    expect(idx.search('brainstorm').map((h) => h.id)).toEqual(['c_canvas1']);
    // broken docs are not surfaced as search hits
    expect(idx.search('title')).toEqual([]);
    // the tree has the folder structure
    expect(idx.listTreePaths()).toContainEqual({ path: 'notes/ws/Alpha.md', parent: 'notes/ws' });
  });

  it('is repeatable: a second rebuild replaces docs instead of duplicating', async () => {
    await makeVault();
    idx.rebuildFromVault();
    const first = idx.listDocs().length;
    await fs.rm(path.join(vaultDir, 'tasks/t_first.md'));
    const second = idx.rebuildFromVault();
    expect(idx.listDocs().length).toBe(first - 1);
    expect(second.indexed).toBe(4);
    expect(idx.search('ship')).toEqual([]);
  });
});
