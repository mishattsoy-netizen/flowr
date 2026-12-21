'use client'

import { Trash2 } from 'lucide-react'

/** Calm full-page state for a page/chat whose file was deleted on disk while it was open. */
export function DeletedNotice({
  title = 'This page was deleted',
  description = 'If you want to recover it, try looking in the bin.',
  fileName,
  actionLabel,
  onAction,
}: {
  title?: string
  description?: string
  fileName?: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col items-center justify-center bg-background px-6 py-16 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-[var(--bone-6)] text-[var(--bone-60)]">
        <Trash2 className="h-5 w-5" strokeWidth={2} />
      </div>
      <h2 className="mt-4 font-display text-[22px] font-normal leading-tight text-[var(--bone-100)]">{title}</h2>
      <p className="mt-2 max-w-[340px] text-[13.5px] leading-relaxed text-[var(--bone-60)]">{description}</p>
      {fileName ? (
        <div className="mt-3 max-w-[420px] truncate rounded-[8px] bg-[var(--bone-6)] px-2.5 py-1 font-mono text-[11.5px] text-[var(--bone-60)]">
          {fileName}
        </div>
      ) : null}
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="btn-cancel mt-5 h-9 rounded-[10px] px-4 text-[13.5px]"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  )
}
