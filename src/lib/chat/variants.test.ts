import { describe, expect, it } from 'vitest'
import { formatChatTurns, formatTurnMeta, parseChatTurns, variantFromTurn } from './transcript'

describe('reply variants (Slice 5k.6)', () => {
  const body = [
    '## User',
    '',
    'hi',
    '',
    '## Flowr',
    '',
    'first answer',
    '',
    '<!-- turn: {"at":1798000000000,"model":"Gemini · g","durationMs":900} -->',
  ].join('\n')

  it('builds the base variant from a persisted assistant turn', () => {
    const turn = parseChatTurns(body)[1]
    expect(variantFromTurn(turn)).toMatchObject({
      content: 'first answer',
      model: 'Gemini · g',
      durationMs: 900,
      at: 1798000000000,
    })
  })

  it('round-trips turns with variants through formatChatTurns', () => {
    const turns = parseChatTurns(body)
    const base = variantFromTurn(turns[1])
    const alt = { content: 'second answer', toolLog: '{"name":"x"} → ok', model: 'Gemini · g', durationMs: 500, at: 1798000001000 }
    turns[1] = {
      ...turns[1],
      content: alt.content,
      tools: ['{"name":"x"} → ok'],
      meta: { ...(turns[1].meta ?? {}), variants: [base, alt], activeVariant: 1 },
    }
    const out = parseChatTurns(formatChatTurns(turns))
    expect(out).toHaveLength(2)
    expect(out[1].content).toBe('second answer')
    expect(out[1].tools).toEqual(['{"name":"x"} → ok'])
    expect(out[1].meta?.variants).toHaveLength(2)
    expect(out[1].meta?.variants?.[0].content).toBe('first answer')
    expect(out[1].meta?.activeVariant).toBe(1)
  })

  it('keeps plain turns without variants byte-compatible', () => {
    const out = formatChatTurns(parseChatTurns(body))
    expect(out).toContain('## User\n\nhi')
    expect(out).toContain('## Flowr\n\nfirst answer')
    expect(out).toContain('<!-- turn: ')
  })

  it('formatTurnMeta survives the variants payload', () => {
    const meta = JSON.parse(formatTurnMeta({ activeVariant: 0, variants: [{ content: 'a' }] }))
    expect(meta.variants[0].content).toBe('a')
    expect(meta.activeVariant).toBe(0)
  })
})
