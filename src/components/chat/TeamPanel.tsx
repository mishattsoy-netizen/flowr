'use client'

import { Tooltip } from '@/components/layout/Tooltip'
import { useEffect, useState } from 'react'
import { ChevronRight, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { WorkerState, WorkerStatus } from '@/lib/agent/workers'

const STATUS_STYLE: Record<WorkerStatus, string> = {
  queued: 'bg-[var(--bone-6)] text-[var(--bone-70)]',
  running: 'bg-[var(--tone-blue-soft)] text-blue-400',
  waiting_approval: 'bg-[var(--tone-amber-soft)] text-amber-400',
  done: 'bg-[var(--tone-green-soft)] text-emerald-400',
  failed: 'bg-[var(--tone-red-soft)] text-red-400',
  cancelled: 'bg-[var(--bone-6)] text-[var(--bone-60)]',
}

const STATUS_LABEL: Record<WorkerStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  waiting_approval: 'Waiting approval',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

function Elapsed({ startedAt, finishedAt }: { startedAt?: number; finishedAt?: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!startedAt || finishedAt) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [startedAt, finishedAt])
  if (!startedAt) return null
  const ms = Math.max(0, (finishedAt ?? now) - startedAt)
  const s = Math.floor(ms / 1000)
  return <span className="text-[11.5px] tabular-nums text-[var(--bone-60)]">{s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`}</span>
}

/** Team panel inside the parent chat (Slice 5d.6 foundation; renders when workers exist). */
export function TeamPanel({
  workers,
  onCancel,
}: {
  workers: WorkerState[]
  onCancel?: (id: string) => void
}) {
  const [openLog, setOpenLog] = useState<Record<string, boolean>>({})
  if (!workers.length) return null
  return (
    <div className="w-full max-w-[560px] rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-3 py-2.5">
      <div className="flex items-center gap-2 pb-2">
        <Users className="h-3.5 w-3.5 text-[var(--bone-100)] opacity-60" strokeWidth={2} />
        <span className="text-[12.5px] font-medium text-[var(--bone-90)]">Team</span>
        <span className="text-[12px] text-[var(--bone-60)]">
          {workers.filter((w) => !['done', 'failed', 'cancelled'].includes(w.status)).length} active · {workers.length} total
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {workers.map((w) => {
          const isOpen = !!openLog[w.id]
          const active = !['done', 'failed', 'cancelled'].includes(w.status)
          return (
            <div key={w.id} className="rounded-[10px] border border-[var(--bone-6)] bg-[var(--bone-3)] px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[12.5px] font-medium text-[var(--bone-90)]">{w.name}</span>
                <Tooltip content={w.task} delay={400}>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--bone-60)]">{w.task}</span>
                </Tooltip>
                <span className={cn('inline-flex h-[20px] items-center rounded-[6px] px-1.5 text-[11px] font-medium leading-none', STATUS_STYLE[w.status])}>
                  {STATUS_LABEL[w.status]}
                </span>
                <Elapsed startedAt={w.startedAt} finishedAt={w.finishedAt} />
                {active && onCancel ? (
                  <button
                    type="button"
                    onClick={() => onCancel(w.id)}
                    className="btn-cancel h-6 rounded-[6px] px-2 text-[11.5px]"
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
              {w.currentStep ? (
                <p className="mt-1 truncate text-[11.5px] text-[var(--bone-60)]">
                  {w.currentStep} · {w.steps} step{w.steps === 1 ? '' : 's'}
                </p>
              ) : w.steps > 0 ? (
                <p className="mt-1 text-[11.5px] text-[var(--bone-60)]">{w.steps} step{w.steps === 1 ? '' : 's'}</p>
              ) : null}
              {w.result ? <p className="mt-1 whitespace-pre-wrap break-words text-[12px] text-[var(--bone-70)]">{w.result}</p> : null}
              {w.error ? <p className="mt-1 break-words text-[12px] text-danger">{w.error}</p> : null}
              {w.log.length > 0 ? (
                <div className="mt-1.5">
                  <button
                    type="button"
                    onClick={() => setOpenLog((s) => ({ ...s, [w.id]: !isOpen }))}
                    className="flex items-center gap-1 text-[11.5px] font-medium text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
                  >
                    <ChevronRight className={cn('h-3 w-3 transition-transform duration-200', isOpen && 'rotate-90')} strokeWidth={2} />
                    Worker log
                  </button>
                  {isOpen ? (
                    <div className="mt-1 max-h-[160px] overflow-auto rounded-[8px] bg-[var(--bone-3)] px-2 py-1.5 font-mono text-[11px] leading-relaxed text-[var(--bone-60)]">
                      {w.log.map((e, i) => (
                        <div key={i} className="break-words">
                          [{e.kind}] {e.text}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}