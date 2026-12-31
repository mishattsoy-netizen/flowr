import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { ToolRegistry } from '../registry'
import { builtinTools, registerBuiltinTools } from './index'
import { createBuiltinEngine } from '../loop'
import type { AgentEvent } from '../engine'
import type { ChatMessage, ModelClient, ModelRequest, ModelToolCall } from '../models/types'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'

let vaultDir: string
let repo: VaultRepo
let reg: ToolRegistry

async function call(name: string, args: Record<string, unknown> = {}): Promise<string> {
  const tool = reg.get(name)
  if (!tool) throw new Error(`tool not registered: ${name}`)
  return tool.execute(args, { vaultDir })
}

function isError(text: string): boolean {
  try {
    const v = JSON.parse(text) as { error?: unknown }
    return typeof v.error === 'string'
  } catch {
    return false
  }
}

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-tools-'))
  await initVault(vaultDir)
  repo = createRepo(vaultDir, { debounceMs: 5 })
  reg = new ToolRegistry()
  registerBuiltinTools(reg, { repo })
})

afterEach(async () => {
  await repo.close()
  await fs.rm(vaultDir, { recursive: true, force: true })
})

describe('registerBuiltinTools', () => {
  it('registers the content, task and brain tools with final names', () => {
    expect(reg.names().sort()).toEqual(
      [
        'add_components',
        'add_shapes',
        'archive_profile',
        'arrange_shapes',
        'ask_user',
        'attach_asset',
        'brain_add_node',
        'brain_context',
        'brain_link',
        'brain_remove_node',
        'brain_update_node',
        'close_split',
        'connect_shapes',
        'connector_fetch',
        'convert_markdown',
        'copy_asset',
        'create_content',
        'create_design_page',
        'create_design_system',
        'create_page',
        'create_profile',
        'create_skill',
        'create_task',
        'delete_design_system',
        'delete_shapes',
        'delete_skill',
        'delete_vault_items',
        'design_tokens',
        'design_check',
        'edit_design_pages',
        'edit_file',
        'export_design_page',
        'export_document',
        'flowr_health',
        'flowr_repair',
        'list_assets',
        'list_chats',
        'list_content',
        'list_design_pages',
        'list_design_systems',
        'list_files',
        'list_pages',
        'list_processes',
        'list_profiles',
        'list_tasks',
        'list_vault_assets',
        'media_transcribe',
        'open_in_split',
        'page_kit',
        'present_choices',
        'read_attachment',
        'read_chat',
        'read_content',
        'read_design_page',
        'read_design_system',
        'read_file',
        'read_page',
        'read_profile',
        'read_skill',
        'render_widget',
        'request_capability',
        'run_command',
        'search_assets',
        'search_chats',
        'search_content',
        'search_files',
        'set_chat_title',
        'set_split',
        'stop_process',
        'telegram_send',
        'telegram_send_file',
        'update_content',
        'update_design_system',
        'update_page',
        'update_plan',
        'update_profile',
        'update_shape',
        'update_skill',
        'update_tasks',
        'vault_add',
        'vault_audit',
        'vault_copy',
        'vault_create',
        'vault_import',
        'vault_inspect',
        'vault_list',
        'vault_tidy',
        'view_attachment',
        'workspace_state',
        'write_file',
      ].sort(),
    )
    expect(builtinTools({ repo })).toHaveLength(90)
    // every registered tool exposes a provider-safe schema
    for (const schema of reg.list()) {
      expect(schema.name).toMatch(/^[a-zA-Z0-9_-]+$/)
      expect(schema.description.length).toBeGreaterThan(10)
      expect(schema.parameters.type).toBe('object')
    }
  })

  it('set_chat_title renames the current chat and sanitizes the title', async () => {
    const chat = await repo.createChat({ title: 'raw first prompt' })
    const tool = reg.get('set_chat_title')
    if (!tool) throw new Error('set_chat_title not registered')
    const result = await tool.execute({ title: '  "Fix Code Widgets."  ' }, { vaultDir, chatId: chat.id })
    expect(result).toContain('Fix Code Widgets')
    expect((await repo.getChat(chat.id))?.title).toBe('Fix Code Widgets')

    const empty = await tool.execute({ title: '  ""  ' }, { vaultDir, chatId: chat.id })
    expect(isError(empty)).toBe(true)

    const noChat = await tool.execute({ title: 'Some title' }, { vaultDir })
    expect(isError(noChat)).toBe(true)
  })

  it('marks only read-only tools as parallelSafe', () => {
    const safe = builtinTools({ repo })
      .filter((t) => t.parallelSafe)
      .map((t) => t.name)
      .sort()
    expect(safe).toEqual([
      'brain_context',
      'convert_markdown',
      'design_tokens',
      'flowr_health',
      'list_assets',
      'list_chats',
      'list_content',
      'list_design_pages',
      'list_design_systems',
      'list_files',
      'list_pages',
      'list_processes',
      'list_profiles',
      'list_tasks',
      'list_vault_assets',
      'page_kit',
      'read_attachment',
      'read_chat',
      'read_content',
      'read_design_page',
      'read_design_system',
      'read_file',
      'read_page',
      'read_profile',
      'read_skill',
      'request_capability',
      'search_assets',
      'search_chats',
      'search_content',
      'search_files',
      'vault_audit',
      'vault_inspect',
      'vault_list',
      'view_attachment',
      'workspace_state',
    ])
  })
})

