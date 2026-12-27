import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService } from '@/lib/vault/service';
import { serializeMd } from '@/lib/vault/frontmatter';
import { NoteFrontmatter } from '@/lib/vault/schemas';

import * as vaultRoute from './route';
import * as notesRoute from './notes/route';
import * as noteIdRoute from './notes/[id]/route';
import * as canvasesRoute from './canvases/route';
import * as canvasIdRoute from './canvases/[id]/route';
import * as tasksRoute from './tasks/route';
import * as taskIdRoute from './tasks/[id]/route';
import * as brainRoute from './brain/route';
import * as chatsRoute from './chats/route';
import * as chatIdRoute from './chats/[id]/route';
import * as eventsRoute from './events/route';
import * as rebuildRoute from './rebuild/route';
import * as flushRoute from './flush/route';
import * as inspectRoute from './inspect/route';
import * as foldersRoute from './folders/route';

let vaultDir: string;
let prevVault: string | undefined;

const req = (url: string, method: string, body?: unknown) =>
  new Request(`http://localhost${url}`, {
    method,
    ...(body !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
type Any = any;
const body = (r: Response) => r.json() as Promise<Any>;

async function initViaApi() {
  const res = await vaultRoute.POST(req('/api/vault', 'POST', { action: 'init', path: vaultDir }));
  expect(res.status).toBe(200);
  return body(res);
}

const exists = (rel: string) =>
  fs.access(path.join(vaultDir, rel)).then(
    () => true,
    () => false,
  );

beforeEach(async () => {
  prevVault = process.env.FLOWR_VAULT;
  delete process.env.FLOWR_DESKTOP;
  delete process.env.FLOWR_CONFIG_PATH;
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-api-'));
  process.env.FLOWR_VAULT = vaultDir;
});

afterEach(async () => {
  await closeVaultService();
  await fs.rm(vaultDir, { recursive: true, force: true });
  if (prevVault === undefined) delete process.env.FLOWR_VAULT;
  else process.env.FLOWR_VAULT = prevVault;
});

describe('GET/POST /api/vault', () => {
  it('reports an uninitialized vault without creating anything', async () => {
    const res = await vaultRoute.GET();
    expect(res.status).toBe(200);
    const j = await body(res);
    expect(j.vault).toEqual({ path: vaultDir, name: path.basename(vaultDir), exists: false });
    expect(j).toMatchObject({ config: null, tree: [], tasks: [], brains: [], chats: [], skills: [], plugins: [] });
    expect(await exists('notes')).toBe(false);
  });

  it('returns 503 from data routes while no vault exists', async () => {
    expect((await tasksRoute.GET()).status).toBe(503);
    expect((await brainRoute.GET(req('/api/vault/brain', 'GET'))).status).toBe(503);
    expect((await eventsRoute.GET()).status).toBe(503);
  });

  it('POST init creates the vault and returns the full bootstrap', async () => {
    const j = await initViaApi();
    expect(j.vault).toEqual({ path: vaultDir, name: path.basename(vaultDir), exists: true });
    expect(j.config.model.provider).toBe('ollama');
    expect(j.brains).toEqual(['main']);
    expect(j).toMatchObject({
      tree: [], tasks: [], chats: [], plugins: [],
    });
    // core + coding + design bundles are seeded by initVault (5m.3, 5q.3)
    expect(j.skills).toHaveLength(42);
    expect(j.skills.map((s: { name: string }) => s.name)).toEqual(
      expect.arrayContaining(['deep-research', 'flowr-notes', 'tdd', 'coding-workflow']),
    );
    expect(j.skills.find((s: { name: string }) => s.name === 'deep-research')).toMatchObject({
      bundle: 'core',
      source: 'bundled',
      enabled: true,
    });
    expect(await exists('skills/deep-research/SKILL.md')).toBe(true);
    expect(await exists('AGENTS.md')).toBe(true);
    expect(await exists('flowr.yaml')).toBe(true);
    expect(await exists('.flowr/logs')).toBe(true);
  });

  it('rejects unknown actions and missing paths', async () => {
    expect((await vaultRoute.POST(req('/api/vault', 'POST', { action: 'nope' }))).status).toBe(400);
    expect((await vaultRoute.POST(req('/api/vault', 'POST', { action: 'init' }))).status).toBe(400);
    expect((await vaultRoute.POST(new Request('http://localhost/api/vault', { method: 'POST', body: '{bad' }))).status).toBe(400);
  });
});

describe('notes routes', () => {
  it('create → get → patch (title, blocks, move) → delete', async () => {
    await initViaApi();
    const created = await body(
      await notesRoute.POST(
        req('/api/vault/notes', 'POST', {
          title: 'API Note',
          parentPath: 'notes/Flowr',
          tags: ['api'],
          blocks: [{ id: 'x', type: 'text', style: 'body', content: 'Hello <strong>vault</strong>' }],
        }),
      ),
    );
    expect(created.id).toMatch(/^n_[0-9a-f]{8}$/);
    expect(created.path).toBe('notes/Flowr/api-note.md');

    const got = await body(await noteIdRoute.GET(req(`/api/vault/notes/${created.id}`, 'GET'), ctx(created.id)));
    expect(got.title).toBe('API Note');
    expect(got.blocks[0].content).toBe('Hello <strong>vault</strong>');

    const renamed = await body(
      await noteIdRoute.PATCH(req(`/api/vault/notes/${created.id}`, 'PATCH', { title: 'API Note Two', blocks: [] }), ctx(created.id)),
    );
    expect(renamed.path).toBe('notes/Flowr/api-note-two.md');
    expect(await exists('notes/Flowr/api-note.md')).toBe(false);

    const moved = await body(
      await noteIdRoute.PATCH(req(`/api/vault/notes/${created.id}`, 'PATCH', { parentPath: 'notes/Other' }), ctx(created.id)),
    );
    expect(moved.path).toBe('notes/Other/api-note-two.md');

    const del = await noteIdRoute.DELETE(req(`/api/vault/notes/${created.id}`, 'DELETE'), ctx(created.id));
    expect(del.status).toBe(200);
    expect(await exists('notes/Other/api-note-two.md')).toBe(false);
    expect((await noteIdRoute.GET(req(`/api/vault/notes/${created.id}`, 'GET'), ctx(created.id))).status).toBe(404);

    // a canvas id is not a note
    expect((await notesRoute.POST(req('/api/vault/notes', 'POST', {}))).status).toBe(400);
  });

  it('accepts a client-chosen vault id and keeps it across renames', async () => {
    await initViaApi();
    const created = await body(await notesRoute.POST(req('/api/vault/notes', 'POST', { id: 'n_0badf00d', title: 'Client Id' })));
    expect(created).toMatchObject({ id: 'n_0badf00d', path: 'notes/client-id.md' });
    expect(await fs.readFile(path.join(vaultDir, 'notes/client-id.md'), 'utf8')).toContain('id: n_0badf00d');

    const renamed = await body(await noteIdRoute.PATCH(req('/api/vault/notes/n_0badf00d', 'PATCH', { title: 'Client Id Renamed' }), ctx('n_0badf00d')));
    expect(renamed).toMatchObject({ id: 'n_0badf00d', path: 'notes/client-id-renamed.md' });

    const canvas = await body(await canvasesRoute.POST(req('/api/vault/canvases', 'POST', { id: 'c_0badf00d', title: 'Client Canvas' })));
    expect(canvas.id).toBe('c_0badf00d');
    const task = await body(await tasksRoute.POST(req('/api/vault/tasks', 'POST', { id: 't_0badf00d', title: 'Client Task' })));
    expect(task.id).toBe('t_0badf00d');
  });
});

describe('canvas routes', () => {
  it('create → patch elements/background → get → delete', async () => {
    await initViaApi();
    const created = await body(await canvasesRoute.POST(req('/api/vault/canvases', 'POST', { title: 'Board', parentPath: 'notes/Flowr' })));
    expect(created.path).toBe('notes/Flowr/board.flowr.json');

    const pageId = `${created.id}:page-1`;
    const patched = await body(
      await canvasIdRoute.PATCH(
        req(`/api/vault/canvases/${created.id}`, 'PATCH', {
          pages: [{ id: pageId, name: 'Page 1', shapes: [{ id: 'e1', type: 'shape', shapeKind: 'rect', x: 1, y: 2 }], bindings: [] }],
          activePageId: pageId,
          camera: { x: 1, y: 2, scale: 1.5 },
          background: { pattern: 'dots' },
        }),
        ctx(created.id),
      ),
    );
    expect(patched.scene.pages[0].shapes).toHaveLength(1);
    expect(patched.scene.activePageId).toBe(pageId);
    expect(patched.scene.camera).toEqual({ x: 1, y: 2, scale: 1.5 });
    expect(patched.background.pattern).toBe('dots');

    const got = await body(await canvasIdRoute.GET(req(`/api/vault/canvases/${created.id}`, 'GET'), ctx(created.id)));
    expect(got.path).toBe('notes/Flowr/board.flowr.json');

    // a note id is not a canvas
    const note = await body(await notesRoute.POST(req('/api/vault/notes', 'POST', { title: 'Not canvas' })));
    expect((await canvasIdRoute.GET(req(`/api/vault/canvases/${note.id}`, 'GET'), ctx(note.id))).status).toBe(404);

    expect((await canvasIdRoute.DELETE(req(`/api/vault/canvases/${created.id}`, 'DELETE'), ctx(created.id))).status).toBe(200);
    expect(await exists('notes/Flowr/board.flowr.json')).toBe(false);
  });
});

describe('task routes', () => {
  it('POST → GET list → PATCH done → DELETE', async () => {
    await initViaApi();
    const created = await body(
      await tasksRoute.POST(req('/api/vault/tasks', 'POST', { title: 'Route task', due: '2026-12-30', priority: 'high' })),
    );
    expect(created.path).toBe('tasks/route-task.md');
    expect(created.status).toBe('todo');

    const list = await body(await tasksRoute.GET());
    expect(list.tasks.map((t: Any) => t.id)).toEqual([created.id]);

    const done = await body(await taskIdRoute.PATCH(req(`/api/vault/tasks/${created.id}`, 'PATCH', { done: true }), ctx(created.id)));
    expect(done.status).toBe('done');
    expect(typeof done.completed_at).toBe('string');

    const reopened = await body(await taskIdRoute.PATCH(req(`/api/vault/tasks/${created.id}`, 'PATCH', { status: 'todo' }), ctx(created.id)));
    expect(reopened.completed_at).toBeNull();

    expect((await tasksRoute.POST(req('/api/vault/tasks', 'POST', { title: '  ' }))).status).toBe(400);
    expect((await taskIdRoute.DELETE(req(`/api/vault/tasks/${created.id}`, 'DELETE'), ctx(created.id))).status).toBe(200);
    expect((await taskIdRoute.GET(req(`/api/vault/tasks/${created.id}`, 'GET'), ctx(created.id))).status).toBe(404);
    expect((await taskIdRoute.PATCH(req('/api/vault/tasks/t_missing', 'PATCH', {}), ctx('t_missing'))).status).toBe(404);
  });
});

describe('brain routes', () => {
  it('canvas-shaped state: add_node, update_node, connect, update_edge, disconnect, remove_node', async () => {
    await initViaApi();
    const a = await body(await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'add_node', type: 'memory', content: 'one' })));
    const b = await body(await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'add_node', type: 'memory', label: 'Second Memory', content: 'two' })));
    expect(a.id).toMatch(/^b_[0-9a-f]{8}$/);
    expect(a.node).toMatchObject({ id: a.id, type: 'memory', ref_id: null, created_by: 'user', enabled: true, pinned: false });
    expect(a.node.created_at).toBeTruthy();

    await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'update_node', node_id: b.id, updates: { priority: 2, pinned: true } }));
    await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'connect', from: a.id, to: b.id, label: 'relates', from_side: 'right', to_side: 'left' }));
    let state = await body(await brainRoute.GET(req('/api/vault/brain?brain_id=main', 'GET')));
    expect(state.brainId).toBe('main');
    expect(state.brains).toEqual([{ id: 'main', title: 'main', description: null, is_default: true, icon: null }]);
    expect(state.nodes).toHaveLength(2);
    expect(state.nodes.find((n: Any) => n.id === b.id)).toMatchObject({ priority: 2, pinned: true });
    expect(state.edges).toEqual([
      { id: `${a.id}__${b.id}`, from_node: a.id, to_node: b.id, label: 'relates', from_side: 'right', to_side: 'left' },
    ]);
    expect(state.compiledPreview).toContain('one');
    expect(state.budget.used).toBeGreaterThan(0);
    expect(state.budget.limit).toBe(2000);
    expect(state.perNodeCap).toBe(1000);
    expect(state.availableFolders).toEqual([]);

    await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'update_edge', edge_id: `${a.id}__${b.id}`, label: 'supports' }));
    await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'update_node', node_id: a.id, updates: { position: { x: 5, y: 6 } } }));
    state = await body(await brainRoute.GET(req('/api/vault/brain', 'GET')));
    expect(state.edges[0].label).toBe('supports');
    expect(state.nodes.find((n: Any) => n.id === a.id).position).toEqual({ x: 5, y: 6 });

    const light = await body(await brainRoute.GET(req('/api/vault/brain?brain_id=main&nodes_only=true', 'GET')));
    expect(light.nodes).toHaveLength(2);
    expect(light.compiledPreview).toBeUndefined();

    await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'disconnect', edge_id: `${a.id}__${b.id}` }));
    state = await body(await brainRoute.GET(req('/api/vault/brain?brain_id=main', 'GET')));
    expect(state.edges).toEqual([]);

    expect((await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'explode' }))).status).toBe(400);
    await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'remove_node', node_id: b.id }));
    state = await body(await brainRoute.GET(req('/api/vault/brain', 'GET')));
    expect(state.nodes.map((n: Any) => n.id)).toEqual([a.id]);
  });

  it('brains: create, list, rename (folder move), set_default, delete', async () => {
    await initViaApi();
    const created = await body(await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'create_brain', title: 'My Trading' })));
    expect(created.id).toBe('my-trading');

    let list = await body(await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'list_brains' })));
    expect(list.brains.map((b: Any) => b.id)).toEqual(['main', 'my-trading']);
    expect(list.brains[1].title).toBe('My Trading');

    const renamed = await body(await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'update_brain', brain_id: 'my-trading', title: 'Stocks', icon: '📈' })));
    expect(renamed.id).toBe('stocks');

    await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'set_default_brain', brain_id: 'stocks' }));
    list = await body(await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'list_brains' })));
    expect(list.brains.find((b: Any) => b.id === 'stocks')).toMatchObject({ title: 'Stocks', icon: '📈', is_default: true });

    const added = await body(await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'add_node', brain_id: 'stocks', type: 'memory', content: 'keep me' })));
    expect(added.id).toMatch(/^b_/);
    const state = await body(await brainRoute.GET(req('/api/vault/brain', 'GET')));
    expect(state.brainId).toBe('stocks');
    expect(state.nodes.some((n: Any) => (n.content ?? '').trim() === 'keep me')).toBe(true);

    expect((await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'delete_brain', brain_id: 'stocks' }))).status).toBe(200);
    list = await body(await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'list_brains' })));
    expect(list.brains.map((b: Any) => b.id)).toEqual(['main']);
    expect((await brainRoute.POST(req('/api/vault/brain', 'POST', { action: 'delete_brain', brain_id: 'main' }))).status).toBe(400);
  });
});

