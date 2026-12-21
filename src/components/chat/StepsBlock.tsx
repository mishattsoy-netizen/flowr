'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Brain,
  ChevronRight,
  FileText,
  Globe,
  Lightbulb,
  ListTodo,
  MessageCircleQuestion,
  MessageSquare,
  Terminal,
  Trash2,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { UiToolCall } from '@/data/chatStore'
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
  other: Wrench,
}

/** Shimmer status text — a highlight sweeps across the text (mask overlay, never a box). */
export function StatusText({ label, className }: { label: string; className?: string }) {
  return (
    <span data-text={label} className={cn('shimmer-text text-[14px] font-medium leading-[20px]', className)}>
      {label}
    </span>
  )
}

/** Live elapsed timer shown next to a status while the model works. */
export function ElapsedTimer({ startedAt }: { startedAt?: number }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!startedAt) return
    const tick = () => setSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [startedAt])
  if (!startedAt) return null
  const s = seconds
  return (
    <span className="shrink-0 whitespace-nowrap text-[13px] tabular-nums text-[var(--bone-35)]">
      {s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`}
    </span>
  )
}

/** Minimum time a narration stays readable in the status row before another status replaces it. */
export const NARRATION_HOLD_MS = 1000
/** Minimum time any status/narration label stays readable before another replaces it. */
export const STATUS_HOLD_MS = 850

interface StatusView {
  text: string
  isNarration: boolean
  key: number | null
}

/**
 * Keeps the live status row readable. Streaming narration deltas update immediately, but
 * completed narrations and fast tool/status label changes stay for at least `holdMs` before
 * being replaced (cloud/local models otherwise flash statuses faster than they can be read).
 */
function useStatusView({
  label,
  narration,
  narrationKey,
  narrationLive,
  holdMs,
}: {
  label: string
  narration?: string | null
  narrationKey?: number | null
  narrationLive?: boolean
  holdMs: number
}): StatusView {
  const targetOf = (l: { label: string; narration?: string | null; narrationKey?: number | null }): StatusView => {
    const n = l.narration?.trim() ? l.narration : null
    return n ? { text: n, isNarration: true, key: l.narrationKey ?? null } : { text: l.label, isNarration: false, key: null }
  }
  const [view, setView] = useState<StatusView>(() => targetOf({ label, narration, narrationKey }))
  const shownRef = useRef<(StatusView & { since: number }) | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestRef = useRef({ label, narration, narrationKey, narrationLive })
  latestRef.current = { label, narration, narrationKey, narrationLive }

  useEffect(() => {
    const now = Date.now()
    const target = targetOf({ label, narration, narrationKey })
    const cur = shownRef.current
    if (cur && cur.text === target.text && cur.isNarration === target.isNarration && cur.key === target.key) {
      // Back to the currently shown state — drop any queued replacement.
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      return
    }
    const clearTimer = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
    const apply = (next: StatusView, preserveSince = false) => {
      const sameNarration = preserveSince && cur?.isNarration && next.isNarration && cur.key === next.key
      shownRef.current = { ...next, since: sameNarration && cur ? cur.since : Date.now() }
      setView(next)
    }
    // Live narration deltas update immediately (streaming text grows smoothly).
    const liveDelta =
      target.isNarration && narrationLive === true && cur?.isNarration === true && cur.key === target.key
    if (liveDelta) {
      clearTimer()
      apply(target, true)
      return
    }
    // While the previous text has not been readable long enough, queue the next change.
    const elapsed = cur ? now - cur.since : Number.POSITIVE_INFINITY
    if (cur && elapsed < holdMs) {
      if (!timerRef.current) {
        timerRef.current = setTimeout(() => {
          timerRef.current = null
          const l = latestRef.current
          const next = targetOf(l)
          const shown = shownRef.current
          if (shown && shown.text === next.text && shown.isNarration === next.isNarration && shown.key === next.key) return
          shownRef.current = { ...next, since: Date.now() }
          setView(next)
        }, Math.max(0, holdMs - elapsed))
      }
      return
    }
    clearTimer()
    apply(target)
  }, [label, narration, narrationKey, narrationLive, holdMs])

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
 * Live status line: shimmering label that slides the old status up and out
 * while the new one slides in from below, followed by the elapsed timer.
 * When a narration/activity draft exists it takes over the label (multiline) and is held
 * briefly so fast models' narration stays readable.
 */
export function StatusLine({
  label,
  progress,
  startedAt,
  statusStartedAt,
  pct,
  narration,
  narrationKey,
  narrationLive,
  holdMs = STATUS_HOLD_MS,
}: {
  label: string
  progress?: boolean
  startedAt?: number
  /** When the current status label began (ms epoch) — keeps the fill across chat switches/remounts. */
  statusStartedAt?: number
  /** Real progress 0..100 when the provider reports it (otherwise an estimate fills the bar). */
  pct?: number | null
  /** Live activity draft / narration shown in place of the status label. */
  narration?: string | null
  narrationKey?: number | null
  narrationLive?: boolean
  holdMs?: number
}) {
  const view = useStatusView({ label, narration, narrationKey, narrationLive, holdMs })
  const current = view.text
  const isNarration = view.isNarration
  // Resuming a live turn (re-entering the chat) must not restart the fill or slide animation.
  const [fill, setFill] = useState(() => progressFill(progress, pct, current, startedAt, statusStartedAt))
  const [entered, setEntered] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setEntered(true))
    return () => cancelAnimationFrame(id)
  }, [])

  // Determinate-looking blue fill for blocking statuses (0 → ~94%, no number shown).
  useEffect(() => {
    if (!progress) {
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
  }, [progress, current, pct, startedAt, statusStartedAt])

  return (
    <span className="inline-flex max-w-full min-w-0 flex-col gap-1 text-left">
      <span className="flex min-w-0 max-w-full items-start gap-1.5">
        <span className="relative flex min-w-0 max-w-full items-center overflow-hidden align-middle">
          <span
            key={isNarration ? `n-${view.key ?? 'x'}` : current}
            className={cn('inline-flex min-w-0 max-w-full', entered && 'status-enter')}
          >
            <StatusText
              label={current}
              className={cn(
                'block',
                isNarration ? 'shimmer-multiline whitespace-pre-wrap break-words' : 'truncate',
              )}
            />
          </span>
        </span>
        <ElapsedTimer startedAt={startedAt} />
      </span>
      {progress ? (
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
        'h-4 w-4 shrink-0 text-[var(--bone-35)] transition-transform duration-200 ease-out',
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
          className={cn('mt-[2.5px] h-4 w-4 shrink-0', failed ? 'text-danger' : 'text-[var(--bone-35)]')}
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
            {webProvider ? (
              <span
                className="inline-flex h-[21px] shrink-0 items-center rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-medium leading-none text-[var(--bone-70)]"
                title={`Web provider: ${webProvider.label}`}
              >
                {webProvider.label}
              </span>
            ) : null}
            {showHint ? <span className="text-[14px] text-[var(--bone-60)]">{hint}</span> : null}
            {singleTask ? <VaultRefPill kind="task" title={pills[0].title} status={pills[0].status} /> : null}
            {noteRef ? <VaultRefPill kind="note" title={noteRef.title} path={noteRef.path} /> : null}
            {brainRefs.map((r, i) => (
              <VaultRefPill key={`${r.title}-${i}`} kind="brain" title={r.title} path={r.path} />
            ))}
            {singleDelete ? (
              <VaultRefPill
                kind={singleDelete.kind === 'memory' ? 'brain' : singleDelete.kind}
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
                  kind={it.kind === 'memory' ? 'brain' : it.kind}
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
                    <span className="min-w-0 shrink truncate text-[13.5px] text-[var(--bone-90)]" title={r.title}>
                      {r.title}
                    </span>
                    {r.url ? (
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={r.url}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex h-[22px] max-w-[45%] shrink-0 items-center rounded-full bg-[var(--bone-6)] px-2 text-[12px] font-medium text-[var(--bone-60)] no-underline transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                      >
                        <span className="truncate">{r.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</span>
                      </a>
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
            <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-[var(--bone-70)]">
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
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-start gap-2 px-3.5 py-2.5 text-left">
        <Lightbulb className="mt-[2.5px] h-4 w-4 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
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
  /** Total time the reply took (ms) — shown as "Worked for 12s" when done. */
  durationMs?: number
  /** Live activity draft / narration shown inside the status row. */
  narration?: string | null
  narrationKey?: number | null
  narrationLive?: boolean
}

/**
 * All process steps for one reply (thinking + tool calls) tucked into one
 * quiet disclosure above the final answer.
 */
export function StepsBlock({
  reasoning,
  tools,
  streaming,
  status,
  progress,
  progressPct,
  startedAt,
  statusStartedAt,
  durationMs,
  narration,
  narrationKey,
  narrationLive,
}: StepsBlockProps) {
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
        className="flex min-h-8 w-fit max-w-full items-start gap-1.5 py-0.5 text-left text-[14px] text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
      >
        {streaming ? (
          <StatusLine
            label={liveLabel}
            progress={progress && !runningTool}
            pct={progress && !runningTool ? (progressPct ?? null) : null}
            startedAt={startedAt}
            statusStartedAt={statusStartedAt}
            narration={narration}
            narrationKey={narrationKey}
            narrationLive={narrationLive}
          />
        ) : (
          <span>{settledLabel}</span>
        )}
        <Arrow open={openAll} />
      </button>

      <Collapse open={openAll}>
        <div className="mt-1 overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)]">
          {reasoning ? <ReasoningStep text={reasoning} first /> : null}
          {tools.map((t, i) => (
            <ToolStep key={`${t.id}-${i}`} tool={t} first={!reasoning && i === 0} />
          ))}
        </div>
      </Collapse>
    </div>
  )
}
