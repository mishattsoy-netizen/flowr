import { describe, it, expect, afterEach, vi } from 'vitest'
import { createModelClient, lmstudioBaseUrl, ollamaBaseUrl } from './index'
import { ModelError } from './types'
import { lastRequestHeaders, sse, stubFetch, streamResponse } from './testHelpers'

afterEach(() => vi.unstubAllGlobals())

describe('base URLs', () => {
  it('lmstudioBaseUrl appends /v1 once and uses the default when empty', () => {
    expect(lmstudioBaseUrl(undefined)).toBe('http://127.0.0.1:1234/v1')
    expect(lmstudioBaseUrl('http://127.0.0.1:1234')).toBe('http://127.0.0.1:1234/v1')
    expect(lmstudioBaseUrl('http://127.0.0.1:1234/')).toBe('http://127.0.0.1:1234/v1')
    expect(lmstudioBaseUrl('http://localhost:1234/v1')).toBe('http://localhost:1234/v1')
  })
  it('ollamaBaseUrl strips trailing slashes and defaults', () => {
    expect(ollamaBaseUrl(undefined)).toBe('http://127.0.0.1:11434')
    expect(ollamaBaseUrl(' http://127.0.0.1:9999/ ')).toBe('http://127.0.0.1:9999')
  })
})

describe('createModelClient', () => {
  it('rejects an empty model name with a readable ModelError', () => {
    expect(() => createModelClient({ provider: 'ollama', model: '  ' }, {})).toThrow(ModelError)
    try {
      createModelClient({ provider: 'lmstudio', model: '' }, {})
    } catch (e) {
      expect((e as ModelError).retryable).toBe(false)
      expect((e as ModelError).message).toContain('No model is selected')
    }
  })

  it('requires API keys for openrouter and gemini (never falls through)', () => {
    expect(() => createModelClient({ provider: 'openrouter', model: 'x/y' }, {})).toThrow(/OPENROUTER_API_KEY is not set/)
    expect(() => createModelClient({ provider: 'gemini', model: 'gemini-2.0-flash' }, { OPENROUTER_API_KEY: 'k' })).toThrow(
      /GEMINI_API_KEY is not set/,
    )
  })

  it('labels every provider with its model', () => {
    expect(createModelClient({ provider: 'ollama', model: 'llama3' }, {}).label).toBe('Ollama · llama3')
    expect(createModelClient({ provider: 'lmstudio', model: 'qwen' }, {}).label).toBe('LM Studio · qwen')
    expect(createModelClient({ provider: 'openrouter', model: 'x/y' }, { OPENROUTER_API_KEY: 'k' }).label).toBe('OpenRouter · x/y')
    expect(createModelClient({ provider: 'gemini', model: 'gemini-2.0-flash' }, { GEMINI_API_KEY: 'k' }).label).toBe(
      'Gemini · gemini-2.0-flash',
    )
  })

  it('routes lmstudio through /v1/chat/completions with the configured URL', async () => {
    const fetchFn = stubFetch(() => streamResponse(sse([{ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }])))
    await createModelClient({ provider: 'lmstudio', model: 'qwen', lmstudioUrl: 'http://127.0.0.1:1234' }, {}).chat({
      messages: [{ role: 'user', content: 'hi' }],
    })
    expect(String(fetchFn.mock.calls[0][0])).toBe('http://127.0.0.1:1234/v1/chat/completions')
  })

  it('routes openrouter through the default base with attribution headers, include_usage and the bearer key', async () => {
    const fetchFn = stubFetch(() => streamResponse(sse([{ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }])))
    await createModelClient({ provider: 'openrouter', model: 'deepseek/deepseek-chat' }, { OPENROUTER_API_KEY: ' sk-or-1 ' }).chat({
      messages: [{ role: 'user', content: 'hi' }],
    })
    expect(String(fetchFn.mock.calls[0][0])).toBe('https://openrouter.ai/api/v1/chat/completions')
    const headers = lastRequestHeaders(fetchFn)
    expect(headers.authorization).toBe('Bearer sk-or-1')
    expect(headers['X-Title']).toBe('Flowr')
    expect(headers['HTTP-Referer']).toContain('github.com/mishattsoy-netizen/flowr')
    const body = JSON.parse(String(fetchFn.mock.calls[0][1]?.body)) as Record<string, unknown>
    expect(body.stream_options).toEqual({ include_usage: true })
  })

  it('routes ollama through the native /api/chat endpoint', async () => {
    const fetchFn = stubFetch(
      () => new Response('{"message":{"content":"ok"},"done":true,"done_reason":"stop"}\n', { status: 200 }),
    )
    await createModelClient({ provider: 'ollama', model: 'llama3', ollamaUrl: 'http://127.0.0.1:5555/' }, {}).chat({
      messages: [{ role: 'user', content: 'hi' }],
    })
    expect(String(fetchFn.mock.calls[0][0])).toBe('http://127.0.0.1:5555/api/chat')
  })

  it('routes gemini to streamGenerateContent with the google key header', async () => {
    const fetchFn = stubFetch(() => streamResponse(sse([{ candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] }])))
    await createModelClient({ provider: 'gemini', model: 'gemini-2.0-flash' }, { GEMINI_API_KEY: 'gk' }).chat({
      messages: [{ role: 'user', content: 'hi' }],
    })
    expect(String(fetchFn.mock.calls[0][0])).toContain('models/gemini-2.0-flash:streamGenerateContent?alt=sse')
    expect(lastRequestHeaders(fetchFn)['x-goog-api-key']).toBe('gk')
  })
})
