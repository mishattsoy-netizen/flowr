import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService } from '@/lib/vault/service';
import { initVault } from '@/lib/vault/repo';
import { setEnvKey } from '@/lib/vault/env';

import * as testRoute from './route';

let vaultDir: string;
let prevVault: string | undefined;

type Any = any;
const req = (body: unknown) =>
  new Request('http://localhost/api/local/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const body = (r: Response) => r.json() as Promise<Any>;
const jsonResponse = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

beforeEach(async () => {
  prevVault = process.env.FLOWR_VAULT;
  delete process.env.FLOWR_DESKTOP;
  delete process.env.FLOWR_CONFIG_PATH;
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-test-route-'));
  process.env.FLOWR_VAULT = vaultDir;
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await closeVaultService();
  await fs.rm(vaultDir, { recursive: true, force: true });
  if (prevVault === undefined) delete process.env.FLOWR_VAULT;
  else process.env.FLOWR_VAULT = prevVault;
});

describe('/api/local/test', () => {
  it('answers 503 without a vault and 400 for unknown targets', async () => {
    expect((await testRoute.POST(req({ target: 'ollama' }))).status).toBe(503);
    await initVault(vaultDir);
    const bad = await testRoute.POST(req({ target: 'telegram' }));
    expect(bad.status).toBe(400);
    expect((await body(bad)).error).toContain('unknown target: telegram');
  });

  it('fails cleanly when the key is missing — no network call', async () => {
    await initVault(vaultDir);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const j = await body(await testRoute.POST(req({ target: 'openrouter' })));
    expect(j).toMatchObject({ ok: false, detail: 'No key saved yet' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('ollama probe: ok with model count when reachable, fail when refused', async () => {
    await initVault(vaultDir);
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ models: [{ name: 'llama3.2:latest' }, { name: 'qwen2.5:7b' }] })));
    const up = await body(await testRoute.POST(req({ target: 'ollama' })));
    expect(up).toMatchObject({ ok: true, detail: '2 models available' });
    expect(typeof up.latencyMs).toBe('number');

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('fetch failed'); }));
    const down = await body(await testRoute.POST(req({ target: 'ollama' })));
    expect(down.ok).toBe(false);
    expect(down.detail).toContain('Not running at http://127.0.0.1:11434');
  });

  it('openrouter: sends the saved bearer key and reports upstream errors readably', async () => {
    await initVault(vaultDir);
    setEnvKey(vaultDir, 'OPENROUTER_API_KEY', 'sk-or-v1-secret-1234');
    const fetchSpy = vi.fn(async () => jsonResponse({ data: { label: 'ok' } }));
    vi.stubGlobal('fetch', fetchSpy);
    const okRes = await body(await testRoute.POST(req({ target: 'openrouter' })));
    expect(okRes).toMatchObject({ ok: true, detail: 'Key is valid' });
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://openrouter.ai/api/v1/key');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-or-v1-secret-1234');

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: { message: 'No auth credentials found' } }, 401)));
    const failRes = await body(await testRoute.POST(req({ target: 'openrouter' })));
    expect(failRes.ok).toBe(false);
    expect(failRes.detail).toBe('HTTP 401: No auth credentials found');
    expect(JSON.stringify(failRes)).not.toContain('sk-or-v1-secret-1234');
  });

  it('search providers hit their endpoints with the right auth header', async () => {
    await initVault(vaultDir);
    setEnvKey(vaultDir, 'BRAVE_SEARCH_API_KEY', 'brave-key');
    setEnvKey(vaultDir, 'TAVILY_API_KEY', 'tvly-key');
    const seen: Array<{ url: string; headers: Record<string, string>; body?: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        seen.push({ url: String(input), headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body as string | undefined });
        return jsonResponse({ results: [] });
      }),
    );
    expect((await body(await testRoute.POST(req({ target: 'brave' })))).ok).toBe(true);
    expect((await body(await testRoute.POST(req({ target: 'tavily' })))).ok).toBe(true);
    expect(seen[0].url).toContain('api.search.brave.com/res/v1/web/search');
    expect(seen[0].headers['X-Subscription-Token']).toBe('brave-key');
    expect(seen[1].url).toBe('https://api.tavily.com/search');
    expect(seen[1].headers.Authorization).toBe('Bearer tvly-key');
  });

  it('searxng needs a configured url', async () => {
    await initVault(vaultDir);
    const j = await body(await testRoute.POST(req({ target: 'searxng' })));
    expect(j).toMatchObject({ ok: false, detail: 'Set a SearXNG URL first' });
  });
});
