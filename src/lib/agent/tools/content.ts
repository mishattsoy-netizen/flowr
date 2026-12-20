import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { blocksToMarkdown, markdownToBlocks } from '@/lib/vault/noteFormat'
import { errorResult, safeVaultRel, str, strArray, num } from './util'

const READ_MAX_CHARS = 100_000
const SEARCH_LIMIT_DEFAULT = 10
const SEARCH_LIMIT_MAX = 50

function treeLine(e: { kind: string; path: string; id: string | null; title: string }): string {
  if (e.kind === 'folder') return `[folder] ${e.path}/`
  const id = e.id ? ` (${e.id})` : ''
  return e.title && e.title !== e.path ? `[${e.kind}] ${e.path}${id} — ${e.title}` : `[${e.kind}] ${e.path}${id}`
}

export function contentTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'list_content',
      description:
        'List folders, notes and canvases in the vault. Optionally filter by folder path (e.g. "notes/Flowr") or kind.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Only entries inside this folder path.' },
          kind: { type: 'string', enum: ['note', 'canvas', 'folder'], description: 'Only entries of this kind.' },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const folder = str(args, 'path')?.replace(/\/+$/, '')
        const kind = str(args, 'kind')
        if (kind && !['note', 'canvas', 'folder'].includes(kind)) {
          return errorResult(`kind must be one of note, canvas, folder (got "${kind}").`)
        }
        const tree = await repo.listTree()
        const rows = tree.filter((e) => {
          if (kind && e.kind !== kind) return false
          if (!folder) return true
          return e.path === folder || e.path.startsWith(`${folder}/`) || e.parent === folder || (e.parent ?? '').startsWith(`${folder}/`)
        })
        if (!rows.length) return folder ? `Nothing found under "${folder}".` : 'The vault has no notes or canvases yet.'
        return rows.map(treeLine).join('\n')
      },
    },
    {
      name: 'search_content',
      description:
        'Full-text search over the vault (notes, tasks, canvases, brain, chats). Returns matching paths with a short snippet. Use this first when you do not know where something lives.',
      parameters: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string', description: 'Words to look for.' },
          limit: { type: 'number', description: `Max results (1–${SEARCH_LIMIT_MAX}, default ${SEARCH_LIMIT_DEFAULT}).` },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const query = str(args, 'query')
        if (!query) return errorResult('query is required.')
        const limit = Math.min(SEARCH_LIMIT_MAX, Math.max(1, Math.trunc(num(args, 'limit') ?? SEARCH_LIMIT_DEFAULT)))
        const hits = repo.search(query, limit)
        if (!hits.length) return `No results for "${query}".`
        return hits
          .map((h) => {
            const snippet = h.snippet ? ` — ${h.snippet.replace(/\s+/g, ' ').trim()}` : ''
            return `[${h.kind}] ${h.path} (${h.id})${h.title ? ` "${h.title}"` : ''}${snippet}`
          })
          .join('\n')
      },
    },
    {
      name: 'read_content',
      description: 'Read a vault file as text (markdown with frontmatter). Use the path returned by list_content or search_content.',
      parameters: {
        type: 'object',
        required: ['path'],
        properties: {
          path: { type: 'string', description: 'Vault-relative path, e.g. "notes/Journal.md".' },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const input = str(args, 'path')
        if (!input) return errorResult('path is required.')
        const rel = safeVaultRel(repo.vaultDir, input, '.flowr')
        if (!rel) return errorResult(`"${input}" is not a readable vault path (paths must stay inside the vault and not touch .flowr).`)
        let raw: string
        try {
          raw = await fs.readFile(path.join(repo.vaultDir, rel), 'utf8')
        } catch {
          return errorResult(`File not found: ${rel}. Use search_content or list_content to find the right path.`)
        }
        if (raw.length > READ_MAX_CHARS) {
          return `${raw.slice(0, READ_MAX_CHARS)}\n… [file truncated: ${raw.length} characters total]`
        }
        return raw
      },
    },
    {
      name: 'create_content',
      description: 'Create a new note (markdown) in the vault. Pass the body as markdown in `content`.',
      parameters: {
        type: 'object',
        required: ['title'],
        properties: {
          title: { type: 'string', description: 'Note title.' },
          parent_path: { type: 'string', description: 'Folder for the note, e.g. "notes" or "notes/Flowr". Defaults to "notes".' },
          content: { type: 'string', description: 'Note body as markdown.' },
          tags: { type: 'array', items: { type: 'string' }, description: 'Tags for the note.' },
        },
      },
      async execute(args) {
        const title = str(args, 'title')
        if (!title) return errorResult('title is required.')
        const content = str(args, 'content') ?? (typeof args.content === 'string' ? args.content : '')
        const parentPath = str(args, 'parent_path')
        const entity = await repo.createNote({
          title,
          parentPath,
          tags: strArray(args, 'tags'),
          blocks: content.trim() ? markdownToBlocks(content) : [],
        })
        return `Created note "${entity.title}" — id ${entity.id}, path ${entity.path}.`
      },
    },
    {
      name: 'update_content',
      description:
        'Change an existing note. Identify it by id or vault path. `mode` "replace" (default) overwrites the body with `content`; "append" adds `content` at the end.',
      parameters: {
        type: 'object',
        required: ['content'],
        properties: {
          id: { type: 'string', description: 'Note id (n_…).' },
          path: { type: 'string', description: 'Vault path of the note, e.g. "notes/Journal.md".' },
          content: { type: 'string', description: 'Markdown body (new body for replace, added text for append).' },
          mode: { type: 'string', enum: ['replace', 'append'], description: 'Default "replace".' },
          title: { type: 'string', description: 'Also rename the note.' },
          tags: { type: 'array', items: { type: 'string' }, description: 'Replace the note tags.' },
        },
      },
      async execute(args) {
        const id = str(args, 'id')
        const p = str(args, 'path')
        if (!id && !p) return errorResult('Pass either id or path of the note to update.')
        if (typeof args.content !== 'string') return errorResult('content is required (it may be empty to clear the body).')
        const mode = str(args, 'mode') ?? 'replace'
        if (!['replace', 'append'].includes(mode)) return errorResult('mode must be "replace" or "append".')

        let noteId = id
        if (!noteId && p) {
          const rel = safeVaultRel(repo.vaultDir, p, '.flowr')
          if (!rel) return errorResult(`"${p}" is not a vault path.`)
          const doc = repo.docByPath(rel)
          if (!doc || doc.kind !== 'note') return errorResult(`No note found at ${rel}.`)
          noteId = doc.id
        }
        const cur = await repo.getEntity(noteId!)
        if (!cur || !('blocks' in cur)) return errorResult(`Note not found: ${noteId}`)

        const added = args.content.trim() ? markdownToBlocks(args.content) : []
        const blocks = mode === 'append' ? [...cur.blocks, ...added] : added
        const next = await repo.updateNote(noteId!, {
          blocks,
          title: str(args, 'title'),
          tags: strArray(args, 'tags'),
        })
        return `Updated note "${next.title}" (${next.id}) at ${next.path}.`
      },
    },
  ]
}

/** Exported for tests/callers that want a plain-text preview of stored blocks. */
export function notePlainText(blocks: Parameters<typeof blocksToMarkdown>[0]): string {
  return blocksToMarkdown(blocks)
}