describe('chat routes', () => {
  it('create → append turns → list/get → rename → delete', async () => {
    await initViaApi();
    const chat = await body(await chatsRoute.POST(req('/api/vault/chats', 'POST', { title: 'API Chat', model: 'ollama/qwen3:8b' })));
    expect(chat.path).toMatch(/^chats\/\d{4}-\d{2}-\d{2}-api-chat\.md$/);

    const turn1 = await body(await chatIdRoute.POST(req(`/api/vault/chats/${chat.id}`, 'POST', { role: 'user', content: 'hi' }), ctx(chat.id)));
    expect(turn1.body).toContain('## User\n\nhi');
    const turn2 = await body(
      await chatIdRoute.POST(req(`/api/vault/chats/${chat.id}`, 'POST', { role: 'assistant', content: 'hello', toolLog: 'web_search()' }), ctx(chat.id)),
    );
    expect(turn2.body).toContain('<!-- tool: web_search() -->');
    expect((await chatIdRoute.POST(req(`/api/vault/chats/${chat.id}`, 'POST', { role: 'system', content: 'x' }), ctx(chat.id))).status).toBe(400);

    const list = await body(await chatsRoute.GET());
    expect(list.chats.map((c: Any) => c.title)).toEqual(['API Chat']);

    const renamed = await body(await chatIdRoute.PATCH(req(`/api/vault/chats/${chat.id}`, 'PATCH', { title: 'Renamed Chat' }), ctx(chat.id)));
    expect(renamed.path).toMatch(/^chats\/\d{4}-\d{2}-\d{2}-renamed-chat\.md$/);

    const got = await body(await chatIdRoute.GET(req(`/api/vault/chats/${chat.id}`, 'GET'), ctx(chat.id)));
    expect(got.body).toContain('## Flowr');

    expect((await chatIdRoute.DELETE(req(`/api/vault/chats/${chat.id}`, 'DELETE'), ctx(chat.id))).status).toBe(200);
    expect((await chatsRoute.GET()).status).toBe(200);
    expect((await body(await chatsRoute.GET())).chats).toEqual([]);
  });
});

