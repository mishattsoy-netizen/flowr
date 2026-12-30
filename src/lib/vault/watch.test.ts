import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { openIndex, type VaultIndex } from './index';
import { createVaultWriter, type VaultWriter } from './writer';
import { createVaultWatcher, type VaultEvent } from './watch';
import { serializeMd } from './frontmatter';
import { NoteFrontmatter } from './schemas';
import { createRepo, initVault } from './repo';

let vaultDir: string;
let index: VaultIndex;
let writer: VaultWriter;
let watcher: { close(): Promise<void> };
let events: VaultEvent[];

const noteMd = (id: string, title: string, body: string) =>
  serializeMd(
    NoteFrontmatter.parse({
      id,
      title,
      created: '2026-12-19T10:00:00Z',
      updated: '2026-12-19T10:00:00Z',
    }),
    body,
  );

const abs = (rel: string) => path.join(vaultDir, rel);

async function writeRaw(rel: string, content: string) {
  await fs.mkdir(path.dirname(abs(rel)), { recursive: true });
  await fs.writeFile(abs(rel), content, 'utf8');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(check: () => boolean, timeoutMs = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (check()) return;
    await sleep(30);
  }
  throw new Error(`waitFor timed out; events=${JSON.stringify(events)}`);
}

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-watch-'));
  for (const d of ['notes', 'tasks', 'chats', 'brain', 'memories', 'skills', 'plugins', 'assets']) {
    await fs.mkdir(abs(d), { recursive: true });
  }
  await writeRaw('flowr.yaml', 'version: 1\n');
  events = [];
  writer = createVaultWriter(vaultDir, { debounceMs: 5 });
  index = openIndex(vaultDir);
  watcher = createVaultWatcher({ vaultDir, writer, index, onEvent: (e) => events.push(e) });
  await sleep(400); // let chokidar settle before the first write
});

afterEach(async () => {
  await watcher.close();
  await writer.close();
  index.close();
  await fs.rm(vaultDir, { recursive: true, force: true });
});

