import { describe, it, expect } from 'vitest'
import { fallbackModelMeta, geminiModelMeta, parseOpenRouterPricing } from './modelMeta'
import { parseTranscriptionModel } from '@/lib/media/transcribe'

describe('modelMeta heuristics', () => {
  it('treats chat Gemini models as text-in/text-out with multimodal input, tools and reasoning', () => {
    const m = geminiModelMeta('gemini-2.5-flash')
    expect(m.chat).toBe(true)
    expect(m.input).toEqual(expect.arrayContaining(['text', 'image', 'audio', 'video', 'pdf']))
    expect(m.output).toEqual(['text'])
    expect(m.tools).toBe(true)
    expect(m.reasoning).toBe(true)
  })

  it('marks transcribe / image / audio generation models as non-chat', () => {
    expect(geminiModelMeta('gemini-3.5-transcribe').chat).toBe(false)
    expect(geminiModelMeta('gemini-3.5-transcribe').input).toEqual(expect.arrayContaining(['audio', 'text']))
    expect(geminiModelMeta('lyria-3-clip-preview').chat).toBe(false)
    expect(geminiModelMeta('gemini-3.1-flash-image').chat).toBe(false)
    expect(fallbackModelMeta('openrouter', 'openai/gpt-image-1').chat).toBe(false)
    expect(fallbackModelMeta('ollama', 'nomic-embed-text').chat).toBe(false)
  })

  it('parses OpenRouter pricing per token into USD per 1M tokens', () => {
    expect(parseOpenRouterPricing({ prompt: '0.00000015', completion: '0.0000006' })).toEqual({
      inputPerMillion: 0.15,
      outputPerMillion: 0.6,
    })
    expect(parseOpenRouterPricing({ prompt: '0', completion: '0' })).toEqual({
      inputPerMillion: 0,
      outputPerMillion: 0,
    })
    // variable / router pricing (-1) and malformed payloads are unknown
    expect(parseOpenRouterPricing({ prompt: '-1', completion: '-1' })).toBeNull()
    expect(parseOpenRouterPricing(null)).toBeNull()
    expect(parseOpenRouterPricing({ prompt: 'n/a', completion: '1' })).toBeNull()
  })

  it('parses local and cloud transcription model keys', () => {
    expect(parseTranscriptionModel('base')).toEqual({ kind: 'local', model: 'base' })
    expect(parseTranscriptionModel('gemini:gemini-3.5-transcribe')).toEqual({
      kind: 'cloud',
      provider: 'gemini',
      model: 'gemini-3.5-transcribe',
    })
    expect(parseTranscriptionModel('nonsense')).toEqual({ kind: 'local', model: 'base' })
  })
})

describe('modelMeta context window + reasoning capability for the composer', () => {
  it('exposes the 1M context window and effort levels for Gemini 3+', () => {
    const m = geminiModelMeta('gemini-3.5-flash-lite')
    expect(m.contextWindow).toBe(1_048_576)
    expect(m.reasoningMeta?.supported).toBe(true)
    expect(m.reasoningMeta?.levels).toEqual(expect.arrayContaining(['high']))
  })

  it('keeps fallback meta honest: no invented context window', () => {
    const m = fallbackModelMeta('openrouter', 'deepseek/deepseek-v4.1-flash-1214')
    expect(m.contextWindow).toBeUndefined()
    expect(m.reasoningMeta?.supported).toBe(false)
  })
})
