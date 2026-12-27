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
