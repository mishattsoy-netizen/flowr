'use client'

import { Tooltip } from '@/components/layout/Tooltip'
import { useEffect, Fragment, useRef, useState, type ReactNode } from 'react'
import {
  Brain,
  CheckCircle2,
  ChevronRight,
  Circle,
  CircleDot,
  FileText,
  Globe,
  Lightbulb,
  ListChecks,
  ListTodo,
  MessageCircleQuestion,
  MessageSquare,
  MinusCircle,
  Terminal,
  Trash2,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatTokens } from '@/lib/chat/meter'
import type { UiToolCall } from '@/data/chatStore'
import { phaseStatus, planAllSteps, planCounts, stepIsComplete, type PlanState, type PlanStep, type PlanStepStatus } from '@/lib/agent/plan'
import {
  brainPillsFor,
  parseChatResults,
  parseNoteResult,
  parseSearchResults,
  parseWebProvider,
  parseVaultRefs,
  showsRawData,
  parseShellResult,
  taskPillsFor,
  toolArgHint,
  toolKind,
  toolTitle,
  type ToolKind,
} from '@/lib/agent/toolLabels'
import { isDeleteRequestTool } from '@/lib/chat/toolCards'
import { VaultRefPill } from './VaultRefPill'
import { StepText } from './StepText'
import { openUrlInBrowserPane } from '@/lib/openTargets'
import { usePaneStore } from '@/data/paneStore'
import { FileDiff } from 'lucide-react'
import { parseDeleteConfirmation, type DeleteItem } from './DeleteConfirmCard'

const KIND_ICON: Record<ToolKind, LucideIcon> = {
  web: Globe,
  note: FileText,
  task: ListTodo,
  brain: Brain,
  command: Terminal,
  delete: Trash2,
  chat: MessageSquare,
  question: MessageCircleQuestion,
  plan: ListChecks,
  other: Wrench,
}

const PLAN_STATUS_ICON: Record<PlanStepStatus, LucideIcon> = {
  done: CheckCircle2,
  in_progress: CircleDot,
  pending: Circle,
  skipped: MinusCircle,
}

const PLAN_STATUS_ICON_CLASS: Record<PlanStepStatus, string> = {
  done: 'text-[var(--bone-100)] opacity-35',
  in_progress: 'text-[var(--brand-blue)]',
  pending: 'text-[var(--bone-100)] opacity-20',
  skipped: 'text-[var(--bone-100)] opacity-25',
}

const PLAN_STATUS_TEXT_CLASS: Record<PlanStepStatus, string> = {
  done: 'text-[var(--bone-60)]',
  in_progress: 'font-medium text-[var(--bone-90)]',
  pending: 'text-[var(--bone-70)]',
  skipped: 'text-[var(--bone-35)] line-through',
}

/** Chip label for the plan (matches the "Questions answered · 1 answer" compact chip family). */
export function planChipLabel(plan: PlanState): string {
  const counts = planCounts(plan)
  if (counts.finished >= counts.total) {
    const steps = `${counts.total} step${counts.total === 1 ? '' : 's'}`
    return `Plan completed · ${steps}${counts.skipped ? ` · ${counts.skipped} skipped` : ''}`
  }
  return `Plan · ${counts.finished} of ${counts.total} steps`
}

type PlanVariant = 'chat' | 'dock'

/**
 * Size tokens for the plan checklist. `dock` is the same unfolded-chip layout scaled up a bit
 * (and it also shows the optional per-step / per-substep descriptions).
 */
const PLAN_SIZES: Record<
  PlanVariant,
  {
    phaseTitle: string
    phaseCount: string
    phaseIconBox: string
    phaseIcon: string
    phaseHeadLine: string
    step: string
    stepSmall: string
    stepIconBox: string
    stepIcon: string
    stepIconBoxSmall: string
    stepIconSmall: string
    stepDesc: string
    stepDescSmall: string
    phasesGap: string
    phaseGap: string
    stepsGap: string
    substepsGap: string
    substepWrap: string
    phaseStepsIndent: string
    explanation: string
  }
> = {
  chat: {
    phaseTitle: 'text-[13.5px] font-semibold leading-[19px]',
    phaseCount: 'text-[11.5px] leading-[19px]',
    phaseIconBox: 'h-[19px] w-[15px]',
    phaseIcon: 'h-[15px] w-[15px]',
    phaseHeadLine: 'h-[19px]',
    step: 'text-[13.5px] leading-[19px]',
    stepSmall: 'text-[13px] leading-[18px]',
    stepIconBox: 'h-[19px] w-[15px]',
    stepIcon: 'h-[15px] w-[15px]',
    stepIconBoxSmall: 'h-[18px] w-[13px]',
    stepIconSmall: 'h-[13px] w-[13px]',
    stepDesc: 'text-[12px] leading-[16px]',
    stepDescSmall: 'text-[11.5px] leading-[15px]',
    phasesGap: 'gap-[8px]',
    phaseGap: 'gap-[5px]',
    stepsGap: 'gap-[5px]',
    substepsGap: 'gap-[3px]',
    substepWrap: 'ml-[15px] mt-[4px] border-l border-[var(--bone-6)] pl-[8px]',
    phaseStepsIndent: 'pl-[22px]',
    explanation: 'mt-1.5 pl-[23px] text-[12.5px] leading-[18px]',
  },
  dock: {
    phaseTitle: 'text-[15px] font-semibold leading-[21px]',
    phaseCount: 'text-[12.5px] leading-[21px]',
    phaseIconBox: 'h-[21px] w-[17px]',
    phaseIcon: 'h-[17px] w-[17px]',
    phaseHeadLine: 'h-[21px]',
    step: 'text-[15px] leading-[21px]',
    stepSmall: 'text-[14px] leading-[19px]',
    stepIconBox: 'h-[21px] w-[17px]',
    stepIcon: 'h-[17px] w-[17px]',
    stepIconBoxSmall: 'h-[19px] w-[15px]',
    stepIconSmall: 'h-[14px] w-[14px]',
    stepDesc: 'text-[12.5px] leading-[17px]',
    stepDescSmall: 'text-[12px] leading-[16px]',
    phasesGap: 'gap-[11px]',
    phaseGap: 'gap-[6px]',
    stepsGap: 'gap-[6px]',
    substepsGap: 'gap-[4px]',
    substepWrap: 'ml-[17px] mt-[5px] border-l border-[var(--bone-6)] pl-[10px]',
    phaseStepsIndent: 'pl-[26px]',
    explanation: 'mt-2 pl-[27px] text-[13.5px] leading-[20px]',
  },
}

