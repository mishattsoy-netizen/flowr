import { describe, expect, it } from 'vitest'
import { exactTime, timeAgo } from './timeAgo'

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
