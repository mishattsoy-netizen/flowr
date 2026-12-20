'use client'

import { useMemo, useState } from 'react'
import { Check, ChevronDown, Loader2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { UiToolCall } from '@/data/chatStore'

/** Tools that only read — consecutive runs of these collapse into one "N reads" chip. */
const READ_TOOLS = new Set([
  'list_content',
  'search_content',
  'read_content',
  'list_tasks',
  'brain_context',
  'web_search',
  'web_extract',
])

export function argsPreview(args: unknown, max = 64): string {
  if (typeof args === 'string') {
    const s = args.trim()
    return s.length > max ? `${s.slice(0, max - 1)}…` : s
  }
  try {
    const s = JSON.stringify(args ?? {})
    if (!s || s === '{}') return ''
    return s.length > max ? `${s.slice(0, max - 1)}…` : s
  } catch {
    return ''
  }
}

function prettyArgs(args: unknown): string {
  if (typeof args === 'string') return args || '(none)'
  try {
    return JSON.stringify(args ?? {}, null, 2)
  } catch {
    return String(args)
  }
}

type ChipItem = { kind: 'tool'; tool: UiToolCall } | { kind: 'group'; id: string; tools: UiToolCall[] }

function groupTools(tools: UiToolCall[]): ChipItem[] {
  const items: ChipItem[] = []
  let run: UiToolCall[] = []
  const flushRun = () => {
    if (run.length >= 2) items.push({ kind: 'group', id: `g-${run[0].id}`, tools: run })
    else if (run.length === 1) items.push({ kind: 'tool', tool: run[0] })
    run = []
  }
  for (const t of tools) {
    if (READ_TOOLS.has(t.name)) run.push(t)
    else {
      flushRun()
      items.push({ kind: 'tool', tool: t })
    }
  }
  flushRun()
  return items
}

function StateIcon({ state, className }: { state: UiToolCall['state']; className?: string }) {
  if (state === 'running') return <Loader2 className={cn('h-3 w-3 animate-spin', className)} strokeWidth={2.2} />
  if (state === 'error') return <X className={cn('h-3 w-3 text-danger', className)} strokeWidth={2.4} />
  return <Check className={cn('h-3 w-3 opacity-70', className)} strokeWidth={2.4} />
}

function Chip({
  label,
  args,
  state,
  active,
  onClick,
}: {
  label: string
  args?: string
  state: UiToolCall['state']
  active: boolean
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      title={state === 'error' ? 'Tool failed — click for details' : 'Click for arguments and result'}
      className={cn(
        'inline-flex h-6 max-w-full items-center gap-1.5 rounded-full px-2 text-[11.5px] font-medium tracking-tight transition-colors',
        active ? 'bg-[var(--bone-10)] text-[var(--bone-100)]' : 'bg-[var(--bone-6)] text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
        state === 'error' && 'text-danger',
      )}
    >
      <StateIcon state={state} />
      <span className="shrink-0">{label}</span>
      {args ? <span className="hidden max-w-[150px] truncate font-mono text-[10.5px] font-normal opacity-55 sm:inline">{args}</span> : null}
      {onClick ? <ChevronDown className={cn('h-3 w-3 opacity-50 transition-transform', active && 'rotate-180')} strokeWidth={2} /> : null}
    </button>
  )
}

function Detail({ tool }: { tool: UiToolCall }) {
  return (
    <div className="rounded-[10px] border border-[var(--bone-8)] bg-[var(--surface-nested)] px-3 py-2.5 text-[11.5px] leading-relaxed">
      <div className="mb-1 flex items-center gap-1.5 font-medium text-[var(--bone-90)]">
        <StateIcon state={tool.state} />
        <span>{tool.name}</span>
        <span className="font-normal text-[var(--bone-40)]">
          {tool.state === 'running' ? 'running…' : tool.state === 'error' ? 'failed' : 'done'}
        </span>
      </div>
      <pre className="max-h-[220px] overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-[var(--bone-70)]">{prettyArgs(tool.args)}</pre>
      {tool.summary ? (
        <div className="mt-1.5 border-t border-[var(--bone-8)] pt-1.5">
          <div className="mb-0.5 text-[10.5px] font-medium uppercase tracking-wide text-[var(--bone-40)]">Result</div>
          <pre className="max-h-[220px] overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-[var(--bone-70)]">{tool.summary}</pre>
        </div>
      ) : null}
    </div>
  )
}

/** Hermes-style compact tool chips: live state, click to expand args + result. */
export function ToolChips({ tools }: { tools: UiToolCall[] }) {
  const [openId, setOpenId] = useState<string | null>(null)
  const items = useMemo(() => groupTools(tools), [tools])

  const openTool: UiToolCall | null = useMemo(() => {
    if (!openId) return null
    if (openId.startsWith('g-')) return null
    return tools.find((t) => t.id === openId) ?? null
  }, [openId, tools])
  const openGroup = openId ? (items.find((i) => i.kind === 'group' && i.id === openId) as { kind: 'group'; tools: UiToolCall[] } | undefined) : undefined

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {items.map((item) => {
          if (item.kind === 'group') {
            const running = item.tools.filter((t) => t.state === 'running').length
            const errors = item.tools.filter((t) => t.state === 'error').length
            const state: UiToolCall['state'] = running > 0 ? 'running' : errors > 0 ? 'error' : 'ok'
            const label = running > 0 ? `${item.tools.length - running}/${item.tools.length} reads` : `${item.tools.length} ${errors ? 'reads' : 'reads'}`
            return (
              <Chip key={item.id} label={label} state={state} active={openId === item.id} onClick={() => setOpenId((v) => (v === item.id ? null : item.id))} />
            )
          }
          const t = item.tool
          return (
            <Chip
              key={t.id}
              label={t.name}
              args={argsPreview(t.args)}
              state={t.state}
              active={openId === t.id}
              onClick={() => setOpenId((v) => (v === t.id ? null : t.id))}
            />
          )
        })}
      </div>
      {openTool ? <Detail tool={openTool} /> : null}
      {openGroup ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap gap-1.5">
            {openGroup.tools.map((t) => (
              <Chip
                key={t.id}
                label={t.name}
                args={argsPreview(t.args)}
                state={t.state}
                active={openId === t.id}
                onClick={() => setOpenId(t.id)}
              />
            ))}
          </div>
          {openGroup.tools
            .filter((t) => t.id === openId)
            .map((t) => (
              <Detail key={t.id} tool={t} />
            ))}
        </div>
      ) : null}
    </div>
  )
}
