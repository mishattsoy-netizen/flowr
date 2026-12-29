import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { ToolRegistry } from '../registry'
import { registerBuiltinTools } from './index'
import { canvasTools } from './canvas'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { parseCanvas } from '@/lib/vault/canvasFormat'

let vaultDir: string
let repo: VaultRepo
let reg: ToolRegistry

async function call(name: string, args: Record<string, unknown> = {}): Promise<string> {
  const tool = reg.get(name)
  if (!tool) throw new Error(`tool not registered: ${name}`)
  return tool.execute(args, { vaultDir })
}

const pageShapes = [
  { id: 'R1', type: 'shape', shapeKind: 'rect', content: '', x: 0, y: 0, width: 400, height: 300, zIndex: 1, canvasStyleExt: { fill: '#e8e8e1', fillOpacity: 1 } },
  { id: 'L1', type: 'text', content: 'Poster title', containerId: 'R1', x: 150, y: 130, width: 100, height: 30, fontSize: 28, zIndex: 2, canvasStyleExt: { stroke: 'var(--bone-100)' } },
]

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-canvas-tools-'))
  await initVault(vaultDir)
  repo = createRepo(vaultDir, { debounceMs: 5 })
  reg = new ToolRegistry()
  registerBuiltinTools(reg, { repo })
})

afterEach(async () => {
  await repo.close()
  await fs.rm(vaultDir, { recursive: true, force: true })
})

async function seedPoster(): Promise<string> {
  const c = await repo.createCanvas({ title: 'Poster' })
  await repo.updateCanvas(c.id, {
    pages: [{ id: `${c.id}:page-1`, name: 'Page 1', shapes: pageShapes as never, bindings: [] }],
    activePageId: `${c.id}:page-1`,
  })
  return c.id
}

describe('export_design_page (S8.1)', () => {
  it('exports the active page as SVG into assets/exports and returns a file pill', async () => {
    const id = await seedPoster()
    const out = await call('export_design_page', { canvas: id, format: 'svg' })
    expect(out).toContain('Exported SVG')
    expect(out).toMatch(/assets\/exports\/poster-page-1\.svg/)
    expect(out).toContain('(flowr:file/assets/exports/poster-page-1.svg)')
    const file = path.join(vaultDir, 'assets', 'exports', 'poster-page-1.svg')
    const svg = await fs.readFile(file, 'utf8')
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('Poster title')
    expect(svg).toMatch(/fill="#1c1c1b"/) // dark label on light fill survives export
  })

  it('resolves the canvas by title and a page by name; honours out path', async () => {
    await seedPoster()
    const out = await call('export_design_page', { canvas: 'Poster', page: 'Page 1', format: 'svg', out: 'assets/exports/custom-name' })
    expect(out).toContain('assets/exports/custom-name.svg')
    expect(await fs.readFile(path.join(vaultDir, 'assets', 'exports', 'custom-name.svg'), 'utf8')).toContain('<svg')
  })

  it('refuses Flowr-managed folders and unknown canvases', async () => {
    const id = await seedPoster()
    const bad = await call('export_design_page', { canvas: id, format: 'svg', out: 'notes/poster.svg' })
    expect(bad).toMatch(/note folder/)
    const missing = await call('export_design_page', { canvas: 'No Such Board', format: 'svg' })
    expect(missing).toMatch(/No design page matches/)
  })

  it('PNG without a Chromium browser returns the friendly error (no crash)', async () => {
    const id = await seedPoster()
    const reg2 = new ToolRegistry()
    for (const t of canvasTools({ repo, browser: null })) reg2.register(t)
    const out = await reg2.get('export_design_page')!.execute({ canvas: id, format: 'png' }, { vaultDir })
    expect(out).toMatch(/No Chromium-based browser/)
  })

  it('the file it writes stays a valid v2 canvas (export never mutates the board)', async () => {
    const id = await seedPoster()
    const before = await fs.readFile(path.join(vaultDir, 'notes', 'poster.flowr.json'), 'utf8')
    await call('export_design_page', { canvas: id, format: 'svg' })
    const after = await fs.readFile(path.join(vaultDir, 'notes', 'poster.flowr.json'), 'utf8')
    expect(after).toBe(before)
    expect(parseCanvas(after).formatVersion).toBe(2)
  })
})


