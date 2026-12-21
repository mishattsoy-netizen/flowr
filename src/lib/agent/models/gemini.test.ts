import { describe, it, expect, afterEach, vi } from 'vitest'
import { gemini, toGeminiSchema } from './gemini'
import { ModelError } from './types'
import { jsonResponse, lastRequestBody, lastRequestHeaders, sse, stubFetch, streamResponse } from './testHelpers'

const KEY = 'test-gemini-key'
afterEach(() => vi.unstubAllGlobals())

function chunk(parts: Array<Record<string, unknown>>, finish?: string, usage?: Record<string, number>) {
  return {
    candidates: [{ content: { role: 'model', parts }, ...(finish ? { finishReason: finish } : {}) }],
    ...(usage ? { usageMetadata: usage } : {}),
  }
}

describe('gemini client — grounding', () => {
  it('throws synchronously without an API key', () => {
    expect(() => gemini({ apiKey: '   ', model: 'gemini-2.0-flash' })).toThrow(ModelError)
  })

  it('label strips a models/ prefix from the model', () => {
    expect(gemini({ apiKey: KEY, model: 'models/gemini-2.0-flash' }).label).toBe('Gemini · gemini-2.0-flash')
  })
})

describe('gemini client — request mapping', () => {
  it('maps system → systemInstruction, tool calls/results → functionCall/functionResponse, merges same-role parts', async () => {
    const fetchFn = stubFetch(() => streamResponse(sse([chunk([{ text: 'ok' }], 'STOP')])))
    const client = gemini({ apiKey: KEY, model: 'models/gemini-2.0-flash', temperature: 0.4 })
    await client.chat({
      messages: [
        { role: 'system', content: 'sys one' },
        { role: 'system', content: 'sys two' },
        { role: 'user', content: 'list my tasks' },
        {
          role: 'assistant',
          content: 'Checking…',
          tool_calls: [
            { id: 'c1', type: 'function', function: { name: 'list_tasks', arguments: '{"status":"open"}' } },
            { id: 'c2', type: 'function', function: { name: 'list_content', arguments: '{}' } },
          ],
        },
        { role: 'tool', tool_call_id: 'c1', name: 'list_tasks', content: '[]' },
        { role: 'tool', tool_call_id: 'c2', name: 'list_content', content: '["a.md"]' },
        { role: 'user', content: 'thanks, also read a.md' },
      ],
      tools: [{ name: 'list_tasks', description: 'list tasks', parameters: { type: 'object', properties: {} } }],
    })

    const url = String(fetchFn.mock.calls[0][0])
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?alt=sse')
    const headers = lastRequestHeaders(fetchFn)
    expect(headers['x-goog-api-key']).toBe(KEY)

    const body = lastRequestBody(fetchFn)
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'sys one\n\nsys two' }] })
    expect(body.generationConfig).toEqual({ temperature: 0.4 })
    expect(body.tools).toEqual([
      { functionDeclarations: [{ name: 'list_tasks', description: 'list tasks', parameters: { type: 'object', properties: {} } }] },
    ])
    const contents = body.contents as Array<{ role: string; parts: Array<Record<string, unknown>> }>
    expect(contents[0]).toEqual({ role: 'user', parts: [{ text: 'list my tasks' }] })
    expect(contents[1]).toEqual({
      role: 'model',
      parts: [
        { text: 'Checking…' },
        { functionCall: { name: 'list_tasks', args: { status: 'open' } } },
        { functionCall: { name: 'list_content', args: {} } },
      ],
    })
    // two tool results + the trailing user text merge into one user content
    expect(contents[2]).toEqual({
      role: 'user',
      parts: [
        { functionResponse: { name: 'list_tasks', response: { result: '[]' } } },
        { functionResponse: { name: 'list_content', response: { result: '["a.md"]' } } },
        { text: 'thanks, also read a.md' },
      ],
    })
    expect(contents).toHaveLength(3)
  })
})

