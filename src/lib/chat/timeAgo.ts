/** Human "time ago" label for a message timestamp, plus the exact local date/time for its tooltip. */

const DAY_MS = 86_400_000

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

export function timeAgo(at: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - at)
  const seconds = Math.floor(diff / 1000)
  if (seconds < 45) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 1) return 'just now'
  if (minutes === 1) return '1 min ago'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours === 1) return '1 hour ago'
  if (hours < 24) return `${hours} hours ago`
  const d = new Date(at)
  const n = new Date(now)
  const days = Math.round((startOfDay(n) - startOfDay(d)) / DAY_MS)
  if (days <= 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  const sameYear = d.getFullYear() === n.getFullYear()
  return d.toLocaleDateString(undefined, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
}

/** Exact local date + time for the tooltip (e.g. "Dec 22, 2026, 11:04 PM" in en-US). */
export function exactTime(at: number): string {
  return new Date(at).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Compact "time ago" for dense lists (chat history popup): now · 5m · 2h · 3d · Dec 21. */
export function shortAgo(at: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - at)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const d = new Date(at)
  const n = new Date(now)
  const days = Math.round((startOfDay(n) - startOfDay(d)) / DAY_MS)
  if (days < 7) return `${days}d`
  return d.toLocaleDateString(undefined, d.getFullYear() === n.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
}