describe('rebuild + flush', () => {
  it('rebuilds the index from disk and flushes pending writes', async () => {
    await initViaApi();
    await notesRoute.POST(req('/api/vault/notes', 'POST', { title: 'Indexed One' }));
    await notesRoute.POST(req('/api/vault/notes', 'POST', { title: 'Indexed Two' }));

    // 2 notes + flowr.yaml (config is indexed too) + the 42 seeded bundled skills
    const rebuilt = await body(await rebuildRoute.POST());
    expect(rebuilt).toEqual({ indexed: 45, broken: 0 });
    expect((await body(await rebuildRoute.POST())).indexed).toBe(45);

    const flushed = await body(await flushRoute.POST());
    expect(flushed).toEqual({ ok: true });
  });
});

describe('events route (SSE)', () => {
  it('streams file_changed events for external writes', async () => {
    await initViaApi();
    const res = await eventsRoute.GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();

    const first = await reader.read();
    expect(decoder.decode(first.value)).toContain(': connected');

    // let the watcher finish initializing, then write a file outside the app
    await new Promise((r) => setTimeout(r, 450));
    const md = serializeMd(NoteFrontmatter.parse({ id: 'n_sse1', title: 'SSE Note', created: 'c', updated: 'u' }), 'hello\n');
    await fs.writeFile(path.join(vaultDir, 'notes/sse-note.md'), md, 'utf8');

    let seen = '';
    const deadline = Date.now() + 5000;
    while (!seen.includes('notes/sse-note.md') && Date.now() < deadline) {
      const chunk = await Promise.race([
        reader.read(),
        new Promise<{ value?: undefined; done: true }>((r) => setTimeout(() => r({ done: true }), 500)),
      ]);
      if (chunk.value) seen += decoder.decode(chunk.value);
    }
    expect(seen).toContain('"type":"file_changed"');
    expect(seen).toContain('"path":"notes/sse-note.md"');
    expect(seen).toContain('"id":"n_sse1"');
    await reader.cancel();
  });
});