describe('content tools', () => {
  it('create_content → list_content → read_content round-trip', async () => {
    const created = await call('create_content', {
      title: 'Trading Journal',
      parent_path: 'notes/Journal',
      content: '# Monday\n\nMarket opened red. I held my plan.',
      tags: ['trading'],
    })
    expect(created).toMatch(/^Created note "Trading Journal" at notes\/Journal\/[a-z0-9-]+\.md\.$/)
    const notePath = created.match(/at (\S+)\.$/m)![1]

    const list = await call('list_content', { path: 'notes' })
    expect(list).toContain(`[note] ${notePath}`)
    expect(list).not.toContain('(n_')
    expect(list).toContain('[folder] notes/Journal/')
    expect(isError(list)).toBe(false)

    const raw = await call('read_content', { path: notePath })
    expect(raw).toContain('title: Trading Journal')
    expect(raw).toContain('tags:')
    expect(raw).toContain('trading')
    expect(raw).toContain('I held my plan.')
  })

  it('create_content/update_content keep raw Markdown, LaTeX backslashes and Flowr markers', async () => {
    const latex = '$$\nCR = \\frac{L_{\\text{lighter}} + 0.05}{L_{\\text{darker}} + 0.05}\n$$\n\nInline math $CR \\geq 4.5$ and highlight <span style="background-color:#FFF3B0">lit</span>.'
    const created = await call('create_content', { title: 'Math note', content: latex })
    const notePath = created.match(/at (\S+)\.$/m)![1]
    let raw = await call('read_content', { path: notePath })
    expect(raw).toContain('\\frac{L_{\\text{lighter}} + 0.05}')
    expect(raw).toContain('$CR \\geq 4.5$')
    expect(raw).toContain('<span style="background-color:#FFF3B0">lit</span>')
    const marker = '<!-- flowr:list=dashed -->\n- one\n<!-- /flowr:list=dashed -->'
    await call('update_content', { path: notePath, content: marker, mode: 'append' })
    raw = await call('read_content', { path: notePath })
    expect(raw).toContain('\\frac{L_{\\text{lighter}} + 0.05}')
    expect(raw).toContain('<!-- flowr:list=dashed -->')
    expect(raw).not.toContain('\\<!--')
  })

  it('strips pasted YAML frontmatter instead of duplicating it in the body', async () => {
    const body = '---\nid: fake\ntitle: Fake\ntags:\n  - a\n---\n\n# Real body\n\nText.'
    const created = await call('create_content', { title: 'Clean', content: body })
    const notePath = created.match(/at (\S+)\.$/m)![1]
    const raw = await call('read_content', { path: notePath })
    expect(raw.match(/^id:/gm)?.length).toBe(1)
    expect(raw.match(/^title:/gm)?.length).toBe(1)
    expect(raw).toContain('# Real body')
    const replaced = await call('update_content', {
      path: notePath,
      content: '---\ntitle: Fake again\n---\n\nUpdated **body** with $x^2$.',
    })
    expect(replaced).toContain('Updated note')
    const after = await call('read_content', { path: notePath })
    expect(after.match(/^title:/gm)?.length).toBe(1)
    expect(after).toContain('Updated **body** with $x^2$.')
  })

  it('list_content filters by kind and reports a missing folder', async () => {
    await call('create_content', { title: 'A', content: 'a' })
    // the vault has no subfolders yet → everything lives directly under notes/
    expect(await call('list_content', { kind: 'folder' })).toBe('The vault has no notes or canvases yet.')
    await call('create_content', { title: 'B', parent_path: 'notes/Journal', content: 'b' })
    const folders = await call('list_content', { kind: 'folder' })
    expect(folders).toContain('[folder] notes/Journal/')
    expect(folders).not.toContain('[note]')
    expect(await call('list_content', { path: 'notes/Nope' })).toBe('Nothing found under "notes/Nope".')
    expect(isError(await call('list_content', { kind: 'weird' }))).toBe(true)
  })

  it('search_content finds notes by body text and reports misses', async () => {
    const created = await call('create_content', { title: 'Painting notes', content: 'Underpainting needs ochre and burnt umber.' })
    const notePath = created.match(/at (\S+)\.$/m)![1]
    const hits = await call('search_content', { query: 'ochre' })
    expect(hits).toContain('Painting notes')
    expect(hits).toContain(`[note] ${notePath}`)
    expect(hits).not.toContain('(n_')
    expect(isError(hits)).toBe(false)

    expect(await call('search_content', { query: 'zzzznotfound' })).toBe('No results for "zzzznotfound".')
    expect(isError(await call('search_content', { query: '   ' }))).toBe(true)
  })

  it('update_content replaces and appends by path, and renames/tags when asked', async () => {
    const created = await call('create_content', { title: 'Draft', content: 'First line.' })
    const notePath = created.match(/at (\S+)\.$/m)![1]

    const replaced = await call('update_content', { path: notePath, content: 'Replaced body.' })
    expect(replaced).toContain('Updated note "Draft" at')
    expect(replaced).not.toContain('(n_')
    let raw = await call('read_content', { path: notePath })
    expect(raw).toContain('Replaced body.')
    expect(raw).not.toContain('First line.')

    await call('update_content', { path: notePath, content: 'Second line.', mode: 'append', tags: ['x'] })
    raw = await call('read_content', { path: notePath })
    expect(raw).toContain('Replaced body.')
    expect(raw).toContain('Second line.')
    expect(raw).toContain('x')

    const renamed = await call('update_content', { path: notePath, content: 'Replaced body.', title: 'Final' })
    expect(renamed).toMatch(/Updated note "Final"/)
  })

  it('update_content validates its inputs and reports missing notes', async () => {
    expect(isError(await call('update_content', { content: 'x' }))).toBe(true) // no id/path
    expect(isError(await call('update_content', { id: 'n_00000000' }))).toBe(true) // no content
    expect(isError(await call('update_content', { id: 'n_deadbeef', content: 'x' }))).toBe(true) // missing note
    expect(isError(await call('update_content', { path: 'notes/Nope.md', content: 'x' }))).toBe(true)
    expect(isError(await call('update_content', { id: 'x', content: 'y', mode: 'prepend' }))).toBe(true)
  })

  it('read_content blocks paths outside the vault and internal files', async () => {
    expect(isError(await call('read_content', { path: '../outside.txt' }))).toBe(true)
    expect(isError(await call('read_content', { path: '.flowr/.env' }))).toBe(true)
    expect(isError(await call('read_content', { path: '.git/config' }))).toBe(true)
    expect(isError(await call('read_content', { path: 'notes/Does Not Exist.md' }))).toBe(true)
    expect(isError(await call('read_content', {}))).toBe(true)
  })

  it('create_content requires a title', async () => {
    expect(isError(await call('create_content', {}))).toBe(true)
  })
})

