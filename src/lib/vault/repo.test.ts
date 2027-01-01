import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { createRepo, initVault, migrateAgentsGuide, AGENTS_MD, LEGACY_AGENTS_MD_V1, type VaultRepo } from './repo';
import { parseMd, serializeMd } from './frontmatter';
import { FlowrConfig, NoteFrontmatter } from './schemas';
import { parseCanvas } from './canvasFormat';

let vaultDir: string;
let repo: VaultRepo;

const abs = (rel: string) => path.join(vaultDir, rel);
const read = (rel: string) => fs.readFile(abs(rel), 'utf8');
const exists = (rel: string) =>
  fs.access(abs(rel)).then(
    () => true,
    () => false,
  );
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await sleep(30);
  }
  throw new Error('waitFor timed out');
}

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-repo-'));
  await initVault(vaultDir);
  repo = createRepo(vaultDir, { debounceMs: 5 });
});

afterEach(async () => {
  await repo.close();
  await fs.rm(vaultDir, { recursive: true, force: true });
});

describe('initVault', () => {
  it('creates the full skeleton and default files', async () => {
    for (const d of ['notes', 'tasks', 'chats', 'brain/main', 'skills', 'plugins', 'assets', '.flowr/cache/web', '.flowr/logs', '.flowr/backups']) {
      expect(await exists(d)).toBe(true);
    }
    expect(await read('AGENTS.md')).toContain('# Flowr vault');
    expect(await read('AGENTS.md')).toContain('memories/*.md');
    expect(await read('.gitignore')).toBe('.flowr/\n.DS_Store\nThumbs.db\n');
    const cfg = FlowrConfig.parse(parseYaml(await read('flowr.yaml')));
    expect(cfg.model.provider).toBe('ollama');
    expect(cfg.version).toBe(1);
    expect(await exists('skills/deep-research/SKILL.md')).toBe(true);
    const skill = await read('skills/deep-research/SKILL.md');
    expect(skill).toContain('name: deep-research');
    expect(skill).toContain('## Sources');
  });

  it('is idempotent and never overwrites user-edited files', async () => {
    await fs.writeFile(abs('AGENTS.md'), 'my own rules\n', 'utf8');
    await fs.writeFile(abs('flowr.yaml'), 'version: 1\nvault:\n  name: Mine\n', 'utf8');
    await fs.writeFile(abs('skills/deep-research/SKILL.md'), 'my edited skill\n', 'utf8');
    await initVault(vaultDir);
    expect(await read('skills/deep-research/SKILL.md')).toBe('my edited skill\n');
    expect(await read('AGENTS.md')).toBe('my own rules\n');
    expect((await repo.getConfig()).vault.name).toBe('Mine');
  });
});

describe('migrateAgentsGuide', () => {
  it('replaces the old seeded guide with the current one (and is idempotent)', async () => {
    await fs.writeFile(abs('AGENTS.md'), LEGACY_AGENTS_MD_V1, 'utf8');
    expect(await migrateAgentsGuide(vaultDir)).toBe(true);
    expect(await read('AGENTS.md')).toBe(AGENTS_MD);
    expect(await read('AGENTS.md')).toContain('memories/*.md');
    expect(await migrateAgentsGuide(vaultDir)).toBe(false);
  });

  it('tolerates CRLF line endings and trailing whitespace in the legacy file', async () => {
    await fs.writeFile(abs('AGENTS.md'), LEGACY_AGENTS_MD_V1.replace(/\n/g, '\r\n') + '\r\n', 'utf8');
    expect(await migrateAgentsGuide(vaultDir)).toBe(true);
    expect(await read('AGENTS.md')).toBe(AGENTS_MD);
  });

  it('never touches a guide the user edited', async () => {
    await fs.writeFile(abs('AGENTS.md'), LEGACY_AGENTS_MD_V1 + '\n- my extra rule\n', 'utf8');
    expect(await migrateAgentsGuide(vaultDir)).toBe(false);
    expect(await read('AGENTS.md')).toContain('my extra rule');
  });

  it('leaves a missing AGENTS.md alone', async () => {
    await fs.rm(abs('AGENTS.md'));
    expect(await migrateAgentsGuide(vaultDir)).toBe(false);
  });
});

