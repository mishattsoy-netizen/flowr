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
 * Code-mode dock (5m.8b, layout v4): BOTH panels stacked under the workspace column in split
 * view — Plan & Tasks first, Terminal at the bottom. Nothing renders in fullscreen (single
 * column). Shown only in Code mode; collapse / hide / heights live in `paneStore.dock`
 * (persisted with the pane tabs). Resize handles mirror the split-mode divider's look
 * (`flowr-resizer-line-h`: 8 px gutter, 2 px hover line, blue 4 px while dragging).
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

function ClosedBar({
  id,
  icon,
  title,
  onShow,
}: {
  id: DockPanelId
  icon: React.ReactNode
  title: string
  onShow: () => void
}) {
  // Hidden docks are a ghost slot: dashed, transparent, dimmed — clearly different from a
  // collapsed dock (which stays a solid card header with its summary, chevron and ×).
  return (
    <button
      type="button"
      onClick={onShow}
      aria-label={`Show ${title}`}
      data-dock-panel={id}
      data-dock-state="closed"
      className="group flex h-8 w-full min-w-0 shrink-0 items-center gap-1.5 rounded-[12px] border border-dashed border-[var(--bone-15)] bg-transparent pl-2.5 pr-2 text-left transition-colors hover:border-[var(--bone-25)] hover:bg-[var(--bone-3)]"
    >
      <span className="flex h-5 w-4 shrink-0 items-center justify-center text-[var(--bone-25)]">{icon}</span>
      <span className="shrink-0 text-[12.5px] font-medium text-[var(--bone-40)]">{title}</span>
      <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--bone-25)]">hidden</span>
      <span className="shrink-0 rounded-[6px] px-1.5 py-[3px] text-[11px] font-medium leading-none text-[var(--bone-40)] transition-colors group-hover:text-[var(--bone-90)]">
        Show
      </span>
    </button>
  )
}

