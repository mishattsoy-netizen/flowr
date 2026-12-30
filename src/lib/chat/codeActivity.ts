import { parseChatTurns } from '@/lib/chat/transcript'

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
  /** Human-readable hover text, e.g. "Dec 30 · 2 turns". */
  tooltip: string
}

export interface CodeActivity {
  weeks: ActivityDay[][]
  /** Month abbreviation per week column (null when the month did not change). */
  monthLabels: (string | null)[]
  /** Weekday row labels; only Mon / Wed / Fri are populated, GitHub-style. */
  weekdayLabels: string[]
  activeDays: number
  total: number
  unitOne: string
  unitMany: string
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
 * Build a GitHub-style contribution grid from per-day counts: each cell is one local day
 * (Mon → Sun rows, one week per column), lit by how many events happened that day.
 */
export function buildActivityCalendar(
  dayCounts: Map<string, number>,
  {
    weeks: weekCount = 22,
    now = new Date(),
    unitOne = 'turn',
    unitMany = 'turns',
  }: { weeks?: number; now?: Date; unitOne?: string; unitMany?: string } = {},
): CodeActivity {
  const today = startOfDay(now)

  // Monday of the current week, then step back to the first column.
  const mondayOffset = (today.getDay() + 6) % 7
  const start = new Date(today)
  start.setDate(today.getDate() - mondayOffset - (weekCount - 1) * 7)

  const weeks: ActivityDay[][] = []
  let activeDays = 0
  let total = 0
  for (let w = 0; w < weekCount; w++) {
    const column: ActivityDay[] = []
    for (let d = 0; d < 7; d++) {
      const date = new Date(start)
      date.setDate(start.getDate() + w * 7 + d)
      const key = dayKey(date)
      const count = dayCounts.get(key) ?? 0
      const future = date.getTime() > today.getTime()
      const level = (count === 0 ? 0 : Math.min(4, count)) as ActivityDay['level']
      if (!future && count > 0) {
        activeDays += 1
        total += count
      }
      const label = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      const tooltip = future
        ? label
        : count === 0
          ? `${label} · No activity`
          : `${label} · ${count} ${count === 1 ? unitOne : unitMany}`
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
    total,
    unitOne,
    unitMany,
  }
}

/**
 * Count Code session updates per local day (fallback for when transcripts cannot be parsed).
 */
export function buildCodeActivity(
  sources: ActivitySource[],
  options: { weeks?: number; now?: Date; unitOne?: string; unitMany?: string } = {},
): CodeActivity {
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
  return buildActivityCalendar(counts, {
    ...options,
    unitOne: options.unitOne ?? 'session update',
    unitMany: options.unitMany ?? 'session updates',
  })
}

/**
 * Count persisted turns per local day across Code chat transcripts. Each turn carries its own
 * `at` timestamp in the transcript metadata, so days with real work light up even if the chat
 * was later updated on another day. Chats with no timestamped turns fall back to their updated
 * date (counted as one event) so a fresh session still leaves a mark.
 */
export function countChatTurnsByDay(
  chats: { body?: string; updated?: string; created?: string }[],
): Map<string, number> {
  const counts = new Map<string, number>()
  const add = (dateMs: number, amount = 1) => {
    if (!Number.isFinite(dateMs)) return
    const d = new Date(dateMs)
    const key = dayKey(d)
    counts.set(key, (counts.get(key) ?? 0) + amount)
  }

  for (const chat of chats) {
    let recorded = 0
    if (chat.body) {
      for (const turn of parseChatTurns(chat.body)) {
        const at = turn.meta?.at
        if (typeof at === 'number' && Number.isFinite(at)) {
          add(at)
          recorded += 1
        }
      }
    }
    if (recorded === 0) {
      const raw = chat.updated || chat.created
      if (raw) add(Date.parse(raw))
    }
  }
  return counts
}
