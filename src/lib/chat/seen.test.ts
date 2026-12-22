import { afterEach, describe, expect, it, vi } from 'vitest'
import { findNewSinceIndex, readChatSeen, writeChatSeen } from './seen'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('findNewSinceIndex', () => {
  const msgs = [
    { role: 'user', at: 1000 },
    { role: 'assistant', at: 1100 },
    { role: 'user', at: 2000 },
    { role: 'assistant', at: 2100 },
  ]

  it('points at the first message newer than the last seen time', () => {
    expect(findNewSinceIndex(msgs, 1500)).toBe(2)
    expect(findNewSinceIndex(msgs, 1150)).toBe(2)
    expect(findNewSinceIndex(msgs, 2050)).toBe(3)
  })

  it('returns -1 when nothing is newer', () => {
    expect(findNewSinceIndex(msgs, 2500)).toBe(-1)
    expect(findNewSinceIndex(msgs, 2100)).toBe(-1)
  })

  it('falls back to the last assistant message when unread and no timestamps apply', () => {
    const old = [
      { role: 'user' },
      { role: 'assistant' },
      { role: 'user' },
      { role: 'assistant' },
    ]
    expect(findNewSinceIndex(old, null, true)).toBe(3)
    expect(findNewSinceIndex(old, null, false)).toBe(-1)
    expect(findNewSinceIndex(old, 999999, true)).toBe(3)
  })

  it('handles empty lists', () => {
    expect(findNewSinceIndex([], 5, true)).toBe(-1)
  })
})

describe('seen storage', () => {
  it('round-trips per chat and ignores garbage', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    })
    expect(readChatSeen('k_1')).toBeNull()
    writeChatSeen('k_1', 1700000000123)
    expect(readChatSeen('k_1')).toBe(1700000000123)
    expect(readChatSeen('k_2')).toBeNull()
    store.set('flowr.chatSeen.k_3', 'nonsense')
    expect(readChatSeen('k_3')).toBeNull()
  })
})
