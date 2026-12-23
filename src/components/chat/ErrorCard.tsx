'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, ChevronRight } from 'lucide-react'
import type { AgentErrorAction, AgentErrorInfo } from '@/lib/agent/errors'
import { useChatStore } from '@/data/chatStore'
import { useStore } from '@/data/store'
import { cn } from '@/lib/utils'

/**
 * In-chat error card (Slice 5d.2).
 * Plain-language title + cause + one-click recovery actions; raw technical detail is tucked away.
 */
export function ErrorCard({
  info,
  onRetry,
  onDismiss,
}: {
  info: AgentErrorInfo
  /** Override default store Retry (optional). */
  onRetry?: () => void
  /** Dismiss the full card (collapses to a compact history chip; the chat stays usable). */
  onDismiss?: () => void
}) {
  const [showRaw, setShowRaw] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState(() =>
    typeof info.retryAfterMs === 'number' && info.retryAfterMs > 0 ? Math.ceil(info.retryAfterMs / 1000) : 0,
  )

  useEffect(() => {
    if (secondsLeft <= 0) return
    const t = setInterval(() => setSecondsLeft((n) => Math.max(0, n - 1)), 1000)
    return () => clearInterval(t)
  }, [secondsLeft])

  const retry = () => {
    if (secondsLeft > 0) return
    if (onRetry) onRetry()
    else void useChatStore.getState().retryReply()
  }

  const runAction = (action: AgentErrorAction) => {
    if (action.id === 'retry' || action.id === 'wait') {
      retry()
      return
    }
    if (action.id === 'compress') {
      void useChatStore.getState().compress()
      return
    }
    if (action.id === 'new_chat') {
      useChatStore.getState().newChat()
      return
    }
    if (action.id === 'switch_model' || (action.id === 'open_models' && action.label === 'Choose model')) {
      window.dispatchEvent(new Event('flowr:open-model-picker'))
      return
    }
    const tab = action.tab ?? (action.id === 'open_usage' ? 'usage' : action.id === 'open_system' ? 'system' : action.id === 'open_providers' ? 'providers' : 'models')
    useStore.getState().openModal({ kind: 'settings', tab } as never)
  }

  const retryAction = (a: AgentErrorAction) =>
    (a.id === 'retry' || a.id === 'wait') && secondsLeft > 0 ? `Retry in ${secondsLeft}s` : a.label

  return (
    <div className="w-full max-w-[520px] rounded-[14px] border border-[var(--tone-red-border)] bg-[var(--surface-card)] p-4">
      <div className="flex items-start gap-2.5">
        <span className="danger-icon-badge flex h-6 w-6 shrink-0 items-center justify-center rounded-full">
          <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-h-6 items-center">
            <p className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">{info.title}</p>
          </div>
          <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--bone-70)]">{info.message}</p>
          {info.hint ? <p className="mt-1 text-[12.5px] leading-snug text-[var(--bone-60)]">{info.hint}</p> : null}
        </div>
      </div>
      {onDismiss || info.actions.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          {onDismiss ? (
            <button
              type="button"
              onClick={onDismiss}
              className="btn-press flex h-8 items-center justify-center rounded-[8px] px-2.5 text-[13px] font-medium text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
            >
              Dismiss
            </button>
          ) : null}
          {info.actions.map((a) => {
            const primary = a.kind === 'primary'
            const cooling = (a.id === 'retry' || a.id === 'wait') && secondsLeft > 0
            return (
              <button
                key={`${a.id}-${a.label}`}
                type="button"
                disabled={cooling}
                onClick={() => runAction(a)}
                className={cn(
                  'flex h-8 items-center justify-center rounded-[8px] px-3 text-[13px] font-medium transition-[background-color,border-color,color,filter,box-shadow] disabled:cursor-not-allowed disabled:opacity-50',
                  primary
                    ? 'btn-pop bg-[var(--brand-blue)] text-white hover:brightness-110'
                    : 'bg-[var(--bone-10)] text-[var(--bone-100)] hover:bg-[var(--bone-15)]',
                )}
              >
                {retryAction(a)}
              </button>
            )
          })}
        </div>
      ) : null}
      {info.details && info.details !== info.message ? (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setShowRaw((v) => !v)}
            className="flex items-center gap-1 text-[12px] font-medium text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
          >
            <ChevronRight className={cn('h-3.5 w-3.5 transition-transform duration-200', showRaw && 'rotate-90')} strokeWidth={2} />
            Raw data
          </button>
          {showRaw ? (
            <pre className="mt-2 max-h-[160px] overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--bone-3)] px-2.5 py-2 font-mono text-[11.5px] leading-relaxed text-[var(--bone-70)]">
              {info.details}
            </pre>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
