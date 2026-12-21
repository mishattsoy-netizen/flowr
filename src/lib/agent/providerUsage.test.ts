import { describe, expect, it, vi } from 'vitest'
import { fetchOpenRouterCredits } from './providerUsage'

describe('fetchOpenRouterCredits', () => {
  it('returns null without a key and makes no request', async () => {
    const f = vi.fn()
    expect(await fetchOpenRouterCredits(undefined, f as never)).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })

  it('reads total credits and usage from the OpenRouter credits endpoint', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ data: { total_credits: 10, total_usage: 2.5 } }), { status: 200 }))
    const q = await fetchOpenRouterCredits('sk-test', f as never)
    expect(f).toHaveBeenCalledWith('https://openrouter.ai/api/v1/credits', expect.objectContaining({
      headers: { Authorization: 'Bearer sk-test' },
    }))
    expect(q).toEqual({ provider: 'openrouter', ok: true, totalCredits: 10, totalUsage: 2.5, remaining: 7.5 })
  })

  it('reports HTTP and network failures without throwing', async () => {
    const bad = await fetchOpenRouterCredits('k', (async () => new Response('no', { status: 401 })) as never)
    expect(bad).toMatchObject({ provider: 'openrouter', ok: false, error: 'HTTP 401' })
    const net = await fetchOpenRouterCredits('k', (async () => { throw new Error('offline') }) as never)
    expect(net).toMatchObject({ provider: 'openrouter', ok: false })
  })
})
