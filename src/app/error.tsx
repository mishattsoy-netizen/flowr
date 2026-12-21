'use client'

import { useEffect } from 'react'

/** Route-level error boundary for /app (Slice 5d.5). */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[app] route error:', error)
  }, [error])

  return (
    <div className="flex h-screen w-full flex-col items-center justify-center gap-3 bg-[var(--app-dark)] p-8 text-center text-[var(--bone-100)]">
      <p className="text-[18px] font-medium">Flowr hit a problem</p>
      <p className="max-w-[420px] text-[13px] leading-relaxed text-[var(--bone-70)]">
        Your vault files are safe. Reload the app to continue — unsent input may be lost.
      </p>
      <p className="max-w-[420px] truncate text-[11px] text-[var(--bone-45)]">{error.message}</p>
      <button
        type="button"
        onClick={reset}
        className="btn-pop flex h-9 items-center justify-center rounded-[8px] bg-[var(--brand-blue)] px-4 text-[13px] font-medium text-white hover:brightness-110"
      >
        Reload Flowr
      </button>
    </div>
  )
}
