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

/**
 * Batch task tools (task 5.9b): update_tasks applies the same field changes to
 * many tasks at once. (delete_vault_items lives with the other vault content
 * tools in content.ts.)
 */
export function batchTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'update_tasks',
      description:
        'Batch update several tasks at once (status, done, priority, due, end_date, folder, tag, body). Pass `tasks` — an array of task titles (or ids); titles are matched exactly first, then by a unique substring.',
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
          folder: { type: ['string', 'null'], description: 'Top-level folder name the task belongs to, or null to clear.' },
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
        const folder = nullableStr(args, 'folder')
        if (folder !== undefined) patch.folder = folder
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
  ]
}
