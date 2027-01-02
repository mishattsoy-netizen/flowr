'use client'

import { Fragment, useEffect, useRef, useState } from 'react'
import { ChevronRight, FileDiff, FileText, Lightbulb, ListChecks, Loader2, Terminal, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { UiToolCall } from '@/data/chatStore'
import type { PlanState } from '@/lib/agent/plan'
import { describeCodeStep, describeReasoningStep, type CodeStep } from '@/lib/chat/codeLines'
import { FullOutput, PlanBlock, StatusLine } from './StepsBlock'
import { StepText } from './StepText'
import { usePaneStore } from '@/data/paneStore'

/**
 * Code skin (Slice 5m.8a): the same process rendered as a compact technical log —
 * `Write src/x.tsx +534`, `Edit src/lib/a.ts +31 −4`, `Run npm test` with exit code,
 * expandable output/arguments. Header row (status + live tokens + timer + collapse arrow)
 * sits above the rows exactly like chat mode; rows start unfolded while working and
 * collapse automatically when the reply finishes. The user prompt above the bubble is
 * NOT repeated here.
 */

function stepIcon(verb: string): LucideIcon {
  if (verb === 'Think') return Lightbulb
  if (verb === 'Plan') return ListChecks
  if (verb === 'Run' || verb === 'Jobs') return Terminal
  return FileText
}

function formatDuration(ms: number): string {
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))}s`
  const m = Math.floor(ms / 60_000)
  const s = Math.round((ms % 60_000) / 1000)
  return s > 0 ? `${m}m ${s}s` : `${m}m`
}

function DiffStat({ added, removed }: { added?: number; removed?: number }) {
  if (added === undefined && removed === undefined) return null
  return (
    <span className="shrink-0 whitespace-nowrap text-[12px] leading-none tabular-nums">
      {added ? <span className="text-emerald-400">+{added}</span> : null}
      {added && removed ? ' ' : null}
      {removed ? <span className="text-red-400">−{removed}</span> : null}
    </span>
  )
}

function StepBody({ text, diff }: { text: string; diff?: boolean }) {
  if (!diff) {
    return (
      <div className="max-h-[240px] overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-[12px] leading-[18px] text-[var(--bone-70)]">
        <StepText
          text={text}
          className="whitespace-pre-wrap break-words font-mono text-[12px] leading-[18px] text-[var(--bone-70)]"
        />
      </div>
    )
  }
  return (
    <pre className="max-h-[240px] overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-[12px] leading-[18px]">
      {text.split('\n').map((line, i) => (
        <span
          key={i}
          className={cn(
            'block',
            line.startsWith('+')
              ? 'text-emerald-400'
              : line.startsWith('-')
                ? 'text-red-400'
                : 'text-[var(--bone-60)]',
          )}
        >
          {line || ' '}
        </span>
      ))}
    </pre>
  )
}

function CodeRow({
  step,
  state,
  toolName,
  detailRef,
  retry,
  first,
}: {
  step: CodeStep
  state: 'running' | 'ok' | 'error'
  toolName: string
  detailRef?: string
  retry?: boolean
  first: boolean
}) {
  const [open, setOpen] = useState(false)
  const [argsOpen, setArgsOpen] = useState(false)
  const failed = state === 'error'
  const running = state === 'running'
  const Icon = stepIcon(step.verb)
  const hasBody = !!step.output || !!step.argsText
  const expandable = hasBody && !running

  const header = (
    <div
      role={expandable ? 'button' : undefined}
      tabIndex={expandable ? 0 : undefined}
      aria-expanded={expandable ? open : undefined}
      onClick={expandable ? () => setOpen((v) => !v) : undefined}
      onKeyDown={
        expandable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setOpen((v) => !v)
              }
            }
          : undefined
      }
      className={cn(
        'flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12.5px] leading-[18px]',
        !first && 'border-t border-[var(--bone-6)]',
        expandable && 'cursor-pointer transition-colors hover:bg-[var(--hover-bg)]',
      )}
    >
      <Icon className={cn('h-3.5 w-3.5 shrink-0', failed ? 'text-danger' : 'text-[var(--bone-100)] opacity-35')} strokeWidth={2} />
      <span className={cn('w-[68px] shrink-0 truncate font-medium', failed ? 'text-danger' : 'text-[var(--bone-70)]')}>
        {step.verb}
      </span>
      <span
        className={cn(
          'min-w-0 flex-1 truncate',
          step.mono
            ? 'rounded-[4px] bg-[var(--bone-5)] px-1 py-[1px] font-mono text-[12px] text-[var(--bone-60)]'
            : 'font-sans text-[13px] text-[var(--bone-90)]',
        )}
        title={step.subject}
      >
        {step.subject}
      </span>
      {retry ? (
        <span
          title="The model retried this call after the previous attempt failed"
          className="inline-flex h-[18px] shrink-0 items-center rounded-[5px] bg-[var(--bone-6)] px-1.5 font-sans text-[11px] font-medium leading-none text-[var(--bone-60)]"
        >
          retry
        </span>
      ) : null}
      {!running && (toolName === 'write_file' || toolName === 'edit_file') && step.mono && step.subject ? (
        <button
          type="button"
          title="Open the diff in the side pane"
          onClick={(e) => {
            e.stopPropagation()
            usePaneStore.getState().openTarget({ kind: 'diff', path: step.subject }, { keep: true })
          }}
          className="inline-flex h-[21px] shrink-0 items-center gap-1 rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-medium leading-none text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
        >
          <FileDiff className="h-3 w-3 text-[var(--bone-100)] opacity-60" strokeWidth={2} />
          Diff
        </button>
      ) : null}
      <DiffStat added={step.added} removed={step.removed} />
      {step.exitCode !== undefined ? (
        <span
          className={cn(
            'shrink-0 whitespace-nowrap font-mono text-[11.5px] tabular-nums',
            step.exitCode === 0 ? 'text-[var(--bone-35)]' : 'text-red-400',
          )}
        >
          exit {step.exitCode ?? '—'}
        </span>
      ) : step.note ? (
        <span className="hidden max-w-[42%] shrink-0 truncate text-[12px] font-sans text-[var(--bone-35)] lg:inline">
          {step.note}
        </span>
      ) : null}
      {running ? (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--bone-100)] opacity-35" strokeWidth={2} />
      ) : null}
      {expandable ? (
        <ChevronRight
          className={cn('h-3.5 w-3.5 shrink-0 text-[var(--bone-100)] opacity-35 transition-transform', open && 'rotate-90')}
          strokeWidth={2}
        />
      ) : null}
    </div>
  )

  return (
    <div>
      {header}
      {expandable ? (
        <div
          className={cn(
            'grid transition-[grid-template-rows,opacity] duration-200 ease-out',
            open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
          )}
        >
          <div className="overflow-hidden">
            <div className="border-t border-[var(--bone-6)] bg-[var(--bone-3)]">
              {step.output ? <StepBody text={step.output} diff={toolName === 'edit_file'} /> : null}
              {step.argsText ? (
                <div className={cn(step.output && 'border-t border-[var(--bone-6)]')}>
                  <button
                    type="button"
                    onClick={() => setArgsOpen((v) => !v)}
                    className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left font-sans text-[12px] text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
                  >
                    Arguments
                    <ChevronRight
                      className={cn('h-3 w-3 transition-transform', argsOpen && 'rotate-90')}
                      strokeWidth={2}
                    />
                  </button>
                  {argsOpen ? (
                    <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-words px-3 pb-2 font-mono text-[12px] leading-[18px] text-[var(--bone-60)]">
                      {step.argsText}
                    </pre>
                  ) : null}
                </div>
              ) : null}
              {detailRef && !running ? (
                <div className="border-t border-[var(--bone-6)] px-3 py-1.5 font-sans">
                  <FullOutput detailRef={detailRef} />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export interface CodeStepsProps {
  reasoning?: string
  plan?: PlanState | null
  tools: UiToolCall[]
  streaming?: boolean
  status?: string | null
  startedAt?: number
  durationMs?: number
  finalStatus?: string | null
  /** Fresh tokens so far in this reply (live counter in the status row; cached excluded). */
  tokens?: number
}

export function CodeSteps({
  reasoning,
  plan,
  tools,
  streaming,
  status,
  startedAt,
  durationMs,
  finalStatus,
  tokens,
}: CodeStepsProps) {
  // Rows start unfolded while working, then collapse automatically when the reply finishes.
  const [open, setOpen] = useState(!!streaming)
  const prevStreaming = useRef(!!streaming)
  useEffect(() => {
    const was = prevStreaming.current
    if (streaming && !was) setOpen(true)
    else if (!streaming && was) setOpen(false)
    prevStreaming.current = !!streaming
  }, [streaming])

  const rows: Array<{ key: string; step: CodeStep; state: 'running' | 'ok' | 'error'; toolName: string; detailRef?: string; hop?: number; retry?: boolean }> = []
  if (reasoning) {
    rows.push({
      key: 'think',
      step: describeReasoningStep(reasoning),
      state: streaming && tools.length === 0 ? 'running' : 'ok',
      toolName: 'reasoning',
    })
  }
  tools.forEach((t, i) => {
    rows.push({
      key: `${t.id}-${i}`,
      step: describeCodeStep(t),
      state: t.state,
      toolName: t.name,
      detailRef: t.detailRef,
      ...(typeof t.hop === 'number' ? { hop: t.hop } : {}),
      ...(t.retry ? { retry: true } : {}),
    })
  })

  if (!streaming && rows.length === 0 && !finalStatus && !plan) return null

  const hasDuration = typeof durationMs === 'number' && durationMs > 0
  const total = rows.length
  const fallbackLabel = hasDuration ? `Worked for ${formatDuration(durationMs!)}` : `${total} ${total === 1 ? 'step' : 'steps'}`
  const settledLabel = finalStatus || fallbackLabel
  const liveLabel = (status ?? '').trim() || 'Working'
  const arrowVisible = total > 0 || !streaming

  return (
    <div className="flex flex-col">
      {plan ? <PlanBlock plan={plan} streaming={streaming} /> : null}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={!arrowVisible}
        aria-expanded={arrowVisible ? open : undefined}
        className={cn(
          'flex min-h-8 w-fit max-w-full items-center py-0.5 text-left text-[14px] text-[var(--bone-60)] transition-colors',
          arrowVisible && 'hover:text-[var(--bone-100)]',
          !arrowVisible && 'cursor-default pointer-events-none',
        )}
      >
        <StatusLine
          label={streaming ? liveLabel : settledLabel}
          settled={!streaming}
          startedAt={startedAt}
          frozenMs={!streaming && finalStatus && hasDuration ? durationMs : undefined}
          showTimer={!!streaming || (!!finalStatus && hasDuration)}
          tokens={tokens}
          trailing={
            arrowVisible ? (
              <ChevronRight
                className={cn(
                  'h-4 w-4 shrink-0 text-[var(--bone-100)] opacity-60 transition-transform duration-200 ease-out',
                  open && 'rotate-90',
                )}
                strokeWidth={2}
              />
            ) : undefined
          }
        />
      </button>
      {arrowVisible ? (
        <div
          className={cn(
            'grid transition-[grid-template-rows,opacity] duration-200 ease-out',
            open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
          )}
        >
          <div className="overflow-hidden">
            {rows.length > 0 ? (
              <div className="mt-1 overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] font-mono">
                {(() => {
                  // Hop grouping: consecutive tools from one model step share a subtle header;
                  // legacy chats (no hop numbers) render the same flat list as before.
                  let lastHop: number | null = null
                  return rows.map((r, i) => {
                    const hop = typeof r.hop === 'number' ? r.hop : null
                    const showHop = hop !== null && hop !== lastHop
                    if (hop !== null) lastHop = hop
                    return (
                      <Fragment key={r.key}>
                        {showHop ? (
                          <div className="border-t border-[var(--bone-6)] px-3 pb-0.5 pt-1.5 font-sans text-[11px] font-medium tracking-wide text-[var(--bone-40)]">
                            Step {hop}
                          </div>
                        ) : null}
                        <CodeRow step={r.step} state={r.state} toolName={r.toolName} detailRef={r.detailRef} retry={r.retry} first={i === 0 && !showHop} />
                      </Fragment>
                    )
                  })
                })()}
              </div>
            ) : !streaming ? (
              <div className="mt-1 rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-3 py-2 text-[13px] text-[var(--bone-60)]">
                Answered directly — no tool calls or thinking steps.
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
