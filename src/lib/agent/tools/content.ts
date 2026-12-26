import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import type { ToolContext, ToolDef } from '../engine'
import { listVaults } from '@/lib/vault/registry'
import { resolveVaultTarget, targetRepoFor, VAULT_TARGET_PROPERTY } from './vaultTarget'
import type { VaultRepo } from '@/lib/vault/repo'
import { blocksToMarkdown } from '@/lib/vault/noteFormat'
import { randomUUID } from 'node:crypto'
import { errorResult, safeVaultRel, str, strArray, num } from './util'
import { resolveFileTarget } from '@/lib/files/access'
import { trashVaultPath } from '@/lib/vault/trash'

const READ_MAX_CHARS = 100_000
/** 5o.5 body size cap for note create/update (characters). */
export const MAX_NOTE_CONTENT_CHARS = 200_000
const SEARCH_LIMIT_DEFAULT = 10
const SEARCH_LIMIT_MAX = 50

function treeLine(e: { kind: string; path: string; id: string | null; title: string }): string {
  if (e.kind === 'folder') return `[folder] ${e.path}/`
  return e.title && e.title !== e.path ? `[${e.kind}] ${e.path} — ${e.title}` : `[${e.kind}] ${e.path}`
}

function pathBase(p: string): string {
  const parts = p.split('/').filter(Boolean)
  return (parts[parts.length - 1] ?? p).replace(/\.(md|excalidraw)$/, '')
}

const TREE_KIND: Record<string, string> = { note: 'note', canvas: 'canvas', page: 'page' }

const VAULT_PARAM_NOTE = ' Pass `vault: "<name>"` to work in another registered vault instead of the open one (approval card first unless the vault is trusted).'

/** search_content with `vault: "*"`: the open vault plus every vault the agent is trusted in. */
function searchEveryVault(activeRepo: VaultRepo, query: string, limit: number): string {
  const { vaults } = listVaults()
  const lines: string[] = []
  const searched: string[] = []
  const skipped: string[] = []
  for (const v of vaults) {
    if (!v.valid) {
      skipped.push(`${v.name} (not readable)`)
      continue
    }
    if (!v.active && v.agentAccess !== 'allow') {
      skipped.push(`${v.name} (not trusted — allow it in Settings → System → Vaults)`)
      continue
    }
    const r = v.active ? activeRepo : targetRepoFor(v.path)
    searched.push(v.name)
    for (const h of r.search(query, limit)) {
      const snippet = h.snippet ? ` — ${h.snippet.replace(/\s+/g, ' ').trim()}` : ''
      lines.push(`[${v.name}] ${h.kind} ${h.path}${h.title ? ` "${h.title}"` : ''}${snippet}`)
    }
  }
  const tail = skipped.length ? `\nSkipped vaults: ${skipped.join('; ')}` : ''
  if (!lines.length) return `No results for "${query}" in the vaults the agent may search (${searched.join(', ') || 'none'}).${tail}`
  return `Searched vaults: ${searched.join(', ')}.\n${lines.join('\n')}${tail}`
}

interface ResolvedDeleteItem {
  kind: 'note' | 'canvas' | 'page' | 'task' | 'chat' | 'memory' | 'skill' | 'file' | 'design'
  id: string
  title: string
  path?: string
  status?: string
}

