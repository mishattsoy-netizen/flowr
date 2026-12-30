'use client'

import { useState } from 'react'
import { ChevronRight, ListChecks, Trash2 } from 'lucide-react'
import type { ToolCardRecord } from '@/lib/chat/toolCards'
import { cn } from '@/lib/utils'

function summaryLabel(card: ToolCardRecord): string {
  if (card.kind === 'choices') return choicesLabel(card)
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

function choicesLabel(card: ToolCardRecord): string {
  if (card.status === 'answered') {
    const picked = card.answers?.[0]?.answer
    return picked ? `Choice submitted · ${picked}` : 'Choice submitted'
  }
  if (card.status === 'expired') return 'Choices timed out'
  return 'Choices dismissed'
}

/**
 * Compact, expandable history row for a resolved in-chat card (questionnaire answers or deletion result).
 * Shown only when Settings → General → Chat → "Resolved tool cards in chat" is Keep.
 */
export function ToolCardSummary({ card }: { card: ToolCardRecord }) {
  const [open, setOpen] = useState(false)
  const Icon = card.kind === 'delete' ? Trash2 : ListChecks
  const answers = card.answers ?? []
  const items = card.items ?? []
  const hasDetails = answers.length > 0 || items.length > 0
  const label = summaryLabel(card)

  const header = (
    <>
      <span className="chip-compact-icon">
        <Icon className="h-3.5 w-3.5" strokeWidth={2} />
      </span>
      <span className="chip-compact-label">{label}</span>
      {hasDetails ? (
        <ChevronRight
          className={cn('h-3.5 w-3.5 shrink-0 text-[var(--bone-100)] opacity-35 transition-transform', open && 'rotate-90')}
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
          className="chip-compact chip-compact-interactive pr-2.5"
        >
          {header}
        </button>
      ) : (
        <div className="chip-compact pr-2.5">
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
                  <div className="text-[13px] font-normal leading-snug text-[var(--bone-60)]">
                    {i + 1}. {a.question}
                  </div>
                  <div className="flex items-start gap-1.5 text-[13px] font-medium leading-relaxed text-[var(--bone-100)]">
                    <span className="mt-[1px] shrink-0">-</span>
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
                    <span className="min-w-0 truncate font-mono text-[11.5px] text-[var(--bone-60)]">{it.path}</span>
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