describe('notes and canvases', () => {
  it('createNote writes notes/<ws>/<slug>.md with valid frontmatter and markdown body', async () => {
    const note = await repo.createNote({
      title: 'Project Kickoff',
      parentPath: 'notes/Flowr',
      tags: ['flowr', 'ui'],
      icon: 'Folder',
      blocks: [
        { id: 'a', type: 'text', style: 'title', content: 'Kickoff' },
        { id: 'b', type: 'text', style: 'body', content: 'Hello <strong>world</strong>' },
      ],
    });
    expect(note.path).toBe('notes/Flowr/project-kickoff.md');
    const raw = await read(note.path);
    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toContain('Hello **world**');
    const { data, body } = parseMd(raw, NoteFrontmatter, note.path);
    expect(data).toMatchObject({ id: note.id, title: 'Project Kickoff', tags: ['flowr', 'ui'], icon: 'Folder' });
    expect(data.id).toMatch(/^n_[0-9a-f]{8}$/);
    expect(body).toBe('# Kickoff\nHello **world**\n');

    const ent = await repo.getEntity(note.id);
    expect(ent && 'blocks' in ent && ent.blocks.map((b) => [b.type, b.style, b.content])).toEqual([
      ['text', 'title', 'Kickoff'],
      ['text', 'body', 'Hello <strong>world</strong>'],
    ]);
    const tree = repo.listTree();
    // Folder entries also carry `updated` (newest descendant) for recency sorting — match the fields, not the whole object.
    expect(tree.find((t) => t.path === 'notes/Flowr')).toMatchObject({ parent: 'notes', kind: 'folder', id: null, title: 'Flowr' });
    expect(tree.find((t) => t.path === note.path)).toMatchObject({ kind: 'note', id: note.id, title: 'Project Kickoff' });
  });

  it('suffixes duplicate titles instead of overwriting', async () => {
    const a = await repo.createNote({ title: 'Same' });
    const b = await repo.createNote({ title: 'Same' });
    expect(a.path).toBe('notes/same.md');
    expect(b.path).toBe('notes/same-2.md');
  });

  it('updateNote changes blocks, tags and icon in place', async () => {
    const note = await repo.createNote({ title: 'Edit me', blocks: [{ id: 'x', type: 'text', style: 'body', content: 'old' }] });
    const upd = await repo.updateNote(note.id, {
      blocks: [{ id: 'y', type: 'text', style: 'body', content: 'new <em>text</em>' }],
      tags: ['t1'],
      icon: 'Star',
    });
    expect(upd.path).toBe(note.path);
    expect(upd.icon).toBe('Star');
    const raw = await read(note.path);
    expect(raw).toContain('new *text*');
    expect(raw).not.toContain('old');
  });

  it('stores raw Markdown bodies from the solid-page editor and returns them', async () => {
    const md = '# Heading\n\n<!-- flowr:list=dashed -->\n- item\n<!-- /flowr:list=dashed -->\n\nMath $x^2$ and it\'s preserved.';
    const note = await repo.createNote({ title: 'Solid note', markdown: md });
    expect(note.markdown).toBe(md);
    expect(await read(note.path)).toContain('<!-- flowr:list=dashed -->');
    const loaded = await repo.getEntity(note.id);
    expect(loaded && 'markdown' in loaded && loaded.markdown).toBe(md);
    // legacy block output remains for old editor/API consumers, without the markers
    expect(loaded && 'blocks' in loaded && loaded.blocks.some((b) => b.content.includes('flowr:'))).toBe(false);

    const updatedMd = md + '\n\nEdited paragraph.';
    const upd = await repo.updateNote(note.id, { markdown: updatedMd });
    expect(upd.markdown).toBe(updatedMd);
    expect(await read(note.path)).toContain('Edited paragraph.');
  });

  it('metadata-only PATCH leaves the existing Markdown body untouched', async () => {
    const legacyBody = '# Title\nBody line one\nBody line two';
    const note = await repo.createNote({ title: 'Keep body', markdown: legacyBody });
    const renamed = await repo.updateNote(note.id, { title: 'Keep body renamed', tags: ['qa'] });
    // Returned markdown is trimmed of the file's trailing newline; the body itself is not normalized.
    expect(renamed.markdown).toBe(legacyBody);
    const raw = await read(renamed.path);
    const { body } = parseMd(raw, NoteFrontmatter, renamed.path);
    expect(body).toBe(legacyBody + '\n');
  });

  it('renameEntity renames the file but keeps the id in frontmatter', async () => {
    const note = await repo.createNote({ title: 'First Name', parentPath: 'notes/Flowr' });
    const newPath = await repo.renameEntity(note.id, 'Second Name');
    expect(newPath).toBe('notes/Flowr/second-name.md');
    expect(await exists(note.path)).toBe(false);
    const { data } = parseMd(await read(newPath), NoteFrontmatter, newPath);
    expect(data.id).toBe(note.id);
    expect(data.title).toBe('Second Name');
    const ent = await repo.getEntity(note.id);
    expect(ent?.path).toBe(newPath);
    expect(repo.listTree().some((t) => t.path === note.path)).toBe(false);
  });

  it('moveEntity changes the folder and leaves nothing behind', async () => {
    const note = await repo.createNote({ title: 'Movable', parentPath: 'notes/Flowr' });
    const moved = await repo.moveEntity(note.id, 'notes/Personal');
    expect(moved).toBe('notes/Personal/movable.md');
    expect(await exists('notes/Flowr/movable.md')).toBe(false);
    expect(await exists(moved)).toBe(true);
    expect((await repo.getEntity(note.id))?.path).toBe(moved);
  });

  it('createCanvas / updateCanvas / getEntity round-trip a .flowr.json file', async () => {
    const canvas = await repo.createCanvas({ title: 'Map', parentPath: 'notes/Flowr' });
    expect(canvas.path).toBe('notes/Flowr/map.flowr.json');
    const initial = parseCanvas(await read(canvas.path));
    expect(initial).toMatchObject({
      formatVersion: 3,
      id: canvas.id,
      title: 'Map',
      scene: {
        activePageId: `${canvas.id}:page-1`,
        pages: [{ id: `${canvas.id}:page-1`, name: 'Page 1', shapes: [], bindings: [] }],
        camera: { x: 0, y: 0, scale: 1 },
      },
    });

    const shape = { id: 'e1', type: 'shape', shapeKind: 'rect', x: 10, y: 20, custom: { keep: true } };
    const upd = await repo.updateCanvas(canvas.id, {
      title: 'System Map',
      pages: [{ id: `${canvas.id}:page-1`, name: 'Page 1', shapes: [shape], bindings: [] }],
      activePageId: `${canvas.id}:page-1`,
      camera: { x: 5, y: 6, scale: 1.5 },
      background: { pattern: 'grid' },
    });
    expect(upd.path).toBe('notes/Flowr/system-map.flowr.json');
    expect(await exists(canvas.path)).toBe(false);
    const ent = await repo.getEntity(canvas.id);
    expect(ent && 'scene' in ent && ent.scene.pages[0].shapes[0]).toEqual(shape);
    expect(ent && 'scene' in ent && ent.scene.camera).toEqual({ x: 5, y: 6, scale: 1.5 });
    expect(ent && 'background' in ent && ent.background.pattern).toBe('grid');
  });

  it('deleteEntity removes a note file, or a whole notes folder', async () => {
    const a = await repo.createNote({ title: 'A', parentPath: 'notes/Flowr' });
    const b = await repo.createNote({ title: 'B', parentPath: 'notes/Flowr' });
    await repo.deleteEntity(a.id);
    expect(await exists(a.path)).toBe(false);
    expect(await repo.getEntity(a.id)).toBeNull();
    await repo.deleteEntity('notes/Flowr');
    expect(await exists('notes/Flowr')).toBe(false);
    expect(await repo.getEntity(b.id)).toBeNull();
    expect(repo.listTree().some((t) => t.path.startsWith('notes/Flowr'))).toBe(false);
  });
});

