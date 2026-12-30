import { describe, expect, it } from 'vitest'
import {
  autoFoldByRecency,
  dayGroupSections,
  groupChatsByDate,
  latestModifiedInSubtree,
  resolveCollapsed,
  toggleCollapsed,
} from './sidebarFold'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const NOW = 1_800_000_000_000
const ago = (ms: number) => new Date(NOW - ms).toISOString()

const chat = (id: string, age: number) => ({ id, updated_at: ago(age) })

describe('groupChatsByDate', () => {
  it('buckets chats into Today / Last 7 days / Last 30 days / Older', () => {
    const groups = groupChatsByDate(
      [chat('today', 2 * HOUR), chat('week', 3 * DAY), chat('month', 20 * DAY), chat('old', 90 * DAY)],
      NOW,
    )
    expect(groups.Today.map((c) => c.id)).toEqual(['today'])
    expect(groups['Last 7 days'].map((c) => c.id)).toEqual(['week'])
    expect(groups['Last 30 days'].map((c) => c.id)).toEqual(['month'])
    expect(groups.Older.map((c) => c.id)).toEqual(['old'])
  })
})

describe('autoFoldByRecency', () => {
  it('unfolds only the newest non-empty group (today) and collapses older ones', () => {
    const defaults = autoFoldByRecency(dayGroupSections(groupChatsByDate(
      [chat('today', HOUR), chat('week', 3 * DAY), chat('old', 60 * DAY)],
      NOW,
    )))
    expect(defaults).toEqual({
      Today: false,
      'Last 7 days': true,
      Older: true,
    })
    // Empty buckets never appear in the defaults.
    expect('Last 30 days' in defaults).toBe(false)
  })

  it('falls back to the newest non-empty group when today has no chats', () => {
    const defaults = autoFoldByRecency(dayGroupSections(groupChatsByDate(
      [chat('week-a', 2 * DAY), chat('week-b', 5 * DAY), chat('old', 60 * DAY)],
      NOW,
    )))
    expect(defaults).toEqual({ 'Last 7 days': false, Older: true })
    expect(defaults.Today).toBeUndefined()
  })

  it('handles a single group and an empty list', () => {
    expect(autoFoldByRecency([{ key: 'Today', count: 2, latest: 10 }])).toEqual({ Today: false })
    expect(autoFoldByRecency([])).toEqual({})
    expect(autoFoldByRecency([{ key: 'Today', count: 0, latest: 10 }])).toEqual({})
  })

  it('expandAll (search active) unfolds every non-empty group', () => {
    const sections = [
      { key: 'Today', count: 1, latest: 30 },
      { key: 'Older', count: 2, latest: 10 },
    ]
    expect(autoFoldByRecency(sections, { expandAll: true })).toEqual({ Today: false, Older: false })
  })
})

describe('resolveCollapsed / toggleCollapsed', () => {
  const defaults = { Today: false, Older: true }

  it('uses the default until the user toggles', () => {
    expect(resolveCollapsed('Today', defaults, {})).toBe(false)
    expect(resolveCollapsed('Older', defaults, {})).toBe(true)
  })

  it('first click on an auto-collapsed group opens it, second click closes it again', () => {
    let overrides: Record<string, boolean | undefined> = {}
    overrides = toggleCollapsed('Older', defaults, overrides)
    expect(resolveCollapsed('Older', defaults, overrides)).toBe(false)
    overrides = toggleCollapsed('Older', defaults, overrides)
    expect(resolveCollapsed('Older', defaults, overrides)).toBe(true)
  })

  it('keeps manual overrides when defaults change (new chat arrives in another group)', () => {
    let overrides: Record<string, boolean | undefined> = {}
    overrides = toggleCollapsed('Today', defaults, overrides) // user closes Today
    expect(overrides.Today).toBe(true)
    const newDefaults = { Today: true, Older: false }
    expect(resolveCollapsed('Today', newDefaults, overrides)).toBe(true) // manual wins
    expect(resolveCollapsed('Older', newDefaults, overrides)).toBe(false) // default applies
  })
})

describe('latestModifiedInSubtree', () => {
  const entities = [
    { id: 'f1', parentId: null, lastModified: 100 },
    { id: 'n1', parentId: 'f1', lastModified: 500 },
    { id: 'f2', parentId: null, lastModified: 900 },
    { id: 'n2', parentId: 'f2', lastModified: 200 },
  ]

  it('includes nested notes so a folder holding the newest note counts as newest', () => {
    expect(latestModifiedInSubtree('f1', entities)).toBe(500)
    expect(latestModifiedInSubtree('f2', entities)).toBe(900)
    expect(latestModifiedInSubtree('missing', entities)).toBe(0)
  })
})
