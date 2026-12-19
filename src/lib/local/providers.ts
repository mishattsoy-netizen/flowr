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
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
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