describe('first-run folder validation', () => {
  const inspect = (p: string) => inspectRoute.GET(new Request(`http://localhost/api/vault/inspect?path=${encodeURIComponent(p)}`));

  it('inspect reports missing / file / empty / vault / non-empty folders', async () => {
    await initViaApi();
    // missing
    expect(await body(await inspect(path.join(vaultDir, 'new-vault')))).toMatchObject({
      exists: false, isDirectory: false, isVault: false, isEmpty: false,
    });
    // a file
    const file = path.join(vaultDir, 'plain.txt');
    await fs.writeFile(file, 'x');
    expect(await body(await inspect(file))).toMatchObject({ exists: true, isDirectory: false, isVault: false });
    // empty dir
    const empty = path.join(vaultDir, 'empty');
    await fs.mkdir(empty);
    expect(await body(await inspect(empty))).toMatchObject({ exists: true, isDirectory: true, isVault: false, isEmpty: true, entryCount: 0 });
    // non-empty, not a vault
    await fs.writeFile(path.join(empty, 'photo.jpg'), 'x');
    expect(await body(await inspect(empty))).toMatchObject({ exists: true, isDirectory: true, isVault: false, isEmpty: false, entryCount: 1 });
    // vault
    expect(await body(await inspect(vaultDir))).toMatchObject({ exists: true, isDirectory: true, isVault: true });
    expect((await inspectRoute.GET(new Request('http://localhost/api/vault/inspect'))).status).toBe(400);
  });

  it('init refuses non-empty folders and files, accepts empty folders and existing vaults', async () => {
    const full = path.join(vaultDir, 'real-folder');
    await fs.mkdir(full);
    await fs.writeFile(path.join(full, 'taxes.pdf'), 'x');
    const rejected = await vaultRoute.POST(req('/api/vault', 'POST', { action: 'init', path: full }));
    expect(rejected.status).toBe(400);
    expect((await body(rejected)).error).toContain('already has files');
    expect(await exists('real-folder/flowr.yaml')).toBe(false);

    const filePath = path.join(vaultDir, 'note.txt');
    await fs.writeFile(filePath, 'x');
    expect((await vaultRoute.POST(req('/api/vault', 'POST', { action: 'init', path: filePath }))).status).toBe(400);

    const empty = path.join(vaultDir, 'fresh');
    await fs.mkdir(empty);
    const okRes = await vaultRoute.POST(req('/api/vault', 'POST', { action: 'init', path: empty }));
    expect(okRes.status).toBe(200);
    expect(await exists('fresh/flowr.yaml')).toBe(true);
    expect(await exists('fresh/AGENTS.md')).toBe(true);

    // pointing at an existing vault opens it, never wipes or re-creates files
    const again = await vaultRoute.POST(req('/api/vault', 'POST', { action: 'init', path: empty }));
    expect(again.status).toBe(200);
    expect((await body(again)).vault.exists).toBe(true);
  });
});

