import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { errorResult, str, strArray } from './util'
import { normalizeWidgetDisplay } from '@/lib/widgets/surface'

/** Max widget source sent to the chat renderer (5g security baseline). */
export const MAX_WIDGET_CHARS = 100_000

export interface WidgetArgs {
  title: string
  widget_code: string
}

/**
 * Slice 5g — inline widgets and interactive pages.
 * `render_widget` draws an HTML fragment / SVG inline in the chat (persisted in the turn meta);
 * list/read/create/update_page manage `.page.html` pages in the vault.
 */
export function pageTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'render_widget',
      description:
        'Insert a visual block into the chat: a diagram, chart, mockup, interactive tool, calculator, tracker, quiz, game or simulation. Use it proactively when a visual explains or confirms something better than text (structure diagram, research chart, timeline, comparison, plan) and whenever the user asks to see/draw/visualise something; do NOT use it for simple text answers. No header, title bar or outer card: Flowr adds only a hover ⋯ menu (copy image, PNG, HTML, save as page) and the title you pass is used there. Choose the surface: "bare" = transparent floating visual (SVG diagram, chart, mockup, artwork, no padding), "framed" = compact app widget container (trackers, quizzes, calculators, small dashboards; 12px padding), "canvas" = fixed-height stage for games/simulations (set height 240–560). width: compact (≤380) | wide (≤680, default) | full. Keep it compact (≤ ~520px tall, no nested scrollbars), 13px body / 11px+ labels / headings ≤ 15px, flat tokens only (--text-primary, --text-secondary, --text-muted, --surface, --surface-2, --border, --accent, --danger, --success, --warning, --radius, --font-sans, --font-mono; no hex/rgb/named colors, no gradients/shadows/emoji), CSS grid/flex, no fixed positioning, no network, no inner <h1>/page chrome; widget_code is SVG (starts with <svg) or an HTML fragment without <html>/<body>. window.sendPrompt(text) sends a chat message on a user click (must be inside click/keypress handler — calls on load or timers are ignored); window.widget.storage.get/set/delete/list persists the widget state across reloads (≤60 KB, try/catch); window.openLink(url) opens links. Read the design-dashboard or design-web skill before building a visual so it matches Flowr. Never paste the code or the JSON arguments in your answer — if you catch yourself writing widget_code as text, stop and call render_widget instead; one short sentence before the call, never stack widgets back to back.',
      parameters: {
        type: 'object',
        required: ['title', 'widget_code'],
        properties: {
          title: { type: 'string', description: 'Short snake_case id, e.g. "budget_chart". Used in the hover menu and as the page title when saved.' },
          widget_code: { type: 'string', description: 'SVG (starts with <svg) or an HTML fragment (no doctype/html/head/body).' },
          surface: { type: 'string', enum: ['auto', 'framed', 'bare', 'canvas'], description: 'Visual presentation: auto (inferred), framed app widget, bare transparent floating visual, canvas fixed stage.' },
          width: { type: 'string', enum: ['compact', 'wide', 'full'], description: 'Layout width inside the chat: compact ≤380px, wide ≤680px (default), full column.' },
          height: { type: 'number', description: 'Fixed height in px for canvas surfaces (240–560).' },
        },
      },
      parallelSafe: false,
      async execute(args) {
        const title = str(args, 'title')?.trim() || 'widget'
        const code = typeof args.widget_code === 'string' ? args.widget_code : ''
        if (!code.trim()) return errorResult('widget_code is required.')
        if (code.length > MAX_WIDGET_CHARS) {
          return errorResult(`widget_code is too large (${code.length} chars; limit ${MAX_WIDGET_CHARS}). Simplify the widget or save it as a page with create_page.`)
        }
        if (!/^\s*(?:<svg[\s>]|<[a-z!/])/i.test(code)) {
          return errorResult('widget_code must be an SVG starting with <svg or an HTML fragment.')
        }
        const display = normalizeWidgetDisplay({ surface: args.surface, width: args.width, height: args.height, code })
        const shown = display.surface === 'canvas' ? `${display.surface} ${display.height}px tall` : display.surface
        return `Widget "${title}" rendered as ${shown} (${display.width}, ${code.length} chars). It is now visible in the chat — do not repeat its code in your answer; continue with a short explanation.`
      },
    },
    {
      name: 'list_pages',
      description: 'List the interactive pages (.page.html) in the vault: id, title and path.',
      parameters: { type: 'object', properties: {} },
      parallelSafe: true,
      async execute() {
        const pages = await repo.listPages()
        if (!pages.length) return 'No interactive pages yet. Create one with create_page.'
        return pages.map((p, i) => `${i + 1}. ${p.title} — id: ${p.id} · ${p.path}`).join('\n')
      },
    },
    {
      name: 'read_page',
      description: 'Read an interactive page: its full HTML code, title, path and version. Pass the page id (or vault path).',
      parameters: {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'string', description: 'Page id (p_…) or vault path ending in .page.html.' } },
      },
      parallelSafe: true,
      async execute(args) {
        const id = str(args, 'id')?.trim()
        if (!id) return errorResult('id is required.')
        try {
          const page = await repo.readPage(id)
          return `Page "${page.title}" (${page.id}) · ${page.path}\nVersion: ${page.version}\nUpdated: ${page.updated}\n\n${page.code}`
        } catch (e) {
          return errorResult(e instanceof Error ? e.message : String(e))
        }
      },
    },
    {
      name: 'create_page',
      description:
        'Create a saved interactive page in the vault (HTML/CSS/JS, same capabilities as a chat widget plus window.page.storage and read-only window.vault notes/tasks/search). It appears in the sidebar and can be opened any time. title + code; code may be an HTML fragment or a full HTML document. Style with the design system tokens; no network requests.',
      parameters: {
        type: 'object',
        required: ['title', 'code'],
        properties: {
          title: { type: 'string', description: 'Page title shown in the sidebar.' },
          code: { type: 'string', description: 'HTML fragment or full HTML document (≤ 500 KB).' },
          parent_path: { type: 'string', description: 'Folder under notes/ (default "notes").' },
        },
      },
      parallelSafe: false,
      async execute(args) {
        const title = str(args, 'title')?.trim() ?? ''
        const code = typeof args.code === 'string' ? args.code : ''
        if (!title) return errorResult('title is required.')
        if (!code.trim()) return errorResult('code is required.')
        try {
          const page = await repo.createPage({ title, code, ...(str(args, 'parent_path') ? { parentPath: str(args, 'parent_path') } : {}) })
          return `Created page "${page.title}" — id: ${page.id}, path: ${page.path}. Open it from the sidebar (notes folder).`
        } catch (e) {
          return errorResult(e instanceof Error ? e.message : String(e))
        }
      },
    },
    {
      name: 'update_page',
      description:
        'Update an interactive page. Prefer edits: [{find, replace}] (exact text find/replace, each find must exist). A full code rewrite requires base_version from read_page. title renames the page.',
      parameters: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'Page id (p_…) or vault path.' },
          title: { type: 'string', description: 'New title (renames the page file).' },
          edits: {
            type: 'array',
            items: { type: 'object', properties: { find: { type: 'string' }, replace: { type: 'string' } }, required: ['find', 'replace'] },
            description: 'Find/replace edits applied in order (preferred).',
          },
          code: { type: 'string', description: 'Full new HTML code (requires base_version).' },
          base_version: { type: 'string', description: 'Version returned by read_page; guards a full rewrite.' },
        },
      },
      parallelSafe: false,
      async execute(args) {
        const id = str(args, 'id')?.trim()
        if (!id) return errorResult('id is required.')
        const editsRaw = Array.isArray(args.edits) ? (args.edits as Array<Record<string, unknown>>) : undefined
        const edits = editsRaw?.map((e) => ({ find: String(e.find ?? ''), replace: String(e.replace ?? '') }))
        const code = typeof args.code === 'string' ? args.code : undefined
        const baseVersion = str(args, 'base_version')
        const title = str(args, 'title')
        if (!edits?.length && code === undefined && title === undefined) return errorResult('Pass edits, code (+ base_version) or title.')
        try {
          const page = await repo.updatePage(id, {
            ...(title ? { title } : {}),
            ...(edits?.length ? { edits } : {}),
            ...(code !== undefined ? { code } : {}),
            ...(baseVersion ? { baseVersion } : {}),
          })
          return `Updated page "${page.title}" (${page.id}) · ${page.path} · version ${page.version}.`
        } catch (e) {
          return errorResult(e instanceof Error ? e.message : String(e))
        }
      },
    },
  ]
}
