/**
 * Local model load state (task 5.9b) — real data from the provider APIs:
 *  - LM Studio: GET /api/v0/models → per-model `state` ("loaded" vs not-loaded/loading).
 *  - Ollama:    GET /api/ps lists loaded models; GET /api/tags tells whether the model exists.
 * Returns null when the provider can't be reached or the model is unknown.
 */
export interface LocalModelState {
  loaded: boolean
  loading: boolean
}

export async function localModelState(
  provider: 'ollama' | 'lmstudio',
  baseUrl: string,
  model: string,
  timeoutMs = 1500,
): Promise<LocalModelState | null> {
  const base = baseUrl.replace(/\/+$/, '')
  const want = model.trim().toLowerCase()
  if (!base || !want) return null
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    if (provider === 'lmstudio') {
      const res = await fetch(`${base}/api/v0/models`, { signal: ctrl.signal })
      if (!res.ok) return null
      const j = (await res.json()) as { data?: Array<{ id?: string; state?: string }> }
      const m = (j.data ?? []).find((x) => {
        const id = (x.id ?? '').toLowerCase()
        return id === want || id.startsWith(`${want}:`)
      })
      if (!m) return null
      return m.state === 'loaded' ? { loaded: true, loading: false } : { loaded: false, loading: true }
    }
    const ps = await fetch(`${base}/api/ps`, { signal: ctrl.signal })
    if (!ps.ok) return null
    const pj = (await ps.json()) as { models?: Array<{ name?: string; model?: string }> }
    const loaded = (pj.models ?? []).some((m) => {
      const n = (m.name ?? m.model ?? '').toLowerCase()
      return n === want || n.startsWith(`${want}:`)
    })
    if (loaded) return { loaded: true, loading: false }
    // Not loaded — only report "loading" when the model actually exists on the server.
    const tags = await fetch(`${base}/api/tags`, { signal: ctrl.signal }).catch(() => null)
    if (tags && tags.ok) {
      const tj = (await tags.json()) as { models?: Array<{ name?: string }> }
      const exists = (tj.models ?? []).some((m) => {
        const n = (m.name ?? '').toLowerCase()
        return n === want || n.startsWith(`${want}:`)
      })
      if (!exists) return null
    }
    return { loaded: false, loading: true }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