describe('task tools', () => {
  it('create_task → list_tasks → update_task (done, priority, due, tag)', async () => {
    const created = await call('create_task', {
      title: 'Study maturita maths',
      priority: 'high',
      due: '2027-05-20',
      folder: 'School',
      tags: ['school'],
    })
    expect(created).toBe('Created task "Study maturita maths" — status todo.')
    expect(created).not.toContain('t_')

    const list = await call('list_tasks')
    expect(list).toContain('- [ ] Study maturita maths')
    expect(list).toContain('priority=high')
    expect(list).toContain('due=2027-05-20')
    expect(list).toContain('folder=School')
    expect(list).toContain('tags=school')
    expect(list).not.toContain('id=')
    expect(list).not.toContain('path=')

    const withIds = await call('list_tasks', { include_ids: true })
    expect(withIds).toMatch(/id=t_[0-9a-f]{8}/)

    // no ids needed anymore: address the task by its title (batch tool, one title)
    const done = await call('update_tasks', { tasks: ['Study maturita maths'], done: true, priority: 'low', due: null, tag: 'exam' })
    expect(done).toBe('Updated 1 task: "Study maturita maths" (done).')
    const after = await call('list_tasks')
    expect(after).toContain('- [x] Study maturita maths')
    expect(after).toContain('priority=low')
    expect(after).toContain('exam')
    expect(after).not.toContain('due=')

    expect(await call('list_tasks', { status: 'todo' })).toBe('No tasks match the filter.')
    expect(await call('list_tasks', { status: 'done' })).toContain('Study maturita maths')
  })

  it('validates inputs and reports missing tasks', async () => {
    expect(isError(await call('create_task', {}))).toBe(true)
    expect(isError(await call('create_task', { title: 'x', status: 'waiting' }))).toBe(true)
    expect(isError(await call('create_task', { title: 'x', priority: 'urgent' }))).toBe(true)
    expect(isError(await call('update_tasks', { tasks: ['t_deadbeef'], done: true }))).toBe(true)
    expect(isError(await call('update_tasks', { tasks: ['x'], done: true }))).toBe(true)
    await call('create_task', { title: 'Body task', body: 'some notes' })
    const renamed = await call('update_tasks', { tasks: ['Body task'], body: 'changed notes', title: 'Renamed body task' })
    expect(renamed).toBe('Updated 1 task: "Renamed body task" (todo).')
    const all = await repo.listTasks()
    const task = all.find((x) => x.title === 'Renamed body task')
    expect(task?.body.trim()).toBe('changed notes')
    expect(await call('list_tasks')).toContain('Renamed body task')
    expect(isError(await call('update_tasks', { tasks: ['No such task'], done: true }))).toBe(true)
  })
})

