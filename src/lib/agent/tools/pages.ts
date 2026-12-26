import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { errorResult, str, strArray } from './util'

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
        'Render an inline HTML or SVG widget in the chat (mockup, chart, diagram, small working tool, dashboard). Use it when the user asks to see/show/draw/chart/mock up something visual or when a visual explains the answer better than text. widget_code is an SVG starting with <svg or an HTML fragment (no DOCTYPE/html/head/body needed); style only with the provided CSS variables (--text-primary, --text-secondary, --text-muted, --surface, --surface-2, --border, --accent, --danger, --success, --warning, --radius, --font-sans, --font-mono) so light/dark works; flat style, no gradients/shadows, no emoji, no fixed positioning, no nested scrolling, no network requests. Inside a widget, window.sendPrompt(text) sends a message to the chat on a user click, and window.openLink(url) opens a link. The frame draws the app card (title + actions) and adds 12px body padding, so do NOT draw an outer card/border/background/title header or page chrome — start directly with the visual. Keep it compact (≤ ~520px tall, no nested scrollbars): 13px body, 11–12px labels, headings ≤ 15px, flat tokens only (no gradients/shadows/emoji), CSS grid/flex, one focused visual; read the design-dashboard or design-web skill first so it looks like a polished Flowr dashboard. The visual appears in the chat automatically — never paste the code in your answer. One short sentence before the call, explanations in normal text, never stack widgets back to back.',
      parameters: {
        type: 'object',
        required: ['title', 'widget_code'],
        properties: {
          title: { type: 'string', description: 'Short snake_case id, e.g. "budget_chart".' },
          widget_code: { type: 'string', description: 'SVG (starts with <svg) or an HTML fragment.' },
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
        return `Widget "${title}" rendered (${code.length} chars). It is now visible in the chat — do not repeat its code in your answer; continue with a short explanation.`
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
