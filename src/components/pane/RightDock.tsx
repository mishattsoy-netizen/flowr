'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronRight, ListChecks, Loader2, Minus, Square, Terminal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePaneStore, type DockPanelId, type DockPanelState } from '@/data/paneStore'
import { useChatStore, chatSessionKey, type UiMessage } from '@/data/chatStore'
import { describeCodeStep } from '@/lib/chat/codeLines'
import { planCounts, type PlanState, type PlanStep, type PlanStepStatus } from '@/lib/agent/plan'

/**
 * Code-mode dock (5m.8b, layout v5): BOTH panels stacked under the workspace column in split
 * view — Plan & Tasks first, Terminal at the bottom. Nothing renders in fullscreen (single
 * column). Shown only in Code mode; collapse / heights live in `paneStore.dock` (persisted with
 * the pane tabs). Docks can only be collapsed (no hide). Resize handles mirror the split-mode
 * divider (`flowr-resizer-line-h`: 8 px gutter, 2 px hover line, blue 4 px while dragging).
 *
 * - Plan & Tasks is a dock-native checklist (phases → steps → substeps with status markers), not
 *   the in-chat plan chip.
 * - Terminal has two tabs: `Terminal` (this chat's run_command steps) and `Background jobs`
 *   (background jobs started by THIS chat session — filtered by the chat id, not global).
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

// ── Checklist markers (dock-native, quieter than the chat PlanBlock) ──────────────────────────

function StepMarker({ status, size = 14 }: { status: PlanStepStatus; size?: number }) {
  const box = size === 14 ? 'h-[14px] w-[14px]' : 'h-[12px] w-[12px]'
  if (status === 'done') {
    return (
      <span
        className={cn(
          'mt-[2px] flex shrink-0 items-center justify-center rounded-full border border-[var(--bone-20)] text-[var(--bone-55)]',
          box,
        )}
      >
        <Check className={size === 14 ? 'h-[9px] w-[9px]' : 'h-[8px] w-[8px]'} strokeWidth={2.5} />
      </span>
    )
  }
  if (status === 'in_progress') {
    return (
      <span className={cn('mt-[2px] flex shrink-0 items-center justify-center rounded-full border border-[var(--brand-blue)]', box)}>
        <span className={cn('rounded-full bg-[var(--brand-blue)]', size === 14 ? 'h-[6px] w-[6px]' : 'h-[5px] w-[5px]')} />
      </span>
    )
  }
  if (status === 'skipped') {
    return (
      <span
        className={cn(
          'mt-[2px] flex shrink-0 items-center justify-center rounded-full border border-[var(--bone-15)] text-[var(--bone-25)]',
          box,
        )}
      >
        <Minus className={size === 14 ? 'h-[9px] w-[9px]' : 'h-[8px] w-[8px]'} strokeWidth={2.5} />
      </span>
    )
  }
  return <span className={cn('mt-[2px] shrink-0 rounded-full border border-[var(--bone-20)]', box)} />
}

function stepTextClass(status: PlanStepStatus, small = false): string {
  return cn(
    small ? 'text-[11.5px] leading-[17px]' : 'text-[12.5px] leading-[19px]',
    status === 'done' && 'text-[var(--bone-40)]',
    status === 'in_progress' && 'font-medium text-[var(--bone-95)]',
    status === 'pending' && 'text-[var(--bone-65)]',
    status === 'skipped' && 'text-[var(--bone-30)] line-through',
  )
}

function PlanChecklist({ plan }: { plan: PlanState }) {
  const renderSteps = (steps: PlanStep[], small = false) =>
    steps.map((s, i) => (
      <div key={`${s.step}-${i}`} className="flex flex-col">
        <div className={cn('flex items-start gap-2', small ? 'py-[2px]' : 'py-[3px]')}>
          <StepMarker status={s.status} size={small ? 12 : 14} />
          <span className={stepTextClass(s.status, small)}>{s.step}</span>
        </div>
        {s.substeps?.length ? (
          <div className="ml-[6px] flex flex-col gap-0 border-l border-[var(--bone-8)] pl-[13px]">
            {renderSteps(
              s.substeps.map((sub) => ({ step: sub.step, status: sub.status })),
              true,
            )}
          </div>
        ) : null}
      </div>
    ))

  return (
    <div className="flex flex-col">
      {plan.phases?.length ? (
        plan.phases.map((phase, pi) => {
          const done = phase.steps.filter((s) => s.status === 'done' || s.status === 'skipped').length
          const total = phase.steps.length
          const phaseStatus: PlanStepStatus = total > 0 && done === total
            ? 'done'
            : phase.steps.some((s) => s.status === 'in_progress') || done > 0
              ? 'in_progress'
              : 'pending'
          return (
            <div key={`${phase.phase}-${pi}`} className={cn(pi > 0 && 'mt-3 border-t border-[var(--bone-6)] pt-2.5')}>
              <div className="flex items-center gap-2">
                <StepMarker status={phaseStatus} size={14} />
                <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-[var(--bone-90)]">{phase.phase}</span>
                <span className="shrink-0 text-[11.5px] tabular-nums text-[var(--bone-35)]">
                  {done}/{total}
                </span>
              </div>
              <div className="ml-[6px] mt-1 flex flex-col border-l border-[var(--bone-8)] pl-[13px]">
                {renderSteps(phase.steps)}
              </div>
            </div>
          )
        })
      ) : plan.steps?.length ? (
        renderSteps(plan.steps)
      ) : (
        <p className="text-[12px] leading-relaxed text-[var(--bone-35)]">The plan is empty.</p>
      )}
      {plan.explanation ? (
        <p className="mt-2.5 border-t border-[var(--bone-6)] pt-2 text-[11.5px] leading-relaxed text-[var(--bone-35)]">
          {plan.explanation}
        </p>
      ) : null}
    </div>
  )
}

/** Code-mode dock stack — mount it inside the workspace column wrapper (SplitViewLayout). */
export function WorkspaceDock() {
  const dock = usePaneStore((s) => s.dock)
  const setDockPanel = usePaneStore((s) => s.setDockPanel)
  const messages = useChatStore((s) => s.messages)
  const isStreaming = useChatStore((s) => s.isStreaming)
  const activeChatId = useChatStore((s) => s.activeChatId)
  const chatMode = useChatStore((s) => s.mode)

  const rootRef = useRef<HTMLDivElement>(null)
  const [colH, setColH] = useState(600)
  const [jobs, setJobs] = useState<DockJob[]>([])
  const [openOutputs, setOpenOutputs] = useState<Record<string, boolean>>({})
  const [stopping, setStopping] = useState<Record<string, boolean>>({})
  const [hovered, setHovered] = useState<DockPanelId | null>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [dragging, setDragging] = useState<DockPanelId | null>(null)
  const [termTab, setTermTab] = useState<'terminal' | 'jobs'>('terminal')
  const [openJobs, setOpenJobs] = useState<Record<string, boolean>>({})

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

  // Background jobs are tied to the chat session: only this chat's jobs (id match), or the
  // chat-less ones while the chat is a temp/new session (which never sends a chat id).
  const sessionKey = chatSessionKey({ mode: chatMode, activeChatId })
  const sessionJobs = useMemo(
    () =>
      sessionKey === 'temp' || sessionKey === 'new'
        ? jobs.filter((j) => !j.chatId)
        : jobs.filter((j) => j.chatId === sessionKey),
    [jobs, sessionKey],
  )
  const runningSessionJobs = sessionJobs.filter((j) => j.status === 'running').length

  const startResize = (id: DockPanelId, e: React.MouseEvent) => {
    e.preventDefault()
    const startY = e.clientY
    const startFrac = usePaneStore.getState().dock[id].fraction
    const height = colH || 600
    setDragging(id)
    document.documentElement.classList.add('flowr-cursor-row-resize')
    document.body.style.userSelect = 'none'
    const onMove = (ev: MouseEvent) =>
      setDockPanel(id, { fraction: startFrac + (startY - ev.clientY) / height, open: true })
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

  // The 8 px gutter above each dock always stays (collapsed or not), so the gap between the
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

  // ── Plan & Tasks panel — a dock-native checklist (always here, not the chat chip) ──
  const renderPlanPanel = (p: DockPanelState) => {
    const heightPx = Math.max(96, Math.round(p.fraction * colH))
    const pc = planInfo ? planCounts(planInfo.plan) : null
    const summary = pc ? `${pc.finished}/${pc.total} done` : 'no plan'
    return (
      <div className="flex shrink-0 flex-col">
        <div className={cardClass} style={p.open ? { height: heightPx } : undefined} data-dock-panel="plan">
          <div className="flex h-8 shrink-0 items-center gap-1.5 pl-2.5 pr-2">
            <button
              type="button"
              onClick={() => setDockPanel('plan', { open: !p.open })}
              aria-expanded={p.open}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[12.5px] font-medium text-[var(--bone-70)] transition-colors hover:text-[var(--bone-100)]"
            >
              <span className="flex h-5 w-4 shrink-0 items-center justify-center text-[var(--bone-35)]">
                <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
              </span>
              <span className="shrink-0">Plan &amp; Tasks</span>
              <span className="min-w-0 flex-1 truncate text-[12px] font-normal tabular-nums text-[var(--bone-35)]">{summary}</span>
              <ChevronRight
                className={cn('h-3.5 w-3.5 shrink-0 text-[var(--bone-35)] transition-transform duration-200 ease-out', p.open && 'rotate-90')}
                strokeWidth={2}
              />
            </button>
          </div>
          {p.open ? (
            <div className="min-h-0 flex-1 overflow-y-auto border-t border-[var(--bone-6)] px-3 py-2.5">
              {planInfo ? (
                <PlanChecklist plan={planInfo.plan} />
              ) : (
                <p className="text-[12px] leading-relaxed text-[var(--bone-35)]">No task plan in this chat.</p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    )
  }

  // ── Terminal panel — two tabs: Terminal (commands) / Background jobs (this chat) ──
  const renderTerminalPanel = (p: DockPanelState) => {
    const heightPx = Math.max(96, Math.round(p.fraction * colH))
    const running = commands.filter((c) => c.running).length
    const summary =
      commands.length === 0
        ? 'no commands yet'
        : `${commands.length} command${commands.length === 1 ? '' : 's'}${running ? ` · ${running} running` : ''}`
    const tabBtn = (id: 'terminal' | 'jobs', label: string, badge?: number) => (
      <button
        type="button"
        onClick={() => setTermTab(id)}
        aria-pressed={termTab === id}
        className={cn(
          'inline-flex h-[22px] items-center gap-1 rounded-[6px] px-2 text-[12px] leading-none transition-colors',
          termTab === id
            ? 'bg-[var(--bone-8)] font-medium text-[var(--bone-90)]'
            : 'text-[var(--bone-35)] hover:text-[var(--bone-70)]',
        )}
      >
        {label}
        {badge ? (
          <span
            className={cn(
              'min-w-[15px] rounded-full px-1 text-center text-[10.5px] font-semibold tabular-nums leading-[15px]',
              badge > 0 && id === 'jobs' && runningSessionJobs > 0
                ? 'bg-emerald-400/15 text-emerald-400'
                : 'bg-[var(--bone-6)] text-[var(--bone-45)]',
            )}
          >
            {badge}
          </span>
        ) : null}
      </button>
    )
    return (
      <div className="flex shrink-0 flex-col">
        <div className={cardClass} style={p.open ? { height: heightPx } : undefined} data-dock-panel="terminal">
          <div className="flex h-8 shrink-0 items-center gap-1.5 pl-2.5 pr-2">
            <span className="flex h-5 w-4 shrink-0 items-center justify-center text-[var(--bone-35)]">
              <Terminal className="h-3.5 w-3.5" strokeWidth={2} />
            </span>
            <div className="flex min-w-0 items-center gap-0.5">
              {tabBtn('terminal', 'Terminal')}
              {tabBtn('jobs', 'Background jobs', sessionJobs.length || undefined)}
            </div>
            {termTab === 'terminal' ? (
              <span className="min-w-0 flex-1 truncate text-[12px] font-normal text-[var(--bone-35)]">{summary}</span>
            ) : (
              <span className="min-w-0 flex-1" />
            )}
            <button
              type="button"
              onClick={() => setDockPanel('terminal', { open: !p.open })}
              aria-expanded={p.open}
              aria-label="Collapse Terminal"
              className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-35)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
            >
              <ChevronRight
                className={cn('h-3.5 w-3.5 transition-transform duration-200 ease-out', p.open && 'rotate-90')}
                strokeWidth={2}
              />
            </button>
          </div>
          {p.open ? (
            <div className="min-h-0 flex-1 overflow-y-auto border-t border-[var(--bone-6)]">
              {termTab === 'terminal' ? (
                commands.length === 0 ? (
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
                )
              ) : sessionJobs.length === 0 ? (
                <p className="px-3 py-2.5 text-[12px] leading-relaxed text-[var(--bone-35)]">
                  No background jobs in this chat — commands started with <span className="font-mono">background: true</span> show up here while they belong to this session.
                </p>
              ) : (
                <div className="flex flex-col gap-0.5 px-2.5 py-1.5">
                  {sessionJobs.map((j) => {
                    const open = !!openJobs[j.id]
                    return (
                      <div key={j.id}>
                        <div className="flex min-w-0 items-center gap-1.5 py-0.5">
                          <span
                            aria-hidden="true"
                            className={cn(
                              'h-[6px] w-[6px] shrink-0 rounded-full',
                              j.status === 'running' ? 'animate-pulse bg-emerald-400' : 'bg-[var(--bone-15)]',
                            )}
                          />
                          <button
                            type="button"
                            onClick={() => setOpenJobs((s) => ({ ...s, [j.id]: !s[j.id] }))}
                            className="min-w-0 flex-1 truncate text-left font-mono text-[12px] text-[var(--bone-85)] transition-colors hover:text-[var(--bone-100)]"
                            title={j.command}
                          >
                            $ {j.command}
                          </button>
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
                        {open ? (
                          <div className="mb-1 ml-3 rounded-[8px] bg-[var(--bone-3)] px-2 py-1.5">
                            {j.workdir ? (
                              <p className="mb-1 truncate font-mono text-[11px] text-[var(--bone-35)]">{j.workdir}</p>
                            ) : null}
                            {j.tail ? (
                              <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] leading-[17px] text-[var(--bone-70)]">
                                {j.tail}
                              </pre>
                            ) : (
                              <p className="text-[11.5px] text-[var(--bone-30)]">No log output yet.</p>
                            )}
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

  // Stacked under the workspace column: Plan & Tasks first, Terminal at the bottom.
  return (
    <div ref={rootRef} className="flex shrink-0 flex-col">
      {handleGutter('plan')}
      {renderPlanPanel(dock.plan)}
      {handleGutter('terminal')}
      {renderTerminalPanel(dock.terminal)}
    </div>
  )
}