describe('brain tools', () => {
  it('brain_context on an empty brain says so', async () => {
    expect(await call('brain_context')).toBe('The "main" brain has no active nodes yet.')
    expect(await call('brain_context', { brain: 'other' })).toBe('The "other" brain has no active nodes yet.')
  })

  it('legacy brain memory node → brain_context includes it; brain_update_node changes it', async () => {
    const node = await repo.addBrainNode('main', {
      type: 'memory',
      label: 'Editor',
      content: 'Prefers Russian in chat, English in code.',
      pinned: true,
      priority: 3,
    })
    const id = node.id

    const ctx = await call('brain_context')
    expect(ctx).toContain('[BRAIN]')
    expect(ctx).toContain('Editor')
    expect(ctx).toContain('Prefers Russian in chat, English in code.')

    const upd = await call('brain_update_node', { id, label: 'Language', content: 'Russian in chat.', enabled: true })
    expect(upd).toBe(`Updated brain node ${id} "Language".`)
    const ctx2 = await call('brain_context')
    expect(ctx2).toContain('Language')
    expect(ctx2).toContain('Russian in chat.')
    expect(ctx2).not.toContain('Prefers Russian in chat')
  })

  it('brain_add_node type memory saves a Memory-page record (memories/)', async () => {
    const saved = await call('brain_add_node', {
      type: 'memory',
      label: 'Prefers short answers',
      content: 'No filler, direct replies.',
      priority: 3,
      pinned: true,
    })
    expect(saved).toMatch(/^Saved memory "Prefers short answers" — id m_[0-9a-f]{8}, path memories\/[a-z0-9-]+\.md\./)
    const memories = await repo.listMemories()
    const rec = memories.find((m) => m.title === 'Prefers short answers')
    expect(rec).toBeTruthy()
    expect(rec?.body).toContain('No filler')
    expect(rec?.source.created_by).toBe('agent')
    expect(rec?.pinned).toBe(true)
    // A memory is not a brain-canvas node; the Memory page is the source of truth for it.
    const graph = await repo.getBrainGraph('main')
    expect(graph.nodes.some((n) => n.label === 'Prefers short answers')).toBe(false)
  })

  it('brain_link connects two nodes and rejects bad ids', async () => {
    const a = (await call('brain_add_node', { type: 'entity', label: 'A', content: 'a', pinned: true })).match(/b_[0-9a-f]{8}/)![0]
    const b = (await call('brain_add_node', { type: 'entity', label: 'B', content: 'b', pinned: true })).match(/b_[0-9a-f]{8}/)![0]
    expect(await call('brain_link', { from: a, to: b, label: 'related to' })).toBe(`Linked ${a} → ${b}.`)

    const graph = await repo.getBrainGraph('main')
    const edge = graph.edges.find((e) => e.from === a && e.to === b)
    expect(edge?.label).toBe('related to')

    expect(isError(await call('brain_link', { from: a, to: a }))).toBe(true)
    expect(isError(await call('brain_link', { from: a, to: 'b_deadbeef' }))).toBe(true)
    expect(isError(await call('brain_link', { from: 'b_deadbeef', to: b }))).toBe(true)
    expect(isError(await call('brain_link', { from: a, to: b, from_side: 'middle' }))).toBe(true)
  })

  it('brain_remove_node only prepares a delete confirmation payload; links drop once the repo removes it', async () => {
    const a = (await call('brain_add_node', { type: 'entity', label: 'A', content: 'a' })).match(/b_[0-9a-f]{8}/)![0]
    const b = (await call('brain_add_node', { type: 'entity', label: 'B', content: 'b' })).match(/b_[0-9a-f]{8}/)![0]
    await call('brain_link', { from: a, to: b })
    const pending = JSON.parse(await call('brain_remove_node', { id: b })) as {
      confirmation: string
      id: string
      at: number
      items: Array<{ kind: string; id: string; title: string; path?: string }>
    }
    expect(pending).toMatchObject({
      confirmation: 'delete',
      id: expect.stringMatching(/^del_/),
      at: expect.any(Number),
      items: [{ kind: 'memory', id: b, title: 'B' }],
    })
    expect(pending.items[0].path).toMatch(/^brain\/main\/.+\.md$/)
    // Nothing is deleted until the user confirms in the UI.
    const before = await repo.getBrainGraph('main')
    expect(before.nodes.map((n) => n.id).sort()).toEqual([a, b].sort())
    expect(before.edges).toHaveLength(1)

    await repo.removeBrainNode(b)
    const graph = await repo.getBrainGraph('main')
    expect(graph.nodes.map((n) => n.id)).toEqual([a])
    expect(graph.edges).toEqual([])
    expect(isError(await call('brain_remove_node', { id: b }))).toBe(true)
  })

  it('delete_vault_items resolves memory records and legacy brain memory nodes by id or title', async () => {
    const a = (await call('brain_add_node', { type: 'memory', label: 'Favourite colour', content: 'blue' })).match(/m_[0-9a-f]{8}/)![0]
    const payload = JSON.parse(await call('delete_vault_items', { items: [{ kind: 'memory', title: 'favourite colour' }] })) as {
      confirmation: string
      items: Array<{ kind: string; id: string; title: string; path?: string }>
    }
    expect(payload.confirmation).toBe('delete')
    expect(payload.items).toMatchObject([{ kind: 'memory', id: a, title: 'Favourite colour' }])
    expect(payload.items[0].path).toMatch(/^memories\/.+\.md$/)
    expect((await repo.listMemories()).some((m) => m.id === a)).toBe(true)
    expect(isError(await call('delete_vault_items', { items: [{ kind: 'memory', title: 'does not exist' }] }))).toBe(true)

    // Legacy brain memory nodes still resolve as a fallback.
    const legacy = (await call('brain_add_node', { type: 'entity', label: 'Legacy brain note', content: 'x' })).match(/b_[0-9a-f]{8}/)![0]
    const legacyPayload = JSON.parse(await call('delete_vault_items', { items: [{ kind: 'memory', id: legacy }] })) as {
      items: Array<{ kind: string; id: string; title: string; path?: string }>
    }
    expect(legacyPayload.items).toMatchObject([{ kind: 'memory', id: legacy, title: 'Legacy brain note' }])
  })

  it('validates node types, labels, brains and updates', async () => {
    expect(isError(await call('brain_add_node', { type: 'note', label: 'x' }))).toBe(true)
    expect(isError(await call('brain_add_node', { type: 'memory' }))).toBe(true)
    expect(isError(await call('brain_add_node', { type: 'entity', label: 'x', brain: 'nope' }))).toBe(true)
    expect(isError(await call('brain_update_node', { id: 'b_deadbeef', label: 'x' }))).toBe(true)
    const a = (await call('brain_add_node', { type: 'entity', label: 'A' })).match(/b_[0-9a-f]{8}/)![0]
    expect(isError(await call('brain_update_node', { id: a }))).toBe(true)
  })
})

