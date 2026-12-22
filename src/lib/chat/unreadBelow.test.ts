import { describe, expect, it } from 'vitest'
import { computeUnread, seenSnapshot, type UnreadMessage } from './unreadBelow'

const user = (id: string, content = 'hi'): UnreadMessage => ({ id, role: 'user', content })
const bot = (id: string, content: string, extra: Partial<UnreadMessage> = {}): UnreadMessage => ({
  id,
  role: 'assistant',
  content,
  ...extra,
})

describe('computeUnread', () => {
  it('is quiet when nothing changed', () => {
    const msgs = [user('u1'), bot('a1', 'done')]
    expect(computeUnread(msgs, seenSnapshot(msgs))).toEqual({ count: 0, streaming: false })
  })

  it('counts assistant replies that appear after the seen message', () => {
    const seen = seenSnapshot([user('u1'), bot('a1', 'done')])
    const msgs = [user('u1'), bot('a1', 'done'), user('u2', 'next'), bot('a2', 'answer')]
    expect(computeUnread(msgs, seen)).toEqual({ count: 1, streaming: false })
  })

  it('flags a streaming reply that arrived after the seen message', () => {
    const seen = seenSnapshot([user('u1'), bot('a1', 'done')])
    const msgs = [user('u1'), bot('a1', 'done'), user('u2', 'next'), bot('a2', '', { streaming: true })]
    expect(computeUnread(msgs, seen)).toEqual({ count: 0, streaming: true })
  })

  it('flags the watched reply as streaming when it grows', () => {
    const msgs = [user('u1'), bot('a1', '', { streaming: true })]
    const seen = seenSnapshot(msgs)
    msgs[1] = bot('a1', 'partial', { streaming: true })
    expect(computeUnread(msgs, seen)).toEqual({ count: 0, streaming: true })
  })

  it('counts the watched reply once it finishes even without new content (error card)', () => {
    const msgs = [user('u1'), bot('a1', '', { streaming: true })]
    const seen = seenSnapshot(msgs)
    msgs[1] = bot('a1', '', { error: 'Connection problem' })
    expect(computeUnread(msgs, seen)).toEqual({ count: 1, streaming: false })
  })

  it('counts the watched reply when it finishes with text', () => {
    const msgs = [user('u1'), bot('a1', '', { streaming: true })]
    const seen = seenSnapshot(msgs)
    msgs[1] = bot('a1', 'final answer')
    expect(computeUnread(msgs, seen)).toEqual({ count: 1, streaming: false })
  })

  it('handles the list being replaced (persisted ids) by falling back to position', () => {
    const seen = seenSnapshot([user('u1'), bot('a1', 'done')])
    const msgs = [user('md-u-0'), bot('md-a-1', 'done'), user('md-u-2'), bot('md-a-3', 'new')]
    expect(computeUnread(msgs, seen)).toEqual({ count: 1, streaming: false })
  })

  it('returns nothing without a snapshot or messages', () => {
    expect(computeUnread([user('u1')], null)).toEqual({ count: 0, streaming: false })
    expect(computeUnread([], seenSnapshot([]))).toEqual({ count: 0, streaming: false })
  })
})
