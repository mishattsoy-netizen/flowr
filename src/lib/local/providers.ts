/**
 * Local model servers (Ollama, LM Studio): reachability + model list probes.
 * Pure fetch helpers — no vault access — so routes and the agent can share them.
 */

export type LocalProviderId = 'ollama' | 'lmstudio';

export interface LocalProbeResult {
  url: string;
  reachable: boolean;
  /** Model ids/names when reachable; undefined when the server did not answer. */
  models?: string[];
}

const PROBE_TIMEOUT_MS = 1500;

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function isHttpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const text = await res.text();
      try {
        const parsed = JSON.parse(text) as { error?: unknown };
        const msg =
          typeof parsed.error === 'string'
            ? parsed.error
            : parsed.error && typeof parsed.error === 'object' && typeof (parsed.error as { message?: unknown }).message === 'string'
              ? (parsed.error as { message: string }).message
              : '';
        if (msg) detail = `HTTP ${res.status}: ${msg}`;
      } catch {
        if (text.trim()) detail = `HTTP ${res.status}: ${text.trim().slice(0, 160)}`;
      }
    } catch {
      /* keep status line */
    }
    throw new Error(detail);
  }
  return res.json();
}

/** Ollama: GET /api/tags → { models: [{ name }] }. LM Studio: GET /v1/models → { data: [{ id }] }. */
export async function probeLocalProvider(
  provider: LocalProviderId,
  rawUrl: string,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<LocalProbeResult> {
  const url = normalizeUrl(rawUrl);
  if (!isHttpUrl(url)) return { url, reachable: false };
  try {
    if (provider === 'ollama') {
      const json = (await fetchJson(`${url}/api/tags`, timeoutMs)) as { models?: Array<{ name?: unknown }> };
      const models = (json.models ?? [])
        .map((m) => (typeof m.name === 'string' ? m.name : ''))
        .filter((n) => n.length > 0)
        .sort((a, b) => a.localeCompare(b));
      return { url, reachable: true, models };
    }
    const json = (await fetchJson(`${url}/v1/models`, timeoutMs)) as { data?: Array<{ id?: unknown }> };
    const models = (json.data ?? [])
      .map((m) => (typeof m.id === 'string' ? m.id : ''))
      .filter((n) => n.length > 0)
      .sort((a, b) => a.localeCompare(b));
    return { url, reachable: true, models };
  } catch {
    return { url, reachable: false };
  }
}

// ── Cloud providers (OpenRouter, Gemini) ─────────────────────────────────────

export type CloudProviderId = 'openrouter' | 'gemini';

const CLOUD_MODELS_TTL_MS = 10 * 60_000;
const CLOUD_MODELS_TIMEOUT_MS = 5000;
const cloudModelsCache = new Map<string, { at: number; models: string[] }>();

/**
 * Available models for a cloud provider that has an API key configured.
 * Gemini: GET /v1beta/models (only models that support generateContent → no
 * embeddings/TTS). OpenRouter: GET /v1/models (public list). Cached for 10 min;
 * on failure the stale list (or []) is returned so settings still loads.
 */
export interface CloudModelsResult {
  models: string[];
  /** Human-readable failure reason when the provider could not be reached (models may be stale/empty). */
  error?: string;
}

export async function probeCloudModels(
  provider: CloudProviderId,
  apiKey: string,
  timeoutMs = CLOUD_MODELS_TIMEOUT_MS,
): Promise<CloudModelsResult> {
  const key = apiKey.trim();
  if (!key) return { models: [] };
  // Cache key uses only a short suffix so the raw key is never held in the map key.
  const cacheKey = `${provider}:${key.slice(-6)}`;
  const hit = cloudModelsCache.get(cacheKey);
  if (hit && Date.now() - hit.at < CLOUD_MODELS_TTL_MS) return { models: hit.models };
  try {
    let models: string[] = [];
    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=1000`;
      const json = (await fetchJson(url, timeoutMs)) as {
        models?: Array<{ name?: unknown; supportedGenerationMethods?: unknown }>;
      };
      models = (json.models ?? [])
        .filter(
          (m) =>
            Array.isArray(m.supportedGenerationMethods) &&
            (m.supportedGenerationMethods as unknown[]).includes('generateContent'),
        )
        .map((m) => (typeof m.name === 'string' ? m.name.replace(/^models\//, '') : ''))
        .filter((n) => n.length > 0)
        // Chat only: drop image / audio / TTS / embedding / computer-use variants.
        .filter((n) => !/(^|[-.])(tts|image|imagen|audio|embedding|computer-use)([-.]|$)/i.test(n))
        .sort((a, b) => a.localeCompare(b));
    } else {
      const json = (await fetchJson('https://openrouter.ai/api/v1/models', timeoutMs)) as {
        data?: Array<{ id?: unknown }>;
      };
      models = (json.data ?? [])
        .map((m) => (typeof m.id === 'string' ? m.id : ''))
        .filter((n) => n.length > 0)
        .sort((a, b) => a.localeCompare(b));
    }
    cloudModelsCache.set(cacheKey, { at: Date.now(), models });
    return { models };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    return { models: hit?.models ?? [], error };
  }
}

export async function listCloudModels(
  provider: CloudProviderId,
  apiKey: string,
  timeoutMs = CLOUD_MODELS_TIMEOUT_MS,
): Promise<string[]> {
  return (await probeCloudModels(provider, apiKey, timeoutMs)).models;
}
