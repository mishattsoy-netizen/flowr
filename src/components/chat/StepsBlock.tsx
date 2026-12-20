'use client'

import { useState } from 'react'
import { Check, ChevronDown, FileText, Globe, Lightbulb, ListTodo, Loader2, Network, Wrench, X, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { UiToolCall } from '@/data/chatStore'
import {
  parseSearchResults,
  showsRawData,
  toolArgHint,
  toolKind,
  toolTitle,
  type ToolKind,
} from '@/lib/agent/toolLabels'

const KIND_ICON: Record<ToolKind, LucideIcon> = {
  web: Globe,
  note: FileText,
  task: ListTodo,
  brain: Network,
  other: Wrench,
}

/** Shimmer status text (used while the model thinks / runs steps). */
export function StatusText({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn('shimmer-text text-[13.5px] font-medium leading-none tracking-wide', className)}>{label}</span>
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

function RawData({ args, detail }: { args: unknown; detail?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 rounded-[6px] py-0.5 text-[11.5px] font-medium tracking-wide text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
      >
        <ChevronDown className={cn('h-3 w-3 transition-transform', open && 'rotate-180')} strokeWidth={2} />
        Raw data
      </button>
      {open ? (
        <div className="mt-1.5 space-y-2">
          <div>
            <div className="mb-1 text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--bone-35)]">Arguments</div>
            <pre className="max-h-[180px] overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--bone-3)] p-2 font-mono text-[11px] leading-relaxed text-[var(--bone-60)]">
              {prettyJson(args)}
            </pre>
          </div>
          {detail ? (
            <div>
              <div className="mb-1 text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--bone-35)]">Result</div>
              <pre className="max-h-[220px] overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--bone-3)] p-2 font-mono text-[11px] leading-relaxed text-[var(--bone-60)]">
                {detail}
              </pre>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function ToolStep({ tool, first }: { tool: UiToolCall; first: boolean }) {
  const [open, setOpen] = useState(false)
  const Icon = KIND_ICON[toolKind(tool.name)]
  const hint = toolArgHint(tool.name, tool.args)
  const title = toolTitle(tool.name, tool.args)
  const failed = tool.state === 'error'
  const running = tool.state === 'running'
  const results = tool.name === 'web_search' && tool.detail ? parseSearchResults(tool.detail) : []

  return (
    <div className={cn(!first && 'border-t border-[var(--bone-6)]')}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors hover:bg-[var(--hover-bg)]"
      >
        <span className="mt-[3px] flex h-3.5 w-3.5 shrink-0 items-center justify-center">
          {running ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--bone-60)]" strokeWidth={2} />
          ) : failed ? (
            <X className="h-3.5 w-3.5 text-danger" strokeWidth={2.2} />
          ) : (
            <Icon className="h-3.5 w-3.5 text-[var(--bone-60)]" strokeWidth={2} />
          )}
        </span>
        <span className="min-w-0 flex-1 truncate">
          <span className={cn('text-[13px] font-medium tracking-wide', failed ? 'text-danger' : 'text-[var(--bone-90)]')}>
            {title}
          </span>
          {hint ? <span className="ml-1.5 text-[13px] tracking-wide text-[var(--bone-60)]">{hint}</span> : null}
        </span>
        {!running && !failed ? <Check className="mt-[3px] h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2.2} /> : null}
        <ChevronDown
          className={cn('mt-[3px] h-3.5 w-3.5 shrink-0 text-[var(--bone-35)] transition-transform', open && 'rotate-180')}
          strokeWidth={2}
        />
      </button>

      {open ? (
        <div className="px-3 pb-3 pl-[46px]">
          {failed ? (
            <p className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-[var(--bone-70)]">
              {tool.detail || tool.summary || 'The tool call failed.'}
            </p>
          ) : tool.name === 'web_search' ? (
            results.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {results.slice(0, 10).map((r, i) => (
                  <div key={i} className="flex items-baseline justify-between gap-4">
                    <span className="min-w-0 truncate text-[12.5px] text-[var(--bone-90)]" title={r.title}>
                      {r.title}
                    </span>
                    <span className="shrink-0 text-[11.5px] text-[var(--bone-60)]">
                      {r.url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]}
                    </span>
                  </div>
                ))}
                {results.length > 10 ? (
                  <span className="text-[11.5px] text-[var(--bone-35)]">and {results.length - 10} more</span>
                ) : null}
              </div>
            ) : (
              <p className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-[var(--bone-70)]">
                {tool.summary || 'No results.'}
              </p>
            )
          ) : tool.name === 'web_extract' ? (
            <p className="max-h-[220px] overflow-auto whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-[var(--bone-70)]">
              {tool.detail || tool.summary || 'No text extracted.'}
            </p>
          ) : (
            <p className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-[var(--bone-70)]">
              {tool.detail || tool.summary || 'Done.'}
            </p>
          )}
          {showsRawData(tool.name) ? <RawData args={tool.args} detail={tool.detail} /> : null}
        </div>
      ) : null}
    </div>
  )
}

function ReasoningStep({ text, first }: { text: string; first: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={cn(!first && 'border-t border-[var(--bone-6)]')}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-[var(--hover-bg)]"
      >
        <Lightbulb className="h-3.5 w-3.5 shrink-0 text-[var(--bone-60)]" strokeWidth={2} />
        <span className="flex-1 text-[13px] font-medium tracking-wide text-[var(--bone-90)]">Thought process</span>
        <ChevronDown
          className={cn('h-3.5 w-3.5 shrink-0 text-[var(--bone-35)] transition-transform', open && 'rotate-180')}
          strokeWidth={2}
        />
      </button>
      {open ? (
        <div className="max-h-[220px] overflow-auto whitespace-pre-wrap break-words px-3 pb-3 pl-[46px] text-[12.5px] leading-relaxed text-[var(--bone-70)]">
          {text}
        </div>
      ) : null}
    </div>
  )
}

interface StepsBlockProps {
  reasoning?: string
  tools: UiToolCall[]
  streaming?: boolean
  /** Live status label from the server while streaming (falls back to tool state). */
  status?: string | null
}

/**
 * All process steps for one reply (thinking + tool calls) tucked into a single
 * collapsible block above the final answer (Claude / Hermes steps pattern).
 */
export function StepsBlock({ reasoning, tools, streaming, status }: StepsBlockProps) {
  const [openAll, setOpenAll] = useState(false)
  const runningTool = tools.find((t) => t.state === 'running')
  const total = tools.length + (reasoning ? 1 : 0)
  const liveLabel =
    (runningTool ? toolTitle(runningTool.name, runningTool.args) + '…' : null) ||
    status ||
    (streaming ? 'Thinking…' : '')

  if (total === 0) return null

  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => setOpenAll((v) => !v)}
        className={cn(
          'flex h-8 w-fit items-center gap-1.5 rounded-[8px] pr-2 text-left transition-colors hover:bg-[var(--hover-bg)]',
        )}
      >
        {streaming && !openAll ? (
          <StatusText label={liveLabel || 'Working…'} />
        ) : (
          <span className="text-[13px] font-medium tracking-wide text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]">
            {streaming ? liveLabel || 'Working…' : `${total} ${total === 1 ? 'step' : 'steps'}`}
          </span>
        )}
        <ChevronDown
          className={cn('h-3.5 w-3.5 shrink-0 text-[var(--bone-35)] transition-transform', openAll && 'rotate-180')}
          strokeWidth={2}
        />
      </button>

      {openAll ? (
        <div className="mt-1 overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)]">
          {reasoning ? <ReasoningStep text={reasoning} first /> : null}
          {tools.map((t, i) => (
            <ToolStep key={t.id} tool={t} first={!reasoning && i === 0} />
          ))}
        </div>
      ) : null}
    </div>
  )
}
