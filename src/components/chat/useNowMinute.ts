'use client'

import { useEffect, useState } from 'react'

let current = Date.now()
const subscribers = new Set<(n: number) => void>()
let timer: ReturnType<typeof setInterval> | null = null

function tick() {
  current = Date.now()
  for (const s of subscribers) s(current)
}

/** One shared minute ticker so every "time ago" label stays fresh without per-message timers. */
export function useNowMinute(): number {
  const [now, setNow] = useState(current)
  useEffect(() => {
    subscribers.add(setNow)
    setNow(current)
    if (!timer) timer = setInterval(tick, 60_000)
    return () => {
      subscribers.delete(setNow)
      if (!subscribers.size && timer) {
        clearInterval(timer)
        timer = null
      }
    }
  }, [])
  return now
}
