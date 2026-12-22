'use client'

import { useEffect, useRef, useState } from 'react'

// eslint-disable-next-line @typescript-eslint/no-unused-vars
/**
 * Smoothly reveal a streaming string at a steady, readable pace. Reveal keeps going after the
 * server finishes until it catches up (no snap at done). History messages show full immediately.
 */
export function useSmoothText(target: string, streaming: boolean): string {
  const [len, setLen] = useState(() => target.length)
  const [active, setActive] = useState(streaming)
  const pos = useRef(target.length)
  const goal = useRef(target)
  const live = useRef(streaming)
  goal.current = target
  live.current = streaming

  useEffect(() => {
    if (streaming) {
      if (pos.current > target.length) {
        pos.current = target.length
        setLen(target.length)
      }
      setActive(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streaming])

  useEffect(() => {
    if (!active) return
    let id = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(now - last, 100) / 1000
      last = now
      const goalLen = goal.current.length
      if (pos.current > goalLen) pos.current = goalLen
      const backlog = goalLen - pos.current
      if (backlog > 0) {
        // Gradual baseline speed; mild catch-up so bursts stay smooth instead of jumping.
        const speed = Math.min(85, Math.max(24, 26 + backlog * 0.55))
        pos.current = Math.min(goalLen, pos.current + speed * dt)
        const next = Math.floor(pos.current)
        setLen((prev) => (next !== prev ? next : prev))
      } else if (!live.current) {
        setLen((prev) => (prev !== goalLen ? goalLen : prev))
        setActive(false)
        return
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [active])

  if (!streaming && !active) return target
  return target.slice(0, Math.min(Math.floor(len), target.length))
}
