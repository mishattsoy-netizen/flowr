import { describe, expect, it } from 'vitest'
import { buildCodeActivity } from './codeActivity'

function localIso(year: number, monthIndex: number, day: number, hour = 12): string {
  return new Date(year, monthIndex, day, hour).toISOString()
}

describe('buildCodeActivity', () => {
  const now = new Date(2026, 11, 30, 12) // Wed, Dec 30 2026

  it('counts only Code sessions, buckets by local day and caps the level at 4', () => {
    const activity = buildCodeActivity(
      [
        { session_mode: 'code', updated: localIso(2026, 11, 30, 9) },
        { session_mode: 'code', updated: localIso(2026, 11, 30, 10) },
        { session_mode: 'code', updated: localIso(2026, 11, 30, 11) },
        { session_mode: 'code', updated: localIso(2026, 11, 30, 12) },
        { session_mode: 'code', updated: localIso(2026, 11, 30, 13) },
        { session_mode: 'code', updated: localIso(2026, 11, 29, 10) },
        { session_mode: 'chat', updated: localIso(2026, 11, 28, 10) },
        { session_mode: 'code', created: 'not-a-date' },
      ],
      { weeks: 22, now },
    )

    expect(activity.weeks).toHaveLength(22)
    expect(activity.weeks.every((w) => w.length === 7)).toBe(true)
    expect(activity.activeDays).toBe(2)
    expect(activity.totalUpdates).toBe(6)

    const allDays = activity.weeks.flat()
    const today = allDays.find((d) => d.key === '2026-12-30')
    expect(today?.count).toBe(5)
    expect(today?.level).toBe(4)
    expect(today?.tooltip).toBe('Dec 30 · 5 session updates')
    const chatOnlyDay = allDays.find((d) => d.key === '2026-11-28')
    expect(chatOnlyDay?.count).toBe(0)
  })

  it('keeps Mon-first columns, marks future days and labels month changes', () => {
    const activity = buildCodeActivity([], { weeks: 22, now })

    expect(activity.weekdayLabels[0]).toBe('Mon')
    expect(activity.weekdayLabels[2]).toBe('Wed')
    expect(activity.weekdayLabels[4]).toBe('Fri')
    expect(activity.weekdayLabels[6]).toBe('')

    const lastColumn = activity.weeks[21]
    expect(lastColumn[0].date.getDay()).toBe(1) // Monday
    expect(lastColumn[0].future).toBe(false)
    expect(lastColumn[2].key).toBe('2026-12-30')
    expect(lastColumn[2].future).toBe(false)
    expect(lastColumn[3].future).toBe(true)
    expect(lastColumn[0].tooltip).toContain('No activity')
    const labels = activity.monthLabels.filter(Boolean)
    expect(labels.length).toBeGreaterThanOrEqual(4)
    expect(activity.activeDays).toBe(0)
    expect(activity.totalUpdates).toBe(0)
  })
})