describe('gemini client — streaming', () => {
  it('streams text parts in order, maps finishReason MAX_TOKENS → length and reads usage', async () => {
    const deltas: string[] = []
    stubFetch(() =>
      streamResponse(
        sse([
          { ...chunk([{ text: 'Hel' }]), modelVersion: 'gemini-2.0-flash-001' },
          chunk([{ text: 'lo' }], 'MAX_TOKENS', { promptTokenCount: 30, candidatesTokenCount: 7 }),
        ]),
      ),
    )
    const res = await gemini({ apiKey: KEY, model: 'gemini-2.0-flash' }).chat({
      messages: [{ role: 'user', content: 'hi' }],
      onDelta: (t) => deltas.push(t),
    })
    expect(res.text).toBe('Hello')
    expect(deltas).toEqual(['Hel', 'lo'])
    expect(res.finishReason).toBe('length')
    expect(res.usage).toEqual({ promptTokens: 30, completionTokens: 7 })
    expect(res.model).toBe('gemini-2.0-flash-001')
  })

  it('converts functionCall parts into tool calls with stringified args and synthesised ids', async () => {
    stubFetch(() =>
      streamResponse(
        sse([
          chunk([{ functionCall: { name: 'read_content', args: { path: 'notes/a.md' } } }]),
          chunk([{ functionCall: { name: 'list_tasks', args: {} } }], 'STOP'),
        ]),
      ),
    )
    const res = await gemini({ apiKey: KEY, model: 'gemini-2.0-flash' }).chat({ messages: [{ role: 'user', content: 'go' }] })
    expect(res.toolCalls).toEqual([
      { id: 'call_0_read_content', name: 'read_content', arguments: '{"path":"notes/a.md"}' },
      { id: 'call_1_list_tasks', name: 'list_tasks', arguments: '{}' },
    ])
    expect(res.finishReason).toBe('stop')
  })
})

describe('gemini client — errors', () => {
  it.each([
    [429, true],
    [500, true],
    [400, false],
    [403, false],
  ])('HTTP %s → retryable=%s with the provider message', async (status, retryable) => {
    stubFetch(() => jsonResponse({ error: { message: 'quota exceeded', code: status } }, status))
    const err = (await gemini({ apiKey: KEY, model: 'gemini-2.0-flash' })
      .chat({ messages: [{ role: 'user', content: 'hi' }] })
      .catch((e: unknown) => e)) as ModelError
    expect(err).toBeInstanceOf(ModelError)
    expect(err.provider).toBe('gemini')
    expect(err.status).toBe(status)
    expect(err.retryable).toBe(retryable)
    expect(err.message).toContain('quota exceeded')
  })

  it('HTTP 404 → model not found, non-retryable', async () => {
    stubFetch(() => jsonResponse({ error: { message: 'models/nope is not found' } }, 404))
    const err = (await gemini({ apiKey: KEY, model: 'nope' })
      .chat({ messages: [{ role: 'user', content: 'hi' }] })
      .catch((e: unknown) => e)) as ModelError
    expect(err.retryable).toBe(false)
    expect(err.message).toContain('Model "nope" was not found (HTTP 404)')
  })

  it('empty stream → retryable ModelError', async () => {
    stubFetch(() => streamResponse(['data: [DONE]\n\n']))
    const err = (await gemini({ apiKey: KEY, model: 'gemini-2.0-flash' })
      .chat({ messages: [{ role: 'user', content: 'hi' }] })
      .catch((e: unknown) => e)) as ModelError
    expect(err.retryable).toBe(true)
    expect(err.message).toContain('empty stream')
  })

  it('network error → retryable', async () => {
    stubFetch(() => {
      throw new TypeError('fetch failed')
    })
    const err = (await gemini({ apiKey: KEY, model: 'gemini-2.0-flash' })
      .chat({ messages: [{ role: 'user', content: 'hi' }] })
      .catch((e: unknown) => e)) as ModelError
    expect(err.retryable).toBe(true)
    expect(err.message).toContain('Cannot reach gemini')
  })
})

describe('toGeminiSchema (function declarations)', () => {
  it('converts nullable union types to single type + nullable and strips null from enums', () => {
    const out = toGeminiSchema({
      type: 'object',
      required: ['due'],
      properties: {
        due: { type: ['string', 'null'], description: 'Due date or null.' },
        priority: { type: ['string', 'null'], enum: ['low', 'high', null] },
        tags: { type: 'array', items: { anyOf: [{ type: 'string' }] } },
      },
    }) as Record<string, any>
    expect(out.type).toBe('object');
    expect(out.properties.due).toEqual({ type: 'string', nullable: true, description: 'Due date or null.' });
    expect(out.properties.priority).toEqual({ type: 'string', nullable: true, enum: ['low', 'high'] });
    // unknown keywords (anyOf here) are dropped instead of being sent to Gemini
    expect(out.properties.tags.items).toEqual({});
  })

  it('drops keywords Gemini rejects (additionalProperties) and keeps supported ones', () => {
    const out = toGeminiSchema({
      type: 'object',
      additionalProperties: false,
      properties: { path: { type: 'string', description: 'p' } },
      required: ['path'],
    }) as Record<string, any>
    expect(out.additionalProperties).toBeUndefined();
    expect(out.required).toEqual(['path']);
    expect(out.properties.path).toEqual({ type: 'string', description: 'p' });
  })
})
