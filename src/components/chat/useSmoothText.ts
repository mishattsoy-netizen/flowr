'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Smoothly reveal a streaming string at a steady, readable pace instead of jumping with model
 * chunks. `speed = max(minCps, backlog * catchUp)`: small chunks appear steadily, bursts catch up
 * quickly without hard jumps. Non-streaming messages always show the full text immediately.
 */
export function useSmoothText(target: string, streaming: boolean): string {
  const [len, setLen] = useState(() => (streaming ? 0 : target.length))
  const pos = useRef(streaming ? 0 : target.length)
  const goal = useRef(target)
  goal.current = target

  useEffect(() => {
    if (!streaming) {
      pos.current = target.length
      setLen(target.length)
      return
    }
    // A live message may have partial text already (re-entering a running chat): don't replay it.
    if (pos.current > target.length) {
      pos.current = target.length
      setLen(target.length)
    } else if (pos.current === 0 && target.length > 0) {
      pos.current = Math.min(target.length, 24)
      setLen(Math.floor(pos.current))
    }
    let id = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(now - last, 100) / 1000
      last = now
      const goalLen = goal.current.length
      if (pos.current > goalLen) pos.current = goalLen
      const backlog = goalLen - pos.current
      if (backlog > 0) {
        const speed = Math.max(55, backlog * 3.2) // characters per second
        pos.current = Math.min(goalLen, pos.current + speed * dt)
        const next = Math.floor(pos.current)
        setLen((prev) => (next !== prev ? next : prev))
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streaming])

  if (!streaming) return target
  return target.slice(0, Math.min(Math.floor(len), target.length))
}