describe('design pages: the board is the deliverable (S0)', () => {
  it('create and export emit an open_in_split ui action for the canvas and the board pill leads the result', async () => {
    const actions: unknown[] = []
    const ctx = { vaultDir, emit: (e: { type: string; action?: unknown }) => { if (e.type === 'ui') actions.push(e.action) } }
    const created = await reg.get('create_design_page')!.execute({ title: 'Board X', width: 300, height: 200 }, ctx)
    const id = /\[(c_[a-z0-9]+)\]/.exec(created)![1]
    expect(actions[0]).toMatchObject({ kind: 'open_in_split', keep: true, target: { kind: 'canvas', title: 'Board X' } })
    expect((actions[0] as { target: { path?: string } }).target.path).toContain('board-x.flowr.json')
    const out = await reg.get('export_design_page')!.execute({ canvas: id, format: 'svg' }, ctx)
    expect(actions).toHaveLength(2)
    expect(actions[1]).toMatchObject({ kind: 'open_in_split', target: { kind: 'canvas', title: 'Board X' }, keep: true })
    const lines = out.split('\n')
    const boardLine = lines.findIndex((l) => l.includes(`flowr:canvas/${id}`))
    const fileLine = lines.findIndex((l) => l.includes('flowr:file/'))
    expect(boardLine).toBeGreaterThan(-1)
    expect(boardLine).toBeLessThan(fileLine)
  })

  it('a failed raster export still points at the board (no dead end)', async () => {
    const id = await seedPoster()
    const reg2 = new ToolRegistry()
    for (const t of canvasTools({ repo, browser: null })) reg2.register(t)
    const actions: unknown[] = []
    const out = await reg2.get('export_design_page')!.execute({ canvas: id, format: 'png' }, { vaultDir, emit: (e: { type: string; action?: unknown }) => { if (e.type === 'ui') actions.push(e.action) } })
    expect(out).toMatch(/did not finish/)
    expect(out).toContain(`flowr:canvas/${id}`)
    expect(actions[0]).toMatchObject({ kind: 'open_in_split', target: { kind: 'canvas' } })
  })
})

