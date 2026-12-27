'use client'

import { useMemo, useRef, useState } from 'react'
import { Check, ListChecks } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useChatStore } from '@/data/chatStore'
import { SandboxedFrame } from '@/components/pages/SandboxedFrame'
import {
  formatChoicesFollowUp,
  type ChoiceOption,
  type ChoicesPayload,
} from '@/lib/chat/toolCards'
import { useCardTimeout } from './useCardTimeout'

/**
 * Visual option picker (`present_choices`): the user selects locally (no message per click) and one
 * Submit sends the chosen ids to the agent as a hidden follow-up turn. Cancel sends nothing.
 */
export function ChoicesCard({ payload, timeoutMin }: { payload: ChoicesPayload; timeoutMin: number }) {
  const [selected, setSelected] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<'submit' | 'cancel' | null>(null)
  const expiredRef = useRef(false)
  const hasPreviews = useMemo(() => payload.options.some((o) => o.preview), [payload.options])

  const expire = () => {
    if (expiredRef.current) return
    expiredRef.current = true
    void useChatStore.getState().recordToolCard({
      id: payload.id,
      kind: 'choices',
      status: 'expired',
      at: Date.now(),
      title: payload.title,
    })
  }
  const { remainingMs } = useCardTimeout({ createdAt: payload.at, timeoutMin, active: busy === null, onExpire: expire })

  const toggle = (id: string) => {
    if (busy) return
    if (payload.mode === 'single') {
      setSelected((cur) => (cur[0] === id ? [] : [id]))
    } else {
      setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
    }
  }

  const submit = async () => {
    if (busy || !selected.length) return
    setBusy('submit')
    const chosen: ChoiceOption[] = payload.options.filter((o) => selected.includes(o.id))
    try {
      await useChatStore.getState().recordToolCard({
        id: payload.id,
        kind: 'choices',
        status: 'answered',
        at: Date.now(),
        title: payload.title,
        answers: [{ question: payload.title, answer: chosen.map((o) => o.title).join(', ') }],
      })
      await useChatStore.getState().send(formatChoicesFollowUp(payload, chosen, note), { hideUser: true })
    } finally {
      setBusy(null)
    }
  }

  const cancel = async () => {
    if (busy) return
    setBusy('cancel')
    try {
      // Cancel sends nothing to the agent — it just dismisses the card.
      await useChatStore.getState().recordToolCard({
        id: payload.id,
        kind: 'choices',
        status: 'cancelled',
        at: Date.now(),
        title: payload.title,
      })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="w-full max-w-[720px] rounded-[14px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-3.5">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[color-mix(in_srgb,#ffc46b_16%,transparent)] text-[#ffc46b]">
          <ListChecks className="h-4 w-4" strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-[13.5px] font-medium text-[var(--bone-90)]">{payload.title}</div>
            <span className="text-[11px] text-[var(--bone-35)]">{payload.mode === 'multi' ? 'Pick any' : 'Pick one'}</span>
          </div>
          {payload.description ? (
            <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--bone-60)]">{payload.description}</p>
          ) : null}
        </div>
      </div>

      <div className={cn('mt-3 grid gap-2', hasPreviews ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1')}>
        {payload.options.map((o) => {
          const isSel = selected.includes(o.id)
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={isSel}
              disabled={!!busy}
              onClick={() => toggle(o.id)}
              className={cn(
                'flex w-full flex-col gap-2 rounded-[10px] border p-2.5 text-left transition-colors duration-150 ease-out disabled:opacity-60',
                isSel
                  ? 'border-[var(--brand-blue)] bg-[color-mix(in_srgb,var(--brand-blue)_10%,transparent)]'
                  : 'border-[var(--bone-10)] bg-[var(--bone-3)] hover:border-[var(--bone-15)] hover:bg-[var(--hover-bg)]',
              )}
            >
              {o.preview ? (
                <div className="pointer-events-none max-h-[190px] w-full overflow-hidden rounded-[8px]">
                  <SandboxedFrame
                    code={o.preview.widget_code}
                    title={o.title}
                    mode="widget"
                    surface={o.preview.surface ?? 'framed'}
                    {...(o.preview.height ? { fixedHeight: o.preview.height } : {})}
                    className="pointer-events-none"
                  />
                </div>
              ) : null}
              <div className="flex w-full items-start gap-2.5">
                <span
                  className={cn(
                    'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                    payload.mode === 'multi' ? 'rounded-[4px]' : 'rounded-full',
                    isSel ? 'border-[var(--brand-blue)] bg-[var(--brand-blue)] text-white' : 'border-[var(--bone-15)]',
                  )}
                  aria-hidden
                >
                  {isSel ? <Check className="h-3 w-3" strokeWidth={2.5} /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium leading-snug text-[var(--bone-90)]">{o.title}</span>
                  {o.description ? (
                    <span className="mt-0.5 block text-[11.5px] leading-relaxed text-[var(--bone-60)]">{o.description}</span>
                  ) : null}
                </span>
              </div>
            </button>
          )
        })}
      </div>

      {payload.allowNote !== false ? (
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Add a note (optional)"
          className="mt-3 h-8 w-full rounded-[8px] border border-[var(--bone-10)] bg-[var(--bone-3)] px-2.5 text-[12px] text-[var(--bone-90)] outline-none placeholder:text-[var(--bone-30)] focus:border-[var(--bone-15)]"
        />
      ) : null}

      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--bone-30)]">
          {remainingMs !== null ? `Expires in ${Math.max(0, Math.ceil(remainingMs / 60000))} min` : ''}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void cancel()}
            disabled={!!busy}
            className="h-8 rounded-[8px] px-3 text-[12px] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-90)] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!!busy || !selected.length}
            className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-[var(--brand-blue)] px-3.5 text-[12px] font-medium text-white transition hover:brightness-110 disabled:opacity-40"
          >
            {busy === 'submit' ? (
              <span className="h-3 w-3 animate-spin rounded-full border border-current border-t-transparent" />
            ) : null}
            {payload.submitLabel || 'Submit'}
          </button>
        </div>
      </div>
    </div>
  )
}
