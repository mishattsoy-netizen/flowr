import { describe, it, expect, afterEach, vi } from 'vitest'
import { openaiCompat } from './openaiCompat'
import { ModelError } from './types'
import { lastRequestBody, lastRequestHeaders, jsonResponse, sse, streamResponse, stubFetch } from './testHelpers'

const base = { provider: 'lmstudio', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen/qwen3.5-9b' }

function delta(d: Record<string, unknown>, finish: string | null = null) {
  return { choices: [{ delta: d, finish_reason: finish }] }
}

afterEach(() => vi.unstubAllGlobals())

describe('openaiCompat — request shape', () => {
  it('posts messages + tools to /chat/completions with stream: true', async () => {
    const fetchFn = stubFetch(() => streamResponse(sse([delta({ content: 'hi' }, 'stop')])))
    const client = openaiCompat({ ...base, temperature: 0.3, apiKey: 'sk-test', headers: { 'X-Title': 'Flowr' } })
    await client.chat({
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'list_tasks', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'c1', name: 'list_tasks', content: '[]' },
      ],
      tools: [{ name: 'list_tasks', description: 'list tasks', parameters: { type: 'object', properties: {} } }],
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
    const url = String(fetchFn.mock.calls[0][0])
    expect(url).toBe('http://127.0.0.1:1234/v1/chat/completions')
    const body = lastRequestBody(fetchFn)
    expect(body.model).toBe('qwen/qwen3.5-9b')
    expect(body.stream).toBe(true)
    expect(body.temperature).toBe(0.3)
    expect(body.tool_choice).toBe('auto')
    expect(body.tools).toEqual([
      { type: 'function', function: { name: 'list_tasks', description: 'list tasks', parameters: { type: 'object', properties: {} } } },
    ])
    const messages = body.messages as Array<Record<string, unknown>>
    expect(messages[0]).toEqual({ role: 'system', content: 'sys' })
    expect(messages[2].tool_calls).toHaveLength(1)
    expect(messages[3]).toEqual({ role: 'tool', content: '[]', tool_call_id: 'c1', name: 'list_tasks' })
    const headers = lastRequestHeaders(fetchFn)
    expect(headers.authorization).toBe('Bearer sk-test')
    expect(headers['X-Title']).toBe('Flowr')
  })

  it('omits tools/tool_choice/temperature/auth when absent and adds stream_options only when includeUsage', async () => {
    const fetchFn = stubFetch(() => streamResponse(sse([delta({ content: 'ok' }, 'stop')])))
    const client = openaiCompat({ ...base, includeUsage: true })
    await client.chat({ messages: [{ role: 'user', content: 'hi' }] })
    const body = lastRequestBody(fetchFn)
    expect(body.tools).toBeUndefined()
    expect(body.tool_choice).toBeUndefined()
    expect(body.temperature).toBeUndefined()
    expect(body.stream_options).toEqual({ include_usage: true })
    expect(lastRequestHeaders(fetchFn).authorization).toBeUndefined()
    expect(client.label).toBe('lmstudio · qwen/qwen3.5-9b')
  })
})

describe('openaiCompat — streaming text', () => {
  it('accumulates text deltas in order and reports usage, finishReason and model', async () => {
    const deltas: string[] = []
    stubFetch(() =>
      streamResponse(
        sse([
          { model: 'qwen/qwen3.5-9b', choices: [{ delta: { role: 'assistant', content: 'Hel' }, finish_reason: null }] },
          { choices: [{ delta: { content: 'lo' }, finish_reason: null }] },
          { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 3 } },
        ]),
      ),
    )
    const client = openaiCompat(base)
    const res = await client.chat({ messages: [{ role: 'user', content: 'hi' }], onDelta: (t) => deltas.push(t) })
    expect(res.text).toBe('Hello')
    expect(deltas).toEqual(['Hel', 'lo'])
    expect(res.finishReason).toBe('stop')
    expect(res.usage).toEqual({ promptTokens: 12, completionTokens: 3 })
    expect(res.model).toBe('qwen/qwen3.5-9b')
    expect(res.toolCalls).toEqual([])
  })

  it('reports cached prompt tokens from prompt_tokens_details (and DeepSeek cache hits)', async () => {
    stubFetch(() =>
      streamResponse(
        sse([
          { choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 80 } } },
        ]),
      ),
    )
    const a = await openaiCompat(base).chat({ messages: [{ role: 'user', content: 'hi' }] })
    expect(a.usage).toEqual({ promptTokens: 100, completionTokens: 5, cachedPromptTokens: 80 })
    stubFetch(() =>
      streamResponse(
        sse([
          { choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 40, completion_tokens: 2, prompt_cache_hit_tokens: 30 } },
        ]),
      ),
    )
    const b = await openaiCompat(base).chat({ messages: [{ role: 'user', content: 'hi' }] })
    expect(b.usage).toEqual({ promptTokens: 40, completionTokens: 2, cachedPromptTokens: 30 })
  })

  it('skips malformed lines, comments and stops at [DONE] (ignoring later data)', async () => {
    const chunks = [
      ': ping\n\n',
      'data: {not json}\n\n',
      'data: {"choices":[{"delta":{"content":"A"},"finish_reason":null}]}\n\n',
      'data: [DONE]\n\n',
      'data: {"choices":[{"delta":{"content":"AFTER-DONE"},"finish_reason":null}]}\n\n',
    ]
    stubFetch(() => streamResponse(chunks))
    const res = await openaiCompat(base).chat({ messages: [{ role: 'user', content: 'hi' }] })
    expect(res.text).toBe('A')
  })

  it('handles CRLF lines and a chunk split mid-line across reads', async () => {
    const payload = 'data: {"choices":[{"delta":{"content":"xy"},"finish_reason":"stop"}]}\r\n\r\ndata: [DONE]\r\n\r\n'
    stubFetch(() => streamResponse([payload.slice(0, 10), payload.slice(10, 33), payload.slice(33)]))
    const res = await openaiCompat(base).chat({ messages: [{ role: 'user', content: 'hi' }] })
    expect(res.text).toBe('xy')
    expect(res.finishReason).toBe('stop')
  })
})

