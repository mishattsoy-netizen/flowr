import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createPaneTools, type PaneToolsDeps } from './pane'
import type { AgentEvent, ToolDef } from '../engine'

let tmp: string
let vaultDir: string
let events: AgentEvent[]
let tools: ToolDef[]
let extraRoots: string[] = []

function tool(name: string): ToolDef {
  const t = tools.find((x) => x.name === name)
  if (!t) throw new Error(`no tool ${name}`)
  return t
}

async function call(name: string, args: Record<string, unknown>, opts: { noVault?: boolean } = {}): Promise<string> {
  events = []
  return tool(name).execute(args, {
    ...(opts.noVault ? {} : { vaultDir }),
    emit: (e) => events.push(e),
  })
}

function uiEvents(): Array<Extract<AgentEvent, { type: 'ui' }>['action']> {
  return events.filter((e): e is Extract<AgentEvent, { type: 'ui' }> => e.type === 'ui').map((e) => e.action)
}

const repo = {
  listTree: async () => [
    { kind: 'note', path: 'notes/idea.md', id: 'n_1', title: 'Idea' },
    { kind: 'canvas', path: 'canvases/board.excalidraw', id: 'c_1', title: 'Board' },
    { kind: 'page', path: 'notes/landing.page.html', id: 'p_1', title: 'Landing' },
  ],
  getConfig: async () => ({ files: { roots: extraRoots } }),
} as unknown as PaneToolsDeps['repo']

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-pane-'))
  extraRoots = []
  vaultDir = path.join(tmp, 'vault')
  await fs.mkdir(path.join(vaultDir, 'assets'), { recursive: true })
  await fs.mkdir(path.join(vaultDir, 'skills', 'tdd'), { recursive: true })
  await fs.writeFile(path.join(vaultDir, 'assets', 'report.md'), '# Report\n', 'utf8')
  await fs.writeFile(
    path.join(vaultDir, 'skills', 'tdd', 'SKILL.md'),
    '---\nname: tdd\ndescription: Use when coding.\n---\n# TDD\n',
    'utf8',
  )
  events = []
  tools = createPaneTools({ repo })
})

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true })
})