describe('createVaultWatcher', () => {
  it('does not echo writes made through the VaultWriter', async () => {
    await writer.write('notes/via-writer.md', noteMd('n_self', 'Self write', 'own body'));
    await sleep(500);
    expect(events.filter((e) => e.path.includes('via-writer'))).toEqual([]);
  });

  it('keeps a canvas indexed across repeated app saves (rename echo must not drop it)', async () => {
    // Reproduces the app flow: repo writes a canvas (atomic tmp + rename), watcher sees the disk
    // events. On Windows the replace can look like unlink(+add); the doc must stay indexed so the
    // tree keeps listing the board and the next save (inspector flush / undo) does not 404.
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-echo-'));
    await initVault(dir);
    const repo = createRepo(dir, { watch: true, debounceMs: 5 });
    try {
      const created = await repo.createCanvas({ title: 'Echo Board' });
      await sleep(250);
      const page = { id: `${created.id}:page-1`, name: 'Page 1', shapes: [], bindings: [] };
      await repo.updateCanvas(created.id, { pages: [{ ...page, name: 'First edit' }] });
      await sleep(300);
      // Second save = undo-like write back to the original scene.
      await repo.updateCanvas(created.id, { pages: [{ ...page, name: 'Undone' }] });
      await sleep(300);
      const tree = await repo.listTree();
      expect(tree.some((t) => t.id === created.id && t.kind === 'canvas')).toBe(true);
      const ent = await repo.getEntity(created.id);
      expect(ent && 'scene' in ent ? ent.scene.pages[0].name : null).toBe('Undone');
      expect(JSON.parse(await fs.readFile(path.join(dir, created.path), 'utf8')).scene.pages[0].name).toBe('Undone');
    } finally {
      await repo.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('re-indexes a file replaced atomically by an external writer instead of removing it', async () => {
    await writeRaw('notes/atomic.md', noteMd('n_atomic', 'Original', 'first body words'));
    await waitFor(() => index.findByPath('notes/atomic.md')?.id === 'n_atomic');
    // External atomic save: temp file in the same folder, then rename over the target.
    const tmp = abs('notes/atomic.md.tmp-ext1234');
    await fs.writeFile(tmp, noteMd('n_atomic', 'Replaced', 'second body tokens'), 'utf8');
    await fs.rename(tmp, abs('notes/atomic.md'));
    await waitFor(() => index.search('tokens').some((h) => h.id === 'n_atomic'));
    expect(index.findByPath('notes/atomic.md')).toEqual({ id: 'n_atomic', kind: 'note', broken: false });
  });

  it('emits file_changed and indexes an external write', async () => {
    await writeRaw('notes/external.md', noteMd('n_ext', 'External note', 'watched body about telescopes'));
    await waitFor(() => events.some((e) => e.type === 'file_changed' && e.path === 'notes/external.md'));
    const ev = events.find((e) => e.type === 'file_changed' && e.path === 'notes/external.md')!;
    expect(ev).toMatchObject({ id: 'n_ext', kind: 'note' });
    expect(index.findByPath('notes/external.md')).toEqual({ id: 'n_ext', kind: 'note', broken: false });
    expect(index.search('telescopes').map((h) => h.id)).toEqual(['n_ext']);
  });

  it('emits another file_changed when the file is edited again', async () => {
    await writeRaw('notes/edited.md', noteMd('n_edit', 'First title', 'first body'));
    await waitFor(() => events.some((e) => e.type === 'file_changed' && e.path === 'notes/edited.md'));
    await writeRaw('notes/edited.md', noteMd('n_edit', 'Second title', 'second body words'));
    await waitFor(
      () => events.some((e) => e.type === 'file_changed' && e.path === 'notes/edited.md') && index.search('second').length === 1,
    );
    expect(events.filter((e) => e.type === 'file_changed' && e.path === 'notes/edited.md').length).toBeGreaterThanOrEqual(2);
  });

  it('emits memory events for external memories/*.md writes and deletes', async () => {
    await writeRaw('memories/live-memory.md', '---\nid: m_0000abcd\ntitle: "Live memory"\n---\n\nRemember this.\n');
    await waitFor(() => events.some((e) => e.type === 'file_changed' && e.path === 'memories/live-memory.md'));
    const changed = events.find((e) => e.type === 'file_changed' && e.path === 'memories/live-memory.md')!;
    expect(changed).toMatchObject({ kind: 'memory', id: null });
    await fs.unlink(abs('memories/live-memory.md'));
    await waitFor(() => events.some((e) => e.type === 'file_removed' && e.path === 'memories/live-memory.md'));
    const removed = events.find((e) => e.type === 'file_removed' && e.path === 'memories/live-memory.md')!;
    expect(removed).toMatchObject({ kind: 'memory', id: null });
  });

  it('emits file_removed and drops the doc from the index', async () => {
    await writeRaw('notes/temp.md', noteMd('n_temp', 'Temporary', 'ephemeral text'));
    await waitFor(() => index.findByPath('notes/temp.md') !== null);
    await fs.unlink(abs('notes/temp.md'));
    await waitFor(() => events.some((e) => e.type === 'file_removed' && e.path === 'notes/temp.md'));
    const ev = events.find((e) => e.type === 'file_removed' && e.path === 'notes/temp.md')!;
    expect(ev).toEqual({ type: 'file_removed', path: 'notes/temp.md', id: 'n_temp', kind: 'note' });
    expect(index.findByPath('notes/temp.md')).toBeNull();
    expect(index.search('ephemeral')).toEqual([]);
  });

  it('emits file_broken for invalid frontmatter and records the doc as broken', async () => {
    await writeRaw('notes/broken.md', '---\nid: n_bad\n---\n\nmissing title\n');
    await waitFor(() => events.some((e) => e.type === 'file_broken' && e.path === 'notes/broken.md'));
    const ev = events.find((e) => e.type === 'file_broken') as Extract<VaultEvent, { type: 'file_broken' }>;
    expect(ev.error).toMatch(/notes\/broken\.md/);
    expect(index.findByPath('notes/broken.md')).toEqual({ id: 'broken:notes/broken.md', kind: 'note', broken: true });
  });

  it('emits file_changed with kind config for flowr.yaml', async () => {
    await writeRaw('flowr.yaml', 'version: 1\nvault:\n  name: Renamed\n');
    await waitFor(() => events.some((e) => e.type === 'file_changed' && e.path === 'flowr.yaml'));
    expect(events.find((e) => e.path === 'flowr.yaml')).toMatchObject({ type: 'file_changed', kind: 'config' });
  });

  it('emits file_changed with id null for assets and ignores dotfiles and tmp files', async () => {
    await writeRaw('assets/pic.png', 'not-really-a-png');
    await waitFor(() => events.some((e) => e.path === 'assets/pic.png'));
    expect(events.find((e) => e.path === 'assets/pic.png')).toEqual({
      type: 'file_changed',
      path: 'assets/pic.png',
      id: null,
      kind: 'asset',
    });

    await writeRaw('notes/.hidden.md', 'x');
    await writeRaw('notes/x.md.tmp-abc', noteMd('n_tmp', 'Tmp', 'tmp'));
    await writeRaw('.flowr/junk.txt', 'junk');
    await sleep(500);
    expect(events.some((e) => e.path.includes('.hidden') || e.path.includes('.tmp-') || e.path.includes('.flowr'))).toBe(false);
  });
});
