import { describe, expect, it } from 'vitest'
import { formatTurnMeta, parseChatTurns } from './transcript'
import { formatQuotePrompt, messagesFromTranscript } from '@/data/chatStore'

describe('turn meta comments', () => {
  it('round-trips reasoning, duration, usage and context window', () => {
    const meta = {
      durationMs: 244_000,
      reasoning: 'thought about it',
      tokens: { promptTokens: 6200, completionTokens: 410 },
      contextWindow: 64_000,
      model: 'LM Studio · qwen',
    }
    const body = [
      '## User',
      '',
      'hi',
      '',
      '## Flowr',
      '',
      'Hello!',
      '',
      `<!-- tool: {"name":"read_content","ok":true} -->`,
      `<!-- turn: ${formatTurnMeta(meta)} -->`,
    ].join('\n')
    const turns = parseChatTurns(body)
    expect(turns).toHaveLength(2)
    expect(turns[1].content).toBe('Hello!')
    expect(turns[1].tools).toHaveLength(1)
    expect(turns[1].meta).toEqual(meta)
  })

  it('escapes comment terminators inside meta strings', () => {
    const encoded = formatTurnMeta({ reasoning: 'a --> b' })
    expect(encoded).not.toContain('-->')
    const turns = parseChatTurns(`## Flowr\n\nok\n\n<!-- turn: ${encoded} -->\n`)
    expect(turns[0].meta?.reasoning).toBe('a --> b')
  })

  it('ignores malformed meta without losing the turn', () => {
    const turns = parseChatTurns('## Flowr\n\nok\n\n<!-- turn: {not json} -->\n')
    expect(turns[0].content).toBe('ok')
    expect(turns[0].meta).toBeUndefined()
  })
})

describe('reply quotes', () => {
  it('round-trips a quoted reply through the transcript', () => {
    const body = [
      '## User',
      '',
      formatQuotePrompt({ author: 'flowr', text: 'base model, this is a fair swap.' }),
      '',
      'what do you mean?',
      '',
      '## Flowr',
      '',
      'I mean the smaller quant loses quality.',
    ].join('\n')
    const msgs = messagesFromTranscript({ body })
    expect(msgs[0].quote).toEqual({ author: 'flowr', text: 'base model, this is a fair swap.' })
    expect(msgs[0].content).toBe('what do you mean?')
    expect(msgs[1].content).toBe('I mean the smaller quant loses quality.')
  })

  it('collapses whitespace inside the quoted text', () => {
    expect(formatQuotePrompt({ author: 'you', text: 'line one\n\nline   two' })).toBe('> You: "line one line two"')
  })
})
