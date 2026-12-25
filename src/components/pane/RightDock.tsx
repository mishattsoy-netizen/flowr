'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, ListChecks, Loader2, Square, Terminal, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePaneStore, type DockPanelId, type DockPanelState } from '@/data/paneStore'
import { useChatStore, type UiMessage } from '@/data/chatStore'
import { describeCodeStep } from '@/lib/chat/codeLines'
import { planCounts, type PlanState } from '@/lib/agent/plan'
import { PlanBlock } from '@/components/chat/StepsBlock'

/**
 * Code-mode dock (5m.8b, layout updated): two independent, resizable, collapsible panels that
 * mount in different places —
 *  - `PlanDock`: under the workspace cell (single column) or under the workspace (non-chat)
 *    column in split view — it never stretches under the chat half;
 *  - `TerminalDock`: full-width bottom row of the workspace column.
 * Shown only in Code mode; open/hidden/heights live in `paneStore.dock` (persisted with the pane
 * tabs). `×` hides a panel; its restore chip brings it back.
 */

interface DockJob {
  id: string
  pid: number
  command: string
  workdir?: string
  chatId?: string
  status: 'running' | 'exited' | 'stopped' | 'killed'
  exitCode: number | null
  startedAt: string
  endedAt?: string
  tail: string
}

interface TermCommand {
  key: string
  command: string
  description?: string
  running: boolean
  failed: boolean
  exitCode?: number | null
  output?: string
  background: boolean
  jobId?: string
}

function jobIdFromDetail(detail: string | undefined): string | undefined {
  if (!detail) return undefined
  try {
    const v = JSON.parse(detail) as { id?: unknown; jobId?: unknown }
    if (typeof v.id === 'string' && v.id) return v.id
    if (typeof v.jobId === 'string' && v.jobId) return v.jobId
  } catch {
    /* not JSON */
  }
  return undefined
}

function collectCommands(messages: UiMessage[]): TermCommand[] {
  const out: TermCommand[] = []
  for (const m of messages) {
    if (m.role !== 'assistant') continue
    for (const t of m.tools) {
      if (t.name !== 'run_command') continue
      const args = (t.args && typeof t.args === 'object' ? t.args : {}) as {
        command?: string
        description?: string
        background?: boolean
      }
      const step = describeCodeStep(t)
      const background = args.background === true
      out.push({
        key: `${m.id}-${t.id}`,
        command: step.subject || args.command || '',
        ...(args.description ? { description: args.description } : {}),
        running: t.state === 'running',
        failed: t.state === 'error',
        ...(step.exitCode !== undefined ? { exitCode: step.exitCode } : {}),
        ...(step.output ? { output: step.output } : {}),
        background,
        ...(background ? { jobId: jobIdFromDetail(t.detail) } : {}),
      })
    }
  }
  return out
}

function latestPlan(messages: UiMessage[]): { plan: PlanState; streaming: boolean } | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i]
    if (m.role === 'assistant' && m.plan) return { plan: m.plan, streaming: !!m.streaming }
  }
  return null
}

/** Background jobs for the vault, polled while a dock panel is mounted. */
function useDockJobs() {
  const isStreaming = useChatStore((s) => s.isStreaming)
  const [jobs, setJobs] = useState<DockJob[]>([])
  const loadJobs = useCallback(async () => {
    try {
      const res = await fetch('/api/agent/jobs')
      if (!res.ok) return
      const j = (await res.json()) as { jobs?: unknown }
      if (Array.isArray(j.jobs)) setJobs(j.jobs as DockJob[])
    } catch {
      /* offline / route missing — keep the last list */
    }
  }, [])
  useEffect(() => {
    void loadJobs()
    const t = setInterval(() => {
      if (!document.hidden) void loadJobs()
    }, 2500)
    return () => clearInterval(t)
  }, [loadJobs, isStreaming])
  return { jobs, loadJobs }
}

