import { probeLocalProvider } from './providers';
import type { ProviderKeyName } from './providerKeys';

/**
 * Provider connection tests (Settings → Providers "Test" buttons).
 * Each target makes one cheap real call with the saved key/url and reports
 * { ok, detail?, latencyMs }. Pure fetch — never exposes the key.
 */

export type TestTarget = 'ollama' | 'lmstudio' | 'openrouter' | 'gemini' | 'brave' | 'exa' | 'tavily' | 'firecrawl' | 'searxng';

export const TEST_TARGETS: TestTarget[] = ['ollama', 'lmstudio', 'openrouter', 'gemini', 'brave', 'exa', 'tavily', 'firecrawl', 'searxng'];

export interface TestResult {
  ok: boolean;
  detail?: string;
  latencyMs: number;
}

export interface TestEnv {
  env: Record<string, string>;
  ollamaUrl: string;
  lmstudioUrl: string;
  searxngUrl?: string;
}

const KEY_FOR: Partial<Record<TestTarget, ProviderKeyName>> = {
  openrouter: 'OPENROUTER_API_KEY',
  gemini: 'GEMINI_API_KEY',
  brave: 'BRAVE_SEARCH_API_KEY',
  exa: 'EXA_API_KEY',
  tavily: 'TAVILY_API_KEY',
  firecrawl: 'FIRECRAWL_API_KEY',
};

const TIMEOUT_MS = 8000;

/** Short human-readable error from a failed response body (never includes the key). */
async function errorDetail(res: Response): Promise<string> {
  let text = '';
  try {
    text = await res.text();
    const json = JSON.parse(text) as { error?: unknown; message?: unknown; detail?: unknown };
    const msg = json?.error ?? json?.message ?? json?.detail;
    if (typeof msg === 'string') text = msg;
    else if (msg && typeof msg === 'object' && typeof (msg as { message?: unknown }).message === 'string') text = (msg as { message: string }).message;
  } catch {
    /* not JSON — keep raw text */
  }
  const short = text.replace(/\s+/g, ' ').trim().slice(0, 140);
  return short ? `HTTP ${res.status}: ${short}` : `HTTP ${res.status}`;
}

export async function runProviderTest(target: TestTarget, cfg: TestEnv): Promise<TestResult> {
  const started = Date.now();
  const finish = (ok: boolean, detail?: string): TestResult => ({ ok, ...(detail ? { detail } : {}), latencyMs: Date.now() - started });

  const call = async (url: string, init: RequestInit): Promise<Response> =>
    fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

  try {
    if (target === 'ollama' || target === 'lmstudio') {
      const url = target === 'ollama' ? cfg.ollamaUrl : cfg.lmstudioUrl;
      const probe = await probeLocalProvider(target, url, TIMEOUT_MS);
      if (!probe.reachable) return finish(false, `Not running at ${probe.url}`);
      const n = probe.models?.length ?? 0;
      return finish(true, n === 0 ? 'Running — no models installed yet' : `${n} model${n === 1 ? '' : 's'} available`);
    }

    const keyName = KEY_FOR[target];
    if (keyName) {
      const key = cfg.env[keyName];
      if (!key) return finish(false, 'No key saved yet');
    }
    const key = keyName ? cfg.env[keyName]! : '';

    if (target === 'openrouter') {
      const res = await call('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } });
      return res.ok ? finish(true, 'Key is valid') : finish(false, await errorDetail(res));
    }
    if (target === 'gemini') {
      const res = await call(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=1`, { headers: { Accept: 'application/json' } });
      return res.ok ? finish(true, 'Key is valid') : finish(false, await errorDetail(res));
    }
    if (target === 'brave') {
      const res = await call('https://api.search.brave.com/res/v1/web/search?q=flowr&count=1', {
        headers: { 'X-Subscription-Token': key, Accept: 'application/json' },
      });
      return res.ok ? finish(true, 'Search works') : finish(false, await errorDetail(res));
    }
    if (target === 'exa') {
      const res = await call('https://api.exa.ai/search', {
        method: 'POST',
        headers: { 'x-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ query: 'flowr', numResults: 1 }),
      });
      return res.ok ? finish(true, 'Search works') : finish(false, await errorDetail(res));
    }
    if (target === 'tavily') {
      const res = await call('https://api.tavily.com/search', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ query: 'flowr', max_results: 1 }),
      });
      return res.ok ? finish(true, 'Search works') : finish(false, await errorDetail(res));
    }
    if (target === 'firecrawl') {
      const res = await call('https://api.firecrawl.dev/v1/search', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ query: 'flowr', limit: 1 }),
      });
      return res.ok ? finish(true, 'Search works') : finish(false, await errorDetail(res));
    }
    if (target === 'searxng') {
      const base = (cfg.searxngUrl ?? '').trim().replace(/\/+$/, '');
      if (!base) return finish(false, 'Set a SearXNG URL first');
      const res = await call(`${base}/search?q=flowr&format=json`, { headers: { Accept: 'application/json' } });
      return res.ok ? finish(true, 'Search works') : finish(false, await errorDetail(res));
    }
    return finish(false, 'Unknown target');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/timeout|aborted/i.test(msg)) return finish(false, `Timed out after ${TIMEOUT_MS / 1000}s`);
    return finish(false, msg.slice(0, 160));
  }
}
