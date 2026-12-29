import * as fs from 'node:fs'
import * as path from 'node:path'
import type { AgentEvent, ApprovalRequest, ToolDef, ToolContext, UiAction } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { defaultRoots, resolveWriteTarget } from '@/lib/files/access'
import { renderPageSvg, svgHtmlDocument } from '@/lib/canvas/export/renderPageSvg'
import { htmlToPdf, htmlToPng } from '@/lib/export/browser'
import type { CanvasEntity } from '@/lib/vault/repo/types'
import type { EditorBlock } from '@/data/store.types'
import {
  agentId,
  applyShapePatch,
  arrangeShapes,
  boundLabelOf,
  buildShapeEntry,
  connectShapes,
  deleteShapes,
  nextZ,
  type AgentPage,
  type ArrangeOp,
  type ConnectEnd,
  type ShapeInput,
  type UpdatePatch,
} from '@/lib/canvas/agentOps'
import { buildComponent, COMPONENT_TYPES, type ComponentInput } from '@/lib/canvas/uiKit'
import { designTokensSheet, resolveDesignTheme } from '@/lib/canvas/designTheme'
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

interface LoadedCanvas {
  target: CanvasTarget
  entity: CanvasEntity
  pages: AgentPage[]
  activePageId: string | undefined
}

async function loadCanvas(repo: VaultRepo, query: string): Promise<LoadedCanvas | { error: string }> {
  const t = await resolveCanvasTarget(repo, query)
  if ('error' in t) return t
  const ent = await repo.getEntity(t.id)
  if (!ent || !('scene' in ent)) return { error: `Design page ${t.id} could not be read (the file may be broken; check flowr_health).` }
  const pages: AgentPage[] = (ent.scene.pages ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    shapes: [...((p.shapes ?? []) as unknown as EditorBlock[])],
    bindings: [...((p.bindings ?? []) as unknown as AgentPage['bindings'])],
  }))
  if (pages.length === 0) pages.push({ id: `${t.id}:page-1`, name: 'Page 1', shapes: [], bindings: [] })
  return { target: { id: t.id, title: ent.title, path: ent.path }, entity: ent, pages, activePageId: ent.scene.activePageId }
}

async function saveCanvas(repo: VaultRepo, target: CanvasTarget, pages: AgentPage[], activePageId?: string): Promise<void> {
  await repo.updateCanvas(target.id, {
    pages: pages.map((p) => ({ id: p.id, name: p.name, shapes: p.shapes, bindings: p.bindings })) as never,
    ...(activePageId ? { activePageId } : {}),
  })
}

function pickPage(pages: AgentPage[], activeId: string | undefined, query: string): AgentPage | { error: string } {
  if (query) {
    const hit = pages.find((p) => p.id === query) ?? pages.find((p) => p.name === query) ?? pages.find((p) => p.name.toLowerCase() === query.toLowerCase())
    if (!hit) return { error: `No page "${query}" in this design page. Pages: ${pages.map((p) => p.name).join(', ')}.` }
    return hit
  }
  return pages.find((p) => p.id === activeId) ?? pages[0]
}

function pill(display: string): string {
  const rel = display.split(path.sep).join('/').replace(/\\/g, '/')
  return `[${path.basename(display)}](flowr:file/${rel})`
}

function canvasPill(title: string, id: string): string {
  return `[${title}](flowr:canvas/${id})`
}

/** UI action that focuses this board in the side pane (same channel open_in_split uses). */
function openBoardAction(t: { id: string; title?: string; path?: string }): UiAction {
  return {
    kind: 'open_in_split',
    target: { kind: 'canvas', ...(t.path ? { path: t.path } : {}), ...(t.title ? { title: t.title } : {}) },
    keep: true,
  }
}

function emitBoard(ctx: { emit?: (e: AgentEvent) => void }, t: { id: string; title?: string; path?: string }): void {
  try {
    ctx.emit?.({ type: 'ui', action: openBoardAction(t) })
  } catch {
    /* the UI channel is optional (unit tests call execute directly) */
  }
}

/** Export results lead with the editable board, never with the exported file. */
function exportLines(head: string, display: string, target: { id: string; title: string }): string {
  return `${head}\nBoard (editable deliverable — opened in the side pane): ${canvasPill(target.title, target.id)}\nFile (secondary export copy): ${pill(display)}`
}