describe('loop × vault tools', () => {
  it('a scripted model can create a task through the real registry and read it back', async () => {
    const reqs: ChatMessage[][] = []
    let step = 0
    const calls: ModelToolCall[][] = [
      [{ id: 'c1', name: 'create_task', arguments: JSON.stringify({ title: 'Buy oils', priority: 'high', due: '2026-12-24' }) }],
      [{ id: 'c2', name: 'list_tasks', arguments: '{}' }],
      [],
    ]
    const model: ModelClient = {
      label: 'fake',
      async chat(req: ModelRequest) {
        reqs.push(structuredClone(req.messages))
        const toolCalls = calls[step++] ?? []
        return { text: toolCalls.length ? '' : 'Task created.', toolCalls }
      },
    }
    const engine = createBuiltinEngine({ model, tools: reg, systemPrompt: () => 'SYS', retryDelaysMs: [1] })
    const events: AgentEvent[] = []
    for await (const e of engine.stream({ prompt: 'add a task to buy oils by Dec 24' })) events.push(e)

    const results = events.filter((e) => e.type === 'tool_result')
    expect(results).toHaveLength(2)
    expect(results[0]).toMatchObject({ ok: true })
    expect(results[1]).toMatchObject({ ok: true })
    const toolMsgs = reqs[2].filter((m) => m.role === 'tool')
    expect(toolMsgs[0].content).toContain('Created task "Buy oils"')
    expect(toolMsgs[1].content).toContain('- [ ] Buy oils')
    expect(toolMsgs[1].content).toContain('priority=high')
    expect(toolMsgs[1].content).toContain('due=2026-12-24')
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'Task created.', steps: 3 })
    expect(await repo.listTasks()).toHaveLength(1)
  })
})