describe('tasks', () => {
  it('full lifecycle: create, done ⇄ completed_at, status, rename, delete', async () => {
    const t = await repo.createTask({ title: 'Ship vault core', priority: 'high', due: '2026-12-25', tags: ['vault'], body: 'Checklist\n' });
    expect(t.path).toBe('tasks/ship-vault-core.md');
    expect(t).toMatchObject({ status: 'todo', priority: 'high', due: '2026-12-25' });
    expect(t.id).toMatch(/^t_[0-9a-f]{8}$/);
    expect(await read(t.path)).toContain('tags:');

    const done = await repo.updateTask(t.id, { done: true });
    expect(done.status).toBe('done');
    expect(typeof done.completed_at).toBe('string');
    expect(parseMd(await read(t.path), (await import('./schemas')).TaskFrontmatter).data.status).toBe('done');

    const reopened = await repo.updateTask(t.id, { done: false });
    expect(reopened.status).toBe('todo');
    expect(reopened.completed_at).toBeNull();

    const inProgress = await repo.updateTask(t.id, { status: 'in-progress', priority: 'low', body: 'new body' });
    expect(inProgress).toMatchObject({ status: 'in-progress', priority: 'low', body: 'new body' });

    const renamed = await repo.updateTask(t.id, { title: 'Ship core v2' });
    expect(renamed.path).toBe('tasks/ship-core-v2.md');
    expect(await exists(t.path)).toBe(false);

    const list = await repo.listTasks();
    expect(list.map((x) => x.id)).toEqual([t.id]);
    await repo.deleteTask(t.id);
    expect(await repo.listTasks()).toEqual([]);
    expect(await exists(renamed.path)).toBe(false);
  });
});

