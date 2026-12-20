import type { ToolDef } from '../engine'
import type { TaskEntity, VaultRepo } from '@/lib/vault/repo'
import { errorResult, nullableStr, strArray } from './util'

const STATUSES = ['todo', 'in-progress', 'done'] as const
const PRIORITIES = ['low', 'medium', 'high'] as const
type Status = (typeof STATUSES)[number]
type Priority = (typeof PRIORITIES)[number]

function statusArg(v: unknown): Status | null | 'bad' {
  if (v === undefined || v === null) return null
  return typeof v === 'string' && (STATUSES as readonly string[]).includes(v) ? (v as Status) : 'bad'
}

function priorityArg(v: unknown): Priority | null | undefined | 'bad' {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  return typeof v === 'string' && (PRIORITIES as readonly string[]).includes(v) ? (v as Priority) : 'bad'
}

function pathBase(p: string): string {
  const parts = p.split('/').filter(Boolean)
  return (parts[parts.length - 1] ?? p).replace(/\.(md|excalidraw)$/, '')
}

const TREE_KIND: Record<string, string> = { note: 'note', canvas: 'canvas' }

interface ResolvedDeleteItem {
  kind: 'note' | 'canvas' | 'task'
  id: string
  title: string
  path?: string
  status?: string
}

/**
 * Batch + destructive tools (task 5.9b):
 *  - update_tasks: apply the same field changes to many tasks at once;
 *  - delete_vault_items: resolves what to delete and asks the UI for confirmation
 *    (it never deletes by itself — the chat shows a confirmation card).
 */
