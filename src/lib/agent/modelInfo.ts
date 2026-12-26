/**
 * Real context window per model (task 5.9b follow-up): Flowr used to assume 8192
 * tokens for every model, which made the context meter lie. Each provider exposes
 * the window differently:
 *  - LM Studio: GET /api/v0/models → loaded_context_length (else max_context_length)
 *  - Ollama:    POST /api/show → model_info["*.context_length"] or parameters num_ctx
 *  - OpenRouter: GET /api/v1/models → context_length
 *  - Gemini:    known large window (1M) for gemini-2+/3+ models
 */
import type { ModelProviderId } from './models/types'

const DEFAULT_OPENROUTER = 'https://openrouter.ai/api/v1'
const cache = new Map<string, { at: number; value: number | null }>()
const TTL_MS = 60_000

function plausible(n: unknown): number | null {
  const v = typeof n === 'number' ? n : typeof n === 'string' ? Number(n) : NaN
  if (!Number.isFinite(v) || v < 512 || v > 10_000_000) return null
  return Math.round(v)
}

/** OpenRouter /models is ~1 MB and slow: fetch once, keep the rows for 10 minutes, share across lookups. */
let catalog: { at: number; rows: Array<{ id?: string; context_length?: number }> } | null = null
async function openRouterCatalog(): Promise<Array<{ id?: string; context_length?: number }>> {
  if (catalog && Date.now() - catalog.at < 10 * 60_000) return catalog.rows
  const j = (await getJson(`${DEFAULT_OPENROUTER}/models`, undefined, 6000)) as {
    data?: Array<{ id?: string; context_length?: number }>
  } | null
  const rows = Array.isArray(j?.data) ? j!.data! : []
  if (rows.length) catalog = { at: Date.now(), rows }
  return rows
}

async function getJson(url: string, init?: RequestInit, timeoutMs = 1500): Promise<unknown | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal })
    if (!res.ok) return null
    return (await res.json()) as unknown
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function fetchContextWindow(
  provider: ModelProviderId,
  baseUrl: string | undefined,
  model: string,
): Promise<number | null> {
  const id = model.trim()
  if (!id) return null
  const base = (baseUrl ?? '').replace(/\/+$/, '')

  if (provider === 'lmstudio') {
    const j = (await getJson(base ? `${base}/api/v0/models` : 'http://127.0.0.1:1234/api/v0/models')) as {
      data?: Array<{ id?: string; loaded_context_length?: number; max_context_length?: number; state?: string }>
    } | null
    const rows = j?.data ?? []
    const want = id.toLowerCase()
    const m =
      rows.find((x) => (x.id ?? '').toLowerCase() === want) ??
      rows.find((x) => (x.id ?? '').toLowerCase().startsWith(`${want}:`))
    return plausible(m?.loaded_context_length) ?? plausible(m?.max_context_length)
  }

  if (provider === 'ollama') {
    const j = (await getJson(`${base || 'http://127.0.0.1:11434'}/api/show`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: id }),
    })) as { model_info?: Record<string, unknown>; parameters?: string } | null
    if (!j) return null
    const info = j.model_info ?? {}
    for (const [k, v] of Object.entries(info)) {
      if (k.endsWith('.context_length')) {
        const n = plausible(v)
        if (n) return n
      }
    }
    const m = /(?:^|\n)\s*num_ctx\s+(\d+)/.exec(j.parameters ?? '')
    return m ? plausible(m[1]) : null
  }

  if (provider === 'openrouter') {
    const rows = await openRouterCatalog()
    const want = id.toLowerCase()
    const m = rows.find((x) => (x.id ?? '').toLowerCase() === want)
    return plausible(m?.context_length)
  }

  if (provider === 'gemini') {
    const withBar = id.replace(/^models\//, '')
    // Docs: Gemini 1.5 Pro/Flash and Gemini 2+/3+ have a 1M token input window.
    if (/^gemini-(1\.5|2|3|4)/.test(withBar)) return 1_048_576
    return null
  }
  return null
}

export async function getModelContextWindow(
  provider: ModelProviderId,
  baseUrl: string | undefined,
  model: string,
): Promise<number | null> {
  const key = `${provider}:${baseUrl ?? ''}:${model}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value
  const value = await fetchContextWindow(provider, baseUrl, model)
  cache.set(key, { at: Date.now(), value })
  return value
}

/** Test helper: clear the in-memory window cache. */
export function clearModelInfoCache(): void {
  cache.clear()
  catalog = null
}
