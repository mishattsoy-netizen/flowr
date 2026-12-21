import type { ProviderQuota } from '@/lib/usage'

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/** OpenRouter account credits (`GET /api/v1/credits`). Returns null when no key is configured. */
export async function fetchOpenRouterCredits(
  apiKey: string | undefined,
  fetchFn: FetchLike = fetch,
): Promise<ProviderQuota | null> {
  if (!apiKey) return null
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 5000)
  try {
    const res = await fetchFn('https://openrouter.ai/api/v1/credits', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: ctrl.signal,
    })
    if (!res.ok) return { provider: 'openrouter', ok: false, error: `HTTP ${res.status}` }
    const j = (await res.json()) as { data?: { total_credits?: unknown; total_usage?: unknown } }
    const totalCredits = Number(j?.data?.total_credits)
    const totalUsage = Number(j?.data?.total_usage)
    if (!Number.isFinite(totalCredits) || !Number.isFinite(totalUsage)) {
      return { provider: 'openrouter', ok: false, error: 'Unexpected response from OpenRouter' }
    }
    return {
      provider: 'openrouter',
      ok: true,
      totalCredits,
      totalUsage,
      remaining: Math.max(0, totalCredits - totalUsage),
    }
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError'
    return { provider: 'openrouter', ok: false, error: aborted ? 'Request timed out' : 'Could not reach OpenRouter' }
  } finally {
    clearTimeout(timer)
  }
}