describe('openaiCompat — tool calls', () => {
  it('accumulates streamed tool-call arguments and emits both calls in order', async () => {
    stubFetch(() =>
      streamResponse(
        sse([
          delta({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'read_content', arguments: '' } }] }),
          delta({ tool_calls: [{ index: 0, function: { arguments: '{"path":' } }] }),
          delta({ tool_calls: [{ index: 1, id: 'call_2', type: 'function', function: { name: 'list_tasks', arguments: '{}' } }] }),
          delta({ tool_calls: [{ index: 0, function: { arguments: '"notes/a.md"}' } }] }),
          delta({}, 'tool_calls'),
        ]),
      ),
    )
    const res = await openaiCompat(base).chat({
      messages: [{ role: 'user', content: 'hi' }],
      tools: [{ name: 'read_content', description: 'read', parameters: { type: 'object' } }],
    })
    expect(res.toolCalls).toEqual([
      { id: 'call_1', name: 'read_content', arguments: '{"path":"notes/a.md"}' },
      { id: 'call_2', name: 'list_tasks', arguments: '{}' },
    ])
    expect(res.finishReason).toBe('tool_calls')
  })

  it('handles Ollama-style index reuse and repeated names inside the stream', async () => {
    stubFetch(() =>
      streamResponse(
        sse([
          delta({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'read_content', arguments: '{"path":"a.md"}' } }] }),
          delta({ tool_calls: [{ index: 0, id: 'c2', function: { name: 'list_content', arguments: '{"dir":' } }] }),
          delta({ tool_calls: [{ index: 0, id: 'c2', function: { name: 'list_content', arguments: '""}' } }] }),
          delta({}, 'tool_calls'),
        ]),
      ),
    )
    const res = await openaiCompat(base).chat({ messages: [{ role: 'user', content: 'hi' }] })
    expect(res.toolCalls.map((c) => c.name)).toEqual(['read_content', 'list_content'])
    expect(res.toolCalls[1].arguments).toBe('{"dir":""}')
  })

  it('marks a tool call truncated when the stream ends with no finish_reason and incomplete args', async () => {
    stubFetch(() => streamResponse(sse([delta({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'read_content', arguments: '{"path":"a' } }] })], { done: true })))
    const res = await openaiCompat(base).chat({ messages: [{ role: 'user', content: 'hi' }] })
    expect(res.toolCalls[0].truncated).toBe(true)
    expect(res.finishReason).toBe('length')
  })

  it('does not repair malformed args when finish_reason is present', async () => {
    stubFetch(() =>
      streamResponse(
        sse([delta({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'read_content', arguments: '{"path": }' } }] }), delta({}, 'tool_calls')]),
      ),
    )
    const res = await openaiCompat(base).chat({ messages: [{ role: 'user', content: 'hi' }] })
    expect(res.toolCalls[0].truncated).toBeUndefined()
    expect(res.toolCalls[0].arguments).toBe('{"path": }')
  })

  it('synthesises a tool-call id when the provider sends none', async () => {
    stubFetch(() =>
      streamResponse(
        sse([delta({ tool_calls: [{ index: 0, function: { name: 'list_tasks', arguments: '{}' } }] }), delta({}, 'tool_calls')]),
      ),
    )
    const res = await openaiCompat(base).chat({ messages: [{ role: 'user', content: 'hi' }] })
    expect(res.toolCalls[0].id).toBe('call_0_list_tasks')
  })
})

