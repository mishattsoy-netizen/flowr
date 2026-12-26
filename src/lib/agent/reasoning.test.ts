import { describe, expect, it, vi } from 'vitest'
import { reasoningCapability, openRouterMetaFromModels, NO_REASONING, effortLabel } from './capabilities'
import { openaiCompat } from './models/openaiCompat'
import { ollama, mapOllamaThink } from './models/ollama'
import { gemini, geminiThinkingConfig } from './models/gemini'
import type { ChatMessage, EffortLevel, ModelRequest } from './models/types'
import { createBuiltinEngine } from './loop'
import { ToolRegistry } from './registry'
import type { AgentEvent } from './engine'

// ── stream helpers ──────────────────────────────────────────────────────────

function sseResponse(events: unknown[]): Response {
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const e of events) c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`))
      c.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

function ndjsonResponse(lines: unknown[]): Response {
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const l of lines) c.enqueue(enc.encode(`${JSON.stringify(l)}\n`))
      c.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'application/x-ndjson' } })
}

function captureFetch(make: () => Response): { bodies: Record<string, unknown>[] } {
  const bodies: Record<string, unknown>[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>)
      return make()
    }),
  )
  return { bodies }
}

const userMsg: ChatMessage[] = [{ role: 'user', content: 'hi' }]

// ── capabilities ────────────────────────────────────────────────────────────

describe('reasoningCapability', () => {
  it('OpenRouter: reads supported_efforts / default_effort / mandatory from model metadata', () => {
    const meta = {
      supported_efforts: ['high', 'medium', 'low', 'minimal'],
      default_effort: 'medium',
      default_enabled: true,
      mandatory: true,
    }
    const cap = reasoningCapability({ provider: 'openrouter', model: 'google/gemini-3.5-flash' }, meta)
    expect(cap).toEqual({
      supported: true,
      levels: ['minimal', 'low', 'medium', 'high'], // low → high order for the UI
      defaultLevel: 'medium',
      recommendedLevel: 'medium',
      canDisable: false,
      defaultEnabled: true,
      toggleOnly: false,
    })
  })

  it('OpenRouter: supported_efforts null = all gateway levels; omitted = toggle only; no meta = unsupported', () => {
    const all = reasoningCapability({ provider: 'openrouter', model: 'a/b' }, { supported_efforts: null, default_effort: 'none' })
    expect(all.levels).toEqual(['minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
    expect(all.defaultEnabled).toBe(false) // default_effort "none" → off by default
    expect(all.defaultLevel).toBeNull()
    expect(all.recommendedLevel).toBe('medium')

    const toggle = reasoningCapability({ provider: 'openrouter', model: 'a/b' }, { default_enabled: true })
    expect(toggle).toMatchObject({ supported: true, levels: [], toggleOnly: true, defaultEnabled: true, recommendedLevel: null })
    expect(toggle.canDisable).toBe(true)

    expect(reasoningCapability({ provider: 'openrouter', model: 'a/b' }, null)).toEqual(NO_REASONING)
    expect(reasoningCapability({ provider: 'openrouter', model: 'a/b' })).toEqual(NO_REASONING)
  })

  it('OpenRouter: unsupported effort values are filtered out', () => {
    const cap = reasoningCapability({ provider: 'openrouter', model: 'a/b' }, { supported_efforts: ['max', 'low'] })
    expect(cap.levels).toEqual(['low', 'max'])
    expect(cap.recommendedLevel).toBe('low')
  })

  it('Ollama: known thinking model families get levels; plain models get nothing', () => {
    expect(reasoningCapability({ provider: 'ollama', model: 'qwen3.5:9b' })).toMatchObject({
      supported: true,
      levels: ['low', 'medium', 'high'],
      recommendedLevel: 'medium',
      canDisable: true,
    })
    expect(reasoningCapability({ provider: 'ollama', model: 'deepseek-r1:14b' }).supported).toBe(true)
    expect(reasoningCapability({ provider: 'ollama', model: 'llama3.2:3b' })).toEqual(NO_REASONING)
  })

  it('Gemini: 2.5 is toggle-only, 3/4 have levels and cannot be disabled', () => {
    expect(reasoningCapability({ provider: 'gemini', model: 'models/gemini-2.5-flash' })).toMatchObject({
      supported: true,
      toggleOnly: true,
      levels: [],
      canDisable: true,
    })
    expect(reasoningCapability({ provider: 'gemini', model: 'gemini-3.5-flash' })).toMatchObject({
      supported: true,
      levels: ['minimal', 'low', 'medium', 'high'],
      recommendedLevel: 'medium',
      canDisable: false,
      toggleOnly: false,
    })
    expect(reasoningCapability({ provider: 'gemini', model: 'gemini-1.5-pro' })).toEqual(NO_REASONING)
  })

  it('LM Studio never exposes effort controls', () => {
    expect(reasoningCapability({ provider: 'lmstudio', model: 'qwen/qwen3.5-9b' })).toEqual(NO_REASONING)
    expect(reasoningCapability({ provider: 'lmstudio', model: 'deepseek-r1' })).toEqual(NO_REASONING)
  })

  it('openRouterMetaFromModels finds the model case-insensitively', () => {
    const models = [
      { id: 'openrouter/auto' },
      { id: 'DeepSeek/V4.1-Flash', reasoning: { supported_efforts: ['low', 'high'], default_effort: 'high' } },
    ]
    expect(openRouterMetaFromModels(models, 'deepseek/v4.1-flash')).toEqual({ supported_efforts: ['low', 'high'], default_effort: 'high' })
    expect(openRouterMetaFromModels(models, 'openrouter/auto')).toBeNull()
    expect(openRouterMetaFromModels(models, 'missing/model')).toBeNull()
  })

  it('effortLabel maps to display names', () => {
    expect(effortLabel('xhigh')).toBe('Extra High')
    expect(effortLabel('minimal')).toBe('Minimal')
  })
})

// ── OpenRouter (openaiCompat) ───────────────────────────────────────────────

describe('openaiCompat reasoning', () => {
  it('sends reasoning.effort, streams delta.reasoning and delta.reasoning_content, returns reasoning text', async () => {
    const { bodies } = captureFetch(() =>
      sseResponse([
        { choices: [{ delta: { reasoning: 'Think ' } }] },
        { choices: [{ delta: { reasoning_content: 'more' } }] },
        { choices: [{ delta: { content: 'Hi' } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
      ]),
    )
    const client = openaiCompat({ provider: 'openrouter', baseUrl: 'https://or.test/api/v1', apiKey: 'k', model: 'deepseek/v4.1-flash' })
    const onReasoning = vi.fn()
    const onDelta = vi.fn()
    const res = await client.chat({ messages: userMsg, effort: 'high', onReasoning, onDelta })
    expect(bodies[0].reasoning).toEqual({ effort: 'high' })
    expect(onReasoning.mock.calls.map((c) => c[0])).toEqual(['Think ', 'more'])
    expect(onDelta.mock.calls.map((c) => c[0])).toEqual(['Hi'])
    expect(res.text).toBe('Hi')
    expect(res.reasoning).toBe('Think more')
  })

  it('prefers delta.reasoning when both fields are present in the same chunk (no duplication)', async () => {
    captureFetch(() =>
      sseResponse([
        { choices: [{ delta: { reasoning: 'once', reasoning_content: 'once' } }] },
        { choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] },
      ]),
    )
    const client = openaiCompat({ provider: 'openrouter', baseUrl: 'https://or.test/api/v1', apiKey: 'k', model: 'm' })
    const res = await client.chat({ messages: userMsg })
    expect(res.reasoning).toBe('once')
  })

  it('maps thinking on/off to reasoning.enabled / reasoning.effort none', async () => {
    const { bodies } = captureFetch(() =>
      sseResponse([{ choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }] }]),
    )
    const client = openaiCompat({ provider: 'openrouter', baseUrl: 'https://or.test/api/v1', apiKey: 'k', model: 'm' })
    await client.chat({ messages: userMsg, thinking: false })
    await client.chat({ messages: userMsg, thinking: true })
    await client.chat({ messages: userMsg })
    expect(bodies[0].reasoning).toEqual({ effort: 'none' })
    expect(bodies[1].reasoning).toEqual({ enabled: true })
    expect(bodies[2]).not.toHaveProperty('reasoning')
  })

  it('LM Studio requests never carry a reasoning parameter but still expose streamed reasoning text', async () => {
    const { bodies } = captureFetch(() =>
      sseResponse([
        { choices: [{ delta: { reasoning_content: 'local thoughts' } }] },
        { choices: [{ delta: { content: 'done' }, finish_reason: 'stop' }] },
      ]),
    )
    const client = openaiCompat({ provider: 'lmstudio', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen3.5-9b' })
    const res = await client.chat({ messages: userMsg, effort: 'high', thinking: true })
    expect(bodies[0]).not.toHaveProperty('reasoning')
    expect(res.reasoning).toBe('local thoughts')
    expect(res.text).toBe('done')
  })
})

// ── Ollama ──────────────────────────────────────────────────────────────────

describe('ollama think', () => {
  it('maps effort levels to Ollama think levels', () => {
    expect(mapOllamaThink('minimal')).toBe('low')
    expect(mapOllamaThink('low')).toBe('low')
    expect(mapOllamaThink('medium')).toBe('medium')
    expect(mapOllamaThink('high')).toBe('high')
    expect(mapOllamaThink('xhigh')).toBe('max')
    expect(mapOllamaThink('max')).toBe('max')
  })

  it('sends think true/false/level and streams message.thinking separately from content', async () => {
    const { bodies } = captureFetch(() =>
      ndjsonResponse([
        { message: { thinking: 'Hmm ' } },
        { message: { thinking: 'ok' } },
        { message: { content: 'Answer' } },
        { done: true, done_reason: 'stop', prompt_eval_count: 5, eval_count: 2 },
      ]),
    )
    const client = ollama({ baseUrl: 'http://ollama.test', model: 'qwen3.5:9b' })
    const onReasoning = vi.fn()
    const onDelta = vi.fn()

    const a = await client.chat({ messages: userMsg, thinking: true, onReasoning, onDelta })
    const b = await client.chat({ messages: userMsg, thinking: false })
    await client.chat({ messages: userMsg, effort: 'xhigh' })
    await client.chat({ messages: userMsg, effort: 'minimal', thinking: true })
    await client.chat({ messages: userMsg })

    expect(bodies[0].think).toBe(true)
    expect(bodies[1].think).toBe(false)
    expect(bodies[2].think).toBe('max')
    expect(bodies[3].think).toBe('low')
    expect(bodies[4]).not.toHaveProperty('think')

    expect(onReasoning.mock.calls.map((x) => x[0])).toEqual(['Hmm ', 'ok'])
    expect(onDelta.mock.calls.map((x) => x[0])).toEqual(['Answer'])
    expect(a.text).toBe('Answer')
    expect(a.reasoning).toBe('Hmm ok')
    expect(a.usage).toEqual({ promptTokens: 5, completionTokens: 2 })
    expect(b.reasoning).toBe('Hmm ok') // the mock always streams thinking; request shape is what we assert here
  })
})

// ── Gemini ──────────────────────────────────────────────────────────────────

describe('gemini thinking', () => {
  it('geminiThinkingConfig follows the docs for 2.5 and 3/4 models', () => {
    expect(geminiThinkingConfig('gemini-2.5-flash', {})).toBeNull()
    expect(geminiThinkingConfig('gemini-2.5-flash', { thinking: false })).toEqual({ thinkingBudget: 0 })
    expect(geminiThinkingConfig('gemini-2.5-flash', { thinking: true })).toEqual({ includeThoughts: true })
    expect(geminiThinkingConfig('gemini-2.5-pro', { effort: 'high' })).toBeNull()

    expect(geminiThinkingConfig('gemini-3.5-flash', {})).toBeNull()
    expect(geminiThinkingConfig('gemini-3.5-flash', { effort: 'high' })).toEqual({ thinkingLevel: 'high', includeThoughts: true })
    expect(geminiThinkingConfig('gemini-3.5-flash', { effort: 'xhigh' })).toEqual({ thinkingLevel: 'high', includeThoughts: true })
    expect(geminiThinkingConfig('gemini-4-pro', { effort: 'minimal' })).toEqual({ thinkingLevel: 'minimal', includeThoughts: true })
    expect(geminiThinkingConfig('gemini-3.5-flash', { thinking: false })).toEqual({ thinkingLevel: 'minimal' })
    expect(geminiThinkingConfig('gemini-3.5-flash', { thinking: true })).toEqual({ includeThoughts: true })

    expect(geminiThinkingConfig('gemini-1.5-pro', { effort: 'high', thinking: true })).toBeNull()
  })

  it('sends generationConfig.thinkingConfig and streams thought parts separately', async () => {
    const { bodies } = captureFetch(() =>
      sseResponse([
        { candidates: [{ content: { parts: [{ text: 'Let me think. ', thought: true }, { text: 'Hello' }] } }] },
        { candidates: [{ content: { parts: [{ text: 'friends' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2 }, modelVersion: 'gemini-3.5-flash' },
      ]),
    )
    const client = gemini({ apiKey: 'k', model: 'gemini-3.5-flash', baseUrl: 'https://gem.test/v1beta' })
    const onReasoning = vi.fn()
    const onDelta = vi.fn()
    const res = await client.chat({ messages: userMsg, effort: 'medium', thinking: true, onReasoning, onDelta })

    const gen = bodies[0].generationConfig as Record<string, unknown>
    expect(gen.thinkingConfig).toEqual({ thinkingLevel: 'medium', includeThoughts: true })
    expect(onReasoning.mock.calls.map((c) => c[0])).toEqual(['Let me think. '])
    expect(onDelta.mock.calls.map((c) => c[0])).toEqual(['Hello', 'friends'])
    expect(res.text).toBe('Hellofriends')
    expect(res.reasoning).toBe('Let me think. ')
    expect(res.usage).toEqual({ promptTokens: 3, completionTokens: 2 })
  })
})

// ── loop: thinking events + effort/thinking passed through ──────────────────

describe('loop × reasoning', () => {
  it('forwards effort/thinking to the model and emits thinking events before text', async () => {
    const seen: Array<{ effort?: EffortLevel | null; thinking?: boolean }> = []
    const model = {
      label: 'fake',
      async chat(req: ModelRequest) {
        seen.push({ effort: req.effort, thinking: req.thinking })
        req.onReasoning?.('deep thought ')
        req.onDelta?.('Answer')
        return { text: 'Answer', toolCalls: [] }
      },
    }
    const engine = createBuiltinEngine({
      model,
      tools: new ToolRegistry(),
      systemPrompt: () => 'SYS',
      retryDelaysMs: [1],
    })
    const events: AgentEvent[] = []
    for await (const e of engine.stream({ prompt: 'go', effort: 'high', thinking: true })) events.push(e)
    expect(seen).toEqual([{ effort: 'high', thinking: true }])
    const thinkingIdx = events.findIndex((e) => e.type === 'thinking')
    const textIdx = events.findIndex((e) => e.type === 'text')
    expect(thinkingIdx).toBeGreaterThan(-1)
    expect(textIdx).toBeGreaterThan(thinkingIdx)
    expect(events[thinkingIdx]).toEqual({ type: 'thinking', delta: 'deep thought ' })
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'Answer', steps: 1 })
  })
})

describe('OpenRouter reasoning meta (deepseek-v4.1-flash-1214 shape)', () => {
  it('maps supported_efforts [max, high, low, none] to low/high/max with default high', () => {
    const cap = reasoningCapability(
      { provider: 'openrouter', model: 'deepseek/deepseek-v4.1-flash-1214' },
      { supported_efforts: ['max', 'high', 'low', 'none'], default_effort: 'high', default_enabled: true },
    )
    expect(cap).toEqual({
      supported: true,
      levels: ['low', 'high', 'max'],
      defaultLevel: 'high',
      recommendedLevel: 'high',
      canDisable: true,
      defaultEnabled: true,
      toggleOnly: false,
    })
  })
})
