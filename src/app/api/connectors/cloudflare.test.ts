import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService } from '@/lib/vault/service';
import { initVault } from '@/lib/vault/repo';
import { readEnv } from '@/lib/vault/env';
import { listConnectors } from '@/lib/connectors/store';

import * as connectorsRoute from './route';

let vaultDir: string;
let prevVault: string | undefined;
let realFetch: typeof fetch;

const req = (body: unknown) =>
  new Request('http://localhost/api/connectors', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const jsonOf = (r: Response) => r.json() as Promise<any>;

function mockCloudflareFetch(opts: { token?: string; accounts?: Array<{ id: string; name: string }> } = {}) {
  const goodToken = opts.token ?? 'good-token';
  const accounts = opts.accounts ?? [{ id: 'acct1', name: 'Misha' }];
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = String((init?.headers as Record<string, string> | undefined)?.Authorization ?? '');
    const tok = auth.replace(/^Bearer\s+/i, '');
    if (/\/user\/tokens\/verify$/.test(url)) {
      return tok === goodToken
        ? json(200, { success: true, result: { status: 'active' } })
        : json(401, { success: false, errors: [{ message: 'Invalid API Token' }] });
    }
    if (/\/accounts$/.test(url)) return json(200, { success: true, result: accounts });
    if (/\/pages\/projects\/[a-z0-9-]+$/.test(url)) return json(404, { success: false, errors: [{ message: 'not found' }] });
    return json(500, { success: false, errors: [{ message: `unexpected ${url}` }] });
  }) as typeof fetch;
}

beforeEach(async () => {
  realFetch = globalThis.fetch;
  prevVault = process.env.FLOWR_VAULT;
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-cf-connector-'));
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

describe('Cloudflare connector (/api/connectors)', () => {
  it('connects with just a token: verifies it, auto-detects the account and reports configured', async () => {
    globalThis.fetch = mockCloudflareFetch();
    const res = await connectorsRoute.POST(req({ action: 'add_cloudflare', token: 'good-token' }));
    expect(res.status).toBe(200);
    const j = await jsonOf(res);
    expect(j.ok).toBe(true);
    expect(j.cloudflareTest).toMatchObject({ ok: true, accountId: 'acct1', accountName: 'Misha', project: 'flowr-share', projectExists: false });
    expect(j.cloudflare).toMatchObject({ configured: true, project: 'flowr-share', accountName: 'Misha', url: 'https://flowr-share.pages.dev' });

    // Token in .flowr/.env, account + project on the connector record (non-secret).
    expect(readEnv(vaultDir).CLOUDFLARE_API_TOKEN).toBe('good-token');
    const conn = listConnectors(vaultDir).find((c) => c.kind === 'cloudflare');
    expect(conn).toBeTruthy();
    expect(conn!.enabled).toBe(true);
    expect(conn!.config).toMatchObject({ accountId: 'acct1', accountName: 'Misha', project: 'flowr-share' });
    // Never leak the token into the connector record or the state payload.
    expect(JSON.stringify(listConnectors(vaultDir))).not.toContain('good-token');
    expect(JSON.stringify(j)).not.toContain('good-token');
  });

  it('rejects an invalid token without saving anything', async () => {
    globalThis.fetch = mockCloudflareFetch();
    const res = await connectorsRoute.POST(req({ action: 'add_cloudflare', token: 'bad-token' }));
    expect(res.status).toBe(400);
    expect((await jsonOf(res)).error).toMatch(/Invalid API Token/i);
    expect(readEnv(vaultDir).CLOUDFLARE_API_TOKEN).toBeUndefined();
    expect(listConnectors(vaultDir).filter((c) => c.kind === 'cloudflare')).toHaveLength(0);
  });

  it('asks for an explicit account id when the token sees several accounts', async () => {
    globalThis.fetch = mockCloudflareFetch({
      accounts: [
        { id: 'acct1', name: 'One' },
        { id: 'acct2', name: 'Two' },
      ],
    });
    const auto = await connectorsRoute.POST(req({ action: 'add_cloudflare', token: 'good-token' }));
    expect(auto.status).toBe(400);
    expect((await jsonOf(auto)).error).toMatch(/2 accounts.*acct2/);
    const explicit = await connectorsRoute.POST(req({ action: 'add_cloudflare', token: 'good-token', accountId: 'acct2', project: 'my-pages' }));
    expect(explicit.status).toBe(200);
    const j = await jsonOf(explicit);
    expect(j.cloudflare).toMatchObject({ configured: true, project: 'my-pages', accountName: 'Two', url: 'https://my-pages.pages.dev' });
  });

  it('test_cloudflare checks the saved connection and remove_connector clears the token', async () => {
    globalThis.fetch = mockCloudflareFetch();
    const add = await jsonOf(await connectorsRoute.POST(req({ action: 'add_cloudflare', token: 'good-token' })));
    const id = listConnectors(vaultDir).find((c) => c.kind === 'cloudflare')!.id;

    const test = await connectorsRoute.POST(req({ action: 'test_cloudflare' }));
    expect(test.status).toBe(200);
    expect((await jsonOf(test)).cloudflareTest).toMatchObject({ ok: true, accountId: 'acct1' });

    const removed = await connectorsRoute.POST(req({ action: 'remove_connector', id }));
    const jr = await jsonOf(removed);
    expect(jr.cloudflare.configured).toBe(false);
    expect(readEnv(vaultDir).CLOUDFLARE_API_TOKEN).toBeUndefined();
    expect(listConnectors(vaultDir).filter((c) => c.kind === 'cloudflare')).toHaveLength(0);
    expect(add.ok).toBe(true);
  });
});