/**
 * One checklist row: the status icon sits in a fixed line box so it is vertically centered with the
 * FIRST line of the text (wrapped lines flow underneath) at every size. Optional description renders
 * under the text (dock variant only).
 */
function PlanRow({
  status,
  text,
  small,
  variant,
  description,
}: {
  status: PlanStepStatus
  text: string
  small?: boolean
  variant: PlanVariant
  description?: string
}) {
  const Icon = PLAN_STATUS_ICON[status] ?? Circle
  const z = PLAN_SIZES[variant]
  return (
    <div className="flex items-start gap-2">
      <span className={cn('flex shrink-0 items-center justify-center', small ? z.stepIconBoxSmall : z.stepIconBox)}>
        <Icon className={cn(small ? z.stepIconSmall : z.stepIcon, PLAN_STATUS_ICON_CLASS[status])} strokeWidth={2} />
      </span>
      <div className="min-w-0 flex-1">
        <span className={cn('block break-words', small ? z.stepSmall : z.step, PLAN_STATUS_TEXT_CLASS[status])}>{text}</span>
        {variant === 'dock' && description ? (
          <span className={cn('mt-[1px] block break-words text-[var(--bone-35)]', small ? z.stepDescSmall : z.stepDesc)}>
            {description}
          </span>
        ) : null}
      </div>
    </div>
  )
}