/** Code-mode dock stack — mount it inside the workspace column wrapper (SplitViewLayout). */
export function WorkspaceDock() {
  const dock = usePaneStore((s) => s.dock)
  const setDockPanel = usePaneStore((s) => s.setDockPanel)
  const reopenDockPanel = usePaneStore((s) => s.reopenDockPanel)
  const messages = useChatStore((s) => s.messages)
  const isStreaming = useChatStore((s) => s.isStreaming)

  const rootRef = useRef<HTMLDivElement>(null)
  const [colH, setColH] = useState(600)
  const [jobs, setJobs] = useState<DockJob[]>([])
  const [openOutputs, setOpenOutputs] = useState<Record<string, boolean>>({})
  const [stopping, setStopping] = useState<Record<string, boolean>>({})
  const [hovered, setHovered] = useState<DockPanelId | null>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [dragging, setDragging] = useState<DockPanelId | null>(null)

  // Heights are fractions of the parent (the workspace column: column card + docks).
  useEffect(() => {
    const el = rootRef.current?.parentElement
    if (!el) return
    const measure = () => setColH(el.clientHeight || 600)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(
    () => () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current)
    },
    [],
  )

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

  const commands = useMemo(() => collectCommands(messages), [messages])
  const planInfo = useMemo(() => latestPlan(messages), [messages])
  const runningJobs = jobs.filter((j) => j.status === 'running')

  const startResize = (id: DockPanelId, e: React.MouseEvent) => {
    e.preventDefault()
    const startY = e.clientY
    const startFrac = usePaneStore.getState().dock[id].fraction
    const height = colH || 600
    setDragging(id)
    document.documentElement.classList.add('flowr-cursor-row-resize')
    document.body.style.userSelect = 'none'
    const onMove = (ev: MouseEvent) =>
      setDockPanel(id, { fraction: startFrac + (startY - ev.clientY) / height, open: true, hidden: false })
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.documentElement.classList.remove('flowr-cursor-row-resize')
      document.body.style.userSelect = ''
      setDragging(null)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const onHandleEnter = (id: DockPanelId) => {
    if (hoverTimer.current) return
    hoverTimer.current = setTimeout(() => {
      hoverTimer.current = null
      setHovered(id)
    }, 380)
  }
  const onHandleLeave = () => {
    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current)
      hoverTimer.current = null
    }
    setHovered(null)
  }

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

  const cardClass =
    'relative flex min-w-0 flex-col overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)]'

  // The 8 px gutter above each dock always stays (collapsed or closed), so the gap between the
  // workspace card / plan / terminal never collapses and the resize bar always has its slot.
  const handleGutter = (id: DockPanelId) => {
    const state = dragging === id ? 'drag' : hovered === id ? 'hover' : 'idle'
    return (
      <div
        role="separator"
        aria-orientation="horizontal"
        onMouseDown={(e) => startResize(id, e)}
        onPointerEnter={() => onHandleEnter(id)}
        onPointerLeave={onHandleLeave}
        className="relative flex h-2 w-full shrink-0 cursor-row-resize items-center justify-center"
      >
        <div className="flowr-resizer-line-h" data-state={state} />
      </div>
    )
  }

  const renderPanel = (id: DockPanelId, p: DockPanelState) => {
    if (p.hidden) {
      return id === 'terminal' ? (
        <ClosedBar
          key={id}
          id="terminal"
          icon={<Terminal className="h-3.5 w-3.5" strokeWidth={2} />}
          title="Terminal"
          onShow={() => reopenDockPanel('terminal')}
        />
      ) : (
        <ClosedBar
          key={id}
          id="plan"
          icon={<ListChecks className="h-3.5 w-3.5" strokeWidth={2} />}
          title="Plan & Tasks"
          onShow={() => reopenDockPanel('plan')}
        />
      )
    }
    const heightPx = Math.max(96, Math.round(p.fraction * colH))
    if (id === 'terminal') {
      const running = commands.filter((c) => c.running).length
      const summary =
        commands.length === 0
          ? 'no commands yet'
          : `${commands.length} command${commands.length === 1 ? '' : 's'}${running ? ` · ${running} running` : ''}`
      return (
        <div key={id} className="flex shrink-0 flex-col">
          <div className={cardClass} style={p.open ? { height: heightPx } : undefined} data-dock-panel="terminal">
            <PanelHeader
              icon={<Terminal className="h-3.5 w-3.5" strokeWidth={2} />}
              title="Terminal"
              summary={summary}
              open={p.open}
              onToggle={() => setDockPanel('terminal', { open: !p.open })}
              onHide={() => setDockPanel('terminal', { hidden: true })}
            />
            {p.open ? (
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
                                  c.failed || (c.exitCode !== null && c.exitCode !== 0) ? 'text-red-400' : 'text-[var(--bone-35)]',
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

    const pc = planInfo ? planCounts(planInfo.plan) : null
    const summary = [
      pc ? `Plan ${pc.finished}/${pc.total}` : 'no plan',
      runningJobs.length ? `${runningJobs.length} running` : '',
    ]
      .filter(Boolean)
      .join(' · ')
    return (
      <div key={id} className="flex shrink-0 flex-col">
        <div className={cardClass} style={p.open ? { height: heightPx } : undefined} data-dock-panel="plan">
          <PanelHeader
            icon={<ListChecks className="h-3.5 w-3.5" strokeWidth={2} />}
            title="Plan & Tasks"
            summary={summary}
            open={p.open}
            onToggle={() => setDockPanel('plan', { open: !p.open })}
            onHide={() => setDockPanel('plan', { hidden: true })}
          />
          {p.open ? (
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

  // Stacked under the workspace column: Plan & Tasks first, Terminal at the bottom. Every slot
  // (open, collapsed or closed) is preceded by its 8 px gutter so the gaps stay constant.
  return (
    <div ref={rootRef} className="flex shrink-0 flex-col">
      {handleGutter('plan')}
      {renderPanel('plan', dock.plan)}
      {handleGutter('terminal')}
      {renderPanel('terminal', dock.terminal)}
    </div>
  )
}