describe('folders route (folders on disk)', () => {
  it('creates a folder on disk and lists it in the tree even when empty', async () => {
    await initViaApi();
    const created = await foldersRoute.POST(req('/api/vault/folders', 'POST', { path: 'notes/Clients' }));
    expect(created.status).toBe(201);
    expect(await body(created)).toEqual({ path: 'notes/Clients' });
    expect(await exists('notes/Clients')).toBe(true);

    const nested = await foldersRoute.POST(req('/api/vault/folders', 'POST', { path: 'notes/Clients/VIP' }));
    expect(nested.status).toBe(201);
    expect(await exists('notes/Clients/VIP')).toBe(true);

    const boot = await body(await vaultRoute.GET());
    const paths = boot.tree.map((t: Any) => `${t.kind}:${t.path}`);
    expect(paths).toContain('folder:notes/Clients');
    expect(paths).toContain('folder:notes/Clients/VIP');

    // creating again is a harmless no-op; bad paths are rejected
    expect((await foldersRoute.POST(req('/api/vault/folders', 'POST', { path: 'notes/Clients' }))).status).toBe(201);
    expect((await foldersRoute.POST(req('/api/vault/folders', 'POST', { path: 'notes/../escape' }))).status).toBe(400);
    expect((await foldersRoute.POST(req('/api/vault/folders', 'POST', { path: 'chats/x' }))).status).toBe(400);
    expect((await foldersRoute.POST(req('/api/vault/folders', 'POST', { path: 'notes' }))).status).toBe(400);
  });

  it('renaming a folder moves the directory and its notes, keeping ids', async () => {
    await initViaApi();
    await foldersRoute.POST(req('/api/vault/folders', 'POST', { path: 'notes/Untitled' }));
    const note = await body(
      await notesRoute.POST(req('/api/vault/notes', 'POST', { title: 'Inside', parentPath: 'notes/Untitled' })),
    );
    expect(note.path).toBe('notes/Untitled/inside.md');

    const res = await foldersRoute.PATCH(req('/api/vault/folders', 'PATCH', { from: 'notes/Untitled', to: 'notes/Project X' }));
    expect(res.status).toBe(200);
    expect(await body(res)).toEqual({ path: 'notes/Project X' });
    expect(await exists('notes/Untitled')).toBe(false);
    expect(await exists('notes/Project X/inside.md')).toBe(true);

    const got = await body(await noteIdRoute.GET(req(`/api/vault/notes/${note.id}`, 'GET'), ctx(note.id)));
    expect(got).toMatchObject({ id: note.id, path: 'notes/Project X/inside.md', title: 'Inside' });
    const boot = await body(await vaultRoute.GET());
    expect(boot.tree.some((t: Any) => t.kind === 'folder' && t.path === 'notes/Project X')).toBe(true);
    expect(boot.tree.some((t: Any) => t.kind === 'note' && t.path === 'notes/Project X/inside.md' && t.id === note.id)).toBe(true);

    // renaming onto an existing folder is refused; missing source is 404
    await foldersRoute.POST(req('/api/vault/folders', 'POST', { path: 'notes/Taken' }));
    expect((await foldersRoute.PATCH(req('/api/vault/folders', 'PATCH', { from: 'notes/Project X', to: 'notes/Taken' }))).status).toBe(400);
    expect((await foldersRoute.PATCH(req('/api/vault/folders', 'PATCH', { from: 'notes/Ghost', to: 'notes/Ghost2' }))).status).toBe(404);
    expect((await foldersRoute.PATCH(req('/api/vault/folders', 'PATCH', { from: 'notes/Project', to: 'notes/Project/sub' }))).status).toBe(400);
  });
});
