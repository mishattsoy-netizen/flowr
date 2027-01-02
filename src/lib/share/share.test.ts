import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseDeepLink } from './deepLink';
import { assetHash, readShareConfig } from './cloudflare';
import { buildShareIndexHtml, publishSharedPage } from './publish';
import { listShares, loadShareFiles } from './store';
import { setEnvKey } from '@/lib/vault/env';
import { upsertConnector } from '@/lib/connectors/store';

let vaultDir = '';

beforeEach(() => {
  vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-share-'));
});

afterEach(() => {
  fs.rmSync(vaultDir, { recursive: true, force: true });
});

function connectCloudflare(accountId = 'acct123', project = 'flowr-share') {
  setEnvKey(vaultDir, 'CLOUDFLARE_API_TOKEN', 'tok');
  upsertConnector(vaultDir, { kind: 'cloudflare', name: 'Cloudflare', enabled: true, config: { accountId, project } });
}

describe('readShareConfig', () => {
  it('reads the Cloudflare connector + env token and lists what is missing', () => {
    expect(readShareConfig(vaultDir).status).toEqual({
      configured: false,
      project: 'flowr-share',
      missing: ['Cloudflare connector', 'API token'],
    });
    setEnvKey(vaultDir, 'CLOUDFLARE_API_TOKEN', 'tok');
    expect(readShareConfig(vaultDir).status.missing).toEqual(['Cloudflare connector']);
    const conn = upsertConnector(vaultDir, { kind: 'cloudflare', name: 'Cloudflare', enabled: true, config: { project: 'flowr-share' } });
    expect(readShareConfig(vaultDir).status.missing).toEqual(['Account ID']);
    upsertConnector(vaultDir, {
      id: conn.id,
      kind: 'cloudflare',
      name: 'Cloudflare',
      enabled: true,
      config: { accountId: 'acct123', accountName: 'Misha', project: 'flowr-share' },
    });
    const ok = readShareConfig(vaultDir);
    expect(ok.status).toEqual({ configured: true, project: 'flowr-share', accountName: 'Misha', missing: [] });
    expect(ok.config).toMatchObject({ accountId: 'acct123', token: 'tok', project: 'flowr-share', accountName: 'Misha' });
    // A disabled connector does not count as connected.
    upsertConnector(vaultDir, { id: conn.id, kind: 'cloudflare', name: 'Cloudflare', enabled: false, config: { accountId: 'acct123', project: 'flowr-share' } });
    expect(readShareConfig(vaultDir).status.configured).toBe(false);
  });
});

interface Call {
  method: string;
  url: string;
  auth: string;
  body: string | FormData | null;
}

function mockCloudflare() {
  const calls: Call[] = [];
  let deployPolls = 0;
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ method, url, auth: headers.Authorization ?? '', body: (init?.body ?? null) as string | FormData | null });

    if (method === 'GET' && /\/pages\/projects\/flowr-share$/.test(url)) return json(404, { success: false, errors: [{ message: 'not found' }] });
    if (method === 'POST' && /\/pages\/projects$/.test(url)) return json(200, { success: true, result: { name: 'flowr-share' } });
    if (method === 'GET' && /\/upload-token$/.test(url)) return json(200, { success: true, result: { jwt: 'short-jwt' } });
    if (method === 'POST' && /\/pages\/assets\/check-missing$/.test(url)) {
      const { hashes } = JSON.parse(String(init?.body)) as { hashes: string[] };
      // Pretend everything the mock has seen before already exists on Cloudflare.
      const missing = hashes.filter((h) => !(globalThis as { __seen?: Set<string> }).__seen?.has(h));
      for (const h of hashes) (globalThis as { __seen?: Set<string> }).__seen?.add(h);
      return json(200, { success: true, result: missing });
    }
    if (method === 'POST' && /\/pages\/assets\/upload$/.test(url)) {
      const arr = JSON.parse(String(init?.body)) as Array<{ key: string; value: string; base64: boolean }>;
      expect(arr.every((a) => /^[0-9a-f]{32}$/.test(a.key) && a.base64 === true)).toBe(true);
      return json(200, { success: true, result: { successful_key_count: arr.length, unsuccessful_keys: [] } });
    }
    if (method === 'POST' && /\/deployments$/.test(url)) {
      return json(200, { success: true, result: { id: 'dep-1', latest_stage: { name: 'queued', status: 'active' } } });
    }
    if (method === 'GET' && /\/deployments\/dep-1$/.test(url)) {
      deployPolls++;
      return json(200, { success: true, result: { id: 'dep-1', latest_stage: { name: 'deploy', status: 'success' } } });
    }
    return json(500, { success: false, errors: [{ message: `unexpected ${method} ${url}` }] });
  }) as typeof fetch;

  return { calls, fetchImpl, polls: () => deployPolls };
}

const PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="flowr-style" content="flowr"><title>Study Page</title></head><body><p>hi</p><script>var store = window.page && window.page.storage ? window.page.storage : null;</script></body></html>`;

describe('publishSharedPage', () => {
  it('creates the project, uploads assets with the JWT, deploys on main and stores the snapshot', async () => {
    connectCloudflare('acct123', 'flowr-share');
    setEnvKey(vaultDir, 'CLOUDFLARE_API_TOKEN', 'tok-secret');
    (globalThis as { __seen?: Set<string> }).__seen = new Set();
    const cf = mockCloudflare();

    const res = await publishSharedPage(
      vaultDir,
      { pageId: 'p_75d7a61c', title: 'Study Page', code: PAGE, tokensCss: ':root{--fr-x:1}' },
      { fetch: cf.fetchImpl, apiBase: 'https://cf.test/client/v4' },
    );

    expect(res).toEqual({ url: 'https://flowr-share.pages.dev/study-page/', slug: 'study-page' });

    // Project lookup → create when missing, API token auth.
    const createCall = cf.calls.find((c) => c.method === 'POST' && /\/pages\/projects$/.test(c.url));
    expect(createCall?.auth).toBe('Bearer tok-secret');
    expect(JSON.parse(String(createCall?.body))).toEqual({ name: 'flowr-share', production_branch: 'main' });

    // Asset upload authenticates with the short-lived JWT, not the API token.
    const upload = cf.calls.find((c) => /\/pages\/assets\/upload$/.test(c.url));
    expect(upload?.auth).toBe('Bearer short-jwt');
    const uploaded = JSON.parse(String(upload?.body)) as Array<{ value: string; metadata: { contentType: string } }>;
    // Two files: the page itself and the root index page listing shares.
    expect(uploaded).toHaveLength(2);
    expect(uploaded.every((u) => u.metadata.contentType.includes('text/html'))).toBe(true);
    const uploadedHtml = uploaded.map((u) => Buffer.from(u.value, 'base64').toString('utf8'));
    const pageHtml = uploadedHtml.find((h) => h.includes('flowr-share-footer')) ?? '';
    expect(pageHtml).toContain('flowr://import?url=');
    expect(uploadedHtml.some((h) => h.includes('Shared pages') && h.includes('href="/study-page/"'))).toBe(true);

    // Deployment: manifest is a plain text field, branch main, production deploy.
    const dep = cf.calls.find((c) => c.method === 'POST' && /\/deployments$/.test(c.url));
    expect(dep?.auth).toBe('Bearer tok-secret');
    const form = dep?.body as FormData;
    expect(form.get('branch')).toBe('main');
    const manifest = JSON.parse(String(form.get('manifest'))) as Record<string, string>;
    expect(Object.keys(manifest).sort()).toEqual(['/index.html', '/study-page/index.html']);
    expect(manifest['/study-page/index.html']).toMatch(/^[0-9a-f]{32}$/);
    expect(manifest['/index.html']).toMatch(/^[0-9a-f]{32}$/);
    expect(cf.polls()).toBeGreaterThanOrEqual(1);

    // Snapshot saved for future deployments.
    expect(listShares(vaultDir)['study-page'].url).toBe(res.url);
    expect(listShares(vaultDir)['study-page'].pageId).toBe('p_75d7a61c');
    expect(loadShareFiles(vaultDir)['study-page']).toContain('Open in Flowr');
  });

  it('re-publishing keeps the URL and re-deploys the other shared pages together with it', async () => {
    connectCloudflare('acct', 'flowr-share');
    setEnvKey(vaultDir, 'CLOUDFLARE_API_TOKEN', 'tok');
    (globalThis as { __seen?: Set<string> }).__seen = new Set();

    const a = await publishSharedPage(
      vaultDir,
      { pageId: 'p_aaaaaaaa', title: 'Alpha', code: PAGE, tokensCss: '' },
      { fetch: mockCloudflare().fetchImpl, apiBase: 'https://cf.test/client/v4' },
    );
    const cf2 = mockCloudflare();
    const b = await publishSharedPage(
      vaultDir,
      { pageId: 'p_bbbbbbbb', title: 'Beta', code: PAGE, tokensCss: '' },
      { fetch: cf2.fetchImpl, apiBase: 'https://cf.test/client/v4' },
    );
    expect(a.url).toBe('https://flowr-share.pages.dev/alpha/');
    expect(b.url).toBe('https://flowr-share.pages.dev/beta/');

    // The manifest of the second deployment contains BOTH pages (deployments are full snapshots).
    const dep = cf2.calls.find((c) => c.method === 'POST' && /\/deployments$/.test(c.url));
    const manifest = JSON.parse(String((dep?.body as FormData).get('manifest'))) as Record<string, string>;
    expect(Object.keys(manifest).sort()).toEqual(['/alpha/index.html', '/beta/index.html', '/index.html']);

    // The unchanged Alpha asset is skipped; Beta's page + the updated root index are uploaded.
    const upload = cf2.calls.find((c) => /\/pages\/assets\/upload$/.test(c.url));
    const uploadedBytes = (JSON.parse(String(upload?.body)) as Array<{ value: string }>).map((u) =>
      Buffer.from(u.value, 'base64').toString('utf8'),
    );
    expect(uploadedBytes).toHaveLength(2);
    expect(uploadedBytes.some((h) => h.includes('Beta'))).toBe(true);
    expect(uploadedBytes.some((h) => h.includes('href="/alpha/"') && h.includes('href="/beta/"'))).toBe(true);
    expect(uploadedBytes.some((h) => h.includes('flowr-share-footer') && h.includes('Alpha'))).toBe(false);

    // Re-publishing Alpha reuses its URL and copy id.
    const cf3 = mockCloudflare();
    const again = await publishSharedPage(
      vaultDir,
      { pageId: 'p_aaaaaaaa', title: 'Alpha', code: PAGE, tokensCss: '' },
      { fetch: cf3.fetchImpl, apiBase: 'https://cf.test/client/v4' },
    );
    expect(again.url).toBe(a.url);
    expect(Object.keys(listShares(vaultDir)).sort()).toEqual(['alpha', 'beta']);
  });

  it('two pages with the same title get -2, and a renamed page keeps its old link', async () => {
    connectCloudflare('acct', 'flowr-share');
    (globalThis as { __seen?: Set<string> }).__seen = new Set();
    const a = await publishSharedPage(
      vaultDir,
      { pageId: 'p_11111111', title: 'Checklist', code: PAGE, tokensCss: '' },
      { fetch: mockCloudflare().fetchImpl, apiBase: 'https://cf.test/client/v4' },
    );
    const b = await publishSharedPage(
      vaultDir,
      { pageId: 'p_22222222', title: 'Checklist', code: PAGE, tokensCss: '' },
      { fetch: mockCloudflare().fetchImpl, apiBase: 'https://cf.test/client/v4' },
    );
    expect(a.url).toBe('https://flowr-share.pages.dev/checklist/');
    expect(b.url).toBe('https://flowr-share.pages.dev/checklist-2/');
    // Renaming the first page keeps its published URL.
    const renamed = await publishSharedPage(
      vaultDir,
      { pageId: 'p_11111111', title: 'My checklist v2', code: PAGE, tokensCss: '' },
      { fetch: mockCloudflare().fetchImpl, apiBase: 'https://cf.test/client/v4' },
    );
    expect(renamed.slug).toBe('checklist');
    expect(renamed.url).toBe(a.url);
    // Root index lists both shared pages.
    const index = buildShareIndexHtml(Object.values(listShares(vaultDir)), 'flowr-share');
    expect(index).toContain('href="/checklist/"');
    expect(index).toContain('href="/checklist-2/"');
    expect(index).toContain('My checklist v2');
  });

  it('refuses to publish until Cloudflare is connected', async () => {
    await expect(
      publishSharedPage(vaultDir, { pageId: 'p_1', title: 'X', code: PAGE, tokensCss: '' }),
    ).rejects.toThrow(/not connected/i);
  });

  it('assetHash is 32 lowercase hex and depends on content', () => {
    const h1 = assetHash('YWJj', 'html');
    expect(h1).toMatch(/^[0-9a-f]{32}$/);
    expect(assetHash('YWJk', 'html')).not.toBe(h1);
  });
});

describe('parseDeepLink', () => {
  it('accepts flowr://import?url=<https page>', () => {
    const target = 'https://flowr-share.pages.dev/study-page/';
    expect(parseDeepLink(`flowr://import?url=${encodeURIComponent(target)}`)).toEqual({
      kind: 'import',
      url: target,
    });
  });

  it('rejects other schemes, other actions and non-http targets', () => {
    expect(parseDeepLink('https://flowr-share.pages.dev/study-page/')).toBeNull();
    expect(parseDeepLink('flowr://open?url=https%3A%2F%2Fx.dev')).toBeNull();
    expect(parseDeepLink('flowr://import?url=javascript%3Aalert(1)')).toBeNull();
    expect(parseDeepLink('flowr://import')).toBeNull();
    expect(parseDeepLink('not a url')).toBeNull();
    expect(parseDeepLink('')).toBeNull();
  });
});
