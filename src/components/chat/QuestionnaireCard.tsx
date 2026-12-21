'use client'

import { useState, useRef } from 'react'
import { Check, ListChecks } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useChatStore } from '@/data/chatStore'
import {
  formatCountdown,
  formatQuestionnaireFollowUp,
  type QuestionnairePayload,
  type QuestionnaireQuestion,
  type ToolCardAnswer,
} from '@/lib/chat/toolCards'
import { useCardTimeout } from './useCardTimeout'

interface AnswerState {
  chosen: string[]
  other: boolean
  otherText: string
  text: string
}

const EMPTY: AnswerState = { chosen: [], other: false, otherText: '', text: '' }

function answerFor(q: QuestionnaireQuestion, st: AnswerState): string {
  if (q.type === 'text') return st.text.trim()
  if (q.type === 'single') return st.other ? st.otherText.trim() : (st.chosen[0] ?? '').trim()
  return [...st.chosen, ...(st.other ? [st.otherText.trim()] : [])].filter(Boolean).join(', ')
}

/**
 * Structured in-chat questionnaire (`ask_user`): one question at a time, single-question sends
 * directly, multiple questions get a review/edit step. Submitting records a compact history card
 * and sends the answers to the agent as a hidden follow-up turn. Optional timeout auto-cancels.
 */