export function batchTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'update_tasks',
      description:
        'Batch update several tasks at once (status, done, priority, due, end_date, workspace, tag, body). Pass `tasks` — an array of task titles (or ids); titles are matched exactly first, then by a unique substring.',
      parameters: {
        type: 'object',
        required: ['tasks'],
        properties: {
          tasks: { type: 'array', items: { type: 'string' }, description: 'Task titles (or ids) to update.' },
          title: { type: 'string', description: 'New title — only when updating exactly one task (rename).' },
          status: { type: 'string', enum: [...STATUSES] },
          done: { type: 'boolean', description: 'true → done, false → todo.' },
          priority: { type: ['string', 'null'], enum: [...PRIORITIES, null] },
          due: { type: ['string', 'null'], description: 'Due date YYYY-MM-DD or null to clear.' },
          end_date: { type: ['string', 'null'] },
          workspace: { type: ['string', 'null'] },
          tag: { type: ['string', 'null'] },
          body: { type: ['string', 'null'], description: 'Task notes (markdown) or null.' },
        },
      },
      async execute(args) {
        const needles = strArray(args, 'tasks') ?? []
        if (!needles.length) return errorResult('tasks is required: pass an array of task titles (or ids).')
        const status = statusArg(args.status)
        if (status === 'bad') return errorResult(`status must be one of ${STATUSES.join(', ')}.`)
        const priority = priorityArg(args.priority)
        if (priority === 'bad') return errorResult(`priority must be one of ${PRIORITIES.join(', ')}.`)

        const patch: Parameters<VaultRepo['updateTask']>[1] = {}
        if (status) patch.status = status
        if (typeof args.done === 'boolean') patch.done = args.done
        if (priority !== undefined) patch.priority = priority
        const due = nullableStr(args, 'due')
        if (due !== undefined) patch.due = due
        const endDate = nullableStr(args, 'end_date')
        if (endDate !== undefined) patch.end_date = endDate
        const workspace = nullableStr(args, 'workspace')
        if (workspace !== undefined) patch.workspace = workspace
        const tag = nullableStr(args, 'tag')
        if (tag !== undefined) patch.tag = tag
        const body = nullableStr(args, 'body')
        if (body !== undefined) patch.body = body ?? ''
        if (!Object.keys(patch).length && !(typeof args.title === 'string' && args.title.trim())) {
          return errorResult('Nothing to update — pass at least one field to change.')
        }
        const renameTo = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : null

        const all = await repo.listTasks()
        const targets: TaskEntity[] = []
        const missing: string[] = []
        for (const raw of needles) {
          const q = raw.trim()
          if (!q) continue
          let t: TaskEntity | undefined
          if (q.startsWith('t_')) t = all.find((x) => x.id === q)
          if (!t) {
            const lq = q.toLowerCase()
            const exact = all.filter((x) => x.title.trim().toLowerCase() === lq)
            const pool = exact.length ? exact : all.filter((x) => x.title.toLowerCase().includes(lq))
            if (pool.length === 1) t = pool[0]
            else if (pool.length > 1) {
              missing.push(`${q} (ambiguous)`)
              continue
            }
          }
          if (!t) {
            missing.push(q)
            continue
          }
          if (!targets.some((x) => x.id === t!.id)) targets.push(t)
        }
        if (!targets.length) return errorResult(`No tasks matched: ${missing.join(', ')}. Try list_tasks first.`)
        if (renameTo) {
          if (targets.length !== 1) return errorResult('Renaming needs exactly one matching task.')
          patch.title = renameTo
        }

        const changed: string[] = []
        for (const t of targets) {
          const next = await repo.updateTask(t.id, patch)
          changed.push(`"${next.title}" (${next.status})`)
        }
        let out = `Updated ${changed.length} task${changed.length === 1 ? '' : 's'}: ${changed.join(', ')}.`
        if (missing.length) out += ` Not found: ${missing.join(', ')}.`
        return out
      },
    },
    {
      name: 'delete_vault_items',
      description:
        'Ask the user to confirm deleting vault items (notes, canvases, tasks). NEVER delete by yourself. ALWAYS call this tool whenever the user asks to delete something — including repeated requests after a cancel. Never write "queued for deletion" or "please confirm below" unless you actually called this tool in this turn: the confirmation card only appears when this tool runs. After calling it, end your turn with one short sentence. After the user confirms or cancels, the app sends you a follow-up message.',
      parameters: {
        type: 'object',
        required: ['items'],
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                kind: { type: 'string', enum: ['note', 'canvas', 'task'] },
                title: { type: 'string', description: 'Human title (preferred when you know it).' },
                path: { type: 'string', description: 'Vault path when known (notes/…, canvases/…).' },
              },
              required: ['kind'],
            },
            description: 'Items the user should choose from to delete.',
          },
        },
      },
      async execute(args) {
        const rawItems = Array.isArray(args.items) ? (args.items as Array<Record<string, unknown>>) : []
        if (!rawItems.length) return errorResult('items is required: [{kind: "note"|"canvas"|"task", title? or path?}].')
        const tree = await repo.listTree()
        const tasks = await repo.listTasks()
        const resolved: ResolvedDeleteItem[] = []
        const missing: string[] = []

        for (const it of rawItems) {
          const kind = String(it.kind ?? '').toLowerCase()
          const path = typeof it.path === 'string' ? it.path.trim().replace(/^\/+/, '') : ''
          const title = typeof it.title === 'string' ? it.title.trim() : ''
          if (kind === 'task') {
            const q = (path || title).toLowerCase()
            if (!q) {
              missing.push('unnamed task')
              continue
            }
            const exact = tasks.filter((t) => t.title.trim().toLowerCase() === q || t.id.toLowerCase() === q)
            const pool = exact.length ? exact : tasks.filter((t) => t.title.toLowerCase().includes(q))
            if (pool.length === 1) {
              const t = pool[0]
              resolved.push({ kind: 'task', id: t.id, title: t.title, path: t.path, status: t.status })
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
          if (hit && hitId) resolved.push({ kind: tk as 'note' | 'canvas', id: hitId, title: hit.title || pathBase(hit.path ?? ''), path: hit.path ?? undefined })
          else missing.push(`${kind} ${title || path}`)
        }

        if (!resolved.length) {
          return errorResult(`Nothing matched: ${missing.join(', ')}. Use list_content / list_tasks to find the exact titles.`)
        }
        return JSON.stringify({ confirmation: 'delete', items: resolved, missing })
      },
    },
  ]
}