function clip(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

function shapeKindOf(b: EditorBlock): string {
  if (b.type === 'shape') return b.shapeKind ?? 'rect'
  return b.type
}

interface OutlineShape {
  id: string
  type: string
  kind?: string
  text?: string
  x: number
  y: number
  w: number
  h: number
  z?: number
  group?: string
  labelId?: string
  locked?: boolean
  hidden?: boolean
}

function outlineShape(page: AgentPage, b: EditorBlock): OutlineShape {
  const label = b.type === 'shape' || b.type === 'text' ? boundLabelOf(page, b.id) : undefined
  const text = b.type === 'text' || b.type === 'frame' ? b.content || undefined : label?.content || undefined
  return {
    id: b.id,
    type: b.type,
    ...(b.type === 'shape' ? { kind: shapeKindOf(b) } : {}),
    ...(text ? { text: clip(text, 80) } : {}),
    x: Math.round(b.x ?? 0), y: Math.round(b.y ?? 0), w: Math.round(b.width ?? 0), h: Math.round(b.height ?? 0),
    ...(b.zIndex != null ? { z: b.zIndex } : {}),
    ...(b.groupId ? { group: b.groupId } : {}),
    ...(label ? { labelId: label.id } : {}),
    ...(b.canvasStyleExt?.locked ? { locked: true } : {}),
    ...((b.canvasStyleExt?.opacity ?? 1) === 0 ? { hidden: true } : {}),
  }
}

function pageOutline(page: AgentPage, activeId: string | undefined, pages: AgentPage[], limit = 250): string {
  const rootShapes = page.shapes.filter((b) => !(b.type === 'text' && b.containerId))
  const sorted = [...rootShapes].sort((a, b2) => (a.zIndex ?? 0) - (b2.zIndex ?? 0))
  const lines = sorted.slice(0, limit).map((b) => JSON.stringify(outlineShape(page, b)))
  const header = `Page "${page.name}" (${page.id})${page.id === activeId ? ' — active' : ''} · ${sorted.length} objects · bindings: ${page.bindings.length}`
  const allPages = `Pages: ${pages.map((p) => `"${p.name}" [${p.id}] (${p.shapes.filter((s) => !(s.type === 'text' && s.containerId)).length} objects)`).join(' · ')}`
  return [header, allPages, ...lines, ...(sorted.length > limit ? [`… ${sorted.length - limit} more (raise limit or read by page) — use update_shape/delete_shapes with ids from here`] : [])].join('\n')
}

function asNumber(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

function parseEndArg(v: unknown): string | ConnectEnd {
  if (typeof v === 'string') return v
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    const end: ConnectEnd = {}
    if (typeof o.id === 'string' && o.id) end.id = o.id
    if (typeof o.side === 'string' && ['top', 'right', 'bottom', 'left'].includes(o.side)) end.side = o.side as ConnectEnd['side']
    if (Array.isArray(o.fixedPoint) && o.fixedPoint.length === 2) end.fixedPoint = [Number(o.fixedPoint[0]), Number(o.fixedPoint[1])]
    if (typeof o.x === 'number') end.x = o.x
    if (typeof o.y === 'number') end.y = o.y
    return end
  }
  return {}
}

function needsApproval(ctx: ToolContext): string | null {
  if (typeof ctx.requestApproval !== 'function') {
    return 'This change deletes content and needs the user\'s approval, but no approval channel is available here — nothing was changed.'
  }
  return null
}

export function canvasTools(deps: CanvasToolDeps): ToolDef[] {
  const { repo } = deps

  // ── read ────────────────────────────────────────────────────────────────

  const listDesignPages: ToolDef = {
    name: 'list_design_pages',
    description:
      'List the design pages (canvases) in the vault: id, title, path, page names and object counts. ' +
      'Call this first when the user mentions "this board", "the poster page", "my design page" and the id is unknown.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    capability: 'app',
    parallelSafe: true,
    async execute() {
      const tree = await repo.listTree()
      const canvases = tree.filter((e) => e.kind === 'canvas' && e.id)
      if (!canvases.length) return 'No design pages in the vault yet. Create one with create_design_page.'
      const lines: string[] = []
      for (const c of canvases) {
        const ent = await repo.getEntity(c.id!)
        if (!ent || !('scene' in ent)) {
          lines.push(`- **${c.title}** [${c.id}] ${c.path} — unreadable (broken file)`)
          continue
        }
        const pages = (ent.scene.pages ?? []).map((p) => `${p.name}${p.id === ent.scene.activePageId ? '*' : ''} (${(p.shapes ?? []).filter((s) => !(s.type === 'text' && (s as { containerId?: string }).containerId)).length})`)
        lines.push(`- **${c.title}** [${c.id}] ${c.path} — pages: ${pages.join(', ') || 'none'}  (* = active)`)
      }
      return `Design pages (${canvases.length}):\n${lines.join('\n')}`
    },
  }

  const readDesignPage: ToolDef = {
    name: 'read_design_page',
    description:
      'Read a design page (canvas): its pages, and one page\'s objects as one JSON object per line — ' +
      '`{id,type,kind,text,x,y,w,h,z,group?,labelId?,locked?,hidden?}` (bound labels are inside their shape\'s `text`/`labelId`, not listed separately). ' +
      'Use the ids with update_shape, delete_shapes, connect_shapes and arrange_shapes. Coordinates are canvas units; x,y is the top-left corner.',
    parameters: {
      type: 'object',
      required: ['canvas'],
      additionalProperties: false,
      properties: {
        canvas: { type: 'string', description: 'Design page id or title.' },
        page: { type: 'string', description: 'Optional page name or id (default: active page).' },
        limit: { type: 'number', description: 'Max objects listed (default 250).' },
      },
    },
    capability: 'app',
    parallelSafe: true,
    async execute(args) {
      const loaded = await loadCanvas(repo, str(args, 'canvas') ?? '')
      if ('error' in loaded) return errorResult(loaded.error)
      const page = pickPage(loaded.pages, loaded.activePageId, str(args, 'page') ?? '')
      if ('error' in page) return errorResult(page.error)
      const limit = Math.min(1000, Math.max(1, asNumber(args.limit) ?? 250))
      const head = `# ${loaded.entity.title} [${loaded.target.id}] · ${loaded.target.path}`
      return `${head}\n${pageOutline(page, loaded.activePageId, loaded.pages, limit)}`
    },
  }

  // ── create ──────────────────────────────────────────────────────────────

  const createDesignPage: ToolDef = {
    name: 'create_design_page',
    description:
      'Create a new design page (a canvas file in notes/) with one page and a frame of the given size at (0,0) — ' +
      'posters 1080×1350, square 1080×1080, story 1080×1920, social 1200×630, desktop mockup 1440×900, mobile 390×844. ' +
      'Then add shapes to it with add_shapes. Returns the new id, path and pill.',
    parameters: {
      type: 'object',
      required: ['title'],
      additionalProperties: false,
      properties: {
        title: { type: 'string', description: 'Title (also the file name), e.g. "Autumn poster".' },
        width: { type: 'number', description: 'Frame width in canvas units (default 1200).' },
        height: { type: 'number', description: 'Frame height in canvas units (default 800).' },
        parent: { type: 'string', description: 'Optional vault folder (default notes/).' },
      },
    },
    capability: 'app',
    parallelSafe: false,
    async execute(args, ctx) {
      const title = (str(args, 'title') ?? '').trim()
      if (!title) return errorResult('title is required.')
      const w = Math.max(64, asNumber(args.width) ?? 1200)
      const h = Math.max(64, asNumber(args.height) ?? 800)
      try {
        const created = await repo.createCanvas({ title, parentPath: str(args, 'parent') || undefined })
        const p0 = created.scene.pages[0]
        const frame: EditorBlock = {
          id: agentId('f'), type: 'frame', content: '', x: 0, y: 0, width: w, height: h, zIndex: 0,
          canvasStyleExt: { opacity: 1 },
        } as unknown as EditorBlock
        await repo.updateCanvas(created.id, {
          pages: [{ id: p0.id, name: p0.name || 'Page 1', shapes: [frame] as never, bindings: [] }],
          activePageId: p0.id,
        })
        emitBoard(ctx, { id: created.id, title, path: created.path })
        return `Created design page "${title}" [${created.id}] at ${created.path} — page "${p0.name || 'Page 1'}", frame ${w}×${h} at (0,0).\nThe board is opening in the side pane — add to it with add_shapes. Pill: ${canvasPill(title, created.id)}`
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err))
      }
    },
  }

  // ── write shapes ────────────────────────────────────────────────────────

  const addShapes: ToolDef = {
    name: 'add_shapes',
    description:
      'Add several objects to a design page in ONE call (batches are much faster than one call per shape). ' +
      'Each entry: {key?, type?: "shape"|"text"|"frame", kind?: geo kind (rect, ellipse, diamond, pill, triangle, hexagon, star, bubble, cloud, block-arrow, …) | "sticky" | "arrow" | "line", ' +
      'x, y, width?, height?, text? (text block: its text; shape: a centred bound label; frame: title), fill? (#hex or "transparent"), fillOpacity?, stroke?, strokeWidth?, strokeStyle? ("dashed"|"dotted"), opacity?, rotation?, ' +
      'fontSize?, fontFamily? ("sans"|"serif"|"mono"), textAlign?, verticalAlign?, textColor?, points? (arrow/line/freedraw: absolute [[x,y],…]), pathMode? ("elbow"|"curved"), startArrowhead?/endArrowhead? ("filled-triangle"|"triangle"|"arrow"|"none"|"circle"|"diamond"), group? (entries sharing a group key become one group), z?}. ' +
      'Defaults: shape fill #e8e8e1 opaque with no outline, text dark on light fills and light on dark/transparent ones. ' +
      'Design polish fields: gradient {from,to,angle} (or CSS-colour gradient), shadow (true | {x,y,blur,color}), link (URL), kind "icon" + icon name, fontWeight / letterSpacing (text + labels), cornerRadius px, textAlign/verticalAlign on shape labels. ' +
      'Draw back-to-front (background panels first, then text/accents). Returns JSON with each added object\'s id, key, size and labelId.',
    parameters: {
      type: 'object',
      required: ['canvas', 'shapes'],
      additionalProperties: false,
      properties: {
        canvas: { type: 'string', description: 'Design page id or title.' },
        page: { type: 'string', description: 'Optional page name or id (default: active page).' },
        shapes: {
          type: 'array',
          description: 'Objects to add.',
          items: {
            type: 'object',
            required: ['x', 'y'],
            properties: {
              key: { type: 'string' },
              type: { type: 'string', enum: ['shape', 'text', 'frame'] },
              kind: { type: 'string' },
              x: { type: 'number' }, y: { type: 'number' },
              width: { type: 'number' }, height: { type: 'number' },
              text: { type: 'string' },
              fill: { type: 'string' }, fillOpacity: { type: 'number' },
              stroke: { type: 'string' }, strokeOpacity: { type: 'number' }, strokeWidth: { type: 'number' },
              strokeStyle: { type: 'string', enum: ['solid', 'dashed', 'dotted'] },
              opacity: { type: 'number' }, rotation: { type: 'number' },
              roundCorners: { type: 'boolean' }, cornerRadius: { type: 'number' }, locked: { type: 'boolean' },
              fontSize: { type: 'number' }, fontFamily: { type: 'string', enum: ['sans', 'serif', 'mono'] },
              textAlign: { type: 'string', enum: ['left', 'center', 'right'] },
              verticalAlign: { type: 'string', enum: ['top', 'middle', 'bottom'] },
              textColor: { type: 'string' },
              points: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
              pathMode: { type: 'string', enum: ['elbow', 'curved'] },
              startArrowhead: { type: 'string' }, endArrowhead: { type: 'string' },
              group: { type: 'string' }, z: { type: 'number' },
              gradient: { type: 'object', description: '{from, to, angle?} linear gradient fill (overrides fill).', properties: { from: { type: 'string' }, to: { type: 'string' }, angle: { type: 'number' } } },
              shadow: { description: 'true or {x?, y?, blur?, color?} — soft drop shadow.', anyOf: [{ type: 'boolean' }, { type: 'object' }] },
              link: { type: 'string', description: 'Clickable URL (ctrl/cmd-click on the board; real links in SVG/PDF exports).' },
              icon: { type: 'string', description: 'Icon name for kind "icon": check, x, plus, minus, arrow-right, arrow-left, arrow-up-right, chevron-right, chevron-down, search, menu, more, user, mail, phone, calendar, clock, map-pin, bell, home, heart, star, play, download, link, bag, message, edit, trash, image, sparkle.' },
              fontWeight: { type: 'number', description: 'Text weight 400–800 (text blocks and shape labels).' },
              letterSpacing: { type: 'number', description: 'Letter spacing in px (negative tightens display type).' },
              fixedWidth: { type: 'boolean', description: 'Text blocks: wrap inside the given width (automatic when width is passed).' },
            },
          },
        },
      },
    },
    capability: 'app',
    parallelSafe: false,
    async execute(args) {
      const loaded = await loadCanvas(repo, str(args, 'canvas') ?? '')
      if ('error' in loaded) return errorResult(loaded.error)
      const page = pickPage(loaded.pages, loaded.activePageId, str(args, 'page') ?? '')
      if ('error' in page) return errorResult(page.error)
      const raw = Array.isArray(args.shapes) ? (args.shapes as ShapeInput[]) : []
      if (!raw.length) return errorResult('shapes must be a non-empty array of objects ({x, y, …}).')
      if (raw.length > 200) return errorResult('Too many shapes in one call (max 200) — split it into batches.')
      const groupIds = new Map<string, string>()
      const added = []
      try {
        let z = nextZ(page)
        for (const entry of raw) {
          if (typeof entry !== 'object' || entry === null) return errorResult('Every shapes entry must be an object.')
          if (typeof entry.x !== 'number' || typeof entry.y !== 'number') return errorResult('Every shape needs numeric x and y.')
          let groupId: string | undefined
          if (typeof entry.group === 'string' && entry.group) {
            if (!groupIds.has(entry.group)) groupIds.set(entry.group, agentId('g'))
            groupId = groupIds.get(entry.group)
          }
          const res = buildShapeEntry(page, entry, { groupId, zIndex: typeof entry.z === 'number' ? entry.z : z })
          page.shapes.push(...res.blocks)
          added.push(res.hit)
          if (typeof entry.z !== 'number') z += 1
        }
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err))
      }
      await saveCanvas(repo, loaded.target, loaded.pages, loaded.activePageId)
      return JSON.stringify({ ok: true, canvas: loaded.target.id, page: page.id, added })
    },
  }

  const updateShape: ToolDef = {
    name: 'update_shape',
    description:
      'Change one object on a design page: position/size (x, y, width, height), text ("text" on a shape sets/creates its centred label; on a text block its content), kind (switch geo kind), ' +
      'style (fill, fillOpacity, opacity, rotation, locked, fontSize, fontFamily, textAlign, verticalAlign, textColor / stroke, strokeWidth, strokeStyle, roundCorners, cornerRadius), connectors (points, pathMode, startArrowhead, endArrowhead). ' +
      'Returns which fields changed.',
    parameters: {
      type: 'object',
      required: ['canvas', 'id'],
      additionalProperties: false,
      properties: {
        canvas: { type: 'string' },
        page: { type: 'string' },
        id: { type: 'string', description: 'Object id from read_design_page or add_shapes.' },
        x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' },
        text: { type: 'string' }, kind: { type: 'string' },
        fill: { type: 'string' }, fillOpacity: { type: 'number' },
        stroke: { type: 'string' }, strokeOpacity: { type: 'number' }, strokeWidth: { type: 'number' },
        strokeStyle: { type: 'string', enum: ['solid', 'dashed', 'dotted'] },
        opacity: { type: 'number' }, rotation: { type: 'number' }, locked: { type: 'boolean' },
        roundCorners: { type: 'boolean' }, cornerRadius: { type: 'number' },
        fontSize: { type: 'number' }, fontFamily: { type: 'string', enum: ['sans', 'serif', 'mono'] },
        textAlign: { type: 'string', enum: ['left', 'center', 'right'] },
        verticalAlign: { type: 'string', enum: ['top', 'middle', 'bottom'] },
        textColor: { type: 'string' },
        points: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
        pathMode: { type: 'string', enum: ['elbow', 'curved'] },
        startArrowhead: { type: 'string' }, endArrowhead: { type: 'string' },
        gradient: { description: '{from, to, angle?} or null to remove', anyOf: [{ type: 'object' }, { type: 'null' }] },
        shadow: { description: 'true | {x?, y?, blur?, color?} | null to remove', anyOf: [{ type: 'boolean' }, { type: 'object' }, { type: 'null' }] },
        link: { description: 'URL, or null to remove', anyOf: [{ type: 'string' }, { type: 'null' }] },
        icon: { type: 'string' },
        fontWeight: { type: 'number' }, letterSpacing: { type: 'number' },
        fixedWidth: { type: 'boolean' },
      },
    },
    capability: 'app',
    parallelSafe: false,
    async execute(args) {
      const loaded = await loadCanvas(repo, str(args, 'canvas') ?? '')
      if ('error' in loaded) return errorResult(loaded.error)
      const page = pickPage(loaded.pages, loaded.activePageId, str(args, 'page') ?? '')
      if ('error' in page) return errorResult(page.error)
      const id = str(args, 'id') ?? ''
      if (!id) return errorResult('id is required (from read_design_page).')
      const patch: UpdatePatch = {}
      const keys: (keyof UpdatePatch)[] = ['x', 'y', 'width', 'height', 'text', 'kind', 'fill', 'fillOpacity', 'stroke', 'strokeOpacity', 'strokeWidth', 'strokeStyle', 'opacity', 'rotation', 'locked', 'roundCorners', 'cornerRadius', 'fontSize', 'fontFamily', 'textAlign', 'verticalAlign', 'textColor', 'points', 'pathMode', 'startArrowhead', 'endArrowhead', 'gradient', 'shadow', 'link', 'icon', 'fontWeight', 'letterSpacing', 'fixedWidth']
      for (const k of keys) if (args[k] !== undefined) (patch as Record<string, unknown>)[k] = args[k]
      try {
        const res = applyShapePatch(page, id, patch)
        await saveCanvas(repo, loaded.target, loaded.pages, loaded.activePageId)
        return JSON.stringify({ ok: true, id, changed: res.changed })
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err))
      }
    },
  }

  const addComponents: ToolDef = {
    name: 'add_components',
    description:
      'Add ready-made UI-kit components to a design page in ONE call — the fast way to build polished app/web mockups. ' +
      'type: "button" (text, link, variant primary|accent|secondary|ghost|light — primary = system ink, accent = the one accent-colour CTA, size sm|md|lg), "input" (text = placeholder, link), "card" (text = title, variant dark|light, shadow), ' +
      '"navbar" (text = brand, items = link labels, link = CTA url), "browser" (text = URL, returns inner content box), "phone" (text = status time, returns inner content box), ' +
      '"toggle" (text), "avatar" (text = initials), "chip" (text, variant), "tabs" (items, active). ' +
      'Every component is styled from the vault design system tokens (default system = vault default, usually flowr; pass system to switch) — same colours/fonts/radii as PDFs and interactive pages. Override accent/surface/ink only if the user asks. ' +
      'Every component is built from editable shapes in one group. Use the returned bounds / inner box to place other objects; use link on buttons/cards (ctrl/cmd-click on the board, clickable in SVG/PDF).',
    parameters: {
      type: 'object',
      required: ['canvas', 'components'],
      additionalProperties: false,
      properties: {
        canvas: { type: 'string' },
        page: { type: 'string' },
        system: { type: 'string', description: 'Optional design system slug (default: vault default, usually flowr).' },
        components: {
          type: 'array',
          items: {
            type: 'object',
            required: ['type', 'x', 'y'],
            properties: {
              key: { type: 'string' },
              type: { type: 'string', enum: [...COMPONENT_TYPES] },
              x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' },
              text: { type: 'string' }, link: { type: 'string' },
              variant: { type: 'string' }, size: { type: 'string', enum: ['sm', 'md', 'lg'] },
              items: { type: 'array', items: { type: 'string' } },
              active: { type: 'number' }, accent: { type: 'string' }, surface: { type: 'string' }, ink: { type: 'string' },
              shadow: { type: 'boolean' }, radius: { type: 'number' }, disabled: { type: 'boolean' }, fontSize: { type: 'number' },
            },
          },
        },
      },
    },
    capability: 'app',
    parallelSafe: false,
    async execute(args, ctx) {
      const loaded = await loadCanvas(repo, str(args, 'canvas') ?? '')
      if ('error' in loaded) return errorResult(loaded.error)
      const page = pickPage(loaded.pages, loaded.activePageId, str(args, 'page') ?? '')
      if ('error' in page) return errorResult(page.error)
      const raw = Array.isArray(args.components) ? (args.components as ComponentInput[]) : []
      if (!raw.length) return errorResult('components must be a non-empty array of {type, x, y, …}.')
      try {
        const vaultDir = ctx.vaultDir || repo.vaultDir
        const theme = resolveDesignTheme(vaultDir, str(args, 'system') || undefined)
        const results = raw.map((c) => buildComponent(page, c, theme))
        await saveCanvas(repo, loaded.target, loaded.pages, loaded.activePageId)
        return JSON.stringify({
          ok: true, canvas: loaded.target.id, page: page.id,
          system: theme.slug,
          palette: { ground: theme.colors.ground, surface: theme.colors.surface, surfaceStrong: theme.colors.surfaceStrong, panel: theme.colors.panel, appDark: theme.colors.appDark, ink: theme.colors.ink, ink90: theme.colors.ink90, ink70: theme.colors.ink70, ink60: theme.colors.ink60, ink30: theme.colors.ink30, blue: theme.colors.blue, blueSoft: theme.colors.blueSoft, onBlue: theme.colors.onBlue, accent: theme.colors.accent, onAccent: theme.colors.onAccent, rule06: theme.colors.rule06, rule10: theme.colors.rule10, rule12: theme.colors.rule12, rule15: theme.colors.rule15, headerFill: theme.colors.headerFill, fonts: theme.fonts, weights: theme.weights, radii: theme.radii },
          components: results,
        })
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err))
      }
    },
  }

  const deleteShapesTool: ToolDef = {
    name: 'delete_shapes',
    description:
      'Delete objects from a design page by id (bound labels and bindings pointing at them go too). ' +
      'This asks the user to confirm with an approval card first — never try to delete through run_command or files.',
    parameters: {
      type: 'object',
      required: ['canvas', 'ids'],
      additionalProperties: false,
      properties: {
        canvas: { type: 'string' },
        page: { type: 'string' },
        ids: { type: 'array', items: { type: 'string' }, description: 'Object ids from read_design_page.' },
      },
    },
    capability: 'app',
    parallelSafe: false,
    approvalGated: true,
    async execute(args, ctx) {
      const ids = Array.isArray(args.ids) ? (args.ids as unknown[]).filter((x): x is string => typeof x === 'string' && !!x) : []
      if (!ids.length) return errorResult('ids must be a non-empty array of object ids.')
      const noChannel = needsApproval(ctx)
      if (noChannel) return errorResult(noChannel)
      const loaded = await loadCanvas(repo, str(args, 'canvas') ?? '')
      if ('error' in loaded) return errorResult(loaded.error)
      const page = pickPage(loaded.pages, loaded.activePageId, str(args, 'page') ?? '')
      if ('error' in page) return errorResult(page.error)
      const doomed = page.shapes.filter((b) => ids.includes(b.id)).map((b) => `${b.type}${b.type === 'shape' ? `(${shapeKindOf(b)})` : ''} ${b.id}${(b.type === 'text' || b.type === 'frame') && b.content ? ` "${clip(b.content, 30)}"` : ''}`)
      if (!doomed.length) return errorResult(`None of ${ids.join(', ')} exist on page "${page.name}".`)
      const req: ApprovalRequest = {
        id: `canvas_${agentId('x')}`,
        command: `delete ${doomed.length} object(s) on design page "${loaded.entity.title}" / ${page.name}`,
        prefix: `canvas:${loaded.target.id}`,
        title: `Delete ${doomed.length} object(s) from “${loaded.entity.title}”?`,
        note: doomed.slice(0, 8).join(' · ') + (doomed.length > 8 ? ` … +${doomed.length - 8}` : ''),
        description: `Delete objects from design page ${loaded.target.id}`,
        allowAlways: false,
      }
      const decision = await ctx.requestApproval!(req)
      if (decision !== 'allow_once' && decision !== 'allow_always') return errorResult('The user did not approve the deletion — nothing was changed.')
      const res = deleteShapes(page, ids)
      await saveCanvas(repo, loaded.target, loaded.pages, loaded.activePageId)
      return JSON.stringify({ ok: true, removed: res.removed })
    },
  }

  const connectShapesTool: ToolDef = {
    name: 'connect_shapes',
    description:
      'Draw an arrow between two shapes (bound both ends, so it follows them) or between shapes/points. ' +
      'from / to: an object id, or {id, side?: "top"|"right"|"bottom"|"left"|fixedPoint?:[x,y]} or a free point {x, y}. ' +
      'Optional: pathMode "elbow"|"curved", stroke, strokeWidth, label (text on the arrow), startArrowhead/endArrowhead, waypoints (extra [[x,y],…] bends). ' +
      'Returns JSON with the connector shapeId, labelId and binding records.',
    parameters: {
      type: 'object',
      required: ['canvas', 'from', 'to'],
      additionalProperties: false,
      properties: {
        canvas: { type: 'string' },
        page: { type: 'string' },
        from: { description: 'Source: shape id string, or {id, side?, fixedPoint?}, or free point {x, y}.', anyOf: [{ type: 'string' }, { type: 'object' }] },
        to: { description: 'Target: shape id string, or {id, side?, fixedPoint?}, or free point {x, y}.', anyOf: [{ type: 'string' }, { type: 'object' }] },
        pathMode: { type: 'string', enum: ['elbow', 'curved'] },
        stroke: { type: 'string' }, strokeWidth: { type: 'number' },
        label: { type: 'string' },
        labelColor: { type: 'string', description: 'Label text colour (default light, for dark pages — pass the system ink on light pages).' },
        startArrowhead: { type: 'string' }, endArrowhead: { type: 'string' },
        waypoints: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
      },
    },
    capability: 'app',
    parallelSafe: false,
    async execute(args) {
      const loaded = await loadCanvas(repo, str(args, 'canvas') ?? '')
      if ('error' in loaded) return errorResult(loaded.error)
      const page = pickPage(loaded.pages, loaded.activePageId, str(args, 'page') ?? '')
      if ('error' in page) return errorResult(page.error)
      try {
        const res = connectShapes(page, {
          from: parseEndArg(args.from),
          to: parseEndArg(args.to),
          pathMode: args.pathMode === 'elbow' || args.pathMode === 'curved' ? args.pathMode : undefined,
          stroke: typeof args.stroke === 'string' ? args.stroke : undefined,
          strokeWidth: asNumber(args.strokeWidth),
          label: typeof args.label === 'string' ? args.label : undefined,
          labelColor: typeof args.labelColor === 'string' ? args.labelColor : undefined,
          startArrowhead: typeof args.startArrowhead === 'string' ? (args.startArrowhead as never) : undefined,
          endArrowhead: typeof args.endArrowhead === 'string' ? (args.endArrowhead as never) : undefined,
          waypoints: Array.isArray(args.waypoints) ? (args.waypoints as [number, number][]) : undefined,
        })
        await saveCanvas(repo, loaded.target, loaded.pages, loaded.activePageId)
        return JSON.stringify({ ok: true, ...res })
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err))
      }
    },
  }

  const arrangeShapesTool: ToolDef = {
    name: 'arrange_shapes',
    description:
      'Align / distribute / lay out several objects on a design page: op = align-left | align-center-h | align-right | align-top | align-middle-v | align-bottom | distribute-h | distribute-v | row | column | grid. ' +
      'row/column/grid use gap (default 24); grid takes cols. Returns the moved ids.',
    parameters: {
      type: 'object',
      required: ['canvas', 'ids', 'op'],
      additionalProperties: false,
      properties: {
        canvas: { type: 'string' },
        page: { type: 'string' },
        ids: { type: 'array', items: { type: 'string' } },
        op: { type: 'string', enum: ['align-left', 'align-center-h', 'align-right', 'align-top', 'align-middle-v', 'align-bottom', 'distribute-h', 'distribute-v', 'row', 'column', 'grid'] },
        gap: { type: 'number' },
        cols: { type: 'number' },
      },
    },
    capability: 'app',
    parallelSafe: false,
    async execute(args) {
      const loaded = await loadCanvas(repo, str(args, 'canvas') ?? '')
      if ('error' in loaded) return errorResult(loaded.error)
      const page = pickPage(loaded.pages, loaded.activePageId, str(args, 'page') ?? '')
      if ('error' in page) return errorResult(page.error)
      const ids = Array.isArray(args.ids) ? (args.ids as unknown[]).filter((x): x is string => typeof x === 'string') : []
      if (ids.length < 2) return errorResult('ids needs at least two object ids.')
      try {
        const res = arrangeShapes(page, ids, (str(args, 'op') ?? '') as ArrangeOp, { gap: asNumber(args.gap), cols: asNumber(args.cols) })
        await saveCanvas(repo, loaded.target, loaded.pages, loaded.activePageId)
        return JSON.stringify({ ok: true, ...res })
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err))
      }
    },
  }

  const editPages: ToolDef = {
    name: 'edit_design_pages',
    description:
      'Manage the pages inside a design page (canvas): op = "add" (needs name?), "rename" (page?, name), "duplicate" (page?, name?), "activate" (page), "delete" (page — asks for approval; the last page cannot be deleted). ' +
      'Returns the page list afterwards.',
    parameters: {
      type: 'object',
      required: ['canvas', 'op'],
      additionalProperties: false,
      properties: {
        canvas: { type: 'string' },
        op: { type: 'string', enum: ['add', 'rename', 'duplicate', 'activate', 'delete'] },
        page: { type: 'string', description: 'Page name or id (target of rename/duplicate/activate/delete).' },
        name: { type: 'string', description: 'New page name (rename) or name for the new page (add / duplicate).' },
      },
    },
    capability: 'app',
    parallelSafe: false,
    approvalGated: true,
    async execute(args, ctx) {
      const loaded = await loadCanvas(repo, str(args, 'canvas') ?? '')
      if ('error' in loaded) return errorResult(loaded.error)
      const op = str(args, 'op') ?? ''
      const { pages } = loaded
      let activeId = loaded.activePageId ?? pages[0].id
      const nameArg = (str(args, 'name') ?? '').trim()
      const newPageId = () => {
        let n = pages.length + 1
        while (pages.some((p) => p.id === `${loaded.target.id}:page-${n}`)) n += 1
        return `${loaded.target.id}:page-${n}`
      }
      try {
        if (op === 'add') {
          const np: AgentPage = { id: newPageId(), name: nameArg || `Page ${pages.length + 1}`, shapes: [], bindings: [] }
          pages.push(np)
          activeId = np.id
          await saveCanvas(repo, loaded.target, pages, activeId)
          return JSON.stringify({ ok: true, created: np.id, pages: pages.map((p) => ({ id: p.id, name: p.name })) })
        }
        const page = pickPage(pages, loaded.activePageId, str(args, 'page') ?? '')
        if ('error' in page) return errorResult(page.error)
        if (op === 'rename') {
          if (!nameArg) return errorResult('name is required to rename a page.')
          page.name = nameArg
          await saveCanvas(repo, loaded.target, pages, activeId)
          return JSON.stringify({ ok: true, renamed: page.id, name: page.name })
        }
        if (op === 'duplicate') {
          const idMap = new Map<string, string>()
          const groupMap = new Map<string, string>()
          for (const s of page.shapes) idMap.set(s.id, agentId(s.type === 'text' ? 't' : s.type === 'frame' ? 'f' : 's'))
          const clone: AgentPage = {
            id: newPageId(),
            name: nameArg || `${page.name} copy`,
            shapes: page.shapes.map((s) => {
              const c = { ...s, id: idMap.get(s.id)! } as EditorBlock & { containerId?: string }
              if (s.containerId) c.containerId = idMap.get(s.containerId) ?? s.containerId
              if (s.groupId) {
                if (!groupMap.has(s.groupId)) groupMap.set(s.groupId, agentId('g'))
                c.groupId = groupMap.get(s.groupId)!
              }
              if (s.parentId) c.parentId = idMap.get(s.parentId) ?? s.parentId
              return c
            }),
            bindings: page.bindings
              .filter((b) => idMap.has(b.shapeId) && idMap.has(b.targetId))
              .map((b) => ({ ...b, id: `b_${idMap.get(b.shapeId)!}_${b.end}`, shapeId: idMap.get(b.shapeId)!, targetId: idMap.get(b.targetId)! })),
          }
          pages.push(clone)
          activeId = clone.id
          await saveCanvas(repo, loaded.target, pages, activeId)
          return JSON.stringify({ ok: true, duplicated: clone.id, name: clone.name, pages: pages.map((p) => ({ id: p.id, name: p.name })) })
        }
        if (op === 'activate') {
          activeId = page.id
          await saveCanvas(repo, loaded.target, pages, activeId)
          return JSON.stringify({ ok: true, active: activeId, name: page.name })
        }
        if (op === 'delete') {
          if (pages.length <= 1) return errorResult('Cannot delete the last page of a design page.')
          const noChannel = needsApproval(ctx)
          if (noChannel) return errorResult(noChannel)
          const req: ApprovalRequest = {
            id: `canvas_${agentId('x')}`,
            command: `delete page "${page.name}" from design page "${loaded.entity.title}"`,
            prefix: `canvas:${loaded.target.id}`,
            title: `Delete page “${page.name}” from “${loaded.entity.title}”?`,
            note: `${page.shapes.length} objects on this page will be removed with it.`,
            description: `Delete page ${page.id} from canvas ${loaded.target.id}`,
            allowAlways: false,
          }
          const decision = await ctx.requestApproval!(req)
          if (decision !== 'allow_once' && decision !== 'allow_always') return errorResult('The user did not approve the page deletion — nothing was changed.')
          const idx = pages.findIndex((p) => p.id === page.id)
          pages.splice(idx, 1)
          if (activeId === page.id) activeId = pages[Math.max(0, idx - 1)].id
          await saveCanvas(repo, loaded.target, pages, activeId)
          return JSON.stringify({ ok: true, deleted: page.id, active: activeId, pages: pages.map((p) => ({ id: p.id, name: p.name })) })
        }
        return errorResult('op must be one of: add, rename, duplicate, activate, delete.')
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err))
      }
    },
  }

  const designTokensTool: ToolDef = {
    name: 'design_tokens',
    description:
      'Read the vault design system as a compact token sheet for design pages: colour ROLES (ground, surface, ink, ink-90/70/60, rule-15/12/10/06, header-fill, accent, brand-blue, success/warning/danger) with exact values, font role → canvas fontFamily mapping (display/body/mono) + weights, type scale, radii, shadows and the system rules (e.g. one accent moment per page, no kicker above the title). ' +
      'ALWAYS call this before composing a design page (default system is the vault default, usually flowr) — the same tokens drive PDFs and interactive pages, so the canvas matches them. Use the exact returned values in add_shapes.',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Optional design system slug (default: the vault default, e.g. flowr).' } },
      additionalProperties: false,
    },
    capability: 'app',
    parallelSafe: true,
    async execute(args, ctx) {
      const vaultDir = ctx.vaultDir || repo.vaultDir
      const theme = resolveDesignTheme(vaultDir, str(args, 'name') || undefined)
      return designTokensSheet(theme)
    },
  }

  // ── export ──────────────────────────────────────────────────────────────

  const exportDesignPage: ToolDef = {
    name: 'export_design_page',
    description:
      'Export a design page (canvas) as a file: format "svg" (vector, best for further edits), "png" (raster, scale 1–3; renders with the local Edge/Chrome — no installs) or "pdf". ' +
      'Renders the page\'s shapes, stickies, text, bound labels and connectors as saved. ' +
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
    timeoutMs: 120_000,
    async execute(args, ctx) {
      const vaultDir = ctx.vaultDir || repo.vaultDir
      if (!vaultDir) return errorResult('No vault is open — export_design_page cannot start.')
      const format = (str(args, 'format') ?? '').toLowerCase() as ExportFormat
      if (!EXPORT_FORMATS.includes(format)) return errorResult('format must be "svg", "png" or "pdf".')

      const loaded = await loadCanvas(repo, str(args, 'canvas') ?? '')
      if ('error' in loaded) return errorResult(loaded.error)
      const page = pickPage(loaded.pages, loaded.activePageId, str(args, 'page') ?? '')
      if ('error' in page) return errorResult(page.error)

      const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
      const resolveMedia = (block: EditorBlock): string | null => {
        const url = block.mediaUrl || '';
        if (url.startsWith('data:')) return url;
        let rel = url;
        if (rel.startsWith('flowr:file/')) rel = rel.slice('flowr:file/'.length);
        if (!/^assets\//.test(rel)) return null;
        try {
          const abs = path.join(vaultDir, rel);
          if (!fs.existsSync(abs)) return null;
          const ext = path.extname(abs).slice(1).toLowerCase();
          const mime = MIME[ext];
          if (!mime) return null;
          return `data:${mime};base64,${fs.readFileSync(abs).toString('base64')}`;
        } catch {
          return null;
        }
      };
      const rendered = renderPageSvg(
        { shapes: page.shapes as unknown as EditorBlock[], bindings: page.bindings as never },
        { background: loaded.entity.background, resolveMedia },
      )

      const rawOut = str(args, 'out') ?? ''
      const ext = format
      const defaultOut = `assets/exports/${slug(loaded.entity.title)}-${slug(page.name)}.${ext}`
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
        emitBoard(ctx, loaded.target)
        return exportLines(`Exported SVG ${rendered.width}×${rendered.height} of page "${page.name}" → ${display}`, display, loaded.target)
      }

      const scaleRaw = typeof args.scale === 'number' ? args.scale : Number(args.scale)
      const scale = Number.isFinite(scaleRaw) ? Math.min(3, Math.max(1, scaleRaw)) : (format === 'png' ? 2 : 1)
      const html = svgHtmlDocument(rendered.svg, rendered.width, rendered.height, rendered.background, format === 'pdf')
      let finalScale = scale
      let res = format === 'png'
        ? await htmlToPng({ html, outAbs, width: rendered.width, height: rendered.height, scale, browser: deps.browser, timeoutMs: 60_000 })
        : await htmlToPdf({ html, outAbs, browser: deps.browser })
      // One calmer retry at scale 1: a cold headless browser profile can stall the first capture.
      if (!res.ok && format === 'png' && scale > 1) {
        finalScale = 1
        res = await htmlToPng({ html, outAbs, width: rendered.width, height: rendered.height, scale: 1, browser: deps.browser, timeoutMs: 45_000 })
      }
      emitBoard(ctx, loaded.target)
      if (!res.ok) {
        return `${format.toUpperCase()} export did not finish: ${res.error} The board is still the deliverable and is opening in the side pane — it stays fully editable; retry the export later or export "svg".\nBoard: ${canvasPill(loaded.target.title, loaded.target.id)}`
      }
      const bytes = fs.statSync(outAbs).size
      const kb = bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
      const dims = format === 'png' ? `${Math.round(rendered.width * finalScale)}×${Math.round(rendered.height * finalScale)} px` : `${rendered.width}×${rendered.height}`
      return exportLines(`Exported ${format.toUpperCase()} (${dims}, ${kb}) of page "${page.name}" → ${display}`, display, loaded.target)
    },
  }

  return [listDesignPages, readDesignPage, designTokensTool, createDesignPage, addShapes, addComponents, updateShape, deleteShapesTool, connectShapesTool, arrangeShapesTool, editPages, exportDesignPage]
}
