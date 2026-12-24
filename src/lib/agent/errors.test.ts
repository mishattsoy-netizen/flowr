import { describe, expect, it } from 'vitest'
import { classifyAgentError, normalizeErrorInfo, toErrorEnvelope } from './errors'

describe('agent error taxonomy', () => {
  it('maps missing/invalid keys to Open Providers + Retry', () => {
    const missing = classifyAgentError({ message: 'OPENROUTER_API_KEY is missing', provider: 'openrouter' })
    expect(missing.code).toBe('missing_api_key')
    expect(missing.title).toContain('OpenRouter')
    expect(missing.actions.map((a) => a.id)).toEqual(['open_providers', 'retry'])
    const invalid = classifyAgentError({ message: 'Incorrect API key provided', provider: 'gemini', status: 401 })
    expect(invalid.code).toBe('invalid_api_key')
    expect(invalid.status).toBe(401)
  })

  it('maps local server failures and model loading', () => {
    const down = classifyAgentError({ message: 'fetch failed: connect ECONNREFUSED 127.0.0.1:1234', provider: 'lmstudio' })
    expect(down.code).toBe('local_server_down')
    expect(down.actions[0].id).toBe('check_local_server')
    const loading = classifyAgentError({ message: 'Model is loading, please wait', provider: 'lmstudio' })
    expect(loading.code).toBe('model_not_loaded')
    expect(loading.actions[0].id).toBe('wait')
  })

  it('maps rate limits, quotas, context and timeouts with recovery actions', () => {
    const rate = classifyAgentError({ message: 'rate limit exceeded; retry-after: 12', provider: 'openrouter', status: 429 })
    expect(rate.code).toBe('rate_limited')
    expect(rate.retryAfterMs).toBe(12000)
    expect(rate.actions.map((a) => a.id)).toEqual(['retry', 'switch_model', 'open_providers'])
    const quota = classifyAgentError({ message: 'insufficient credits on your account', provider: 'openrouter' })
    expect(quota.code).toBe('quota_exceeded')
    expect(quota.actions[0].id).toBe('switch_model')
    const ctx = classifyAgentError({ message: 'This model\'s maximum context length is 8192 tokens', provider: 'ollama' })
    expect(ctx.code).toBe('context_too_large')
    expect(ctx.actions.map((a) => a.id)).toEqual(['compress', 'new_chat'])
    const timeout = classifyAgentError({ message: 'The request timed out' })
    expect(timeout.code).toBe('timeout')
    expect(timeout.actions[0].id).toBe('retry')
  })

  it('explains a catalogue model with no tool-capable endpoints instead of “model not found”', () => {
    const info = classifyAgentError({
      message:
        'Model "google/lyria-4" was not found (HTTP 404). HTTP 404: No endpoints found that support tool use. Try disabling "list_content".',
      provider: 'openrouter',
      model: 'google/lyria-4',
      status: 404,
    })
    expect(info.code).toBe('model_no_endpoints')
    expect(info.title).toBe('This model can’t use tools')
    expect(info.message).toContain('google/lyria-4')
    expect(info.message).toContain('catalogue')
    expect(info.message).toContain('tool use')
    expect(info.hint).toContain('picker')
    expect(info.actions.map((a) => a.id)).toEqual(['open_models'])
    expect(info.actions[0].label).toBe('Choose model')
    const plain = classifyAgentError({ message: 'model not found', provider: 'openrouter', model: 'x/y', status: 404 })
    expect(plain.code).toBe('model_not_found')
    expect(plain.hint).toContain('catalogue')
  })

  it('maps 5xx and network drops without losing retry', () => {
    const server = classifyAgentError({ message: 'Internal server error', status: 500, provider: 'gemini' })
    expect(server.code).toBe('provider_error')
    expect(server.actions[0].id).toBe('retry')
    const net = classifyAgentError({ message: 'fetch failed' })
    expect(net.code).toBe('network_error')
    expect(net.message).toContain('reach the provider')
  })

  it('classifies unknown errors and normalizes old error frames', () => {
    const unknown = classifyAgentError({ message: 'boom' })
    expect(unknown.code).toBe('unknown')
    expect(unknown.actions[0].id).toBe('retry')
    const env = toErrorEnvelope(unknown)
    expect(env.error).toBe('boom')
    expect(env.message).toBe('boom')
    expect(normalizeErrorInfo(env).code).toBe('unknown')
    const legacy = normalizeErrorInfo({ error: 'Request failed (500)' })
    expect(legacy.code).toBe('provider_error')
    expect(legacy.actions.length).toBeGreaterThan(0)
  })
})
