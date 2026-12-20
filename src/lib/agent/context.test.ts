import { describe, it, expect } from 'vitest'
import type { ChatMessage } from './models/types'
import {
  compressionSplitIndex,
  compressThresholdTokens,
  estimateTokens,
  isOverCompressThreshold,
  pruneMessages,
} from './context'

function toolMsgs(name: string, content: string): ChatMessage[] {
  return [
    { role: 'assistant', content: '', tool_calls: [{ id: `c_${name}`, type: 'function', function: { name, arguments: '{}' } }] },
    { role: 'tool', tool_call_id: `c_${name}`, name, content },
  ]
}

function big(n: number): string {
  return 'x'.repeat(n)
}

describe('estimateTokens / thresholds', () => {
  it('estimates chars/4, rounded up, including tool-call arguments', () => {
    const m: ChatMessage[] = [{ role: 'user', content: 'a'.repeat(400) }]
    expect(estimateTokens(m)).toBe(103) // (role 4 + content 400 + 8 overhead) / 4
    const withCall: ChatMessage[] = [
      { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'x', arguments: '{"a":1}' } }] },
    ]
    expect(estimateTokens(withCall)).toBeGreaterThan(estimateTokens([{ role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'x', arguments: '' } }] }]))
  })

  it('compress threshold is floor(window × share): 0.90 of 1000 = 900, 899 is under, 900 is over', () => {
    expect(compressThresholdTokens(1000, 0.9)).toBe(900)
    expect(isOverCompressThreshold(899, 1000, 0.9)).toBe(false)
    expect(isOverCompressThreshold(900, 1000, 0.9)).toBe(true)
    expect(compressThresholdTokens(8192, 0.9)).toBe(7372)
  })
})

describe('pruneMessages — no-op', () => {
  it('returns the same array untouched when under the limit', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hello' },
    ]
    const res = pruneMessages(messages, 10_000)
    expect(res.pruned).toBe(false)
    expect(res.messages).toBe(messages)
    expect(res.tokensBefore).toBe(res.tokensAfter)
  })
})

describe('pruneMessages — stage order', () => {
  it('stage 1: older duplicate tool result is stubbed, the newest is kept, input untouched', () => {
    const dupText = big(4000)
    const messages: ChatMessage[] = [
      { role: 'system', content: 'S' },
      { role: 'user', content: 'u' },
      ...toolMsgs('read_content', dupText),
      ...toolMsgs('read_content', dupText),
    ]
    const res = pruneMessages(messages, 1500)
    expect(res.pruned).toBe(true)
    const tools = res.messages.filter((m) => m.role === 'tool')
    expect(tools[0].content).toBe('[Duplicate of an earlier read_content result — omitted]')
    expect(tools[1].content).toBe(dupText)
    // original array not mutated
    expect(messages[3].content).toBe(dupText)
  })

  it('stage 2: tool results older than the last 6 messages become one-line stubs; recent ones stay', () => {
    const A = 'A'.repeat(3000)
    const B = 'B'.repeat(3000)
    const messages: ChatMessage[] = [
      { role: 'system', content: 'S' },
      { role: 'user', content: 'u' },
      ...toolMsgs('toolA', A), // indexes 2,3 — old
      ...toolMsgs('toolB', B), // indexes 4,5 — old
      ...toolMsgs('toolC', 'c'), // 6,7 — recent (within last 6)
      ...toolMsgs('toolD', 'd'), // 8,9 — recent
      ...toolMsgs('toolE', 'e'), // 10,11 — latest round (protected)
    ]
    expect(messages).toHaveLength(12)
    const res = pruneMessages(messages, 700)
    expect(res.pruned).toBe(true)
    const byName = (n: string) => res.messages.find((m) => m.role === 'tool' && m.name === n)!.content
    expect(byName('toolA')).toBe('[Earlier toolA result omitted (3000 chars) — not saved]')
    expect(byName('toolB')).toBe('[Earlier toolB result omitted (3000 chars) — not saved]')
    expect(byName('toolC')).toBe('c')
    expect(byName('toolE')).toBe('e')
    // round for toolA is still dropped only if tokens still over limit — with tiny stubs it fits, so keep rounds:
    expect(res.tokensAfter).toBeLessThanOrEqual(700)
  })

  it('stage 3: old assistant tool-call arguments are shortened to 200 chars', () => {
    const longArgs = JSON.stringify({ path: 'notes/a.md', body: 'y'.repeat(500) })
    const messages: ChatMessage[] = [
      { role: 'system', content: 'S' },
      { role: 'user', content: 'u' },
      { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'write', arguments: longArgs } }] },
      { role: 'tool', tool_call_id: 'c1', name: 'write', content: 'ok' },
      ...toolMsgs('a', '1'),
      ...toolMsgs('b', '2'),
      ...toolMsgs('c', '3'),
      ...toolMsgs('d', '4'),
      ...toolMsgs('e', '5'),
    ]
    // old args at index 2 (message count 14 → recentStart 8)
    const before = estimateTokens(messages)
    const limit = before - 60 // just enough to require the args shortening
    const res = pruneMessages(messages, limit)
    const assistant = res.messages.find((m) => m.tool_calls?.[0]?.id === 'c1')
    // Either shortened in place, or the whole round was dropped after shortening
    if (assistant) {
      const args = assistant.tool_calls![0].function.arguments
      expect(args.endsWith('… [shortened]')).toBe(true)
      expect(args.length).toBeLessThanOrEqual(220)
    } else {
      expect(res.messages.some((m) => m.tool_call_id === 'c1')).toBe(false)
    }
  })

  it('stage 4: drops the oldest complete tool round first, then plain old messages', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'u1' },
      { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'a', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'c1', name: 'a', content: 'r1' },
      { role: 'assistant', content: 'answer one' },
      { role: 'user', content: 'u2' },
      { role: 'assistant', content: 'answer two' },
      { role: 'user', content: 'current prompt' },
    ]
    const res = pruneMessages(messages, 20)
    expect(res.pruned).toBe(true)
    expect(res.messages[0]).toEqual({ role: 'system', content: 'sys' })
    expect(res.messages[res.messages.length - 1]).toEqual({ role: 'user', content: 'current prompt' })
    // the old tool round is gone
    expect(res.messages.some((m) => m.tool_call_id === 'c1')).toBe(false)
    // and older plain turns went before the newest ones
    const texts = res.messages.map((m) => m.content)
    expect(texts).not.toContain('answer two')
  })

  it('never prunes the system message, the current prompt or the latest round (stages 1–4)', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'SYS' },
      { role: 'user', content: 'old question' },
      { role: 'assistant', content: 'old answer' },
      { role: 'user', content: 'CURRENT PROMPT' },
      { role: 'assistant', content: '', tool_calls: [{ id: 'c9', type: 'function', function: { name: 'read', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'c9', name: 'read', content: 'LATEST RESULT' },
    ]
    const res = pruneMessages(messages, 30)
    expect(res.messages[0]).toEqual({ role: 'system', content: 'SYS' })
    expect(res.messages.some((m) => m.content === 'CURRENT PROMPT')).toBe(true)
    expect(res.messages.some((m) => m.content === 'LATEST RESULT')).toBe(true)
    expect(res.messages.some((m) => m.content === 'old question')).toBe(false)
  })
})