/** Shared pending-confirmation payload for every agent delete request (vault items + memory nodes). */
export function buildDeletePayload(items: ResolvedDeleteItem[], missing: string[] = []): string {
  return JSON.stringify({
    confirmation: 'delete',
    id: `del_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
    at: Date.now(),
    items,
    missing,
  })
}

/**
 * Delete resolved items straight from the agent loop — used only when the user turned
 * `ui.confirm_delete` off. Mirrors what DeleteConfirmCard does on confirm (same repo calls as
 * the vault API routes) so the result string reports exactly what was removed.
 */
export async function performDeletes(
  repo: VaultRepo,
  items: ResolvedDeleteItem[],
): Promise<{ deleted: ResolvedDeleteItem[]; failed: Array<{ title: string; error: string }> }> {
  const deleted: ResolvedDeleteItem[] = []
  const failed: Array<{ title: string; error: string }> = []
  for (const it of items) {
    try {
      if (it.kind === 'memory') {
        if (it.path?.startsWith('memories/')) await repo.deleteMemory(it.id)
        else await repo.removeBrainNode(it.id)
      } else if (it.kind === 'design') {
        const { deleteDesignSystem } = await import('@/lib/design/store')
        const d = deleteDesignSystem(repo.vaultDir, it.id)
        if (!d.ok) throw new Error(d.error)
      } else if (it.kind === 'task') await repo.deleteTask(it.id)
      else if (it.kind === 'chat') await repo.deleteChat(it.id)
      else if (it.kind === 'file') {
        const outcome = await trashVaultPath(repo.vaultDir, it.path || it.id)
        if (outcome === 'missing') throw new Error('File not found.')
      } else await repo.deleteEntity(it.path || it.id)
      deleted.push(it)
    } catch (err) {
      failed.push({ title: it.title, error: err instanceof Error ? err.message : String(err) })
    }
  }
  return { deleted, failed }
}

/** Plain-text tool result for an immediate (unconfirmed) delete. */
export function formatDeleteResult(
  items: ResolvedDeleteItem[],
  missing: string[],
  res: { deleted: ResolvedDeleteItem[]; failed: Array<{ title: string; error: string }> },
): string {
  const parts: string[] = []
  if (res.deleted.length) {
    const list = res.deleted.map((d) => `"${d.title}" (${d.kind})`).join(', ')
    parts.push(`Deleted ${res.deleted.length} item${res.deleted.length === 1 ? '' : 's'}: ${list}.`)
  }
  if (missing.length) parts.push(`Not found: ${missing.join(', ')}.`)
  if (res.failed.length) {
    parts.push(`Could not delete ${res.failed.map((f) => `"${f.title}" (${f.error})`).join('; ')}.`)
  }
  if (!parts.length) parts.push(`Nothing deleted from ${items.length} requested item${items.length === 1 ? '' : 's'}.`)
  return parts.join(' ')
}

function stripLeadingFrontmatter(markdown: string): string {
  const match = markdown.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/)
  if (!match) return markdown
  // Only strip blocks that look like Flowr YAML frontmatter, so a leading Markdown
  // horizontal rule followed by text is not mistaken for metadata.
  if (!/^(?:id|title|tags|created|updated|status|favorite|pinned|icon)\s*:/m.test(match[1])) {
    return markdown
  }
  return markdown.slice(match[0].length).replace(/^\r?\n+/, '')
}

export function contentTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'list_content',
      description:
        'List folders, notes and canvases in the vault. Optionally filter by folder path (e.g. "notes/Flowr") or kind.' +
        VAULT_PARAM_NOTE,
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Only entries inside this folder path.' },
          kind: { type: 'string', enum: ['note', 'canvas', 'folder'], description: 'Only entries of this kind.' },
          vault: VAULT_TARGET_PROPERTY,
        },
      },
      parallelSafe: true,
      async execute(args, ctx) {
        const target = await resolveVaultTarget(ctx, args, repo, 'list_content')
        if (!target.ok) return errorResult(target.error)
        const r = target.repo
        const folder = str(args, 'path')?.replace(/\/+$/, '')
        const kind = str(args, 'kind')
        if (kind && !['note', 'canvas', 'folder'].includes(kind)) {
          return errorResult(`kind must be one of note, canvas, folder (got "${kind}").`)
        }
        const tree = await r.listTree()
        const rows = tree.filter((e) => {
          if (kind && e.kind !== kind) return false
          if (!folder) return true
          return e.path === folder || e.path.startsWith(`${folder}/`) || e.parent === folder || (e.parent ?? '').startsWith(`${folder}/`)
        })
        const prefix = target.active ? '' : `Vault "${target.name}" (${target.dir}):\n`
        if (!rows.length) return prefix + (folder ? `Nothing found under "${folder}".` : 'The vault has no notes or canvases yet.')
        return prefix + rows.map(treeLine).join('\n')
      },
    },
    {
      name: 'search_content',
      description:
        'Full-text search over the vault (notes, tasks, canvases, brain, chats). Returns matching paths with a short snippet. Use this first when you do not know where something lives. Pass `vault: "<name>"` to search another registered vault (approval card first unless trusted), or `vault: "*"` to search the open vault plus every vault the agent is trusted in.',
      parameters: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string', description: 'Words to look for.' },
          limit: { type: 'number', description: `Max results (1–${SEARCH_LIMIT_MAX}, default ${SEARCH_LIMIT_DEFAULT}).` },
          vault: {
            type: 'string',
            description: 'Optional: another registered vault name/path, or "*" for the open vault plus every trusted vault.',
          },
        },
      },
      parallelSafe: true,
      async execute(args, ctx) {
        const query = str(args, 'query')
        if (!query) return errorResult('query is required.')
        const limit = Math.min(SEARCH_LIMIT_MAX, Math.max(1, Math.trunc(num(args, 'limit') ?? SEARCH_LIMIT_DEFAULT)))
        if (str(args, 'vault')?.trim() === '*') return searchEveryVault(repo, query, limit)
        const target = await resolveVaultTarget(ctx, args, repo, 'search_content')
        if (!target.ok) return errorResult(target.error)
        const hits = target.repo.search(query, limit)
        if (!hits.length) return `No results for "${query}"${target.active ? '' : ` in vault "${target.name}"`}.`
        const prefix = target.active ? '' : `Vault "${target.name}" (${target.dir}):\n`
        return (
          prefix +
          hits
            .map((h) => {
              const snippet = h.snippet ? ` — ${h.snippet.replace(/\s+/g, ' ').trim()}` : ''
              return `[${h.kind}] ${h.path}${h.title ? ` "${h.title}"` : ''}${snippet}`
            })
            .join('\n')
        )
      },
    },
    {
      name: 'read_content',
      description:
        'Read a vault file as text (markdown with frontmatter). Use the path returned by list_content or search_content.' +
        VAULT_PARAM_NOTE,
      parameters: {
        type: 'object',
        required: ['path'],
        properties: {
          path: { type: 'string', description: 'Vault-relative path, e.g. "notes/Journal.md".' },
          vault: VAULT_TARGET_PROPERTY,
        },
      },
      parallelSafe: true,
      async execute(args, ctx) {
        const input = str(args, 'path')
        if (!input) return errorResult('path is required.')
        const target = await resolveVaultTarget(ctx, args, repo, 'read_content')
        if (!target.ok) return errorResult(target.error)
        const r = target.repo
        const rel = safeVaultRel(r.vaultDir, input, '.flowr')
        if (!rel) return errorResult(`"${input}" is not a readable vault path (paths must stay inside the vault and not touch .flowr).`)
        let raw: string
        try {
          raw = await fs.readFile(path.join(r.vaultDir, rel), 'utf8')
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
      description:
        'Create a new note (Markdown) in the vault. Notes only — this tool cannot write other files: for HTML, PDF sources, code, assets and any non-note file use write_file (and edit_file to change it). Pass the body as raw Markdown in `content` — do not include YAML frontmatter (metadata is set via title/tags arguments), do not escape Markdown or LaTeX backslashes, and use only Flowr-supported syntax (H1–H3, bold/italic/strike, inline code, bullet/numbered/dashed/task lists, blockquotes, dividers, tables, fenced code, links, images, $…$/$$…$$ math, flowr: links). Unsupported: ==highlight==, H~2~O subscript, x^2^ superscript, footnotes, [!NOTE] callouts, <details>, H4–H6 as separate styles.' +
        VAULT_PARAM_NOTE,
      parameters: {
        type: 'object',
        required: ['title'],
        properties: {
          title: { type: 'string', description: 'Note title.' },
          parent_path: { type: 'string', description: 'Folder for the note, e.g. "notes" or "notes/Flowr". Defaults to "notes".' },
          content: { type: 'string', description: 'Note body as markdown.' },
          tags: { type: 'array', items: { type: 'string' }, description: 'Tags for the note.' },
          vault: VAULT_TARGET_PROPERTY,
        },
      },
      async execute(args, ctx) {
        const title = str(args, 'title')
        if (!title) return errorResult('title is required.')
        const target = await resolveVaultTarget(ctx, args, repo, 'create_content')
        if (!target.ok) return errorResult(target.error)
        const r = target.repo
        const content = typeof args.content === 'string' ? args.content : ''
        if (content.length > MAX_NOTE_CONTENT_CHARS) {
          return errorResult(`content is too large (${content.length} chars; limit ${MAX_NOTE_CONTENT_CHARS}). Split it into several notes or write a plain file with write_file.`)
        }
        const rawParent = str(args, 'parent_path')
        let parentPath: string | undefined
        if (rawParent) {
          const safeParent = safeVaultRel(r.vaultDir, rawParent, '.flowr')
          if (!safeParent) return errorResult(`"${rawParent}" is not a valid folder inside the vault.`)
          parentPath = safeParent
        }
        const entity = await r.createNote({
          title,
          parentPath,
          tags: strArray(args, 'tags'),
          // Keep raw Markdown: legacy blocks round-trips mangled LaTeX/escapes and Flowr extras.
          markdown: stripLeadingFrontmatter(content),
        })
        return `Created note "${entity.title}" at ${entity.path}${target.active ? '' : ` in vault "${target.name}"`}.`
      },
    },
    {
      name: 'update_content',
      description:
        'Change an existing note (notes only — to edit HTML, code or any plain file use edit_file / write_file). Identify it by id or vault path. `mode` "replace" (default) overwrites the raw Markdown body with `content`; "append" adds `content` at the end. Pass raw Markdown body only — do NOT include YAML frontmatter (Flowr manages metadata itself; a pasted frontmatter block is stripped automatically), do not escape Markdown/LaTeX; supported syntax is H1–H3, bold/italic/strike, inline code, lists, blockquotes, dividers, tables, fenced code, links, images, $…$/$$…$$ math and flowr: links. Unsupported: ==highlight==, sub/superscript, footnotes, [!NOTE] callouts, <details>, H4–H6 as separate styles.' +
        VAULT_PARAM_NOTE,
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
          vault: VAULT_TARGET_PROPERTY,
        },
      },
      async execute(args, ctx) {
        const id = str(args, 'id')
        const p = str(args, 'path')
        if (!id && !p) return errorResult('Pass either id or path of the note to update.')
        const target = await resolveVaultTarget(ctx, args, repo, 'update_content')
        if (!target.ok) return errorResult(target.error)
        const r = target.repo
        if (typeof args.content !== 'string') return errorResult('content is required (it may be empty to clear the body).')
        if ((args.content as string).length > MAX_NOTE_CONTENT_CHARS) {
          return errorResult(`content is too large (${(args.content as string).length} chars; limit ${MAX_NOTE_CONTENT_CHARS}). Split the note or use write_file.`)
        }
        const mode = str(args, 'mode') ?? 'replace'
        if (!['replace', 'append'].includes(mode)) return errorResult('mode must be "replace" or "append".')

        let noteId = id
        if (!noteId && p) {
          const rel = safeVaultRel(r.vaultDir, p, '.flowr')
          if (!rel) return errorResult(`"${p}" is not a vault path.`)
          const doc = r.docByPath(rel)
          if (!doc || doc.kind !== 'note') return errorResult(`No note found at ${rel}.`)
          noteId = doc.id
        }
        const cur = await r.getEntity(noteId!)
        if (!cur || !('markdown' in cur)) return errorResult(`Note not found: ${noteId}`)

        const rawCurrent = cur.markdown ?? blocksToMarkdown(cur.blocks)
        const incoming = stripLeadingFrontmatter(typeof args.content === 'string' ? args.content : '')
        const nextMarkdown =
          mode === 'append'
            ? [rawCurrent.replace(/\s+$/, ''), incoming].filter((part) => part.length > 0).join('\n\n')
            : incoming
        if (nextMarkdown.length > MAX_NOTE_CONTENT_CHARS) {
          return errorResult(`The note would become too large (${nextMarkdown.length} chars; limit ${MAX_NOTE_CONTENT_CHARS}). Split it into several notes.`)
        }
        const next = await r.updateNote(noteId!, {
          // Raw Markdown keeps LaTeX backslashes and Flowr-only markers intact.
          markdown: nextMarkdown,
          title: str(args, 'title'),
          tags: strArray(args, 'tags'),
        })
        return `Updated note "${next.title}" at ${next.path}${target.active ? '' : ` in vault "${target.name}"`}.`
      },
    },
    {
      name: 'delete_vault_items',
      description:
        'Ask the user to confirm deleting vault items (notes, canvases, tasks, chats, memory nodes, and plain files inside the vault). NEVER delete by yourself, except when the user turned off "Confirm before deleting" in Settings — then this tool deletes immediately and returns a result saying what was removed (just report it; no card appears and no follow-up message is needed). ALWAYS call this tool whenever the user asks to delete something — including repeated requests after a cancel. Plain files you created or wrote (e.g. assets/report.html, documents/out.pdf) use kind "file" with their vault path; file tools have no delete and run_command is blocked for vault deletions, so this is the ONLY way to remove a file. Memory/brain nodes are vault content too: request them with kind "memory" and include the id/path when known. Never write "queued for deletion" or "please confirm below" unless you actually called this tool in this turn: the confirmation card only appears when this tool runs. After calling it, END YOUR TURN immediately with one short sentence and wait — do not call any more tools. Never use run_command / shell commands (rm, del, move) to delete or move vault items; that bypasses the confirmation. After the user confirms or cancels, the app sends you a follow-up message.',
      parameters: {
        type: 'object',
        required: ['items'],
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                kind: { type: 'string', enum: ['note', 'canvas', 'page', 'task', 'chat', 'memory', 'file'] },
                id: { type: 'string', description: 'Exact item id when known (b_…, t_…, n_…, c_…, k_…).' },
                title: { type: 'string', description: 'Human title (preferred when you know it).' },
                path: { type: 'string', description: 'Vault path when known (notes/…, canvases/…, chats/…, brain/…, or for kind "file" the file path, e.g. assets/report.html).' },
              },
              required: ['kind'],
            },
            description: 'Items the user should choose from to delete.',
          },
        },
      },
      async execute(args) {
        const rawItems = Array.isArray(args.items) ? (args.items as Array<Record<string, unknown>>) : []
        if (!rawItems.length) return errorResult('items is required: [{kind: "note"|"canvas"|"task"|"chat"|"memory", id? or title? or path?}].')
        const tree = await repo.listTree()
        const tasks = await repo.listTasks()
        const chats = await repo.listChats()
        const resolved: ResolvedDeleteItem[] = []
        const missing: string[] = []

        for (const it of rawItems) {
          const kind = String(it.kind ?? '').toLowerCase()
          const path = typeof it.path === 'string' ? it.path.trim().replace(/^\/+/, '') : ''
          const title = typeof it.title === 'string' ? it.title.trim() : ''
          const itemId = typeof it.id === 'string' ? it.id.trim() : ''
          if (kind === 'file') {
            if (!path) {
              missing.push('unnamed file')
              continue
            }
            const res = resolveFileTarget(repo.vaultDir, path)
            if (!res.ok || !res.file.rel) {
              missing.push(`file ${path}`)
              continue
            }
            const rel = res.file.rel
            // Protect Flowr internals — config and state folders are never deletable from chat.
            if (rel === 'flowr.yaml' || rel.startsWith('.flowr/') || rel.startsWith('.git/')) {
              missing.push(`file ${path} (protected)`)
              continue
            }
            if (!resolved.some((r) => r.kind === 'file' && r.path === rel)) {
              resolved.push({ kind: 'file', id: rel, title: pathBase(rel), path: rel })
            }
            continue
          }
          if (kind === 'memory' || kind === 'brain') {
            const qId = itemId.toLowerCase()
            const qPath = path.toLowerCase()
            const qTitle = title.toLowerCase()
            if (!qId && !qPath && !qTitle) {
              missing.push('unnamed memory')
              continue
            }
            // Memory-page records live in memories/*.md; older brain memory nodes still resolve as a fallback.
            const memories = await repo.listMemories()
            const memMatch = (m: { id: string; title: string; path: string }) =>
              (!!qId && m.id.toLowerCase() === qId) ||
              (!!qPath && m.path.toLowerCase() === qPath) ||
              (!!qTitle && m.title.trim().toLowerCase() === qTitle)
            let memPool = memories.filter(memMatch)
            if (!memPool.length && qTitle && !qId && !qPath) {
              memPool = memories.filter((m) => m.title.toLowerCase().includes(qTitle))
            }
            if (memPool.length) {
              for (const m of memPool) {
                const key = `memory:${m.id}`
                if (!resolved.some((r) => `${r.kind}:${r.id}` === key)) {
                  resolved.push({ kind: 'memory', id: m.id, title: m.title, path: m.path })
                }
              }
              continue
            }
            const brains = await repo.listBrains()
            const nodes: Array<{ id: string; label?: string; path?: string }> = []
            for (const brain of brains) {
              const graph = await repo.getBrainGraph(brain)
              for (const n of graph.nodes) nodes.push({ id: n.id, label: n.label, path: n.path })
            }
            let pool = nodes.filter(
              (n) =>
                (!!qId && n.id.toLowerCase() === qId) ||
                (!!qPath && (n.path ?? '').toLowerCase() === qPath) ||
                (!!qTitle && (n.label ?? '').trim().toLowerCase() === qTitle),
            )
            if (!pool.length && qTitle && !qId && !qPath) {
              pool = nodes.filter((n) => (n.label ?? '').toLowerCase().includes(qTitle))
            }
            if (pool.length) {
              for (const n of pool) {
                const key = `memory:${n.id}`
                if (!resolved.some((r) => `${r.kind}:${r.id}` === key)) {
                  resolved.push({ kind: 'memory', id: n.id, title: n.label?.trim() || n.id, ...(n.path ? { path: n.path } : {}) })
                }
              }
            } else {
              missing.push('memory ' + (title || path || itemId))
            }
            continue
          }
          if (kind === 'chat') {
            const q = (path || title).toLowerCase()
            if (!q) {
              missing.push('unnamed chat')
              continue
            }
            const exact = chats.filter(
              (c) => c.title.trim().toLowerCase() === q || c.id.toLowerCase() === q || c.path.toLowerCase() === q,
            )
            const pool = exact.length
              ? exact
              : chats.filter((c) => c.title.toLowerCase().includes(q) || c.path.toLowerCase().includes(q))
            if (pool.length === 1) {
              const c = pool[0]
              resolved.push({ kind: 'chat', id: c.id, title: c.title || pathBase(c.path), path: c.path })
            } else {
              missing.push('chat ' + (title || path))
            }
            continue
          }
          if (kind === 'task') {
            const pathLc = path.toLowerCase()
            const titleLc = title.toLowerCase()
            let pool: typeof tasks = []
            if (pathLc) {
              pool = tasks.filter((t) => t.path.toLowerCase() === pathLc)
            }
            if (!pool.length && titleLc) {
              const exact = tasks.filter((t) => t.title.trim().toLowerCase() === titleLc)
              if (exact.length) pool = exact
              else if (!pathLc) pool = tasks.filter((t) => t.title.toLowerCase().includes(titleLc))
            }
            if (!pool.length) {
              const idq = (path || title).trim().toLowerCase()
              if (idq) pool = tasks.filter((t) => t.id.toLowerCase() === idq)
            }
            if (pool.length) {
              // Duplicate titles are common (e.g. after a stopped-and-continued turn): return every match
              // so the confirmation card lets the user pick exactly which files to delete.
              for (const t of pool) {
                const key = `task:${t.id}`
                if (!resolved.some((r) => `${r.kind}:${r.id}` === key)) {
                  resolved.push({ kind: 'task', id: t.id, title: t.title, path: t.path, status: t.status })
                }
              }
            } else {
              missing.push('task ' + (title || path))
            }
            continue
          }
          const tk = TREE_KIND[kind]
          if (!tk) {
            missing.push(`${kind || '?'} ${title || path}`)
            continue
          }
          const docs = tree.filter((e) => e.kind === kind)
          let hit = path ? docs.find((d) => d.path === path || d.path === `${path}.md`) : undefined
          if (!hit && title) {
            const lq = title.toLowerCase()
            const exact = docs.filter((d) => (d.title ?? '').trim().toLowerCase() === lq)
            const pool = exact.length
              ? exact
              : docs.filter((d) => (d.title ?? '').toLowerCase().includes(lq) || d.path.toLowerCase().includes(lq))
            if (pool.length === 1) hit = pool[0]
          }
          const hitId = hit?.id ?? hit?.path ?? ''
          if (hit && hitId) resolved.push({ kind: tk as 'note' | 'canvas' | 'page', id: hitId, title: hit.title || pathBase(hit.path ?? ''), path: hit.path ?? undefined })
          else missing.push(`${kind} ${title || path}`)
        }

        if (!resolved.length) {
          return errorResult(`Nothing matched: ${missing.join(', ')}. Use list_content / list_tasks / list_chats / brain_context to find the exact titles.`)
        }
        // Settings → General → Confirm before deleting OFF: delete right here, no card, no follow-up turn.
        const cfg = await repo.getConfig()
        if (cfg.ui.confirm_delete === false) {
          const res = await performDeletes(repo, resolved)
          const text = formatDeleteResult(resolved, missing, res)
          if (!res.deleted.length && res.failed.length) return errorResult(text)
          return text
        }
        return buildDeletePayload(resolved, missing)
      },
    },
  ]
}

/** Exported for tests/callers that want a plain-text preview of stored blocks. */
export function notePlainText(blocks: Parameters<typeof blocksToMarkdown>[0]): string {
  return blocksToMarkdown(blocks)
}
