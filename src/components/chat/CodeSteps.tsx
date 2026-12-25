'use client'

import { useState } from 'react'
import { ChevronRight, FileDiff, FileText, Lightbulb, ListChecks, Loader2, Terminal, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Tooltip } from '@/components/layout/Tooltip'
import type { UiToolCall } from '@/data/chatStore'
import type { PlanState } from '@/lib/agent/plan'
import { formatTokens } from '@/lib/chat/meter'
import { describeCodeStep, describeReasoningStep, type CodeStep } from '@/lib/chat/codeLines'
import { ElapsedTimer, PlanBlock, StatusDots, StatusText } from './StepsBlock'
import { StepText } from './StepText'
import { usePaneStore } from '@/data/paneStore'

/**
 * Code skin (Slice 5m.8a): the same process rendered as a compact technical log —
 * `Write src/x.tsx +534`, `Edit src/lib/a.ts +31 −4`, `Run npm test` with exit code,
 * expandable output/arguments, prompt header, elapsed time + tokens. The final answer
 * above/below stays normal Markdown (this component only renders the process block).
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
  first,
}: {
  step: CodeStep
  state: 'running' | 'ok' | 'error'
  toolName: string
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
      <Icon className={cn('h-3.5 w-3.5 shrink-0', failed ? 'text-danger' : 'text-[var(--bone-35)]')} strokeWidth={2} />
      <span className={cn('w-[68px] shrink-0 truncate font-medium', failed ? 'text-danger' : 'text-[var(--bone-70)]')}>
        {step.verb}
      </span>
      <span
        className={cn(
          'min-w-0 flex-1 truncate',
          step.mono
            ? 'rounded-[4px] bg-[var(--bone-5)] px-1 py-[1px] font-mono text-[12px] text-[var(--bone-50)]'
            : 'font-sans text-[13px] text-[var(--bone-90)]',
        )}
        title={step.subject}
      >
        {step.subject}
      </span>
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
          <FileDiff className="h-3 w-3" strokeWidth={2} />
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
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--bone-35)]" strokeWidth={2} />
      ) : null}
      {expandable ? (
        <ChevronRight
          className={cn('h-3.5 w-3.5 shrink-0 text-[var(--bone-35)] transition-transform', open && 'rotate-90')}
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
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export interface CodeStepsProps {
  /** The user prompt this reply answers — shown as the log header (truncated). */
  prompt?: string
  reasoning?: string
  plan?: PlanState | null
  tools: UiToolCall[]
  streaming?: boolean
  status?: string | null
  startedAt?: number
  durationMs?: number
  finalStatus?: string | null
  tokens?: { promptTokens: number; completionTokens: number } | null
}

export function CodeSteps({
  prompt,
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
  const rows: Array<{ key: string; step: CodeStep; state: 'running' | 'ok' | 'error'; toolName: string }> = []
  if (reasoning) {
    rows.push({
      key: 'think',
      step: describeReasoningStep(reasoning),
      state: streaming && tools.length === 0 ? 'running' : 'ok',
      toolName: 'reasoning',
    })
  }
  tools.forEach((t, i) => {
    rows.push({ key: `${t.id}-${i}`, step: describeCodeStep(t), state: t.state, toolName: t.name })
  })

  if (!streaming && rows.length === 0 && !finalStatus && !plan) return null

  const hasDuration = typeof durationMs === 'number' && durationMs > 0
  const tokenCount = tokens ? tokens.promptTokens + tokens.completionTokens : 0
  const summaryBits: string[] = []
  if (hasDuration) summaryBits.push(formatDuration(durationMs!))
  if (tokenCount > 0) summaryBits.push(`${formatTokens(tokenCount)} tokens`)
  if (finalStatus) summaryBits.push(finalStatus)

  return (
    <div className="flex flex-col gap-1.5">
      {plan ? <PlanBlock plan={plan} streaming={streaming} /> : null}
      {prompt ? (
        <div className="flex min-w-0 items-start gap-1.5 font-mono text-[12px] leading-[18px] text-[var(--bone-60)]">
          <span aria-hidden="true" className="select-none text-[var(--bone-35)]">
            ›
          </span>
          <Tooltip content={prompt} delay={400}>
            <span className="min-w-0 flex-1 truncate">{prompt.replace(/\s+/g, ' ')}</span>
          </Tooltip>
        </div>
      ) : null}
      {rows.length > 0 ? (
        <div className="overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] font-mono">
          {rows.map((r, i) => (
            <CodeRow key={r.key} step={r.step} state={r.state} toolName={r.toolName} first={i === 0} />
          ))}
        </div>
      ) : null}
      {streaming ? (
        <span className="flex h-5 min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center" aria-hidden="true">
            <StatusDots />
          </span>
          <span className="min-w-0 truncate">
            <StatusText label={status || 'Working'} className="block truncate whitespace-nowrap" />
          </span>
          {startedAt ? <ElapsedTimer startedAt={startedAt} /> : null}
        </span>
      ) : summaryBits.length > 0 ? (
        <span className="whitespace-nowrap font-mono text-[12px] leading-none tabular-nums text-[var(--bone-35)]">
          {summaryBits.join(' · ')}
        </span>
      ) : null}
    </div>
  )
}