describe('openaiCompat — errors', () => {
  it.each([
    [429, true],
    [500, true],
    [503, true],
    [400, false],
    [401, false],
    [422, false],
  ])('HTTP %s → ModelError with retryable=%s', async (status, retryable) => {
    stubFetch(() => jsonResponse({ error: { message: 'boom' } }, status))
    const err = await openaiCompat(base)
      .chat({ messages: [{ role: 'user', content: 'hi' }] })
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ModelError)
    const me = err as ModelError
    expect(me.provider).toBe('lmstudio')
    expect(me.status).toBe(status)
    expect(me.retryable).toBe(retryable)
    expect(me.message).toContain('boom')
  })

  it('HTTP 404 → readable model-not-found, non-retryable', async () => {
    stubFetch(() => jsonResponse({ error: 'model not found' }, 404))
    const err = (await openaiCompat(base).chat({ messages: [{ role: 'user', content: 'hi' }] }).catch((e: unknown) => e)) as ModelError
    expect(err.retryable).toBe(false)
    expect(err.message).toContain('was not found (HTTP 404)')
  })

  it('network failure → retryable "Cannot reach" message', async () => {
    stubFetch(() => {
      throw new TypeError('fetch failed')
    })
    const err = (await openaiCompat(base).chat({ messages: [{ role: 'user', content: 'hi' }] }).catch((e: unknown) => e)) as ModelError
    expect(err.retryable).toBe(true)
    expect(err.message).toContain('Cannot reach lmstudio at http://127.0.0.1:1234/v1')
  })

  it('an error object inside the stream becomes a retryable ModelError', async () => {
    stubFetch(() => streamResponse(sse([{ error: { message: 'upstream overloaded' } }], { done: false })))
    const err = (await openaiCompat(base).chat({ messages: [{ role: 'user', content: 'hi' }] }).catch((e: unknown) => e)) as ModelError
    expect(err).toBeInstanceOf(ModelError)
    expect(err.retryable).toBe(true)
    expect(err.message).toContain('upstream overloaded')
  })

  it('empty stream → retryable ModelError', async () => {
    stubFetch(() => streamResponse(['data: [DONE]\n\n']))
    const err = (await openaiCompat(base).chat({ messages: [{ role: 'user', content: 'hi' }] }).catch((e: unknown) => e)) as ModelError
    expect(err.retryable).toBe(true)
    expect(err.message).toContain('empty stream')
  })

  it('aborted by the caller → "Request cancelled", non-retryable', async () => {
    const ctrl = new AbortController()
    ctrl.abort()
    stubFetch((_url, init) => {
      if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      return streamResponse(sse([delta({ content: 'late' }, 'stop')]))
    })
    const err = (await openaiCompat(base)
      .chat({ messages: [{ role: 'user', content: 'hi' }], signal: ctrl.signal })
      .catch((e: unknown) => e)) as ModelError
    expect(err.message).toBe('Request cancelled')
    expect(err.retryable).toBe(false)
  })
})
