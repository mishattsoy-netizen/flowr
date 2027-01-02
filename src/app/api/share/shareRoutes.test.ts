import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService, getVault } from '@/lib/vault/service';
import { initVault } from '@/lib/vault/repo';
import { setEnvKey } from '@/lib/vault/env';
import { upsertConnector } from '@/lib/connectors/store';
import { buildStandalonePage } from '@/lib/pages/exportPage';

import * as importRoute from './import/route';
import * as pageShareRoute from '../vault/pages/[id]/share/route';

let vaultDir: string;
let prevVault: string | undefined;
let realFetch: typeof fetch;

const PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="flowr-style" content="flowr"><title>Study Page</title><style>body{font-family:var(--f-sans)}</style></head><body><p>hi</p><script>var x = 1;</script></body></html>`;

const post = (url: string, body: unknown) =>
  new Request(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const jsonOf = (r: Response) => r.json() as Promise<any>;

beforeEach(async () => {
  realFetch = globalThis.fetch;
  prevVault = process.env.FLOWR_VAULT;
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-share-routes-'));
  process.env.FLOWR_VAULT = vaultDir;
  await initVault(vaultDir);
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  await closeVaultService();
  await fs.rm(vaultDir, { recursive: true, force: true });
  if (prevVault === undefined) delete process.env.FLOWR_VAULT;
  else process.env.FLOWR_VAULT = prevVault;
});

function mockCloudflareFetch() {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (method === 'GET' && /\/pages\/projects\/flowr-share$/.test(url)) return json(404, { success: false, errors: [{ message: 'not found' }] });
    if (method === 'POST' && /\/pages\/projects$/.test(url)) return json(200, { success: true, result: { name: 'flowr-share' } });
    if (method === 'GET' && /\/upload-token$/.test(url)) return json(200, { success: true, result: { jwt: 'jwt' } });
    if (method === 'POST' && /\/pages\/assets\/check-missing$/.test(url)) {
      const { hashes } = JSON.parse(String(init?.body)) as { hashes: string[] };
      return json(200, { success: true, result: hashes });
    }
    if (method === 'POST' && /\/pages\/assets\/upload$/.test(url)) return json(200, { success: true, result: { successful_key_count: 1, unsuccessful_keys: [] } });
    if (method === 'POST' && /\/deployments$/.test(url)) {
      return json(200, { success: true, result: { id: 'dep-1', latest_stage: { name: 'deploy', status: 'success' } } });
    }
    return json(500, { success: false, errors: [{ message: 'unexpected ' + method + ' ' + url }] });
  }) as typeof fetch;
}

describe('POST /api/vault/pages/[id]/share', () => {
  it('publishes the page, stores the snapshot and returns the public URL', async () => {
    setEnvKey(vaultDir, 'CLOUDFLARE_API_TOKEN', 'tok');
    upsertConnector(vaultDir, { kind: 'cloudflare', name: 'Cloudflare', enabled: true, config: { accountId: 'acct', project: 'flowr-share' } });
    globalThis.fetch = mockCloudflareFetch();
    const svc = await getVault();
    const page = await svc!.repo.createPage({ title: 'Study Page', code: PAGE });

    const res = await pageShareRoute.POST(new Request('http://localhost/x', { method: 'POST' }), {
      params: Promise.resolve({ id: page.id }),
    });
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.url).toMatch(/^https:\/\/flowr-share\.pages\.dev\/study-page-[0-9a-f]{8}\/$/);
    expect(body.slug).toMatch(/^study-page-[0-9a-f]{8}$/);

    const snapshot = await fs.readFile(path.join(vaultDir, '.flowr', 'share', `${body.slug}.html`), 'utf8');
    expect(snapshot).toContain('Open in Flowr');
    expect(snapshot).toContain(`flowr://import?url=${encodeURIComponent(body.url)}`);
    expect(snapshot).toContain('Download Flowr');
    expect(snapshot).toContain('noindex');
  });

  it('answers with a clear error while Cloudflare is not connected', async () => {
    const svc = await getVault();
    const page = await svc!.repo.createPage({ title: 'Unshared', code: PAGE });
    const res = await pageShareRoute.POST(new Request('http://localhost/x', { method: 'POST' }), {
      params: Promise.resolve({ id: page.id }),
    });
    expect(res.status).toBe(500);
    expect((await jsonOf(res)).error).toMatch(/not connected/i);
  });
});

describe('POST /api/share/import', () => {
  it('downloads a shared page, strips the share extras and saves it as a new page', async () => {
    const shareUrl = 'https://flowr-share.pages.dev/study-page-75d7a61c/';
    const shared = buildStandalonePage({
      code: PAGE,
      title: 'Study Page',
      tokensCss: ':root{--fr-x:1}',
      storageKey: 'p_75d7a61c',
      shareUrl,
    });
    globalThis.fetch = (async () => new Response(shared, { status: 200, headers: { 'content-type': 'text/html' } })) as typeof fetch;

    const res = await importRoute.POST(post('/api/share/import', { url: shareUrl }));
    expect(res.status).toBe(201);
    const body = await jsonOf(res);
    expect(body.title).toBe('Study Page');
    expect(body.id).toMatch(/^p_/);

    const file = await fs.readFile(path.join(vaultDir, body.path), 'utf8');
    expect(file).toMatch(/<meta name="flowr-id" content="p_/);
    expect(file).not.toContain('flowr-share-tokens');
    expect(file).not.toContain('flowr-share-bridge');
    expect(file).not.toContain('flowr-share-footer');
    expect(file).not.toContain('noindex');
    expect(file).toContain('var x = 1;');
  });

  it('rejects non-page URLs and non-http schemes', async () => {
    globalThis.fetch = (async () => new Response('<html><body>hello</body></html>', { status: 200 })) as typeof fetch;
    const notPage = await importRoute.POST(post('/api/share/import', { url: 'https://example.com/' }));
    expect(notPage.status).toBe(422);

    const badScheme = await importRoute.POST(post('/api/share/import', { url: 'file:///etc/passwd' }));
    expect(badScheme.status).toBe(400);

    const missing = await importRoute.POST(post('/api/share/import', {}));
    expect(missing.status).toBe(400);
  });
});