/** Panel geometry + drag-resize against the parent container (the column the dock sits in). */
function usePanelDock(id: DockPanelId) {
  const panel = usePaneStore((s) => s.dock[id])
  const setDockPanel = usePaneStore((s) => s.setDockPanel)
  const reopenDockPanel = usePaneStore((s) => s.reopenDockPanel)
  const rootRef = useRef<HTMLDivElement>(null)
  const [colH, setColH] = useState(600)

  useEffect(() => {
    const el = rootRef.current?.parentElement
    if (!el) return
    const measure = () => setColH(el.clientHeight || 600)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    const startY = e.clientY
    const startFrac = panel.fraction
    const height = colH || 600
    document.documentElement.classList.add('flowr-cursor-row-resize')
    document.body.style.userSelect = 'none'
    const onMove = (ev: MouseEvent) => {
      const next = startFrac + (startY - ev.clientY) / height
      setDockPanel(id, { fraction: next, open: true })
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.documentElement.classList.remove('flowr-cursor-row-resize')
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const style: React.CSSProperties = panel.open ? { height: Math.max(96, Math.round(panel.fraction * colH)) } : {}
  return { panel, setDockPanel, reopenDockPanel, rootRef, style, startResize }
}

function RestoreChip({
  id,
  label,
  icon,
  onRestore,
}: {
  id: DockPanelId
  label: string
  icon: React.ReactNode
  onRestore: () => void
}) {
  return (
    <div key={id} className="flex shrink-0 items-center">
      <button
        type="button"
        onClick={onRestore}
        className="inline-flex h-[24px] items-center gap-1 rounded-[6px] bg-[var(--bone-6)] px-2 text-[11.5px] font-medium leading-none text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
      >
        {icon}
        {label}
      </button>
    </div>
  )
}

function PanelHeader({
  icon,
  title,
  summary,
  open,
  onToggle,
  onHide,
}: {
  icon: React.ReactNode
  title: string
  summary: string
  open: boolean
  onToggle: () => void
  onHide: () => void
}) {
  return (
    <div className="flex h-8 shrink-0 items-center gap-1.5 pl-2.5 pr-1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[12.5px] font-medium text-[var(--bone-70)] transition-colors hover:text-[var(--bone-100)]"
      >
        <span className="flex h-5 w-4 shrink-0 items-center justify-center text-[var(--bone-35)]">{icon}</span>
        <span className="shrink-0">{title}</span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-normal text-[var(--bone-35)]">{summary}</span>
        <ChevronRight
          className={cn('h-3.5 w-3.5 shrink-0 text-[var(--bone-35)] transition-transform duration-200 ease-out', open && 'rotate-90')}
          strokeWidth={2}
        />
      </button>
      <button
        type="button"
        aria-label={`Hide ${title}`}
        title="Hide"
        onClick={onHide}
        className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-35)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
      >
        <X className="h-3.5 w-3.5" strokeWidth={2} />
      </button>
    </div>
  )
}

/** `Terminal / Activity` — the agent's command stream, full width at the bottom of the workspace. */
export function TerminalDock() {
  const { panel, setDockPanel, reopenDockPanel, rootRef, style, startResize } = usePanelDock('terminal')
  const { jobs } = useDockJobs()
  const messages = useChatStore((s) => s.messages)
  const [openOutputs, setOpenOutputs] = useState<Record<string, boolean>>({})

  const commands = useMemo(() => collectCommands(messages), [messages])
  if (panel.hidden) {
    return (
      <RestoreChip
        id="terminal"
        label="Terminal"
        icon={<Terminal className="h-3 w-3" strokeWidth={2} />}
        onRestore={() => reopenDockPanel('terminal')}
      />
    )
  }

  const runningCount = commands.filter((c) => c.running).length
  const summary =
    commands.length === 0
      ? 'no commands yet'
      : `${commands.length} command${commands.length === 1 ? '' : 's'}${runningCount ? ` · ${runningCount} running` : ''}`

  return (
    <div ref={rootRef} className="flex shrink-0 flex-col">
      <div
        className="relative flex shrink-0 flex-col overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)]"
        style={style}
      >
        {panel.open ? (
          <div
            role="separator"
            aria-orientation="horizontal"
            onMouseDown={startResize}
            className="absolute inset-x-0 top-0 z-10 h-[5px] cursor-row-resize bg-transparent transition-colors hover:bg-[var(--bone-10)]"
          />
        ) : null}
        <PanelHeader
          icon={<Terminal className="h-3.5 w-3.5" strokeWidth={2} />}
          title="Terminal"
          summary={summary}
          open={panel.open}
          onToggle={() => setDockPanel('terminal', { open: !panel.open })}
          onHide={() => setDockPanel('terminal', { hidden: true })}
        />
        {panel.open ? (
          <div className={cn('min-h-0 flex-1 overflow-y-auto', commands.length ? 'border-t border-[var(--bone-6)]' : '')}>
            {commands.length === 0 ? (
              <p className="px-3 py-2.5 text-[12px] leading-relaxed text-[var(--bone-35)]">
                No commands yet — shell steps from this chat show up here with their output.
              </p>
            ) : (
              <div className="flex flex-col py-1">
                {commands.map((c) => {
                  const job = c.jobId ? jobs.find((j) => j.id === c.jobId) : undefined
                  const liveTail = job?.tail ?? ''
                  const body = c.background && liveTail ? liveTail : (c.output ?? '')
                  const canOpen = !!body || !!c.description
                  const open = !!openOutputs[c.key]
                  return (
                    <div key={c.key} className="px-2.5 py-1">
                      <button
                        type="button"
                        disabled={!canOpen}
                        onClick={() => setOpenOutputs((s) => ({ ...s, [c.key]: !s[c.key] }))}
                        className={cn(
                          'flex w-full min-w-0 items-start gap-1.5 text-left font-mono text-[12px] leading-[18px]',
                          canOpen && 'cursor-pointer',
                        )}
                      >
                        <span aria-hidden="true" className="shrink-0 select-none text-[var(--bone-35)]">
                          $
                        </span>
                        <span className="min-w-0 flex-1 break-all text-[var(--bone-90)]">{c.command}</span>
                        {c.running ? (
                          <Loader2 className="mt-[2px] h-3.5 w-3.5 shrink-0 animate-spin text-[var(--bone-35)]" strokeWidth={2} />
                        ) : c.background ? (
                          <span className="shrink-0 whitespace-nowrap text-[11.5px] text-[var(--bone-35)]">
                            {job ? (job.status === 'running' ? 'background · running' : `background · ${job.status}`) : 'background'}
                          </span>
                        ) : c.exitCode !== undefined ? (
                          <span
                            className={cn(
                              'shrink-0 whitespace-nowrap text-[11.5px] tabular-nums',
                              c.failed || (c.exitCode !== null && c.exitCode !== 0)
                                ? 'text-red-400'
                                : 'text-[var(--bone-35)]',
                            )}
                          >
                            {c.exitCode === null ? 'no exit code' : `exit ${c.exitCode}`}
                          </span>
                        ) : c.failed ? (
                          <span className="shrink-0 whitespace-nowrap text-[11.5px] text-red-400">failed</span>
                        ) : null}
                      </button>
                      {open && canOpen ? (
                        <div className="mt-1 rounded-[8px] bg-[var(--bone-3)] px-2 py-1.5">
                          {c.description ? (
                            <p className="mb-1 text-[11.5px] leading-snug text-[var(--bone-35)]">{c.description}</p>
                          ) : null}
                          {body ? (
                            <pre className="max-h-[180px] overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] leading-[17px] text-[var(--bone-70)]">
                              {body}
                            </pre>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** `Plan & Tasks` — the latest plan + background jobs, under the workspace cell / column. */
export function PlanDock() {
  const { panel, setDockPanel, reopenDockPanel, rootRef, style, startResize } = usePanelDock('plan')
  const { jobs, loadJobs } = useDockJobs()
  const messages = useChatStore((s) => s.messages)
  const [stopping, setStopping] = useState<Record<string, boolean>>({})
  const planInfo = useMemo(() => latestPlan(messages), [messages])
  const runningJobs = jobs.filter((j) => j.status === 'running')

  if (panel.hidden) {
    return (
      <RestoreChip
        id="plan"
        label="Plan & Tasks"
        icon={<ListChecks className="h-3 w-3" strokeWidth={2} />}
        onRestore={() => reopenDockPanel('plan')}
      />
    )
  }

  const pc = planInfo ? planCounts(planInfo.plan) : null
  const summary = [pc ? `Plan ${pc.finished}/${pc.total}` : 'no plan', runningJobs.length ? `${runningJobs.length} running` : '']
    .filter(Boolean)
    .join(' · ')

  const stopJob = async (id: string) => {
    setStopping((s) => ({ ...s, [id]: true }))
    try {
      await fetch('/api/agent/jobs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, action: 'stop' }),
      })
    } catch {
      /* handled by the refresh below */
    }
    await loadJobs()
    setStopping((s) => {
      const next = { ...s }
      delete next[id]
      return next
    })
  }

  return (
    <div ref={rootRef} className="flex shrink-0 flex-col">
      <div
        className="relative flex shrink-0 flex-col overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)]"
        style={style}
      >
        {panel.open ? (
          <div
            role="separator"
            aria-orientation="horizontal"
            onMouseDown={startResize}
            className="absolute inset-x-0 top-0 z-10 h-[5px] cursor-row-resize bg-transparent transition-colors hover:bg-[var(--bone-10)]"
          />
        ) : null}
        <PanelHeader
          icon={<ListChecks className="h-3.5 w-3.5" strokeWidth={2} />}
          title="Plan & Tasks"
          summary={summary}
          open={panel.open}
          onToggle={() => setDockPanel('plan', { open: !panel.open })}
          onHide={() => setDockPanel('plan', { hidden: true })}
        />
        {panel.open ? (
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-[var(--bone-6)] px-2.5 py-2">
            {planInfo ? (
              <div className="[&>div]:!mt-0">
                <PlanBlock plan={planInfo.plan} streaming={planInfo.streaming} />
              </div>
            ) : (
              <p className="text-[12px] leading-relaxed text-[var(--bone-35)]">No task plan in this chat.</p>
            )}
            {jobs.length > 0 ? (
              <div className={cn(planInfo && 'mt-2 border-t border-[var(--bone-6)] pt-2')}>
                <div className="mb-1 text-[11.5px] font-medium text-[var(--bone-60)]">Background jobs</div>
                <div className="flex flex-col gap-0.5">
                  {jobs.slice(0, 8).map((j) => (
                    <div key={j.id} className="flex min-w-0 items-center gap-1.5 py-0.5">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'h-[6px] w-[6px] shrink-0 rounded-full',
                          j.status === 'running' ? 'animate-pulse bg-emerald-400' : 'bg-[var(--bone-15)]',
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-[var(--bone-70)]" title={j.command}>
                        {j.command}
                      </span>
                      <span
                        className={cn(
                          'shrink-0 whitespace-nowrap text-[11.5px] tabular-nums',
                          j.status === 'running'
                            ? 'text-emerald-400'
                            : j.exitCode && j.exitCode !== 0
                              ? 'text-red-400'
                              : 'text-[var(--bone-35)]',
                        )}
                      >
                        {j.status === 'running'
                          ? 'running'
                          : j.status === 'exited'
                            ? j.exitCode !== null
                              ? `exit ${j.exitCode}`
                              : 'exited'
                            : j.status}
                      </span>
                      {j.status === 'running' ? (
                        <button
                          type="button"
                          onClick={() => void stopJob(j.id)}
                          disabled={!!stopping[j.id]}
                          className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-medium leading-none text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] disabled:opacity-40"
                        >
                          <Square className="h-2.5 w-2.5" strokeWidth={2.5} fill="currentColor" />
                          Stop
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
