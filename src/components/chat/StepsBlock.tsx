'use client'

import { useState, type ReactNode } from 'react'
import {
  Brain,
  ChevronRight,
  FileText,
  Globe,
  Lightbulb,
  ListTodo,
  Terminal,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { UiToolCall } from '@/data/chatStore'
import {
  parseSearchResults,
  showsRawData,
  taskPillsFor,
  toolArgHint,
  toolKind,
  toolTitle,
  type TaskPill,
  type TaskStatus,
  type ToolKind,
} from '@/lib/agent/toolLabels'

/** Status colours mirrored from the app's task columns (KanbanColumn DOT_CLASSES). */
const STATUS_PILL: Record<TaskStatus, string> = {
  todo: 'bg-blue-500 text-white',
  'in-progress': 'bg-amber-500 text-[#1f1f1d]',
  done: 'bg-emerald-500 text-white',
}

const KIND_ICON: Record<ToolKind, LucideIcon> = {
  web: Globe,
  note: FileText,
  task: ListTodo,
  brain: Brain,
  command: Terminal,
  other: Wrench,
}

/** Shimmer status text — colour animation only, never a background box. */
export function StatusText({ label, className }: { label: string; className?: string }) {
  return <span className={cn('shimmer-text text-[13px] font-medium leading-[18px]', className)}>{label}</span>
}

/** Collapsed arrow points right, expanded points down. */
function Arrow({ open, className }: { open: boolean; className?: string }) {
  return (
    <ChevronRight
      className={cn(
        'h-3.5 w-3.5 shrink-0 text-[var(--bone-35)] transition-transform duration-200 ease-out',
        open && 'rotate-90',
        className,
      )}
      strokeWidth={2}
    />
  )
}

/** Height-animated disclosure (grid-rows 0fr → 1fr, opacity follows). */
function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        'grid transition-[grid-template-rows,opacity] duration-200 ease-out',
        open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
      )}
    >
      <div className="overflow-hidden">{children}</div>
    </div>
  )
}

function prettyJson(v: unknown): string {
  if (typeof v === 'string') return v
  try {
    return JSON.stringify(v ?? {}, null, 2)
  } catch {
    return String(v)
  }
}

