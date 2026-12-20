import { describe, expect, it } from 'vitest'
import { formatTurnMeta, parseChatTurns } from './transcript'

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
