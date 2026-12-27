import * as fs from 'node:fs'
import * as path from 'node:path'
import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { defaultRoots, resolveWriteTarget } from '@/lib/files/access'
import { renderPageSvg, svgHtmlDocument } from '@/lib/canvas/export/renderPageSvg'
import { htmlToPdf, htmlToPng } from '@/lib/export/browser'
import type { CanvasEntity } from '@/lib/vault/repo/types'
import type { EditorBlock } from '@/data/store.types'
import { errorResult, str } from './util'

/**
 * Design-pages agent tools (whiteboard S8): the board is the agent's medium for posters,
 * app mockups and UI boards. Everything works on the v2 canvas file through the vault repo
 * (`repo.getEntity` → `scene.pages[].shapes` + `page.bindings` → `repo.updateCanvas`), so a
 * write lands in the file, the vault watcher emits `file_changed`, and the open board
 * re-hydrates from it (see vaultSync).
 */

export interface CanvasToolDeps {
  repo: VaultRepo
  /** Test override for PNG/PDF rendering (undefined = auto-detect Edge/Chrome, null = none). */
  browser?: string | null
}

const EXPORT_FORMATS = ['svg', 'png', 'pdf'] as const
type ExportFormat = (typeof EXPORT_FORMATS)[number]

function slug(s: string): string {
  return (s || 'page')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'page'
}

/** Flowr-managed places an exported design must not overwrite (same boundary as export_document). */
function managedOutReason(rel: string): string | null {
  const r = rel.replace(/\\/g, '/').replace(/^\/+/, '')
  const lower = r.toLowerCase()
  const top = lower.split('/')[0] ?? ''
  const owned: Record<string, string> = {
    notes: 'a Flowr note folder',
    canvases: 'a Flowr canvas folder',
    tasks: 'a Flowr task folder',
    chats: 'the Flowr chat transcripts',
    memories: 'Flowr memories',
    brain: 'Flowr brain data',
    design: 'a Flowr design-system folder',
  }
  if (owned[top]) return owned[top]
  if (lower === 'flowr.yaml') return "Flowr's vault config"
  if (top === '.flowr' || top === '.git') return 'Flowr / git internals'
  if (/^skills\/[^/]+\/skill\.md$/i.test(r)) return 'a skill definition'
  return null
}

async function allowedRoots(deps: CanvasToolDeps, vaultDir: string): Promise<string[]> {
  let extra: string[] = []
  try {
    extra = (await deps.repo.getConfig()).files?.roots ?? []
  } catch {
    extra = []
  }
  const roots = defaultRoots(vaultDir)
  for (const raw of extra) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    try {
      const real = fs.realpathSync(raw.trim())
      if (!roots.includes(real)) roots.push(real)
    } catch {
      /* missing folder — ignored */
    }
  }
  return roots
}

interface CanvasTarget {
  id: string
  title: string
  path: string
}

/** Resolve `canvas` argument: id first, then exact title, then unique case-insensitive title. */
async function resolveCanvasTarget(repo: VaultRepo, query: string): Promise<CanvasTarget | { error: string }> {
  const q = query.trim()
  if (!q) return { error: 'canvas is required — pass a design page id or title (see list_design_pages).' }
  const tree = await repo.listTree()
  const canvases = tree.filter((e) => e.kind === 'canvas' && e.id)
  const byId = canvases.find((e) => e.id === q)
  if (byId) return { id: byId.id!, title: byId.title, path: byId.path }
  const exact = canvases.filter((e) => e.title === q)
  if (exact.length === 1) return { id: exact[0].id!, title: exact[0].title, path: exact[0].path }
  const loose = canvases.filter((e) => e.title.toLowerCase() === q.toLowerCase())
  if (loose.length === 1) return { id: loose[0].id!, title: loose[0].title, path: loose[0].path }
  if (exact.length > 1 || loose.length > 1) {
    const list = (exact.length > 1 ? exact : loose).map((e) => `${e.id} (${e.path})`).join(', ')
    return { error: `Several design pages are titled "${q}": ${list}. Pass the id instead.` }
  }
  const near = canvases.filter((e) => e.title.toLowerCase().includes(q.toLowerCase())).map((e) => `${e.title} [${e.id}]`)
  return {
    error: `No design page matches "${q}".${near.length ? ` Did you mean: ${near.slice(0, 6).join(', ')}?` : ' Create one with create_design_page.'}`,
  }
}

async function loadCanvas(repo: VaultRepo, query: string): Promise<{ target: CanvasTarget; entity: CanvasEntity } | { error: string }> {
  const t = await resolveCanvasTarget(repo, query)
  if ('error' in t) return t
  const ent = await repo.getEntity(t.id)
  if (!ent || !('scene' in ent)) return { error: `Design page ${t.id} could not be read (the file may be broken; check flowr_health).` }
  return { target: { id: t.id, title: ent.title, path: ent.path }, entity: ent }
}

function pill(title: string, rel: string): string {
  return `[${path.basename(rel)}](flowr:file/${rel.split(path.sep).join('/').replace(/\\/g, '/')})`
}

