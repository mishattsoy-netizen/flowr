import { describe, expect, it } from 'vitest'
import { exactTime, shortAgo, timeAgo } from './timeAgo'

const NOW = new Date(2026, 11, 22, 23, 30, 0).getTime()
const MIN = 60_000

describe('timeAgo', () => {
  it('shows "just now" under a minute and handles minutes', () => {
    expect(timeAgo(NOW - 10_000, NOW)).toBe('just now')
    expect(timeAgo(NOW - 1 * MIN, NOW)).toBe('1 min ago')
    expect(timeAgo(NOW - 42 * MIN, NOW)).toBe('42 min ago')
  })

  it('shows hours up to a day', () => {
    expect(timeAgo(NOW - 60 * MIN, NOW)).toBe('1 hour ago')
    expect(timeAgo(NOW - 9 * 60 * MIN, NOW)).toBe('9 hours ago')
  })

  it('shows yesterday / days / date for older timestamps', () => {
    expect(timeAgo(NOW - 25 * 60 * MIN, NOW)).toBe('yesterday')
    expect(timeAgo(NOW - 3 * 24 * 60 * MIN, NOW)).toBe('3 days ago')
    const old = timeAgo(NOW - 30 * 24 * 60 * MIN, NOW)
    expect(old).not.toMatch(/ago|yesterday|just now/)
    expect(old.length).toBeGreaterThan(3)
  })

  it('never returns negative ages for future timestamps', () => {
    expect(timeAgo(NOW + 5_000, NOW)).toBe('just now')
  })

  it('exactTime includes the date and the clock time', () => {
    const s = exactTime(NOW)
    expect(s).toMatch(/2026/)
    expect(s).toContain(':')
  })
})

describe('shortAgo', () => {
  const now = new Date(2026, 11, 23, 12, 0, 0).getTime()
  it('formats compact units', () => {
    expect(shortAgo(now - 20_000, now)).toBe('now')
    expect(shortAgo(now - 5 * 60_000, now)).toBe('5m')
    expect(shortAgo(now - 2 * 3600_000, now)).toBe('2h')
    expect(shortAgo(now - 3 * 86_400_000, now)).toBe('3d')
  })
  it('falls back to a short date after a week', () => {
    const old = new Date(2026, 10, 20, 9, 0, 0).getTime()
    expect(shortAgo(old, now)).toMatch(/Nov/)
  })
})
