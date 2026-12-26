import type { ToolDef } from '../engine'
import type { TaskEntity, VaultRepo } from '@/lib/vault/repo'
import { errorResult, str, strArray } from './util'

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
  if (t.folder) bits.push(`folder=${t.folder}`)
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
      description: 'List tasks from the vault, optionally filtered by status, tag or folder.',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: [...STATUSES] },
          tag: { type: 'string' },
          folder: { type: 'string', description: 'Top-level folder name the task belongs to.' },
          include_ids: { type: 'boolean', description: 'Include task ids (only when the user asks for them).' },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const status = statusArg(args.status)
        if (status === 'bad') return errorResult(`status must be one of ${STATUSES.join(', ')}.`)
        const tag = str(args, 'tag')
        const folder = str(args, 'folder')
        const all = await repo.listTasks()
        const rows = all.filter(
          (t) =>
            (!status || t.status === status) &&
            (!tag || t.tag === tag || (Array.isArray(t.tags) && (t.tags as string[]).includes(tag))) &&
            (!folder || t.folder === folder),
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
          folder: { type: 'string', description: 'Top-level folder name the task belongs to.' },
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
          folder: str(args, 'folder') ?? null,
          tag: str(args, 'tag') ?? null,
          tags: strArray(args, 'tags'),
          body: typeof args.body === 'string' ? args.body : undefined,
        })
        return `Created task "${task.title}" — status ${task.status}.`
      },
    },
  ]
}
