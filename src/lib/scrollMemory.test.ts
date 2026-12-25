import { describe, expect, it, beforeEach } from 'vitest'
import {
  clearChatScroll,
  clearScrollPosition,
  getChatScroll,
  getScrollPosition,
  saveChatScroll,
  saveScrollPosition,
} from './scrollMemory'

describe('scrollMemory', () => {
  beforeEach(() => {
    clearScrollPosition('note:n1')
    clearChatScroll('c1')
  })

  it('remembers a note offset and forgets the default top position', () => {
    expect(getScrollPosition('note:n1')).toBeNull()
    saveScrollPosition('note:n1', 412.7)
    expect(getScrollPosition('note:n1')).toBe(413)
    saveScrollPosition('note:n1', 0)
    expect(getScrollPosition('note:n1')).toBeNull()
  })

  it('ignores invalid offsets', () => {
    saveScrollPosition('note:n1', Number.NaN)
    saveScrollPosition('note:n1', -5)
    expect(getScrollPosition('note:n1')).toBeNull()
  })

  it('stores, replaces and clears a chat anchor', () => {
    expect(getChatScroll('c1')).toBeNull()
    saveChatScroll('c1', { messageId: 'm1', offset: -12 })
    expect(getChatScroll('c1')).toEqual({ messageId: 'm1', offset: -12 })
    saveChatScroll('c1', { messageId: 'm2', offset: 8 })
    expect(getChatScroll('c1')).toEqual({ messageId: 'm2', offset: 8 })
    clearChatScroll('c1')
    expect(getChatScroll('c1')).toBeNull()
  })

  it('keeps chats and notes independent', () => {
    saveScrollPosition('note:n1', 300)
    saveChatScroll('c1', { messageId: 'm1', offset: 0 })
    expect(getScrollPosition('note:n1')).toBe(300)
    expect(getChatScroll('c1')).toEqual({ messageId: 'm1', offset: 0 })
    clearChatScroll('c1')
    expect(getScrollPosition('note:n1')).toBe(300)
  })
})