describe('pruneMessages — hard trim fallbacks', () => {
  it('stage 5: a giant tool result in the latest round is head+tail trimmed', () => {
    const giant = 'HEAD' + 'z'.repeat(20_000) + 'TAIL'
    const messages: ChatMessage[] = [
      { role: 'system', content: 'S' },
      { role: 'user', content: 'u' },
      ...toolMsgs('read', giant),
    ]
    const res = pruneMessages(messages, 500)
    const tool = res.messages.find((m) => m.role === 'tool')!
    expect(tool).toBeDefined()
    expect(tool.content).toContain('… [trimmed to fit the context window] …')
    expect(tool.content.startsWith('HEAD')).toBe(true)
    expect(tool.content.endsWith('TAIL')).toBe(true)
    expect(tool.content.length).toBeLessThan(1700)
    expect(res.messages[0]).toEqual({ role: 'system', content: 'S' })
  })

  it('stage 6: last resort keeps only system messages + the current prompt', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'S' },
      { role: 'user', content: 'CURRENT' },
      { role: 'assistant', content: 'a'.repeat(5000) },
    ]
    const res = pruneMessages(messages, 50)
    expect(res.messages).toHaveLength(2)
    expect(res.messages[0]).toEqual({ role: 'system', content: 'S' })
    expect(res.messages[1]).toEqual({ role: 'user', content: 'CURRENT' })
  })
})

describe('compressionSplitIndex', () => {
  it('keeps the last 2 rounds of plain history', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 's' },
      { role: 'user', content: 'u1' },
      { role: 'assistant', content: 'a1' },
      { role: 'user', content: 'u2' },
      { role: 'assistant', content: 'a2' },
      { role: 'user', content: 'u3' },
    ]
    expect(compressionSplitIndex(messages)).toBe(4)
  })

  it('treats a tool round (assistant + its tool results) as one unit', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 's' },
      { role: 'user', content: 'u' },
      ...toolMsgs('a', '1'),
      ...toolMsgs('b', '2'),
      ...toolMsgs('c', '3'),
    ]
    expect(messages).toHaveLength(8)
    expect(compressionSplitIndex(messages)).toBe(4)
  })

  it('never covers the current prompt and returns 1 when there is nothing to compress', () => {
    expect(compressionSplitIndex([{ role: 'system', content: 's' }, { role: 'user', content: 'hi' }])).toBe(1)
    expect(compressionSplitIndex([{ role: 'system', content: 's' }, { role: 'user', content: 'u1' }, { role: 'assistant', content: 'a1' }])).toBe(1)
    const withPromptLast: ChatMessage[] = [
      { role: 'system', content: 's' },
      { role: 'user', content: 'u1' },
      { role: 'assistant', content: 'a1' },
      { role: 'user', content: 'CURRENT' },
    ]
    expect(compressionSplitIndex(withPromptLast)).toBe(2)
  })
})
