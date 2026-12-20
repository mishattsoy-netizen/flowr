'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { DANGER_AT, WARN_AT, meterInfo, toneColor } from '@/lib/chat/meter'

interface ContextMeterProps {
  promptTokens?: number | null
  completionTokens?: number | null
  estimateTokens: number
  window?: number | null
  onCompress?: () => void
  compressing?: boolean
  disabled?: boolean
}

/**
 * Rounded context bar above the composer (docs/agent-loop.md §7b):
 * 6px pill track, width = used ÷ window, bone → amber (70%) → red (90%).
 * Hover/focus popover: numbers, state hint, "Compress now".
 */
export function ContextMeter({
  promptTokens,
  completionTokens,
  estimateTokens,
  window: win,
  onCompress,
  compressing,
  disabled,
}: ContextMeterProps) {
  const [open, setOpen] = useState(false)
  const info = meterInfo({ promptTokens, completionTokens, estimateTokens, window: win })
  if (!info) return null
  const fill = Math.min(100, Math.max(2, info.pct))
  const threshold = Math.round((info.tone === 'danger' ? DANGER_AT : WARN_AT) * 100)

  return (
    <div
      className="relative flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <div
        role="meter"
        aria-label="Context usage"
        aria-valuemin={0}
        aria-valuemax={info.window}
        aria-valuenow={info.used}
        aria-valuetext={info.compact}
        tabIndex={0}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="flex h-7 cursor-default items-center rounded-full px-1 outline-none focus-visible:ring-1 focus-visible:ring-[var(--bone-20)]"
      >
        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[var(--bone-10)]">
          <div
            className="h-full rounded-full transition-[width] duration-200"
            style={{ width: `${fill}%`, background: toneColor(info.tone) }}
          />
        </div>
      </div>

      {open ? (
        <div className="absolute bottom-full right-0 z-50 mb-2 w-[238px] rounded-[14px] border border-[var(--bone-10)] bg-[var(--surface-card)] p-3 shadow-[0_12px_32px_rgba(0,0,0,0.35)]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--bone-100)]">Context</span>
            <span className="font-mono text-[11.5px] text-[var(--bone-70)]">{info.compact}</span>
          </div>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--bone-50)]">
            {info.exact ? 'Measured from the last model call.' : 'Estimated from the conversation so far — real numbers arrive with the first reply.'}
          </p>
          {info.tone !== 'ok' ? (
            <p className={cn('mt-1.5 text-[11.5px] leading-relaxed', info.tone === 'danger' ? 'text-danger' : 'text-[#D9A441]')}>
              {info.tone === 'danger'
                ? `At the auto-compress threshold (${threshold}%) — older rounds get summarised, tool results trimmed.`
                : `Above ${threshold}% — older tool results are being shortened to save room.`}
            </p>
          ) : null}
          <button
            type="button"
            onClick={onCompress}
            disabled={!onCompress || disabled || compressing}
            className={cn(
              'mt-2.5 h-8 w-full rounded-full text-[12px] font-medium transition-colors',
              disabled || compressing
                ? 'cursor-default bg-[var(--bone-5)] text-[var(--bone-40)]'
                : 'bg-[var(--bone-10)] text-[var(--bone-100)] hover:bg-[var(--hover-bg)]',
            )}
          >
            {compressing ? 'Compressing…' : 'Compress now'}
          </button>
          <p className="mt-2 text-[11px] leading-relaxed text-[var(--bone-40)]">
            Auto-compress at {threshold}% · Settings → Models
          </p>
        </div>
      ) : null}
    </div>
  )
}
