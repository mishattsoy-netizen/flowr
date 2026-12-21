'use client'

import { useState } from 'react'
import { History, RotateCcw } from 'lucide-react'
import type { RecoveredTurn } from '@/lib/agent/turnJournal'
import { useChatStore } from '@/data/chatStore'
import { cn } from '@/lib/utils'

/**
 * Calm recovery card for a turn interrupted by a quit/crash (Slice 5d.1).
 * Shown under the recovered partial message; Continue resumes, Retry starts the same user turn over,
 * Discard removes the journal.
 */
export function RecoveryCard({ turn }: { turn: RecoveredTurn }) {
  const [busy, setBusy] = useState<'continue' | 'retry' | 'discard' | null>(null)

  const run = async (kind: 'continue' | 'retry' | 'discard') => {
    if (busy) return
    setBusy(kind)
    try {
      if (kind === 'continue') await useChatStore.getState().continueReply()
      else if (kind === 'retry') await useChatStore.getState().retryReply()
      else await useChatStore.getState().discardRecovery()
    } finally {
      setBusy(null)
    }
  }

  const partial = turn.text.trim()
  const toolCount = turn.tools.length

  return (
    <div className="w-full max-w-[520px] rounded-[14px] border border-[var(--bone-10)] bg-[var(--surface-card)] p-4">
      <div className="flex items-start gap-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bone-6)] text-[var(--bone-70)]">
          <History className="h-3.5 w-3.5" strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-h-6 items-center">
            <p className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">This reply was interrupted</p>
          </div>
          <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--bone-70)]">
            Flowr stopped before the answer finished. What was already done is kept above.
          </p>
          <p className="mt-1 text-[12.5px] leading-snug text-[var(--bone-60)]">
            {partial ? 'Partial text was saved.' : 'No text was written yet.'}
            {toolCount > 0 ? ` ${toolCount} completed or started step${toolCount === 1 ? '' : 's'} saved.` : ''} Side effects already done are not replayed.
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void run('discard')}
          className="flex h-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[13px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
        >
          {busy === 'discard' ? 'Discarding…' : 'Discard'}
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void run('retry')}
          className="flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bone-10)] px-3 text-[13px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
          Retry
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void run('continue')}
          className={cn(
            'btn-pop flex h-8 items-center justify-center rounded-[8px] bg-[var(--brand-blue)] px-3 text-[13px] font-medium text-white transition-[background-color,border-color,color,filter,box-shadow] hover:brightness-110 disabled:opacity-50',
          )}
        >
          {busy === 'continue' ? 'Continuing…' : 'Continue'}
        </button>
      </div>
    </div>
  )
}