describe('open_in_split', () => {
  it('opens a note by path and returns its pill', async () => {
    const out = await call('open_in_split', { kind: 'note', path: 'notes/idea.md' })
    expect(uiEvents()).toEqual([{ kind: 'open_in_split', target: { kind: 'note', path: 'notes/idea.md', title: 'Idea' } }])
    expect(out).toContain('Opened Idea')
    expect(out).toContain('[Idea](flowr:file/notes/idea.md)')
  })

  it('opens a note by exact title (case-insensitive)', async () => {
    const out = await call('open_in_split', { kind: 'canvas', title: 'board' })
    expect(uiEvents()[0]).toEqual({ kind: 'open_in_split', target: { kind: 'canvas', path: 'canvases/board.excalidraw', title: 'Board' } })
    expect(out).toContain('Board')
  })

  it('opens an Interactive Page by path/title as its own page kind', async () => {
    const out = await call('open_in_split', { kind: 'page', path: 'notes/landing.page.html' })
    expect(uiEvents()[0]).toEqual({ kind: 'open_in_split', target: { kind: 'page', path: 'notes/landing.page.html', title: 'Landing' } })
    expect(out).toContain('[Landing](flowr:page/notes/landing.page.html)')
    const byTitle = await call('open_in_split', { kind: 'page', title: 'landing' })
    expect(uiEvents()[0]).toMatchObject({ kind: 'open_in_split', target: { kind: 'page', path: 'notes/landing.page.html' } })
    expect(byTitle).toContain('Opened Landing')
  })

  it('coerces .page.html vault_file/file targets into page targets (never a file preview)', async () => {
    await fs.writeFile(path.join(vaultDir, 'notes.page.html'), '<html></html>', 'utf8')
    const out = await call('open_in_split', { kind: 'vault_file', path: 'notes/landing.page.html' })
    expect(uiEvents()[0]).toEqual({ kind: 'open_in_split', target: { kind: 'page', path: 'notes/landing.page.html', title: 'Landing' } })
    expect(out).toContain('flowr:page/notes/landing.page.html')
    const missing = await call('open_in_split', { kind: 'file', path: 'assets/missing.page.html' })
    expect(JSON.parse(missing).error).toContain('Interactive Page')
    expect(uiEvents().every((e) => !(e.kind === 'open_in_split' && e.target.kind === 'file'))).toBe(true)
  })

  it('passes keep: true through to the action', async () => {
    await call('open_in_split', { kind: 'note', path: 'notes/idea.md', keep: true })
    expect(uiEvents()[0]).toMatchObject({ kind: 'open_in_split', keep: true })
  })

  it('errors for a missing note and emits nothing', async () => {
    const out = await call('open_in_split', { kind: 'note', path: 'notes/nope.md' })
    expect(JSON.parse(out).error).toContain('No note at "notes/nope.md"')
    expect(uiEvents()).toEqual([])
  })

  it('opens a skill by name', async () => {
    const out = await call('open_in_split', { kind: 'skill', name: 'TDD' })
    expect(uiEvents()[0]).toEqual({ kind: 'open_in_split', target: { kind: 'skill', name: 'tdd' } })
    expect(out).toContain('[tdd](flowr:skill/tdd)')
  })

  it('errors for an unknown skill', async () => {
    const out = await call('open_in_split', { kind: 'skill', name: 'nope' })
    expect(JSON.parse(out).error).toContain('No skill named "nope"')
  })

  it('opens a vault file by vault-relative path', async () => {
    const out = await call('open_in_split', { kind: 'vault_file', path: 'assets/report.md' })
    expect(uiEvents()[0]).toEqual({ kind: 'open_in_split', target: { kind: 'file', path: 'assets/report.md' } })
    expect(out).toContain('[report.md](flowr:file/assets/report.md)')
  })

  it('rejects vault_file for a file outside the vault, and allows kind file for an allowed root', async () => {
    // Allow the temp folder as an extra root so the file is reachable on every OS
    // (on Linux/macOS the temp dir is outside home, on Windows it is inside home).
    extraRoots = [tmp]
    const outside = path.join(tmp, 'outside.md')
    await fs.writeFile(outside, 'x', 'utf8')
    const a = await call('open_in_split', { kind: 'vault_file', path: outside })
    expect(JSON.parse(a).error).toContain('not inside the vault')
    expect(uiEvents()).toEqual([])
    const b = await call('open_in_split', { kind: 'file', path: outside })
    expect(uiEvents()[0]).toEqual({ kind: 'open_in_split', target: { kind: 'file', path: await fs.realpath(outside) } })
    expect(b).toContain('Opened outside.md')
    const missing = await call('open_in_split', { kind: 'file', path: path.join(tmp, 'missing.md') })
    expect(JSON.parse(missing).error).toContain('File not found')
  })

  it('opens an http(s) URL as the preview tab and rejects other schemes', async () => {
    const out = await call('open_in_split', { kind: 'url', url: 'http://localhost:3200/app' })
    expect(uiEvents()[0]).toEqual({ kind: 'open_in_split', target: { kind: 'preview', url: 'http://localhost:3200/app' } })
    expect(out).toContain('localhost')
    const bad = await call('open_in_split', { kind: 'url', url: 'javascript:alert(1)' })
    expect(JSON.parse(bad).error).toContain('http:// and https://')
    expect(uiEvents()).toEqual([])
  })

  it('requires a vault and a known kind', async () => {
    expect(JSON.parse(await call('open_in_split', { kind: 'note', path: 'notes/idea.md' }, { noVault: true })).error).toContain('No vault')
    expect(JSON.parse(await call('open_in_split', { kind: 'bogus' })).error).toContain('kind must be one of')
  })
})

describe('close_split / set_split', () => {
  it('emits close_split and set_split actions', async () => {
    expect(await call('close_split', {})).toContain('Closed the right side pane')
    expect(uiEvents()).toEqual([{ kind: 'close_split' }])
    expect(await call('set_split', { mode: 'split' })).toContain('Split view is on')
    expect(uiEvents()).toEqual([{ kind: 'set_split', mode: 'split' }])
    await call('set_split', { mode: 'single' })
    expect(uiEvents()).toEqual([{ kind: 'set_split', mode: 'single' }])
  })

  it('rejects an unknown mode', async () => {
    const out = await call('set_split', { mode: 'both' })
    expect(JSON.parse(out).error).toBeTruthy()
    expect(uiEvents()).toEqual([])
  })

  it('open_in_split kind diff opens the diff tab of an existing file', async () => {
    const out = await call('open_in_split', { kind: 'diff', path: 'assets/report.md' })
    expect(out).toContain('Opened report.md')
    expect(uiEvents()).toContainEqual({ kind: 'open_in_split', target: { kind: 'diff', path: 'assets/report.md' } })
    const missing = await call('open_in_split', { kind: 'diff', path: 'assets/nope.txt' })
    expect(missing).toContain('File not found')
  })

})

describe('open_in_split — exported design files', () => {
  it('refuses to open assets/exports/* (the editable board is the deliverable)', async () => {
    const out = await call('open_in_split', { kind: 'file', path: 'assets/exports/poster.svg' })
    expect(out).toMatch(/exported design file/)
    expect(uiEvents()).toHaveLength(0)
  })
})