describe('design page agent tools (S8.2)', () => {
  async function callCtx(name: string, args: Record<string, unknown>, ctx: Record<string, unknown> = {}) {
    const tool = reg.get(name)!
    return tool.execute(args, { vaultDir, ...ctx })
  }

  it('create_design_page → add_shapes → read_design_page → connect → arrange → edit pages → delete, round-tripping through the v2 file', async () => {
    const created = await callCtx('create_design_page', { title: 'Launch poster', width: 1080, height: 1350 })
    expect(created).toContain('Created design page "Launch poster"')
    const id = /\[(c_[a-z0-9]+)\]/.exec(created)![1]

    const addOut = JSON.parse(await callCtx('add_shapes', {
      canvas: id,
      shapes: [
        { key: 'bg', kind: 'rect', x: 0, y: 0, width: 1080, height: 1350, fill: '#141413' },
        { key: 'card', kind: 'rect', x: 80, y: 880, width: 920, height: 300, fill: '#e8e8e1', text: 'Doors open 7pm' },
        { key: 'title', type: 'text', x: 80, y: 160, width: 920, text: 'LAUNCH NIGHT', fontSize: 120, fontFamily: 'sans', textColor: '#eeeee8', textAlign: 'left' },
        { key: 'tag', kind: 'sticky', x: 760, y: 120, width: 240, height: 160, text: 'Fri 12.12' },
      ],
    }))
    expect(addOut.ok).toBe(true)
    expect(addOut.added).toHaveLength(4)
    const cardId = addOut.added.find((a: { key: string }) => a.key === 'card').id as string
    const titleId = addOut.added.find((a: { key: string }) => a.key === 'title').id as string

    // read back: shape text lives on the bound label, labels are not separate lines
    const outline = await callCtx('read_design_page', { canvas: 'Launch poster' })
    expect(outline).toContain('Page "Page 1"')
    expect(outline).toContain('"Doors open 7pm"')
    expect(outline).toContain('LAUNCH NIGHT')
    expect(outline.split('\n').filter((l) => l.startsWith('{')).length).toBe(5) // frame + 4 entries

    // update: move the card, change text, flip fill → dark label flips to light
    const upd = JSON.parse(await callCtx('update_shape', { canvas: id, id: cardId, y: 900, text: 'Doors 7pm — free entry', fill: '#242423' }))
    expect(upd.changed).toEqual(expect.arrayContaining(['y', 'text', 'fill', 'label.color']))

    // connect the sticky to the card (auto sides) with an elbow + label
    const conn = JSON.parse(await callCtx('connect_shapes', { canvas: id, from: addOut.added.find((a: { key: string }) => a.key === 'tag').id, to: cardId, pathMode: 'elbow', label: 'click' }))
    expect(conn.bindings).toHaveLength(2)
    expect(conn.labelId).toBeTruthy()

    // arrange the text + card left-aligned
    const arr = JSON.parse(await callCtx('arrange_shapes', { canvas: id, ids: [titleId, cardId], op: 'align-left' }))
    expect(arr.moved).toHaveLength(2)

    // page ops
    const added = JSON.parse(await callCtx('edit_design_pages', { canvas: id, op: 'add', name: 'Back' }))
    expect(added.pages).toHaveLength(2)
    const dup = JSON.parse(await callCtx('edit_design_pages', { canvas: id, op: 'duplicate', page: 'Page 1', name: 'Alt' }))
    expect(dup.pages).toHaveLength(3)
    const ren = JSON.parse(await callCtx('edit_design_pages', { canvas: id, op: 'rename', page: 'Alt', name: 'Alt v2' }))
    expect(ren.name).toBe('Alt v2')

    // delete requires approval
    const deny = { requestApproval: async () => 'deny' as const }
    const denied = await callCtx('delete_shapes', { canvas: id, page: 'Page 1', ids: [titleId] }, deny)
    expect(denied).toMatch(/did not approve/)
    const allow = { requestApproval: async () => 'allow_once' as const }
    const del = JSON.parse(await callCtx('delete_shapes', { canvas: id, page: 'Page 1', ids: [titleId] }, allow))
    expect(del.removed).toContain(titleId)
    // deleting a page also gated; last page protected
    const dpDeny = await callCtx('edit_design_pages', { canvas: id, op: 'delete', page: 'Back' }, deny)
    expect(dpDeny).toMatch(/did not approve/)
    const dp = JSON.parse(await callCtx('edit_design_pages', { canvas: id, op: 'delete', page: 'Back' }, allow))
    expect(dp.pages).toHaveLength(2)

    // the file on disk is still a valid v2 canvas with the surviving changes
    const ent = await repo.getEntity(id)
    const p1 = (ent as { scene: { pages: { name: string; shapes: unknown[] }[] } }).scene.pages.find((pg) => pg.name === 'Page 1')!
    const raw = await fs.readFile(path.join(vaultDir, 'notes', 'launch-poster.flowr.json'), 'utf8')
    const doc = parseCanvas(raw)
    expect(doc.formatVersion).toBe(2)
    expect(p1.shapes.length).toBeGreaterThan(4)
    expect(JSON.stringify(doc)).toContain('Doors 7pm — free entry')

    const list = await callCtx('list_design_pages', {})
    expect(list).toContain('Launch poster')
    expect(list).toContain(`[${id}]`)
  })

  it('tools report helpful errors for unknown canvas / bad ids / unapproved delete without approval channel', async () => {
    const out = await callCtx('read_design_page', { canvas: 'Ghost board' })
    expect(out).toMatch(/No design page matches/)
    const id = await seedPoster()
    const bad = await callCtx('update_shape', { canvas: id, id: 'nope', x: 5 })
    expect(JSON.parse(bad).error).toMatch(/No shape "nope"/)
    const noChannel = await callCtx('delete_shapes', { canvas: id, ids: ['R1'] })
    expect(noChannel).toMatch(/approval channel/)
    const badArr = await callCtx('add_shapes', { canvas: id, shapes: [{ x: 'a', y: 1 }] })
    expect(badArr).toMatch(/numeric x and y/)
  })
})