describe('brain', () => {
  it('nodes, links → edges, link sync, dangling-link cleanup', async () => {
    expect(await repo.listBrains()).toEqual(['main']);
    const a = await repo.addBrainNode('main', {
      type: 'memory',
      label: 'Personal Identity',
      content: 'I value craft and honesty.',
      position: { x: 10, y: 20 },
      tag_name: 'identity',
      tag_color: '#3d7a5a',
    });
    const b = await repo.addBrainNode('main', { type: 'memory', label: 'Tech Stack' });
    expect(a.path).toBe('brain/main/personal-identity.md');
    expect(a.id).toMatch(/^b_[0-9a-f]{8}$/);

    let graph = await repo.getBrainGraph('main');
    expect(graph.nodes).toHaveLength(2);
    expect(graph.edges).toEqual([]);

    await repo.linkNodes(a.id, b.id, { label: 'relates to', from_side: 'right', to_side: 'left' });
    await repo.linkNodes(a.id, b.id); // idempotent
    graph = await repo.getBrainGraph('main');
    expect(graph.edges).toEqual([
      { id: `${a.id}__${b.id}`, from: a.id, to: b.id, label: 'relates to', from_side: 'right', to_side: 'left' },
    ]);
    expect(await read(a.path)).toContain(`to: ${b.id}`);

    await repo.unlinkNodes(a.id, b.id);
    expect((await repo.getBrainGraph('main')).edges).toEqual([]);

    await repo.linkNodes(a.id, b.id, { label: 'uses' });
    await repo.removeBrainNode(b.id);
    graph = await repo.getBrainGraph('main');
    expect(graph.nodes.map((n) => n.id)).toEqual([a.id]);
    expect(graph.edges).toEqual([]); // dangling link removed from a
    expect(await read(a.path)).not.toContain(b.id);

    const renamed = await repo.updateBrainNode(a.id, { label: 'Who I Am', content: 'updated memory' });
    expect(renamed.path).toBe('brain/main/who-i-am.md');
    expect(await exists(a.path)).toBe(false);
    expect(renamed.content).toBe('updated memory');
  });
});

describe('chats', () => {
  it('create, append turns, rename with date prefix, delete', async () => {
    const chat = await repo.createChat({ title: 'Best cars under 3k', model: 'ollama/qwen3:8b' });
    expect(chat.path).toMatch(/^chats\/\d{4}-\d{2}-\d{2}-best-cars-under-3k\.md$/);
    expect(chat.id).toMatch(/^k_[0-9a-f]{8}$/);

    await repo.appendTurn(chat.id, { role: 'user', content: 'which cars?' });
    const afterAi = await repo.appendTurn(chat.id, {
      role: 'assistant',
      content: 'A few options…',
      toolLog: 'web_search("cars under 3k")',
    });
    expect(afterAi.body).toContain('## User\n\nwhich cars?');
    expect(afterAi.body).toContain('## Flowr\n\nA few options…');
    expect(afterAi.body).toContain('<!-- tool: web_search("cars under 3k") -->');
    expect(afterAi.body.indexOf('## User')).toBeLessThan(afterAi.body.indexOf('## Flowr'));

    expect((await repo.listChats()).map((c) => c.title)).toEqual(['Best cars under 3k']);
    expect((await repo.getChat(chat.id))?.model).toBe('ollama/qwen3:8b');

    const renamed = await repo.renameChat(chat.id, 'Cars 2026');
    expect(renamed.path).toMatch(/^chats\/\d{4}-\d{2}-\d{2}-cars-2026\.md$/);
    expect(await exists(chat.path)).toBe(false);
    expect((await read(renamed.path)).includes('title: Cars 2026')).toBe(true);

    await repo.deleteChat(chat.id);
    expect(await repo.listChats()).toEqual([]);
    expect(await exists(renamed.path)).toBe(false);
  });

  it('stores Code session mode + project folder and lets the project change anytime', async () => {
    const proj = await repo.createChat({
      title: 'Fix parser',
      sessionMode: 'code',
      projectRoot: 'C:/Users/misha/Documents/Dev/flowr',
    });
    expect(proj.session_mode).toBe('code');
    expect(proj.project_root).toBe('C:/Users/misha/Documents/Dev/flowr');
    expect(proj.project_name).toBe('flowr');

    const unsorted = await repo.createChat({ title: 'Brainstorm', sessionMode: 'code' });
    expect(unsorted.session_mode).toBe('code');
    expect(unsorted.project_root).toBeUndefined();

    const moved = await repo.setChatProject(unsorted.id, { root: 'C:/work/other-repo', name: 'Other Repo' });
    expect(moved.project_root).toBe('C:/work/other-repo');
    expect(moved.project_name).toBe('Other Repo');

    const back = await repo.setChatProject(unsorted.id, { root: null });
    expect(back.project_root).toBeUndefined();
    expect(back.project_name).toBeUndefined();
    expect(await read(back.path)).not.toContain('project_root:');

    const plain = await repo.createChat({ title: 'Regular chat' });
    expect(plain.session_mode).toBe('chat');
  });
});

