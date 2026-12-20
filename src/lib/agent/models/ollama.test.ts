import { describe, it, expect, afterEach, vi } from 'vitest'
import { ollama } from './ollama'
import { ModelError } from './types'
import { bodyStream, jsonResponse, lastRequestBody, ndjson, ndjsonResponse, stubFetch } from './testHelpers'

afterEach(() => vi.unstubAllGlobals())

function ok(content: string, extra: Record<string, unknown> = {}) {
  return { model: 'qwen3.5:9b', message: { role: 'assistant', content }, done: false, ...extra }
}

describe('ollama client — request', () => {
  it('posts to /api/chat with messages, tools and options, mapping assistant tool calls to objects', async () => {
    const fetchFn = stubFetch(() => ndjsonResponse([ok('hi'), { done: true, done_reason: 'stop' }]))
    const client = ollama({ model: 'qwen3.5:9b', temperature: 0.2, baseUrl: 'http://127.0.0.1:11434/' })
    await client.chat({
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'list tasks' },
        { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'list_tasks', arguments: '{"filter":"open"}' } }] },
        { role: 'tool', tool_call_id: 'c1', name: 'list_tasks', content: '[]' },
      ],
      tools: [{ name: 'list_tasks', description: 'list tasks', parameters: { type: 'object', properties: {} } }],
    })
    expect(String(fetchFn.mock.calls[0][0])).toBe('http://127.0.0.1:11434/api/chat')
    const body = lastRequestBody(fetchFn)
    expect(body.model).toBe('qwen3.5:9b')
    expect(body.stream).toBe(true)
    expect(body.options).toEqual({ temperature: 0.2 })
    expect(body.tools).toEqual([
      { type: 'function', function: { name: 'list_tasks', description: 'list tasks', parameters: { type: 'object', properties: {} } } },
    ])
    const messages = body.messages as Array<Record<string, unknown>>
    expect(messages[0]).toEqual({ role: 'system', content: 'sys' })
    expect(messages[2]).toEqual({ role: 'assistant', content: '', tool_calls: [{ function: { name: 'list_tasks', arguments: { filter: 'open' } } }] })
    expect(messages[3]).toEqual({ role: 'tool', content: '[]', tool_name: 'list_tasks' })
    expect(client.label).toBe('Ollama · qwen3.5:9b')
  })
})

describe('ollama client — streaming', () => {
  it('streams content deltas, reports usage from eval counts and the done_reason', async () => {
    const deltas: string[] = []
    stubFetch(() =>
      ndjsonResponse([
        ok('One '),
        ok('two'),
        { model: 'qwen3.5:9b', message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 20, eval_count: 5 },
      ]),
    )
    const res = await ollama({ model: 'qwen3.5:9b' }).chat({ messages: [{ role: 'user', content: 'count' }], onDelta: (t) => deltas.push(t) })
    expect(res.text).toBe('One two')
    expect(deltas).toEqual(['One ', 'two'])
    expect(res.usage).toEqual({ promptTokens: 20, completionTokens: 5 })
    expect(res.finishReason).toBe('stop')
    expect(res.model).toBe('qwen3.5:9b')
  })

  it('normalises tool_calls with object arguments and synthesises ids', async () => {
    stubFetch(() =>
      ndjsonResponse([
        {
          message: {
            role: 'assistant',
            content: '',
            tool_calls: [
              { function: { name: 'read_content', arguments: { path: 'notes/a.md' } } },
              { function: { name: 'list_tasks', arguments: {} } },
            ],
          },
          done: false,
        },
        { message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop' },
      ]),
    )
    const res = await ollama({ model: 'qwen3.5:9b' }).chat({ messages: [{ role: 'user', content: 'go' }] })
    expect(res.toolCalls).toEqual([
      { id: 'call_0_read_content', name: 'read_content', arguments: '{"path":"notes/a.md"}' },
      { id: 'call_1_list_tasks', name: 'list_tasks', arguments: '{}' },
    ])
  })

  it('keeps string arguments as sent and handles CRLF/partial lines', async () => {
    const lines = ndjson([
      { message: { content: 'x', tool_calls: [{ function: { name: 't', arguments: '{"a":1}' } }] }, done: false },
      { done: true, done_reason: 'stop' },
    ]).join('\r\n')
    stubFetch(() => new Response(bodyStream([lines.slice(0, 12), lines.slice(12)])))
    const res = await ollama({ model: 'm' }).chat({ messages: [{ role: 'user', content: 'go' }] })
    expect(res.toolCalls[0]).toEqual({ id: 'call_0_t', name: 't', arguments: '{"a":1}' })
  })
})

describe('ollama client — errors', () => {
  it('HTTP 404 → "not installed" (non-retryable)', async () => {
    stubFetch(() => jsonResponse({ error: 'model "x" not found' }, 404))
    const err = (await ollama({ model: 'x' }).chat({ messages: [{ role: 'user', content: 'hi' }] }).catch((e: unknown) => e)) as ModelError
    expect(err).toBeInstanceOf(ModelError)
    expect(err.retryable).toBe(false)
    expect(err.message).toContain('is not installed in Ollama')
    expect(err.message).toContain('ollama pull x')
  })

  it('HTTP 500 → retryable with provider detail', async () => {
    stubFetch(() => jsonResponse({ error: 'out of memory' }, 500))
    const err = (await ollama({ model: 'x' }).chat({ messages: [{ role: 'user', content: 'hi' }] }).catch((e: unknown) => e)) as ModelError
    expect(err.retryable).toBe(true)
    expect(err.message).toContain('out of memory')
  })

  it('connection refused → retryable "Cannot reach … is Ollama running?"', async () => {
    stubFetch(() => {
      throw new TypeError('fetch failed')
    })
    const err = (await ollama({ model: 'x' }).chat({ messages: [{ role: 'user', content: 'hi' }] }).catch((e: unknown) => e)) as ModelError
    expect(err.retryable).toBe(true)
    expect(err.message).toContain('Cannot reach ollama at http://127.0.0.1:11434')
    expect(err.message).toContain('is Ollama running?')
  })

  it('an error line inside the NDJSON stream → ModelError', async () => {
    stubFetch(() => ndjsonResponse([ok('partial'), { error: 'runner crashed' }]))
    const err = (await ollama({ model: 'x' }).chat({ messages: [{ role: 'user', content: 'hi' }] }).catch((e: unknown) => e)) as ModelError
    expect(err).toBeInstanceOf(ModelError)
    expect(err.retryable).toBe(true)
    expect(err.message).toContain('runner crashed')
  })

  it('empty stream → retryable ModelError', async () => {
    stubFetch(() => new Response(''))
    const err = (await ollama({ model: 'x' }).chat({ messages: [{ role: 'user', content: 'hi' }] }).catch((e: unknown) => e)) as ModelError
    expect(err.retryable).toBe(true)
    expect(err.message).toContain('empty stream')
  })
})