export function QuestionnaireCard({ payload, timeoutMin }: { payload: QuestionnairePayload; timeoutMin: number }) {
  const [idx, setIdx] = useState(0)
  const [stage, setStage] = useState<'ask' | 'review'>('ask')
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({})
  const [busy, setBusy] = useState<'submit' | 'cancel' | null>(null)
  const expiredRef = useRef(false)
  const total = payload.questions.length
  const single = total === 1
  const q = payload.questions[Math.min(idx, total - 1)]
  const st = answers[q.id] ?? EMPTY
  const answered = answerFor(q, st).length > 0

  const update = (qid: string, patch: Partial<AnswerState>) => {
    setAnswers((prev) => ({ ...prev, [qid]: { ...(prev[qid] ?? EMPTY), ...patch } }))
  }

  const expire = () => {
    if (expiredRef.current) return
    expiredRef.current = true
    void useChatStore.getState().recordToolCard({
      id: payload.id,
      kind: 'ask_user',
      status: 'expired',
      at: Date.now(),
      ...(payload.title ? { title: payload.title } : {}),
    })
  }
  const { remainingMs } = useCardTimeout({ createdAt: payload.at, timeoutMin, active: busy === null, onExpire: expire })

  const collect = (overrideId?: string): ToolCardAnswer[] =>
    payload.questions.map((qq) => ({
      question: qq.question,
      answer: overrideId === qq.id ? '' : answerFor(qq, answers[qq.id] ?? EMPTY),
    }))

  const submit = async (overrideId?: string) => {
    if (busy) return
    setBusy('submit')
    const list = collect(overrideId)
    try {
      await useChatStore.getState().recordToolCard({
        id: payload.id,
        kind: 'ask_user',
        status: 'answered',
        at: Date.now(),
        ...(payload.title ? { title: payload.title } : {}),
        answers: list,
      })
      await useChatStore.getState().send(formatQuestionnaireFollowUp(payload, list), { hideUser: true })
    } finally {
      setBusy(null)
    }
  }

  const cancel = async () => {
    if (busy) return
    setBusy('cancel')
    try {
      await useChatStore.getState().recordToolCard({
        id: payload.id,
        kind: 'ask_user',
        status: 'cancelled',
        at: Date.now(),
        ...(payload.title ? { title: payload.title } : {}),
      })
      await useChatStore.getState().send('I cancelled the questions — do not proceed with them; ask me again in chat if needed.', {
        hideUser: true,
      })
    } finally {
      setBusy(null)
    }
  }

  const skipCurrent = () => {
    update(q.id, { chosen: [], other: false, otherText: '', text: '' })
    if (idx < total - 1) setIdx(idx + 1)
    else setStage('review')
  }

  const selectOption = (label: string) => {
    if (busy) return
    if (q.type === 'single') update(q.id, { chosen: [label], other: false })
    else {
      update(q.id, {
        chosen: st.chosen.includes(label) ? st.chosen.filter((x) => x !== label) : [...st.chosen, label],
      })
    }
  }

  const toggleOther = () => {
    if (busy) return
    if (q.type === 'single') update(q.id, { other: true, chosen: [] })
    else update(q.id, { other: !st.other })
  }

  const headerTitle = payload.title || (single ? 'One quick question' : 'A few questions')

  return (
    <div className="w-full max-w-[520px] rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-3.5 py-3">
      <div className="flex items-center gap-2">
        <ListChecks className="h-4 w-4 shrink-0 text-[var(--bone-60)]" strokeWidth={2} />
        <p className="min-w-0 flex-1 truncate text-[14px] font-medium leading-snug text-[var(--bone-100)]">{headerTitle}</p>
        <span className="shrink-0 pr-1.5 text-[12px] tabular-nums text-[var(--bone-35)]">
          {stage === 'review' ? 'Review' : `${idx + 1} of ${total}`}
        </span>
      </div>
      {total > 1 && stage === 'ask' ? (
        <div className="mt-2 flex gap-1">
          {payload.questions.map((_, i) => (
            <span
              key={i}
              className={cn(
                'h-[3px] flex-1 rounded-full transition-colors',
                i <= idx ? 'bg-[var(--brand-blue)]' : 'bg-[var(--bone-10)]',
              )}
            />
          ))}
        </div>
      ) : null}
      {payload.intro ? <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--bone-60)]">{payload.intro}</p> : null}

      {stage === 'ask' ? (
        <>
          <p className="mt-3 text-[14px] font-medium leading-snug text-[var(--bone-100)]">
            {q.question}
            {q.optional ? (
              <span className="ml-2 rounded-[5px] bg-[var(--bone-6)] px-1.5 py-[1px] text-[11px] font-normal text-[var(--bone-45)]">
                Optional
              </span>
            ) : null}
          </p>
          {q.type === 'multi' ? (
            <p className="mt-1 text-[11.5px] leading-snug text-[var(--bone-40)]">Select all that apply</p>
          ) : null}

          {q.type === 'text' ? (
            <textarea
              rows={2}
              value={st.text}
              disabled={busy !== null}
              onChange={(e) => update(q.id, { text: e.target.value })}
              placeholder="Type your answer…"
              aria-label={q.question}
              className="mt-2 w-full resize-none rounded-[8px] bg-[var(--bone-3)] px-2.5 py-2 text-[13.5px] leading-relaxed text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)] focus:ring-1 focus:ring-[var(--brand-blue)]"
            />
          ) : (
            <div className="mt-2 flex flex-col gap-0.5 rounded-[8px] bg-[var(--bone-3)] p-1">
              {q.options.map((opt, optIndex) => {
                const on = q.type === 'single' ? !st.other && st.chosen[0] === opt.label : st.chosen.includes(opt.label)
                return (
                  <button
                    key={opt.label}
                    type="button"
                    disabled={busy !== null}
                    onClick={() => selectOption(opt.label)}
                    aria-pressed={on}
                    className={cn(
                      'flex w-full items-start gap-2 rounded-[6px] px-2 py-2 text-left transition-colors hover:bg-[var(--hover-bg)] disabled:opacity-60',
                      on && 'bg-[var(--bone-10)]',
                    )}
                  >
                    <span className="mt-[2px] w-4 shrink-0 text-right text-[12px] tabular-nums leading-[16px] text-[var(--bone-35)]">
                      {optIndex + 1}.
                    </span>
                    <span
                      className={cn(
                        'mt-[1px] flex h-4 w-4 shrink-0 items-center justify-center border transition-colors',
                        q.type === 'single' ? 'rounded-full' : 'rounded-[4px]',
                        on
                          ? 'border-[var(--brand-blue)] bg-[var(--brand-blue)] text-white'
                          : 'border-[var(--bone-15)] bg-transparent',
                      )}
                    >
                      {on ? (
                        q.type === 'single' ? (
                          <span className="h-1.5 w-1.5 rounded-full bg-white" />
                        ) : (
                          <Check className="h-3 w-3" strokeWidth={2.8} />
                        )
                      ) : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-[13.5px] leading-snug', on ? 'text-[var(--bone-100)]' : 'text-[var(--bone-90)]')}>
                        {opt.label}
                      </span>
                      {opt.description ? (
                        <span className="mt-0.5 block text-[12px] leading-snug text-[var(--bone-55)]">{opt.description}</span>
                      ) : null}
                    </span>
                  </button>
                )
              })}

              <button
                type="button"
                disabled={busy !== null}
                onClick={toggleOther}
                aria-pressed={st.other}
                className={cn(
                  'flex w-full items-center gap-2 rounded-[6px] px-2 py-2 text-left transition-colors hover:bg-[var(--hover-bg)] disabled:opacity-60',
                  st.other && 'bg-[var(--bone-10)]',
                )}
              >
                <span className="w-4 shrink-0 text-right text-[12px] tabular-nums leading-[16px] text-[var(--bone-35)]">
                  {q.options.length + 1}.
                </span>
                <span
                  className={cn(
                    'flex h-4 w-4 shrink-0 items-center justify-center border transition-colors',
                    q.type === 'single' ? 'rounded-full' : 'rounded-[4px]',
                    st.other
                      ? 'border-[var(--brand-blue)] bg-[var(--brand-blue)] text-white'
                      : 'border-[var(--bone-15)] bg-transparent',
                  )}
                >
                  {st.other ? (
                    q.type === 'single' ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : <Check className="h-3 w-3" strokeWidth={2.8} />
                  ) : null}
                </span>
                <span className="text-[13.5px] leading-snug text-[var(--bone-90)]">Other…</span>
              </button>
              {st.other ? (
                <input
                  type="text"
                  autoFocus
                  disabled={busy !== null}
                  value={st.otherText}
                  onChange={(e) => update(q.id, { otherText: e.target.value })}
                  placeholder="Type your own answer…"
                  aria-label="Other answer"
                  className="mx-1 mb-1 mt-0.5 h-8 rounded-[6px] bg-[var(--bone-6)] px-2.5 text-[13px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)] focus:ring-1 focus:ring-[var(--brand-blue)]"
                />
              ) : null}
            </div>
          )}
        </>
      ) : (
        <div className="mt-3 flex flex-col gap-1.5">
          {payload.questions.map((qq, i) => {
            const a = answerFor(qq, answers[qq.id] ?? EMPTY)
            return (
              <div key={qq.id} className="rounded-[8px] bg-[var(--bone-3)] p-1">
                <div className="flex items-start gap-2 rounded-[6px] px-2 py-1.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] leading-snug text-[var(--bone-50)]">{qq.question}</div>
                    <div
                      className={cn(
                        'mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed',
                        a ? 'text-[var(--bone-90)]' : 'italic text-[var(--bone-40)]',
                      )}
                    >
                      {a || 'Skipped'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      setIdx(i)
                      setStage('ask')
                    }}
                    className="flex h-6 shrink-0 items-center rounded-[6px] bg-[var(--bone-10)] px-2 text-[11.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
                  >
                    Edit
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void cancel()}
            className="btn-cancel h-8 rounded-[8px] px-3.5 text-[13px]"
          >
            Cancel
          </button>
          {remainingMs !== null ? (
            <span className="text-[11.5px] leading-none text-[var(--bone-35)]">
              Cancels in {formatCountdown(remainingMs)}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {stage === 'review' ? (
            <>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  setIdx(total - 1)
                  setStage('ask')
                }}
                className="flex h-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[13px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
              >
                Back
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void submit()}
                className="btn-pop flex h-8 items-center justify-center rounded-[8px] bg-[var(--brand-blue)] px-3 text-[13px] font-medium text-white transition-[background-color,border-color,color,filter,box-shadow] hover:brightness-110 disabled:opacity-50"
              >
                {busy === 'submit' ? 'Sending…' : 'Send answers'}
              </button>
            </>
          ) : single ? (
            <>
              {q.optional && !answered ? (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void submit(q.id)}
                  className="flex h-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[13px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
                >
                  Skip
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy !== null || !answered}
                onClick={() => void submit()}
                className="btn-pop flex h-8 items-center justify-center rounded-[8px] bg-[var(--brand-blue)] px-3 text-[13px] font-medium text-white transition-[background-color,border-color,color,filter,box-shadow] hover:brightness-110 disabled:opacity-40"
              >
                {busy === 'submit' ? 'Sending…' : 'Send answer'}
              </button>
            </>
          ) : (
            <>
              {idx > 0 ? (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setIdx(idx - 1)}
                  className="flex h-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[13px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
                >
                  Back
                </button>
              ) : null}
              {q.optional && !answered ? (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={skipCurrent}
                  className="flex h-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[13px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
                >
                  Skip
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy !== null || (!answered && !q.optional)}
                onClick={() => {
                  if (idx < total - 1) setIdx(idx + 1)
                  else setStage('review')
                }}
                className="flex h-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[13px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-40"
              >
                {idx === total - 1 ? 'Review' : 'Next'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
