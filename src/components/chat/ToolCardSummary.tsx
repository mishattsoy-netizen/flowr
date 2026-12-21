'use client'

import { useState } from 'react'
import { ChevronDown, ListChecks, Trash2 } from 'lucide-react'
import type { ToolCardRecord } from '@/lib/chat/toolCards'
import { cn } from '@/lib/utils'

function summaryLabel(card: ToolCardRecord): string {
  if (card.kind === 'ask_user') {
    if (card.status === 'answered') {
      const n = card.answers?.length ?? 0
      return `Questions answered · ${n} answer${n === 1 ? '' : 's'}`
    }
    if (card.status === 'expired') return 'Questions cancelled — timed out'
    return 'Questions cancelled'
  }
  if (card.status === 'deleted') {
    const n = card.items?.length ?? 0
    return `Deleted ${n} item${n === 1 ? '' : 's'}`
  }
  if (card.status === 'expired') return 'Deletion cancelled — timed out'
  return 'Deletion cancelled'
}

/**
 * Compact, expandable history row for a resolved in-chat card (questionnaire answers or deletion result).
 * Shown only when Settings → General → Chat → "Resolved tool cards in chat" is Keep.
 */
export function ToolCardSummary({ card }: { card: ToolCardRecord }) {
  const [open, setOpen] = useState(false)
  const Icon = card.kind === 'ask_user' ? ListChecks : Trash2
  const answers = card.answers ?? []
  const items = card.items ?? []
  const hasDetails = answers.length > 0 || items.length > 0
  const label = summaryLabel(card)

  const header = (
    <>
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-6)] text-[var(--bone-60)]">
        <Icon className="h-3.5 w-3.5" strokeWidth={2} />
      </span>
      <span className="text-[12.5px] font-medium leading-none text-[var(--bone-60)]">{label}</span>
      {hasDetails ? (
        <ChevronDown
          className={cn('h-3.5 w-3.5 shrink-0 text-[var(--bone-35)] transition-transform', open && 'rotate-180')}
          strokeWidth={2}
        />
      ) : null}
    </>
  )

  return (
    <div className="flex max-w-full flex-col items-start gap-1.5">
      {hasDetails ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex max-w-full items-center gap-2 rounded-[12px] border border-[var(--bone-6)] bg-[var(--surface-card)] py-1 pl-1 pr-2.5 text-left transition-colors hover:bg-[var(--hover-bg)]"
        >
          {header}
        </button>
      ) : (
        <div className="inline-flex max-w-full items-center gap-2 rounded-[12px] border border-[var(--bone-6)] bg-[var(--surface-card)] py-1 pl-1 pr-2.5">
          {header}
        </div>
      )}
      {open && hasDetails ? (
        <div className="w-full max-w-[480px] rounded-[10px] border border-[var(--bone-6)] bg-[var(--surface-card)] px-3 py-2.5">
          {card.title ? (
            <div className="mb-2.5 text-[14px] font-semibold leading-snug text-[var(--bone-100)]">{card.title}</div>
          ) : null}
          {answers.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              {answers.map((a, i) => (
                <div key={i} className="flex flex-col gap-0.5">
                  <div className="text-[12px] leading-snug text-[var(--bone-45)]">
                    <span className="mr-1 tabular-nums text-[var(--bone-35)]">{i + 1}.</span>
                    {a.question}
                  </div>
                  <div className="flex items-start gap-1.5 text-[13px] font-medium leading-relaxed text-[var(--bone-90)]">
                    <span className="mt-[1px] shrink-0 text-[var(--bone-45)]">•</span>
                    <span className="min-w-0 whitespace-pre-wrap break-words">{a.answer.trim() || 'Skipped'}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          {items.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              {items.map((it, i) => (
                <div key={`${it.kind}-${it.title}-${i}`} className="flex min-w-0 items-baseline gap-2">
                  <span className="text-[13px] leading-snug text-[var(--bone-90)]">{it.title}</span>
                  {it.path ? (
                    <span className="min-w-0 truncate font-mono text-[11.5px] text-[var(--bone-40)]">{it.path}</span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