describe('config and env', () => {
  it('getConfig/updateConfig deep-merge and persist across instances', async () => {
    const defaults = await repo.getConfig();
    expect(defaults.model).toEqual({ provider: 'ollama', model: '', temperature: 0.7, fallbacks: [], favourite_models: [], hidden_models: [], picker_icons: true });

    const upd = await repo.updateConfig({ model: { provider: 'openrouter', model: 'deepseek/x' }, ui: { chat: { show_thinking: false } } });
    expect(upd.model).toEqual({ provider: 'openrouter', model: 'deepseek/x', temperature: 0.7, fallbacks: [], favourite_models: [], hidden_models: [], picker_icons: true });
    expect(upd.web.backend).toBe('ddgs');

    const raw = await read('flowr.yaml');
    expect(raw).toContain('provider: openrouter');

    await repo.close();
    repo = createRepo(vaultDir, { debounceMs: 5 });
    const again = await repo.getConfig();
    expect(again.model.provider).toBe('openrouter');
    expect((again as unknown as Record<string, unknown>).ui).toEqual({
      chat: {
        show_thinking: false,
        tool_display: 'compact',
        process_after: 'show',
        context_bar: 'linear',
        context_bar_code_only: true,
        show_working_notes: false,
        tool_cards: 'keep',
        tool_card_timeout_min: 3,
        mode: 'chat',
      },
      activity_island: true,
      startup: { view: 'last' },
      confirm_delete: true,
      appearance: {
        theme: 'dark',
        accent: 'blue',
        font: 'sans',
        sidebar_density: 'comfortable',
        reduce_motion: false,
        sidebar_colored_icons: true,
        interface_zoom: 100,
        text_size: 15,
      },
      browser: { search_engine: 'duckduckgo' },
    });
  });

  it('env keys: names only from getEnvKeys, values live in .flowr/.env', async () => {
    expect(await repo.getEnvKeys()).toEqual([]);
    await repo.setEnvKey('OPENROUTER_API_KEY', 'sk-test-123');
    await repo.setEnvKey('BRAVE_SEARCH_API_KEY', 'value with spaces #and hash');
    expect((await repo.getEnvKeys()).sort()).toEqual(['BRAVE_SEARCH_API_KEY', 'OPENROUTER_API_KEY']);
    const raw = await read('.flowr/.env');
    expect(raw).toContain('OPENROUTER_API_KEY=sk-test-123');
    expect(raw).toContain('BRAVE_SEARCH_API_KEY="value with spaces #and hash"');

    await repo.clearEnvKey('OPENROUTER_API_KEY');
    expect(await repo.getEnvKeys()).toEqual(['BRAVE_SEARCH_API_KEY']);
    expect(await read('.flowr/.env')).not.toContain('OPENROUTER_API_KEY');

    await expect(repo.setEnvKey('bad name', 'x')).rejects.toThrow(/invalid env key/);
  });
});

describe('watcher wiring', () => {
  it('an external file write shows up in listTree via the watcher → index', async () => {
    await repo.close();
    repo = createRepo(vaultDir, { watch: true, debounceMs: 5 });
    await sleep(400);
    const md = serializeMd(
      NoteFrontmatter.parse({ id: 'n_ext1', title: 'External', created: 'c', updated: 'u' }),
      'hello\n',
    );
    await fs.writeFile(abs('notes/external.md'), md, 'utf8');
    await waitFor(() => repo.listTree().some((t) => t.path === 'notes/external.md' && t.id === 'n_ext1'));
    const ent = await repo.getEntity('n_ext1');
    expect(ent?.title).toBe('External');
  });
});
