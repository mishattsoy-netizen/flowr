import { describe, it, expect } from 'vitest'
import { fallbackModelMeta, geminiModelMeta } from './modelMeta'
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
