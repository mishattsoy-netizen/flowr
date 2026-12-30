export interface ActivitySource {
  session_mode?: 'chat' | 'code'
  created?: string
  updated?: string
}

export interface ActivityDay {
  date: Date
  key: string
  count: number
  level: 0 | 1 | 2 | 3 | 4
  future: boolean
  /** Human-readable hover text, e.g. "Dec 30 · 2 session updates". */
  tooltip: string
}

export interface CodeActivity {
  weeks: ActivityDay[][]
  /** Month abbreviation per week column (null when the month did not change). */
  monthLabels: (string | null)[]
  /** Weekday row labels; only Mon / Wed / Fri are populated, GitHub-style. */
  weekdayLabels: string[]
  activeDays: number
  totalUpdates: number
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const LABELLED_WEEKDAYS: Record<number, string> = { 0: 'Mon', 2: 'Wed', 4: 'Fri' }

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

function startOfDay(d: Date): Date {
  const next = new Date(d)
  next.setHours(0, 0, 0, 0)
  return next
}

/**
 * Build a GitHub-style contribution grid from Code session activity: each cell is one local day
 * (Mon → Sun rows, one week per column), lit by how many Code sessions were touched that day.
 */
export function buildCodeActivity(
  sources: ActivitySource[],
  { weeks: weekCount = 22, now = new Date() }: { weeks?: number; now?: Date } = {},
): CodeActivity {
  const today = startOfDay(now)
  const counts = new Map<string, number>()
  for (const s of sources) {
    if (s.session_mode !== 'code') continue
    const raw = s.updated || s.created
    if (!raw) continue
    const parsed = new Date(raw)
    if (Number.isNaN(parsed.getTime())) continue
    const key = dayKey(parsed)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  // Monday of the current week, then step back to the first column.
  const mondayOffset = (today.getDay() + 6) % 7
  const start = new Date(today)
  start.setDate(today.getDate() - mondayOffset - (weekCount - 1) * 7)

  const weeks: ActivityDay[][] = []
  let activeDays = 0
  let totalUpdates = 0
  for (let w = 0; w < weekCount; w++) {
    const column: ActivityDay[] = []
    for (let d = 0; d < 7; d++) {
      const date = new Date(start)
      date.setDate(start.getDate() + w * 7 + d)
      const key = dayKey(date)
      const count = counts.get(key) ?? 0
      const future = date.getTime() > today.getTime()
      const level = (count === 0 ? 0 : Math.min(4, count)) as ActivityDay['level']
      if (!future && count > 0) {
        activeDays += 1
        totalUpdates += count
      }
      const label = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      const tooltip = future
        ? label
        : count === 0
          ? `${label} · No activity`
          : `${label} · ${count} session ${count === 1 ? 'update' : 'updates'}`
      column.push({ date, key, count, level, future, tooltip })
    }
    weeks.push(column)
  }

  const monthLabels: (string | null)[] = Array.from({ length: weekCount }, () => null)
  let lastMonth = -1
  weeks.forEach((column, i) => {
    const month = column[0].date.getMonth()
    if (i === 0 || month !== lastMonth) {
      monthLabels[i] = column[0].date.toLocaleDateString('en-US', { month: 'short' })
      lastMonth = month
    }
  })

  return {
    weeks,
    monthLabels,
    weekdayLabels: WEEKDAYS.map((name, i) => LABELLED_WEEKDAYS[i] ?? ''),
    activeDays,
    totalUpdates,
  }
}