function formatDuration(ms: number): string {
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))}s`
  const m = Math.floor(ms / 60_000)
  const s = Math.round((ms % 60_000) / 1000)
  return s > 0 ? `${m}m ${s}s` : `${m}m`
}

function TaskChip({ pill }: { pill: TaskPill }) {
  return (
    <span
      title={pill.title}
      className={cn(
        'inline-flex h-[18px] max-w-[260px] items-center truncate rounded-[6px] px-1.5 text-[11px] font-medium leading-none',
        STATUS_PILL[pill.status] ?? 'bg-[var(--bone-15)] text-[var(--bone-100)]',
      )}
    >
      {pill.title}
    </span>
  )
}

function RawData({ args, detail }: { args: unknown; detail?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-fit items-center gap-1 py-0.5 text-[12px] text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
      >
        Raw data
        <Arrow open={open} className="h-3 w-3" />
      </button>
      <Collapse open={open}>
        <div className="space-y-2 pt-1.5">
          <div>
            <div className="mb-1 text-[11.5px] text-[var(--bone-35)]">Arguments</div>
            <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--bone-3)] p-2 font-mono text-[11px] leading-relaxed text-[var(--bone-60)]">
              {prettyJson(args)}
            </pre>
          </div>
          {detail ? (
            <div>
              <div className="mb-1 text-[11.5px] text-[var(--bone-35)]">Result</div>
              <pre className="max-h-[200px] overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--bone-3)] p-2 font-mono text-[11px] leading-relaxed text-[var(--bone-60)]">
                {detail}
              </pre>
            </div>
          ) : null}
        </div>
      </Collapse>
    </div>
  )
}

function ToolStep({ tool, first }: { tool: UiToolCall; first: boolean }) {
  const [open, setOpen] = useState(false)
  const kind = toolKind(tool.name)
  const Icon = KIND_ICON[kind]
  const hint = toolArgHint(tool.name, tool.args)
  const title = toolTitle(tool.name, tool.args)
  const failed = tool.state === 'error'
  const running = tool.state === 'running'
  const results = tool.name === 'web_search' && tool.detail ? parseSearchResults(tool.detail) : []
  const pills = !running ? taskPillsFor(tool.name, tool.args, tool.detail ?? tool.summary) : []
  const singleTask = (tool.name === 'create_task' || tool.name === 'update_task') && pills.length === 1
  const taskList = tool.name === 'list_tasks'

  return (
    <div className={cn(!first && 'border-t border-[var(--bone-6)]')}>
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-start gap-2 px-3 py-2 text-left">
        <Icon
          className={cn('mt-[2.5px] h-3.5 w-3.5 shrink-0', failed ? 'text-danger' : 'text-[var(--bone-35)]')}
          strokeWidth={2}
        />
        {running ? (
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
            <StatusText label={hint ? `${title} ${hint}` : title} />
            <Arrow open={open} />
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className={cn('text-[13px] font-medium', failed ? 'text-danger' : 'text-[var(--bone-90)]')}>{title}</span>
            {hint ? <span className="text-[13px] text-[var(--bone-60)]">{hint}</span> : null}
            {singleTask ? <TaskChip pill={pills[0]} /> : null}
            <Arrow open={open} />
          </span>
        )}
      </button>
      <Collapse open={open}>
        <div className="pl-[38px] pr-3 pb-2.5">
          {failed ? (
            <p className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-[var(--bone-70)]">
              {tool.detail || tool.summary || 'The tool call failed.'}
            </p>
          ) : taskList && pills.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {pills.slice(0, 40).map((p, i) => (
                <TaskChip key={i} pill={p} />
              ))}
              {pills.length > 40 ? (
                <span className="self-center text-[12px] text-[var(--bone-35)]">and {pills.length - 40} more</span>
              ) : null}
            </div>
          ) : tool.name === 'web_search' ? (
            results.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {results.slice(0, 10).map((r, i) => (
                  <div key={i} className="flex items-baseline justify-between gap-4">
                    <span className="min-w-0 truncate text-[12.5px] text-[var(--bone-90)]" title={r.title}>
                      {r.title}
                    </span>
                    <span className="shrink-0 text-[12px] text-[var(--bone-60)]" title={r.url}>
                      {r.url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]}
                    </span>
                  </div>
                ))}
                {results.length > 10 ? (
                  <span className="text-[12px] text-[var(--bone-35)]">and {results.length - 10} more</span>
                ) : null}
              </div>
            ) : (
              <p className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-[var(--bone-70)]">
                {tool.summary || 'No results.'}
              </p>
            )
          ) : tool.name === 'web_extract' ? (
            <p className="max-h-[200px] overflow-auto whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-[var(--bone-70)]">
              {tool.detail || tool.summary || 'No text extracted.'}
            </p>
          ) : !singleTask ? (
            <p className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-[var(--bone-70)]">
              {tool.detail || tool.summary || (taskList ? 'No tasks.' : 'Done.')}
            </p>
          ) : null}
          {showsRawData(tool.name) ? <RawData args={tool.args} detail={tool.detail} /> : null}
        </div>
      </Collapse>
    </div>
  )
}

function ReasoningStep({ text, first }: { text: string; first: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={cn(!first && 'border-t border-[var(--bone-6)]')}>
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-start gap-2 px-3 py-2 text-left">
        <Lightbulb className="mt-[2.5px] h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5">
          <span className="text-[13px] font-medium text-[var(--bone-90)]">Thought process</span>
          <Arrow open={open} />
        </span>
      </button>
      <Collapse open={open}>
        <div className="max-h-[200px] overflow-auto whitespace-pre-wrap break-words pl-[38px] pr-3 pb-2.5 text-[12.5px] leading-relaxed text-[var(--bone-70)]">
          {text}
        </div>
      </Collapse>
    </div>
  )
}

interface StepsBlockProps {
  reasoning?: string
  tools: UiToolCall[]
  streaming?: boolean
  /** Live status label from the server while streaming (falls back to tool state). */
  status?: string | null
  /** Total time the reply took (ms) — shown as "Worked for 12s" when done. */
  durationMs?: number
}

/**
 * All process steps for one reply (thinking + tool calls) tucked into one
 * quiet disclosure above the final answer.
 */
export function StepsBlock({ reasoning, tools, streaming, status, durationMs }: StepsBlockProps) {
  const [openAll, setOpenAll] = useState(false)
  const runningTool = tools.find((t) => t.state === 'running')
  const total = tools.length + (reasoning ? 1 : 0)
  const liveLabel = runningTool
    ? `${toolTitle(runningTool.name, runningTool.args)} ${toolArgHint(runningTool.name, runningTool.args)}…`.trim()
    : status || 'Thinking…'

  if (total === 0) return null

  const settledLabel =
    typeof durationMs === 'number' && durationMs > 0
      ? `Worked for ${formatDuration(durationMs)}`
      : `${total} ${total === 1 ? 'step' : 'steps'}`

  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => setOpenAll((v) => !v)}
        className="flex h-7 w-fit items-center gap-1 text-[13px] text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
      >
        {streaming ? <StatusText label={liveLabel} /> : <span>{settledLabel}</span>}
        <Arrow open={openAll} />
      </button>

      <Collapse open={openAll}>
        <div className="mt-1 overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)]">
          {reasoning ? <ReasoningStep text={reasoning} first /> : null}
          {tools.map((t, i) => (
            <ToolStep key={t.id} tool={t} first={!reasoning && i === 0} />
          ))}
        </div>
      </Collapse>
    </div>
  )
}
