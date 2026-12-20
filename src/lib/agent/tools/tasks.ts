import type { ToolDef } from '../engine'
import type { TaskEntity, VaultRepo } from '@/lib/vault/repo'
import { errorResult, nullableStr, str, strArray } from './util'

const STATUSES = ['todo', 'in-progress', 'done'] as const
const PRIORITIES = ['low', 'medium', 'high'] as const
type Status = (typeof STATUSES)[number]
type Priority = (typeof PRIORITIES)[number]

function taskLine(t: TaskEntity, withIds = false): string {
  const box = t.status === 'done' ? 'x' : ' '
  const bits = [`status=${t.status}`]
  if (t.priority) bits.push(`priority=${t.priority}`)
  if (t.due) bits.push(`due=${t.due}`)
  if (t.end_date) bits.push(`end=${t.end_date}`)
  if (t.workspace) bits.push(`workspace=${t.workspace}`)
  const tags = [...(t.tag ? [t.tag] : []), ...(Array.isArray(t.tags) ? (t.tags as string[]) : [])]
  if (tags.length) bits.push(`tags=${tags.join(',')}`)
  if (withIds) bits.push(`id=${t.id}`)
  return `- [${box}] ${t.title} — ${bits.join(' · ')}`
}

function statusArg(v: unknown): Status | null | 'bad' {
  if (v === undefined || v === null) return null
  return typeof v === 'string' && (STATUSES as readonly string[]).includes(v) ? (v as Status) : 'bad'
}

function priorityArg(v: unknown): Priority | null | undefined | 'bad' {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  return typeof v === 'string' && (PRIORITIES as readonly string[]).includes(v) ? (v as Priority) : 'bad'
}

export function taskTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'list_tasks',
      description: 'List tasks from the vault, optionally filtered by status, tag or workspace.',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: [...STATUSES] },
          tag: { type: 'string' },
          workspace: { type: 'string' },
          include_ids: { type: 'boolean', description: 'Include task ids (only when the user asks for them).' },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const status = statusArg(args.status)
        if (status === 'bad') return errorResult(`status must be one of ${STATUSES.join(', ')}.`)
        const tag = str(args, 'tag')
        const workspace = str(args, 'workspace')
        const all = await repo.listTasks()
        const rows = all.filter(
          (t) =>
            (!status || t.status === status) &&
            (!tag || t.tag === tag || (Array.isArray(t.tags) && (t.tags as string[]).includes(tag))) &&
            (!workspace || t.workspace === workspace),
        )
        if (!rows.length) return all.length ? 'No tasks match the filter.' : 'No tasks yet.'
        const sorted = [...rows].sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title))
        return sorted.map((t) => taskLine(t, args.include_ids === true)).join('\n')
      },
    },
    {
      name: 'create_task',
      description: 'Create a task in the vault. Status defaults to todo; priority is low, medium or high.',
      parameters: {
        type: 'object',
        required: ['title'],
        properties: {
          title: { type: 'string' },
          status: { type: 'string', enum: [...STATUSES] },
          priority: { type: 'string', enum: [...PRIORITIES] },
          due: { type: 'string', description: 'Due date as YYYY-MM-DD.' },
          end_date: { type: 'string', description: 'End date as YYYY-MM-DD.' },
          workspace: { type: 'string' },
          tag: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          body: { type: 'string', description: 'Optional task notes (markdown).' },
        },
      },
      async execute(args) {
        const title = str(args, 'title')
        if (!title) return errorResult('title is required.')
        const status = statusArg(args.status)
        if (status === 'bad') return errorResult(`status must be one of ${STATUSES.join(', ')}.`)
        const priority = priorityArg(args.priority)
        if (priority === 'bad') return errorResult(`priority must be one of ${PRIORITIES.join(', ')}.`)
        const task = await repo.createTask({
          title,
          status: status ?? undefined,
          priority: priority ?? null,
          due: str(args, 'due') ?? null,
          end_date: str(args, 'end_date') ?? null,
          workspace: str(args, 'workspace') ?? null,
          tag: str(args, 'tag') ?? null,
          tags: strArray(args, 'tags'),
          body: typeof args.body === 'string' ? args.body : undefined,
        })
        return `Created task "${task.title}" — status ${task.status}.`
      },
    },
    {
      name: 'update_task',
      description:
        'Update a task by id. Any field you pass replaces the old value; pass null to clear a nullable field (due, priority, workspace, tag, body). Use done:true / done:false to complete or reopen.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Task id (t_…) when known; prefer `task` (title) otherwise.' },
          task: { type: 'string', description: 'Title (or a distinctive part of it) of the task to update — used when the id is unknown.' },
          title: { type: 'string' },
          status: { type: 'string', enum: [...STATUSES] },
          done: { type: 'boolean', description: 'true → done, false → todo.' },
          priority: { type: ['string', 'null'], enum: [...PRIORITIES, null] },
          due: { type: ['string', 'null'], description: 'Due date YYYY-MM-DD or null.' },
          end_date: { type: ['string', 'null'] },
          workspace: { type: ['string', 'null'] },
          tag: { type: ['string', 'null'] },
          body: { type: ['string', 'null'], description: 'Task notes (markdown) or null.' },
        },
      },
      async execute(args) {
        const id = str(args, 'id')
        const needle = str(args, 'task') ?? ''
        if (!id && !needle) return errorResult('Pass `task` (the task title) or `id`.')
        const status = statusArg(args.status)
        if (status === 'bad') return errorResult(`status must be one of ${STATUSES.join(', ')}.`)
        const priority = priorityArg(args.priority)
        if (priority === 'bad') return errorResult(`priority must be one of ${PRIORITIES.join(', ')}.`)
        let cur: TaskEntity | null = null
        let ambiguous = false
        if (id) {
          cur = await repo.getTask(id)
          if (!cur) return errorResult(`No task with id ${id}. Try list_tasks.`)
        } else {
          const all = await repo.listTasks()
          const q = needle.trim().toLowerCase()
          const exact = all.filter((t) => t.title.trim().toLowerCase() === q)
          const pool = exact.length ? exact : all.filter((t) => t.title.toLowerCase().includes(q))
          if (pool.length === 1) cur = pool[0]
          else if (pool.length > 1) ambiguous = true
        }
        if (ambiguous && !cur) return errorResult(`More than one task matches "${needle}". Use a more specific title.`)
        if (!cur) return errorResult(`No task matches "${needle}". Try list_tasks to see current titles.`)

        const patch: Parameters<VaultRepo['updateTask']>[1] = {}
        if (typeof args.title === 'string' && args.title.trim()) patch.title = args.title.trim()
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
        if (!Object.keys(patch).length) return errorResult('Nothing to update — pass at least one field (title, status, done, priority, due, end_date, workspace, tag, body).')
        const next = await repo.updateTask(cur.id, patch)
        return `Updated task "${next.title}" — status ${next.status}.`
      },
    },
  ]
}