export function canvasTools(deps: CanvasToolDeps): ToolDef[] {
  const { repo } = deps

  const exportDesignPage: ToolDef = {
    name: 'export_design_page',
    description:
      'Export a design page (canvas) as a file: format "svg" (vector, best for further edits), "png" (raster, scale 1–3; renders with the local Edge/Chrome — no installs) or "pdf". ' +
      'Renders the page\'s shapes, stickies, text, bound labels and connectors exactly as saved. ' +
      'Default output: assets/exports/<page>-<title>.<ext>. Returns the file path pill to show the user. Call after finishing a design page.',
    parameters: {
      type: 'object',
      required: ['canvas', 'format'],
      additionalProperties: false,
      properties: {
        canvas: { type: 'string', description: 'Design page id or title (from list_design_pages / read_design_page).' },
        page: { type: 'string', description: 'Optional page name or id inside the canvas (default: the active page).' },
        format: { type: 'string', enum: [...EXPORT_FORMATS], description: 'svg | png | pdf' },
        scale: { type: 'number', description: 'PNG/PDF raster scale 1–3 (default 2 for png, 1 for pdf).' },
        out: { type: 'string', description: 'Optional output path inside the vault (e.g. "assets/exports/poster.png"). Never notes/, canvases/, design/ …' },
      },
    },
    capability: 'app',
    parallelSafe: false,
    approvalGated: true,
    timeoutMs: 75_000,
    async execute(args, ctx) {
      const vaultDir = ctx.vaultDir || repo.vaultDir
      if (!vaultDir) return errorResult('No vault is open — export_design_page cannot start.')
      const format = (str(args, 'format') ?? '').toLowerCase() as ExportFormat
      if (!EXPORT_FORMATS.includes(format)) return errorResult('format must be "svg", "png" or "pdf".')

      const loaded = await loadCanvas(repo, str(args, 'canvas') ?? '')
      if ('error' in loaded) return errorResult(loaded.error)
      const { target, entity } = loaded
      const pages = entity.scene.pages ?? []
      if (!pages.length) return errorResult(`Design page "${entity.title}" has no pages.`)

      const pageQuery = str(args, 'page') ?? ''
      const activeId = entity.scene.activePageId
      let page = pageQuery
        ? pages.find((p) => p.id === pageQuery) ?? pages.find((p) => p.name === pageQuery) ?? pages.find((p) => p.name.toLowerCase() === pageQuery.toLowerCase())
        : pages.find((p) => p.id === activeId) ?? pages[0]
      if (!page) return errorResult(`No page "${pageQuery}" in "${entity.title}". Pages: ${pages.map((p) => p.name).join(', ')}.`)

      const rendered = renderPageSvg(
        { shapes: (page.shapes ?? []) as unknown as EditorBlock[], bindings: (page.bindings ?? []) as never },
        { background: entity.background },
      )

      const rawOut = str(args, 'out') ?? ''
      const ext = format
      const defaultOut = `assets/exports/${slug(entity.title)}-${slug(page.name)}.${ext}`
      const outWithExt = rawOut
        ? (rawOut.toLowerCase().endsWith(`.${ext}`) ? rawOut : `${rawOut}.${ext}`)
        : defaultOut
      const roots = await allowedRoots(deps, vaultDir)
      const resolved = resolveWriteTarget(vaultDir, outWithExt, { roots })
      if (!resolved.ok) return errorResult(resolved.error)
      const display = resolved.inVault && resolved.rel ? resolved.rel : resolved.abs
      if (resolved.inVault && resolved.rel) {
        const managed = managedOutReason(resolved.rel)
        if (managed) return errorResult(`${display} is ${managed} — exported designs are plain files: choose a path like assets/exports/<name>.${ext}.`)
      }

      const outAbs = resolved.abs
      if (format === 'svg') {
        fs.mkdirSync(path.dirname(outAbs), { recursive: true })
        fs.writeFileSync(outAbs, rendered.svg, 'utf8')
        return `Exported SVG ${rendered.width}×${rendered.height} of page "${page.name}" → ${display}\n${pill(page.name, display)}`
      }

      const scaleRaw = typeof args.scale === 'number' ? args.scale : Number(args.scale)
      const scale = Number.isFinite(scaleRaw) ? Math.min(3, Math.max(1, scaleRaw)) : (format === 'png' ? 2 : 1)
      const html = svgHtmlDocument(rendered.svg, rendered.width, rendered.height, rendered.background, format === 'pdf')
      const res = format === 'png'
        ? await htmlToPng({ html, outAbs, width: rendered.width, height: rendered.height, scale, browser: deps.browser })
        : await htmlToPdf({ html, outAbs, browser: deps.browser })
      if (!res.ok) return errorResult(res.error)
      const bytes = fs.statSync(outAbs).size
      const kb = bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
      const dims = format === 'png' ? `${Math.round(rendered.width * scale)}×${Math.round(rendered.height * scale)} px` : `${rendered.width}×${rendered.height}`
      return `Exported ${format.toUpperCase()} (${dims}, ${kb}) of page "${page.name}" → ${display}\n${pill(page.name, display)}`
    },
  }

  return [exportDesignPage]
}