describe('batch and delete tools', () => {
  it('update_tasks applies the same change to several tasks and reports misses', async () => {
    await call('create_task', { title: 'Alpha task' })
    await call('create_task', { title: 'Beta task' })
    await call('create_task', { title: 'Gamma task', priority: 'high' })
    const out = await call('update_tasks', { tasks: ['Alpha task', 'Beta', 'Nope'], done: true, priority: 'low' })
    expect(out).toContain('Updated 2 tasks')
    expect(out).toContain('"Alpha task" (done)')
    expect(out).toContain('"Beta task" (done)')
    expect(out).toContain('Not found: Nope')
    const list = await call('list_tasks', { status: 'done' })
    expect(list).toContain('Alpha task')
    expect(list).toContain('Beta task')
    expect(list).toContain('priority=low')
    expect(list).not.toContain('Gamma task')

    expect(isError(await call('update_tasks', { tasks: [] }))).toBe(true)
    expect(isError(await call('update_tasks', { tasks: ['Alpha task'] }))).toBe(true) // nothing to change
    // ambiguous partial title
    await call('create_task', { title: 'Alpha two' })
    const amb = await call('update_tasks', { tasks: ['Alpha'], done: true })
    expect(amb).toContain('ambiguous')
  })

  it('delete_vault_items only resolves items into a confirmation payload (deletes nothing)', async () => {
    const note = await call('create_content', { title: 'Throw me away', content: 'x' })
    const notePath = note.match(/at (\S+)\.$/m)![1]
    await call('create_task', { title: 'Delete me' })
    const out = await call('delete_vault_items', {
      items: [
        { kind: 'note', path: notePath },
        { kind: 'task', title: 'Delete me' },
        { kind: 'note', title: 'Ghost note' },
      ],
    })
    const j = JSON.parse(out) as { confirmation: string; items: Array<Record<string, string>>; missing: string[] }
    expect(j.confirmation).toBe('delete')
    expect(j.items).toHaveLength(2)
    expect(j.items[0]).toMatchObject({ kind: 'note', title: 'Throw me away', path: notePath })
    expect(j.items[0].id).toMatch(/^n_/)
    expect(j.items[1]).toMatchObject({ kind: 'task', title: 'Delete me', status: 'todo' })
    expect(j.missing).toEqual(['note Ghost note'])
    // nothing was deleted
    expect(await call('read_content', { path: notePath })).toContain('title:')
    expect(await call('list_tasks')).toContain('Delete me')

    expect(isError(await call('delete_vault_items', { items: [] }))).toBe(true)
    expect(isError(await call('delete_vault_items', { items: [{ kind: 'note', title: 'Ghost' }] }))).toBe(true)
  })

  it('delete_vault_items resolves a plain vault file (kind "file") into the confirmation payload and protects internals', async () => {
    await fs.mkdir(path.join(vaultDir, 'assets', 'qa'), { recursive: true })
    await fs.writeFile(path.join(vaultDir, 'assets', 'qa', 'temp.html'), '<p>x</p>', 'utf8')
    const out = await call('delete_vault_items', { items: [{ kind: 'file', path: 'assets/qa/temp.html' }] })
    const j = JSON.parse(out) as { confirmation: string; items: Array<Record<string, string>>; missing: string[] }
    expect(j.confirmation).toBe('delete')
    expect(j.items).toEqual([expect.objectContaining({ kind: 'file', id: 'assets/qa/temp.html', path: 'assets/qa/temp.html', title: 'temp.html' })])
    expect(j.missing).toEqual([])
    // Nothing deleted yet (the user confirms in the card).
    expect((await fs.stat(path.join(vaultDir, 'assets', 'qa', 'temp.html'))).isFile()).toBe(true)

    // Missing file, protected config / Flowr internals, and paths outside the vault are never resolved.
    expect(isError(await call('delete_vault_items', { items: [{ kind: 'file', path: 'assets/qa/nope.html' }] }))).toBe(true)
    expect(isError(await call('delete_vault_items', { items: [{ kind: 'file', path: 'flowr.yaml' }] }))).toBe(true)
    expect(isError(await call('delete_vault_items', { items: [{ kind: 'file', path: '.flowr/state/jobs.json' }] }))).toBe(true)
    expect(isError(await call('delete_vault_items', { items: [{ kind: 'file' }] }))).toBe(true)
  })

  it('delete_vault_items with Confirm before deleting off removes a plain file for real', async () => {
    await fs.mkdir(path.join(vaultDir, 'assets'), { recursive: true })
    const target = path.join(vaultDir, 'assets', 'throw-away.txt')
    await fs.writeFile(target, 'bye', 'utf8')
    await repo.updateConfig({ ui: { confirm_delete: false } })
    const out = await call('delete_vault_items', { items: [{ kind: 'file', path: 'assets/throw-away.txt' }] })
    expect(out).toContain('Deleted 1 item: "throw-away.txt" (file).')
    await expect(fs.stat(target)).rejects.toThrow()
    await repo.updateConfig({ ui: { confirm_delete: true } })
  })

  it('delete_vault_items deletes immediately when Confirm before deleting is off', async () => {
    const note = await call('create_content', { title: 'No confirm note', content: 'x' })
    const notePath = note.match(/at (\S+)\.$/m)![1]
    await call('create_task', { title: 'No confirm task' })
    await repo.updateConfig({ ui: { confirm_delete: false } })

    const out = await call('delete_vault_items', {
      items: [
        { kind: 'note', path: notePath },
        { kind: 'task', title: 'No confirm task' },
        { kind: 'note', title: 'Ghost note' },
      ],
    })
    // Plain text result, not a confirmation payload — the UI shows no delete card.
    expect(out).not.toContain('"confirmation"')
    expect(out).toContain('Deleted 2 items: "No confirm note" (note), "No confirm task" (task).')
    expect(out).toContain('Not found: note Ghost note.')
    // Items are really gone from disk.
    expect(isError(await call('read_content', { path: notePath }))).toBe(true)
    expect(await call('list_tasks')).not.toContain('No confirm task')
    // The note row is removed from the vault tree too.
    const tree = await call('list_content', {})
    expect(tree).not.toContain(notePath)

    // Turning the setting back on restores the confirmation card.
    await repo.updateConfig({ ui: { confirm_delete: true } })
    await call('create_task', { title: 'Ask again task' })
    const payload = JSON.parse(await call('delete_vault_items', { items: [{ kind: 'task', title: 'Ask again task' }] })) as {
      confirmation: string
    }
    expect(payload.confirmation).toBe('delete')
    expect(await call('list_tasks')).toContain('Ask again task')
  })

  it('delete_vault_items resolves chats (by title or path) into the confirmation card payload', async () => {
    const chat = await repo.createChat({ title: 'Old planning chat' })
    await repo.appendTurn(chat.id, { role: 'user', content: 'plan' })
    const byTitle = JSON.parse(await call('delete_vault_items', { items: [{ kind: 'chat', title: 'Old planning chat' }] })) as {
      confirmation: string
      items: Array<Record<string, string>>
    }
    expect(byTitle.confirmation).toBe('delete')
    expect(byTitle.items[0]).toMatchObject({ kind: 'chat', title: 'Old planning chat', path: chat.path })
    expect(byTitle.items[0].id).toBe(chat.id)
    expect(await repo.listChats()).toHaveLength(1) // nothing deleted yet

    const byPath = JSON.parse(await call('delete_vault_items', { items: [{ kind: 'chat', path: chat.path }] })) as {
      items: Array<Record<string, string>>
    }
    expect(byPath.items[0]).toMatchObject({ kind: 'chat', id: chat.id })
  })

  it('delete_vault_items resolves tasks by path and returns every duplicate-title match for the card', async () => {
    await call('create_task', { title: 'Duplicate task' })
    await call('create_task', { title: 'Duplicate task' })
    const tasks = (await repo.listTasks()).filter((t) => t.title === 'Duplicate task')
    expect(tasks).toHaveLength(2)

    const byTitle = JSON.parse(
      await call('delete_vault_items', { items: [{ kind: 'task', title: 'Duplicate task' }] }),
    ) as { items: Array<Record<string, string>> }
    expect(byTitle.items).toHaveLength(2)
    expect(new Set(byTitle.items.map((i) => i.id))).toEqual(new Set(tasks.map((t) => t.id)))

    // Passing a task path must resolve that exact task (used to fail: only title/id were searched).
    const byPath = JSON.parse(
      await call('delete_vault_items', { items: [{ kind: 'task', path: tasks[0].path }] }),
    ) as { items: Array<Record<string, string>> }
    expect(byPath.items).toHaveLength(1)
    expect(byPath.items[0]).toMatchObject({ kind: 'task', id: tasks[0].id, path: tasks[0].path })
    // still nothing deleted
    expect((await repo.listTasks()).filter((t) => t.title === 'Duplicate task')).toHaveLength(2)
  })
})
