'use client'

import { useEffect, useState } from 'react'
import { memoryClient } from './memoryClient'

/** Shared pending-memory count for the sidebar Memory dot (non-pulsating). */
let pendingCount = 0
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()

function setPendingCount(next: number): void {
  if (next === pendingCount) return
  pendingCount = next
  for (const l of listeners) l()
}

export function refreshPendingMemoryCount(): Promise<void> {
  if (inflight) return inflight
  inflight = memoryClient
    .status()
    .then((s) => setPendingCount(Math.max(0, s.pending.count)))
    .catch(() => {
      /* best-effort: sidebar dot simply stays hidden if the memory API is unavailable */
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

export function usePendingMemoryCount(): number {
  const [count, setCount] = useState(pendingCount)

  useEffect(() => {
    const sync = () => setCount(pendingCount)
    listeners.add(sync)
    sync()
    void refreshPendingMemoryCount()
    const onRefresh = () => void refreshPendingMemoryCount()
    window.addEventListener('flowr:memory-updated', onRefresh)
    window.addEventListener('focus', onRefresh)
    return () => {
      listeners.delete(sync)
      window.removeEventListener('flowr:memory-updated', onRefresh)
      window.removeEventListener('focus', onRefresh)
    }
  }, [])

  return count
}
