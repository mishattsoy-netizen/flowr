import { describe, expect, it } from 'vitest'
import {
  CHAT_SEARCH_MIN_CHARS,
  CHAT_SEARCH_MIN_MESSAGES,
  findMatches,
  isLongChat,
} from './search'

describe('isLongChat', () => {
  it('is false for short chats', () => {
    expect(isLongChat([])).toBe(false)
    expect(isLongChat([{ content: 'hi' }, { content: 'hello' }])).toBe(false)
  })
  it('is true at the message or character threshold', () => {
    const many = Array.from({ length: CHAT_SEARCH_MIN_MESSAGES }, () => ({ content: 'x' }))
    expect(isLongChat(many)).toBe(true)
    const long = [{ content: 'a'.repeat(CHAT_SEARCH_MIN_CHARS) }, { content: 'a' }]
    expect(isLongChat(long)).toBe(true)
    expect(isLongChat([{ content: 'a'.repeat(CHAT_SEARCH_MIN_CHARS - 1) }])).toBe(false)
  })
})

describe('findMatches', () => {
  it('finds case-insensitive non-overlapping matches', () => {
    expect(findMatches('Ask about ask and ASK', 'ask')).toEqual([
      { start: 0, end: 3 },
      { start: 10, end: 13 },
      { start: 18, end: 21 },
    ])
    expect(findMatches('aaaa', 'aa')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ])
  })
  it('returns nothing for blank queries or texts', () => {
    expect(findMatches('hello', '')).toEqual([])
    expect(findMatches('hello', '   ')).toEqual([])
    expect(findMatches('', 'x')).toEqual([])
    expect(findMatches('hello', 'zzz')).toEqual([])
  })
})
