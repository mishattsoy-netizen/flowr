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
 * Interactive pages (`.page.html` in the vault): list/read/create/update_page.
 * Inline chat widgets (render_widget) were removed — visual deliverables are saved pages.
 */
export function pageTools(repo: VaultRepo): ToolDef[] {
  return [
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
