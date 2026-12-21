'use client'

import { useEffect, useRef, useState } from 'react'
import { cardDeadline } from '@/lib/chat/toolCards'

/**
 * Shared countdown/auto-cancel for pending in-chat cards (questionnaire, delete confirmation, shell approval).
 * timeoutMin <= 0 (or invalid) means "keep waiting until answered" — no timer, no auto-cancel.
 * Expiry is based on the card's original timestamp, so returning after the timeout cancels immediately.
 * Uses a per-deadline ref so React StrictMode remounts (or re-renders) can never fire onExpire twice.
 */
export function useCardTimeout({
  createdAt,
  timeoutMin,
  active,
  onExpire,
}: {
  createdAt?: number
  timeoutMin?: number
  active: boolean
  onExpire: () => void
}): { remainingMs: number | null } {
  const deadline = cardDeadline(createdAt, timeoutMin)
  const [now, setNow] = useState(() => Date.now())
  const cb = useRef(onExpire)
  cb.current = onExpire
  const firedFor = useRef<number | null>(null)

  useEffect(() => {
    if (!active || deadline === null) return
    const check = () => {
      const t = Date.now()
      setNow(t)
      if (t >= deadline && firedFor.current !== deadline) {
        firedFor.current = deadline
        cb.current()
      }
    }
    check()
    if (firedFor.current === deadline) return
    const id = window.setInterval(check, 1000)
    return () => window.clearInterval(id)
  }, [active, deadline])

  if (deadline === null) return { remainingMs: null }
  return { remainingMs: Math.max(0, deadline - now) }
}