function PlanStepRows({ steps, indentClass, variant }: { steps: PlanStep[]; indentClass?: string; variant: PlanVariant }) {
  const z = PLAN_SIZES[variant]
  return (
    <div className={cn('flex flex-col', z.stepsGap, indentClass)}>
      {steps.map((s, i) => (
        <div key={i} className="flex flex-col">
          <PlanRow status={s.status} text={s.step} variant={variant} description={s.description} />
          {s.substeps?.length ? (
            <div className={cn('flex flex-col', z.substepsGap, z.substepWrap)}>
              {s.substeps.map((sub, k) => (
                <PlanRow key={k} status={sub.status} text={sub.step} small variant={variant} description={sub.description} />
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  )
}

/**
 * The unfolded plan checklist (phases → steps → substeps). Shared by the in-chat `PlanBlock`
 * (`variant="chat"`) and the Code-mode dock (`variant="dock"`: same layout, scaled up, with the
 * optional per-task descriptions shown).
 */
export function PlanBody({ plan, variant = 'chat' }: { plan: PlanState; variant?: PlanVariant }) {
  const [closedPhases, setClosedPhases] = useState<Record<number, boolean>>({})
  const z = PLAN_SIZES[variant]
  return (
    <>
      {plan.phases?.length ? (
        <div className={cn('flex flex-col', z.phasesGap)}>
          {plan.phases.map((phase, pi) => {
            const st = phaseStatus(phase)
            const closed = !!closedPhases[pi]
            const doneCount = phase.steps.filter((s) => stepIsComplete(s)).length
            const PhaseIcon = PLAN_STATUS_ICON[st] ?? Circle
            return (
              <div key={pi} className={cn('flex flex-col', z.phaseGap)}>
                <button
                  type="button"
                  aria-expanded={!closed}
                  onClick={() => setClosedPhases((m) => ({ ...m, [pi]: !m[pi] }))}
                  className="flex w-full items-start gap-2 text-left"
                >
                  <span className={cn('flex shrink-0 items-center justify-center', z.phaseIconBox)}>
                    <PhaseIcon className={cn(z.phaseIcon, PLAN_STATUS_ICON_CLASS[st])} strokeWidth={2} />
                  </span>
                  <span
                    className={cn(
                      'min-w-0 flex-1 break-words',
                      z.phaseTitle,
                      st === 'done' ? 'text-[var(--bone-60)]' : 'text-[var(--bone-90)]',
                    )}
                  >
                    {phase.phase}
                  </span>
                  <span className={cn('shrink-0 tabular-nums text-[var(--bone-35)]', z.phaseCount)}>
                    {doneCount}/{phase.steps.length}
                  </span>
                  <span className={cn('flex shrink-0 items-center', z.phaseHeadLine)}>
                    <ChevronRight
                      className={cn('h-3.5 w-3.5 text-[var(--bone-100)] opacity-35 transition-transform', !closed && 'rotate-90')}
                      strokeWidth={2}
                    />
                  </span>
                </button>
                {!closed ? <PlanStepRows steps={phase.steps} indentClass={z.phaseStepsIndent} variant={variant} /> : null}
              </div>
            )
          })}
        </div>
      ) : (
        <PlanStepRows steps={plan.steps ?? []} variant={variant} />
      )}
      {plan.explanation ? (
        <p className={cn('text-[var(--bone-35)]', z.explanation)}>{plan.explanation}</p>
      ) : null}
    </>
  )
}

/**
 * Plan checklist (Slice 5m.6 + hierarchical plans) — same compact-chip vocabulary as "Questions
 * answered": a `chip-compact` summary that expands into a card. Supports phases (milestones) with
 * steps and optional substeps, collapsible phase headers, and a small change note under the chip.
 * Expanded while the reply streams; tucked to the chip alone once it settles — click to reopen.
 */
export function PlanBlock({ plan, streaming }: { plan: PlanState; streaming?: boolean }) {
  const [open, setOpen] = useState(!!streaming)
  const touched = useRef(false)
  const wasStreaming = useRef(!!streaming)
  useEffect(() => {
    if (wasStreaming.current && !streaming && !touched.current) setOpen(false)
    wasStreaming.current = !!streaming
  }, [streaming])

  if (!planAllSteps(plan).length) return null
  const counts = planCounts(plan)
  const allFinished = counts.finished >= counts.total
  const label = planChipLabel(plan)
  const Icon = allFinished ? CheckCircle2 : ListChecks
  const toggle = () => {
    touched.current = true
    setOpen((v) => !v)
  }

  return (
    <div className="mb-1.5 flex max-w-full flex-col items-start gap-1.5">
      <button type="button" aria-expanded={open} onClick={toggle} className="chip-compact chip-compact-interactive pr-2.5">
        <span className="chip-compact-icon">
          <Icon className="h-3.5 w-3.5" strokeWidth={2} />
        </span>
        <span className="chip-compact-label">{label}</span>
        <ChevronRight
          className={cn('h-3.5 w-3.5 shrink-0 text-[var(--bone-100)] opacity-35 transition-transform', open && 'rotate-90')}
          strokeWidth={2}
        />
      </button>
      {plan.change ? (
        <p className="max-w-full break-words text-[12px] leading-[16px] text-[var(--bone-35)]">
          <span aria-hidden="true">↳ </span>
          {plan.change}
        </p>
      ) : null}
      {open ? (
        <div className="w-full max-w-[480px] rounded-[10px] border border-[var(--bone-6)] bg-[var(--surface-card)] px-3 py-2.5">
          <PlanBody plan={plan} variant="chat" />
        </div>
      ) : null}
    </div>
  )
}

/** Shimmer status text — a highlight sweeps across the text (mask overlay, never a box). */
export function StatusText({ label, className, settled }: { label: string; className?: string; settled?: boolean }) {
  const shown = label.replace(/(?:…|\.{3})/g, '').replace(/\s{2,}/g, ' ').trim()
  return (
    <span
      data-text={shown}
      className={cn(
        settled
          ? 'inline-block whitespace-nowrap text-[14px] font-medium leading-[20px] text-[var(--bone-60)]'
          : 'shimmer-text text-[14px] font-medium leading-[20px]',
        className,
      )}
    >
      {shown}
    </span>
  )
}

function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

/** Live elapsed timer shown next to a status while the model works (or frozen when finished). */
export function ElapsedTimer({ startedAt, frozenMs }: { startedAt?: number; frozenMs?: number }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (frozenMs !== undefined || !startedAt) return
    const tick = () => setSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [startedAt, frozenMs])
  if (frozenMs === undefined && !startedAt) return null
  const text = frozenMs !== undefined ? formatElapsed(frozenMs) : formatElapsed(seconds * 1000)
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap text-[13px] leading-none tabular-nums text-[var(--bone-35)]">
      {text}
    </span>
  )
}

/** Three orange dots (AI accent) shown before the status while a turn is live. */
export function StatusDots() {
  return (
    <span className="status-dots" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  )
}

/** Minimum time a narration stays readable in the status row before another status replaces it. */
export const NARRATION_HOLD_MS = 1000
/** Minimum time any status/narration label stays readable before another replaces it. */
export const STATUS_HOLD_MS = 850
/** Fast replies skip the first live label so it never flashes for a fraction of a second. */
export const FIRST_STATUS_DELAY_MS = 300

/** Milliseconds the first live label still needs to wait (0 when the label is already old enough). */
export function firstStatusDelayRemaining(
  statusStartedAt: number | undefined,
  now = Date.now(),
  delay = FIRST_STATUS_DELAY_MS,
): number {
  if (!statusStartedAt) return delay
  return Math.max(0, delay - Math.max(0, now - statusStartedAt))
}

interface StatusView {
  text: string
}

/**
 * Keeps a status label readable: fast tool/status changes are held for at least `holdMs` so they
 * don't flicker past, and only the latest queued label is shown when the hold expires.
 */
function useStatusView(label: string, holdMs: number): string {
  const [view, setView] = useState(label)
  const shownRef = useRef<{ text: string; since: number } | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestRef = useRef(label)
  latestRef.current = label

  useEffect(() => {
    const now = Date.now()
    const cur = shownRef.current
    if (cur && cur.text === label) {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      return
    }
    const apply = (next: string) => {
      shownRef.current = { text: next, since: Date.now() }
      setView(next)
    }
    const elapsed = cur ? now - cur.since : Number.POSITIVE_INFINITY
    if (cur && elapsed < holdMs) {
      if (!timerRef.current) {
        timerRef.current = setTimeout(() => {
          timerRef.current = null
          const next = latestRef.current
          if (shownRef.current?.text === next) return
          shownRef.current = { text: next, since: Date.now() }
          setView(next)
        }, Math.max(0, holdMs - elapsed))
      }
      return
    }
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    apply(label)
  }, [label, holdMs])

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current)
  }, [])

  return view
}

function progressFill(
  progress: boolean | undefined,
  pct: number | null | undefined,
  current: string,
  startedAt?: number,
  statusStartedAt?: number,
): number {
  if (!progress) return 0
  if (typeof pct === 'number') return Math.max(0, Math.min(100, pct))
  const start = statusStartedAt ?? startedAt ?? Date.now()
  const expected = current.startsWith('Loading') ? 20_000 : current.startsWith('Processing') ? 35_000 : 12_000
  const t = Math.max(0, Date.now() - start)
  return Math.min(94, Math.max(0, 94 * (1 - Math.exp((-1.7 * t) / expected))))
}

/**
 * One-line status row: orange loader dots (live) + label + timer + optional trailing control
 * (arrow), vertically centered. Label→timer gap 6px, timer→arrow 8px. In `settled` mode the
 * dots shrink/fade out and the label crossfades into the dim final summary while timer freezes.
 */
/** Live fresh-token counter: visible while streaming, collapses smoothly away once settled. */
function LiveTokenCount({ tokens, visible }: { tokens?: number; visible: boolean }) {
  const show = visible && typeof tokens === 'number' && tokens > 0
  return (
    <span
      aria-hidden={!show}
      className="inline-flex shrink-0 items-center overflow-hidden"
      style={{
        maxWidth: show ? 140 : 0,
        marginLeft: show ? 8 : 0,
        opacity: show ? 1 : 0,
        transition:
          'max-width 280ms cubic-bezier(0.2,0.7,0.2,1), margin-left 280ms cubic-bezier(0.2,0.7,0.2,1), opacity 220ms ease',
      }}
    >
      <span
        data-live-tokens={tokens ?? 0}
        className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] leading-none tabular-nums text-[var(--bone-35)]"
      >
        <span aria-hidden="true" className="text-[var(--bone-15)]">
          ·
        </span>
        {formatTokens(tokens ?? 0)} tokens
      </span>
    </span>
  )
}

export function StatusLine({
  label,
  progress,
  startedAt,
  statusStartedAt,
  pct,
  trailing,
  settled,
  frozenMs,
  showTimer,
  tokens,
  holdMs = STATUS_HOLD_MS,
}: {
  label: string
  progress?: boolean
  startedAt?: number
  statusStartedAt?: number
  pct?: number | null
  trailing?: ReactNode
  /** Fresh tokens accumulated so far in this reply (live counter; hides smoothly on settle). */
  tokens?: number
  /** Finished state: no shimmer/dots, label is final and dimmed, timer shows frozenMs when provided. */
  settled?: boolean
  frozenMs?: number
  /** Override whether the timer is shown (finalStatus rows show it; fallback "Worked for Xs" hides it). */
  showTimer?: boolean
  holdMs?: number
}) {
  const held = useStatusView(label, holdMs)
  const current = settled ? label : held
  const hasLabel = current.trim().length > 0
  const timerVisible = showTimer ?? !!startedAt

  // Progress fill only applies to the live blocking wait (local loading / prompt processing).
  const [fill, setFill] = useState(() => progressFill(!settled && progress, pct, current, startedAt, statusStartedAt))
  useEffect(() => {
    if (settled || !progress) {
      setFill(0)
      return
    }
    if (typeof pct === 'number') {
      setFill(Math.max(0, Math.min(100, pct)))
      return
    }
    const tick = () => setFill(progressFill(true, null, current, startedAt, statusStartedAt))
    tick()
    const timer = setInterval(tick, 200)
    return () => clearInterval(timer)
  }, [settled, progress, pct, current, startedAt, statusStartedAt])

  return (
    <span className="inline-flex min-w-0 max-w-full flex-col gap-1 text-left">
      <span className="flex h-5 min-w-0 max-w-full items-center">
        <span
          className="inline-flex shrink-0 items-center overflow-hidden"
          style={{
            width: !settled ? 18 : 0,
            marginRight: !settled ? 8 : 0,
            opacity: !settled ? 1 : 0,
            transition: 'width 280ms cubic-bezier(0.2,0.7,0.2,1), margin-right 280ms cubic-bezier(0.2,0.7,0.2,1), opacity 220ms ease',
          }}
          aria-hidden="true"
        >
          <StatusDots />
        </span>
        {hasLabel ? (
          <span className="flex min-w-0 items-center">
            <span className="relative flex min-w-0 items-center overflow-hidden">
              <span key={current} className="inline-flex min-w-0 max-w-full">
                <StatusText label={current} className="block truncate whitespace-nowrap" settled={settled} />
              </span>
            </span>
            {timerVisible ? (
              <span className="ml-1.5 flex shrink-0 items-center">
                {settled && frozenMs !== undefined ? (
                  <ElapsedTimer frozenMs={frozenMs} />
                ) : (
                  <ElapsedTimer startedAt={startedAt} />
                )}
              </span>
            ) : null}
          </span>
        ) : null}
        <LiveTokenCount tokens={tokens} visible={!settled} />
        {trailing ? (
          <span className="ml-2 flex shrink-0 items-center">{trailing}</span>
        ) : null}
      </span>
      {!settled && progress && hasLabel ? (
        <span className="block h-[2px] w-full min-w-[240px] overflow-hidden rounded-full bg-[var(--bone-10)]">
          <span
            className="block h-full rounded-full bg-[var(--brand-blue)] transition-[width] duration-200 ease-out"
            style={{ width: `${fill}%` }}
          />
        </span>
      ) : null}
    </span>
  )
}

/** Collapsed arrow points right, expanded points down. */
function Arrow({ open, className }: { open: boolean; className?: string }) {
  return (
    <ChevronRight
      className={cn(
        'h-4 w-4 shrink-0 text-[var(--bone-100)] opacity-60 transition-transform duration-200 ease-out',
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

function RawData({ args, detail }: { args: unknown; detail?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-fit items-center gap-1 py-0.5 text-[13px] text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
      >
        Raw data
        <Arrow open={open} className="h-3 w-3" />
      </button>
      <Collapse open={open}>
        <div className="space-y-2 pt-1.5">
          <div>
            <div className="mb-1 text-[12.5px] text-[var(--bone-35)]">Arguments</div>
            <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--bone-3)] p-2 font-mono text-[12px] leading-relaxed text-[var(--bone-60)]">
              {prettyJson(args)}
            </pre>
          </div>
          {detail ? (
            <div>
              <div className="mb-1 text-[12.5px] text-[var(--bone-35)]">Result</div>
              <pre className="max-h-[200px] overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--bone-3)] p-2 font-mono text-[12px] leading-relaxed text-[var(--bone-60)]">
                {detail}
              </pre>
            </div>
          ) : null}
        </div>
      </Collapse>
    </div>
  )
}

/** Full output of a step whose transcript `detail` was clipped — fetched from the cache file. */
export function FullOutput({ detailRef }: { detailRef: string }) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const toggle = async () => {
    if (open) {
      setOpen(false)
      return
    }
    setOpen(true)
    if (text !== null || loading) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/ai/chat/tool-detail?ref=${encodeURIComponent(detailRef)}`)
      const j = (await res.json()) as { detail?: unknown; error?: unknown }
      if (!res.ok || typeof j.detail !== 'string') throw new Error(typeof j.error === 'string' ? j.error : 'No output found.')
      setText(j.detail)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the output.')
    } finally {
      setLoading(false)
    }
  }
  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          void toggle()
        }}
        className="flex w-fit items-center gap-1 py-0.5 text-[13px] text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
      >
        Full output
        <Arrow open={open} className="h-3 w-3" />
      </button>
      <Collapse open={open}>
        {loading ? (
          <div className="pt-1.5 text-[13px] text-[var(--bone-60)]">Loading…</div>
        ) : error ? (
          <div className="pt-1.5 text-[13px] text-danger">{error}</div>
        ) : text ? (
          <pre className="mt-1.5 max-h-[320px] overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--bone-3)] p-2 font-mono text-[12px] leading-relaxed text-[var(--bone-70)]">
            {text}
          </pre>
        ) : null}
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
  const text = tool.detail ?? tool.summary ?? ''

  const results = tool.name === 'web_search' && tool.detail ? parseSearchResults(tool.detail) : []
  const webProvider = !running && (tool.name === 'web_search' || tool.name === 'web_extract') ? parseWebProvider(text) : null
  const pills = !running ? taskPillsFor(tool.name, tool.args, text) : []
  const singleTask = (tool.name === 'create_task' || tool.name === 'update_task' || tool.name === 'update_tasks') && pills.length === 1
  const taskList = tool.name === 'list_tasks' || tool.name === 'update_tasks'
  const multiTaskPills = taskList && pills.length > 1
  const noteRef = !running && (tool.name === 'create_content' || tool.name === 'update_content') ? parseNoteResult(text) : null
  const brainRefs = !running ? brainPillsFor(tool.name, tool.args, text) : []
  const chatRefs = !running && tool.name === 'read_chat' ? parseChatResults(text) : []
  const chatRef = chatRefs[0] ?? null
  const isDeleteTool =
    isDeleteRequestTool(tool.name) || tool.name === 'delete_confirmed' || tool.name === 'delete_completed'
  const deleteItems: DeleteItem[] = isDeleteTool ? parseDeleteConfirmation(text) : []
  const singleDelete = isDeleteTool && deleteItems.length === 1 ? deleteItems[0] : null
  const isDelete = isDeleteRequestTool(tool.name)
  const hintShownByPill =
    singleTask ||
    brainRefs.length > 0 ||
    (pills.length > 0 && (taskList || tool.name === 'create_task' || tool.name === 'update_task'))
  const showHint =
    !!hint &&
    !hintShownByPill &&
    deleteItems.length === 0 &&
    !(chatRef && hint.toLowerCase() === chatRef.title.toLowerCase()) &&
    !(noteRef && (tool.name === 'create_content' || hint.toLowerCase() === noteRef.title.toLowerCase()))
  const vaultRefs =
    !running &&
    (tool.name === 'list_content' ||
      tool.name === 'search_content' ||
      tool.name === 'list_chats' ||
      tool.name === 'search_chats') &&
    tool.detail
      ? parseVaultRefs(tool.detail)
      : []
  const shell = !running && tool.name === 'run_command' ? parseShellResult(text) : null
  const diffPath =
    tool.name === 'write_file' || tool.name === 'edit_file'
      ? String(((tool.args ?? {}) as Record<string, unknown>).path ?? '')
      : ''
  const shellArgs =
    tool.name === 'run_command' && tool.args && typeof tool.args === 'object' ? (tool.args as Record<string, unknown>) : null
  const shellDescription = typeof shellArgs?.description === 'string' ? shellArgs.description.trim() : ''
  const shellCommand = typeof shellArgs?.command === 'string' ? shellArgs.command.trim() : ''

  const showGenericText =
    !failed &&
    !multiTaskPills &&
    vaultRefs.length === 0 &&
    tool.name !== 'web_search' &&
    tool.name !== 'web_extract' &&
    !isDelete &&
    deleteItems.length === 0 &&
    !singleTask &&
    !noteRef &&
    brainRefs.length === 0 &&
    !chatRef &&
    tool.name !== 'ask_user'

  return (
    <div className={cn(!first && 'border-t border-[var(--bone-6)]')}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setOpen((v) => !v)
          }
        }}
        className="flex w-full items-start gap-2 px-3.5 py-2.5 text-left"
      >
        <Icon
          className={cn('mt-[2.5px] h-4 w-4 shrink-0', failed ? 'text-danger' : 'text-[var(--bone-100)] opacity-35')}
          strokeWidth={2}
        />
        {running ? (
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
            <StatusText label={hint ? `${title} ${hint}` : title} />
            <Arrow open={open} />
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className={cn('text-[14px] font-medium', failed ? 'text-danger' : 'text-[var(--bone-90)]')}>{title}</span>
            {tool.retry ? (
              <span
                title="The model retried this call after the previous attempt failed"
                className="inline-flex h-[21px] shrink-0 items-center rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-medium leading-none text-[var(--bone-60)]"
              >
                retry
              </span>
            ) : null}
            {webProvider ? (
              <Tooltip content={`Web provider: ${webProvider.label}`} delay={400}>
                <span className="inline-flex h-[21px] shrink-0 items-center rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-medium leading-none text-[var(--bone-70)]">
                  {webProvider.label}
                </span>
              </Tooltip>
            ) : null}
            {showHint ? <StepText text={hint} className="min-w-0 text-[14px] text-[var(--bone-60)]" /> : null}
            {!running && (tool.name === 'write_file' || tool.name === 'edit_file') && diffPath ? (
              <button
                type="button"
                title="Open the diff in the side pane"
                onClick={(e) => {
                  e.stopPropagation()
                  usePaneStore.getState().openTarget({ kind: 'diff', path: diffPath }, { keep: true })
                }}
                className="inline-flex h-[21px] shrink-0 items-center gap-1 rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-medium leading-none text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
              >
                <FileDiff className="h-3 w-3" strokeWidth={2} />
                Diff
              </button>
            ) : null}
            {singleTask ? <VaultRefPill kind="task" title={pills[0].title} status={pills[0].status} /> : null}
            {noteRef ? <VaultRefPill kind="note" title={noteRef.title} path={noteRef.path} /> : null}
            {brainRefs.map((r, i) => (
              <VaultRefPill key={`${r.title}-${i}`} kind="brain" title={r.title} path={r.path} />
            ))}
            {singleDelete ? (
              <VaultRefPill
                kind={singleDelete.kind === 'memory' ? 'brain' : singleDelete.kind === 'page' ? 'note' : singleDelete.kind}
                title={singleDelete.title}
                path={singleDelete.path}
                status={singleDelete.status}
                interactive={false}
              />
            ) : null}
            {chatRef
              ? chatRefs.slice(0, 5).map((r, i) => (
                  <VaultRefPill key={`${r.path}-${i}`} kind="chat" title={r.title} path={r.path} />
                ))
              : null}
            {chatRefs.length > 5 ? (
              <span className="text-[13px] text-[var(--bone-35)]">+{chatRefs.length - 5}</span>
            ) : null}
            <Arrow open={open} />
          </span>
        )}
      </div>
      <Collapse open={open}>
        <div className="pl-[38px] pr-3 pb-2.5">
          {tool.name === 'run_command' && (shellDescription || shellCommand) ? (
            <div className="mb-2 space-y-1.5">
              {shellDescription ? (
                <p className="text-[13px] leading-relaxed text-[var(--bone-70)]">{shellDescription}</p>
              ) : null}
              {shellCommand ? (
                <pre className="max-h-[80px] overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--bone-3)] px-2.5 py-1.5 font-mono text-[12px] leading-relaxed text-[var(--bone-60)]">
                  {shellCommand}
                </pre>
              ) : null}
            </div>
          ) : null}
          {failed ? (
            <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-[var(--bone-70)]">
              {shell?.error || tool.detail || tool.summary || 'The tool call failed.'}
            </p>
          ) : deleteItems.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {deleteItems.map((it) => (
                <VaultRefPill
                  key={`${it.kind}:${it.id}`}
                  kind={it.kind === 'memory' ? 'brain' : it.kind === 'page' ? 'note' : it.kind}
                  title={it.title}
                  path={it.path}
                  status={it.status}
                  interactive={false}
                />
              ))}
            </div>
          ) : multiTaskPills ? (
            <div className="flex flex-wrap gap-1.5">
              {pills.slice(0, 40).map((p, i) => (
                <VaultRefPill key={i} kind="task" title={p.title} status={p.status} />
              ))}
              {pills.length > 40 ? (
                <span className="self-center text-[13px] text-[var(--bone-35)]">and {pills.length - 40} more</span>
              ) : null}
            </div>
          ) : vaultRefs.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              {vaultRefs.slice(0, 20).map((r, i) => (
                <span key={i} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <VaultRefPill kind={r.kind} title={r.title} path={r.path} />
                  {r.snippet ? <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--bone-60)]">{r.snippet}</span> : null}
                </span>
              ))}
              {vaultRefs.length > 20 ? (
                <span className="text-[13px] text-[var(--bone-35)]">and {vaultRefs.length - 20} more</span>
              ) : null}
            </div>
          ) : tool.name === 'web_search' ? (
            results.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {results.slice(0, 10).map((r, i) => (
                  <div key={i} className="flex min-w-0 items-center gap-2">
                    <Tooltip content={r.title} delay={400}>
                      <span className="min-w-0 shrink truncate text-[13.5px] text-[var(--bone-90)]">{r.title}</span>
                    </Tooltip>
                    {r.url ? (
                      <Tooltip content={r.url} delay={400}>
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            e.stopPropagation()
                            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && openUrlInBrowserPane(r.url)) e.preventDefault()
                          }}
                          className="inline-flex h-[22px] max-w-[45%] shrink-0 items-center rounded-full bg-[var(--bone-6)] px-2 text-[12px] font-medium text-[var(--bone-60)] no-underline transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                        >
                          <span className="truncate">{r.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</span>
                        </a>
                      </Tooltip>
                    ) : null}
                  </div>
                ))}
                {results.length > 10 ? (
                  <span className="text-[13px] text-[var(--bone-35)]">and {results.length - 10} more</span>
                ) : null}
              </div>
            ) : (
              <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-[var(--bone-70)]">
                {tool.summary || 'No results.'}
              </p>
            )
          ) : tool.name === 'web_extract' ? (
            <p className="max-h-[200px] overflow-auto whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-[var(--bone-70)]">
              {tool.detail || tool.summary || 'No text extracted.'}
            </p>
          ) : isDelete ? (
            <p className="text-[13.5px] leading-relaxed text-[var(--bone-70)]">Confirmation card shown in the chat.</p>
          ) : tool.name === 'ask_user' ? (
            <p className="text-[13.5px] leading-relaxed text-[var(--bone-70)]">Question card shown in the chat.</p>
          ) : shell ? (
            <div className="space-y-2">
              <p className="text-[12.5px] font-normal text-[var(--bone-60)]">
                {shell.timedOut
                  ? 'Timed out — command was stopped.'
                  : shell.exitCode === 0
                    ? 'Exited with code 0'
                    : `Exited with code ${shell.exitCode ?? '—'}`}
                {shell.truncated ? ' · output truncated' : ''}
              </p>
              {(shell.stdout || shell.stderr).trim() ? (
                <pre className="max-h-[200px] overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--bone-3)] px-2.5 py-2 font-mono text-[12px] leading-relaxed text-[var(--bone-70)]">
                  {[shell.stdout, shell.stderr].filter((s) => s.trim()).join(shell.stdout && shell.stderr ? '\n' : '')}
                </pre>
              ) : (
                <p className="text-[13px] text-[var(--bone-60)]">No output.</p>
              )}
            </div>
          ) : showGenericText ? (
            <StepText text={tool.detail || tool.summary || (taskList ? 'No tasks.' : 'Done.')} />
          ) : null}
          {showsRawData(tool.name) ? <RawData args={tool.args} detail={tool.detail} /> : null}
          {tool.detailRef && !running ? <FullOutput detailRef={tool.detailRef} /> : null}
        </div>
      </Collapse>
    </div>
  )
}

function ReasoningStep({ text, first }: { text: string; first: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={cn(!first && 'border-t border-[var(--bone-6)]')}>
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-start gap-2 px-3.5 py-2.5 text-left">
        <Lightbulb className="mt-[2.5px] h-4 w-4 shrink-0 text-[var(--bone-100)] opacity-35" strokeWidth={2} />
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5">
          <span className="text-[14px] font-medium text-[var(--bone-90)]">Thought process</span>
          <Arrow open={open} />
        </span>
      </button>
      <Collapse open={open}>
        <div className="max-h-[200px] overflow-auto whitespace-pre-wrap break-words pl-[38px] pr-3 pb-2.5 text-[13.5px] leading-relaxed text-[var(--bone-70)]">
          {text}
        </div>
      </Collapse>
    </div>
  )
}

interface StepsBlockProps {
  reasoning?: string
  /** Task plan recorded by update_plan (Slice 5m.6) — rendered above the process steps. */
  plan?: PlanState | null
  tools: UiToolCall[]
  streaming?: boolean
  /** Live status label from the server while streaming (falls back to tool state). */
  status?: string | null
  /** True when the current status is a blocking wait (shows a progress bar). */
  progress?: boolean
  /** Real progress 0..100 for the blocking status, when available. */
  progressPct?: number | null
  /** Epoch ms when the reply started (drives the live elapsed timer). */
  startedAt?: number
  /** Epoch ms when the current status label began (keeps progress fill stable across remounts). */
  statusStartedAt?: number
  /** Total time the reply took (ms) — shown next to the final status / in "Worked for 12s". */
  durationMs?: number
  /** One-line final process summary (e.g. "Answered who Elon Musk is"); falls back to "Worked for Xs". */
  finalStatus?: string | null
  /** Fresh tokens so far (live counter in the status row; cached prompt tokens excluded). */
  tokens?: number
}

/**
 * All process steps for one reply (thinking + tool calls) tucked into one
 * quiet disclosure above the final answer.
 */
export function StepsBlock({
  reasoning,
  plan,
  tools,
  streaming,
  status,
  progress,
  progressPct,
  startedAt,
  statusStartedAt,
  durationMs,
  finalStatus,
  tokens,
}: StepsBlockProps) {
  const [openAll, setOpenAll] = useState(false)
  // Hold the FIRST live label for ~300ms: fast replies settle before it appears, so no label flash.
  const [firstLabelReady, setFirstLabelReady] = useState(() => !streaming)
  const firstLabelReleasedRef = useRef(!streaming)
  const firstLabelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!streaming) {
      if (firstLabelTimerRef.current) {
        clearTimeout(firstLabelTimerRef.current)
        firstLabelTimerRef.current = null
      }
      firstLabelReleasedRef.current = true
      setFirstLabelReady(true)
      return
    }
    if (firstLabelReleasedRef.current) return
    if (!(status ?? '').trim()) return
    const wait = firstStatusDelayRemaining(statusStartedAt)
    if (wait <= 0) {
      firstLabelReleasedRef.current = true
      setFirstLabelReady(true)
      return
    }
    if (firstLabelTimerRef.current) return
    firstLabelTimerRef.current = setTimeout(() => {
      firstLabelTimerRef.current = null
      firstLabelReleasedRef.current = true
      setFirstLabelReady(true)
    }, wait)
  }, [streaming, status, statusStartedAt])
  useEffect(
    () => () => {
      if (firstLabelTimerRef.current) clearTimeout(firstLabelTimerRef.current)
    },
    [],
  )
  const liveStatus = streaming && !firstLabelReady ? '' : (status ?? '')
  const total = tools.length + (reasoning ? 1 : 0)
  const hasDetails = total > 0
  const canOpen = hasDetails || !streaming
  // Before the first live status message arrives there is no arrow at all; once a status exists
  // (streaming) or the row is settled, the disclosure arrow is consistently available.
  const arrowVisible = canOpen && (!streaming || !!liveStatus.trim())
  // Live rows appear even without tools/reasoning (waiting loader → status → frozen final summary).
  if (!streaming && !hasDetails && !finalStatus && !plan) return null

  const hasDuration = typeof durationMs === 'number' && durationMs > 0
  const fallbackLabel = hasDuration ? `Worked for ${formatDuration(durationMs!)}` : `${total} ${total === 1 ? 'step' : 'steps'}`
  const settledLabel = finalStatus || fallbackLabel

  return (
    <div className="flex flex-col">
      {plan ? <PlanBlock plan={plan} streaming={streaming} /> : null}
      <button
        type="button"
        onClick={() => setOpenAll((v) => !v)}
        disabled={!arrowVisible}
        aria-expanded={arrowVisible ? openAll : undefined}
        className={cn(
          'flex min-h-8 w-fit max-w-full items-center py-0.5 text-left text-[14px] text-[var(--bone-60)] transition-colors',
          arrowVisible && 'hover:text-[var(--bone-100)]',
          !arrowVisible && 'cursor-default pointer-events-none',
        )}
      >
        <StatusLine
          label={streaming ? liveStatus : settledLabel}
          settled={!streaming}
          progress={streaming ? progress : false}
          pct={streaming && progress ? (progressPct ?? null) : null}
          startedAt={startedAt}
          statusStartedAt={statusStartedAt}
          frozenMs={!streaming && finalStatus && hasDuration ? durationMs : undefined}
          showTimer={!!streaming || (!!finalStatus && hasDuration)}
          tokens={tokens}
          trailing={arrowVisible ? <Arrow open={openAll} /> : undefined}
        />
      </button>

      {arrowVisible ? (
        <Collapse open={openAll}>
          <div className="mt-1 overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)]">
            {hasDetails ? (
              <>
                {reasoning ? <ReasoningStep text={reasoning} first /> : null}
                {(() => {
                  // Hop grouping: consecutive tools from one model step share a subtle header;
                  // parallel calls in the same hop sit under the same header. Legacy chats have no
                  // hop numbers and render as a flat list exactly as before.
                  let lastHop: number | null = null
                  return tools.map((t, i) => {
                    const hop = typeof t.hop === 'number' ? t.hop : null
                    const showHop = hop !== null && hop !== lastHop
                    if (hop !== null) lastHop = hop
                    return (
                      <Fragment key={`${t.id}-${i}`}>
                        {showHop ? (
                          <div className="flex items-center gap-2 border-t border-[var(--bone-6)] px-3.5 pb-0.5 pt-2 text-[11px] font-medium tracking-wide text-[var(--bone-40)]">
                            Step {hop}
                          </div>
                        ) : null}
                        <ToolStep tool={t} first={!reasoning && i === 0 && !showHop} />
                      </Fragment>
                    )
                  })
                })()}
              </>
            ) : (
              <div className="px-3 py-2 text-[13px] text-[var(--bone-60)]">Answered directly — no tool calls or thinking steps.</div>
            )}
          </div>
        </Collapse>
      ) : null}
    </div>
  )
}