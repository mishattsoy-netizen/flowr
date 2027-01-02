import * as crypto from 'node:crypto';
import { readEnv } from '@/lib/vault/env';
import { listConnectors } from '@/lib/connectors/store';

/**
 * Cloudflare Pages "Direct Upload" client (REST, no wrangler dependency).
 * Flow of a publish (verified against Cloudflare's REST API docs and wrangler's
 * src/pages/upload.ts + src/api/pages/deploy.ts):
 *   1. GET  /accounts/:id/pages/projects/:name/upload-token        (API token) → short-lived JWT
 *   2. POST /accounts/:id/pages/assets/upload                      (Bearer JWT)  → JSON array of {key, value, metadata, base64:true}
 *   3. POST /accounts/:id/pages/projects/:name/deployments         (API token)  → multipart: manifest (text field, JSON {"/path": hash}), branch
 * A deployment is a full snapshot of the project: every published page must be in the
 * manifest each time, otherwise the others disappear from the site.
 */

export const CF_API_BASE = 'https://api.cloudflare.com/client/v4';

export interface CloudflareConfig {
  accountId: string;
  accountName?: string;
  token: string;
  project: string;
  connectorId?: string;
}

export interface ShareStatus {
  configured: boolean;
  project: string;
  accountName?: string;
  /** Human-readable list of what is still missing (shown in the Share link dialog). */
  missing: string[];
}

export function defaultShareProject(): string {
  return 'flowr-share';
}

/** Cloudflare Pages/Workers project names: lowercase letters, digits and hyphens. */
export function validShareProject(project: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,57}$/.test(project);
}

/**
 * Cloudflare credentials come from the Cloudflare connector (Plugins → Connectors):
 * the API token lives in `.flowr/.env` (CLOUDFLARE_API_TOKEN), the non-secret account id
 * and Pages project name live on the connector record in `.flowr/connectors.json`.
 */
export function readShareConfig(vaultDir: string): { status: ShareStatus; config: CloudflareConfig | null } {
  const env = readEnv(vaultDir);
  const token = (env.CLOUDFLARE_API_TOKEN ?? '').trim();
  const conn = listConnectors(vaultDir).find((c) => c.kind === 'cloudflare' && c.enabled !== false);
  const accountId = (conn?.config.accountId ?? '').trim();
  const project = (conn?.config.project ?? '').trim() || defaultShareProject();
  const accountName = conn?.config.accountName?.trim() || undefined;
  const missing: string[] = [];
  if (!conn) missing.push('Cloudflare connector');
  if (!token) missing.push('API token');
  if (conn && !accountId) missing.push('Account ID');
  if (conn && !validShareProject(project)) missing.push('Pages project name');
  const base = { project, ...(accountName ? { accountName } : {}) };
  if (missing.length) return { status: { configured: false, ...base, missing }, config: null };
  return {
    status: { configured: true, ...base, missing: [] },
    config: { accountId, ...(accountName ? { accountName } : {}), token, project, ...(conn ? { connectorId: conn.id } : {}) },
  };
}

/** Asset hash: 32 lowercase hex (Cloudflare requires that shape; our uploads key by it). */
export function assetHash(base64Value: string, ext = 'html'): string {
  return crypto.createHash('sha256').update(`${base64Value}${ext}`).digest('hex').slice(0, 32);
}

export interface CloudflareDeps {
  fetch?: typeof fetch;
  /** Override for tests (a local mock server). */
  apiBase?: string;
}

interface CfEnvelope<T> {
  success?: boolean;
  result?: T;
  errors?: Array<{ code?: number; message?: string }>;
}

async function cfRequest<T>(
  deps: CloudflareDeps,
  path: string,
  init: RequestInit,
  token: string,
): Promise<{ status: number; result: T | null; error: string }> {
  const f = deps.fetch ?? fetch;
  const base = (deps.apiBase ?? process.env.FLOWR_CLOUDFLARE_API_BASE ?? CF_API_BASE).replace(/\/+$/, '');
  const res = await f(`${base}${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
  });
  let body: CfEnvelope<T> = {};
  try {
    body = (await res.json()) as CfEnvelope<T>;
  } catch {
    /* non-JSON error page */
  }
  const message = body.errors?.map((e) => e.message).filter(Boolean).join('; ') || '';
  if (!res.ok || body.success === false) {
    return { status: res.status, result: null, error: message || `Cloudflare request failed (${res.status})` };
  }
  return { status: res.status, result: (body.result ?? null) as T | null, error: '' };
}

/** Ensure the Pages project exists (creates it with production branch `main` on first use). */
async function ensureProject(cfg: CloudflareConfig, deps: CloudflareDeps): Promise<void> {
  const base = `/accounts/${encodeURIComponent(cfg.accountId)}/pages/projects`;
  const existing = await cfRequest<{ name?: string }>(deps, `${base}/${encodeURIComponent(cfg.project)}`, { method: 'GET' }, cfg.token);
  if (existing.result) return;
  if (existing.status !== 404) throw new Error(existing.error || 'Could not reach Cloudflare Pages');
  const created = await cfRequest<{ name?: string }>(
    deps,
    base,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: cfg.project, production_branch: 'main' }),
    },
    cfg.token,
  );
  if (!created.result && created.status !== 409) throw new Error(created.error || 'Could not create the Pages project');
}

interface DeploymentResult {
  id?: string;
  url?: string;
  latest_stage?: { name?: string; status?: string };
}

/**
 * Upload a complete snapshot of files (path → HTML text) to the Pages project as a new
 * production deployment and wait for it to finish. Returns the live base URL
 * (`https://<project>.pages.dev`).
 */
export async function deploySite(
  cfg: CloudflareConfig,
  files: Record<string, string>,
  deps: CloudflareDeps = {},
): Promise<string> {
  await ensureProject(cfg, deps);
  const acct = encodeURIComponent(cfg.accountId);
  const project = encodeURIComponent(cfg.project);

  const jwtRes = await cfRequest<{ jwt?: string }>(
    deps,
    `/accounts/${acct}/pages/projects/${project}/upload-token`,
    { method: 'GET' },
    cfg.token,
  );
  const jwt = jwtRes.result?.jwt;
  if (!jwt) throw new Error(jwtRes.error || 'Cloudflare did not return an upload token');

  const manifest: Record<string, string> = {};
  const assets: Array<{ key: string; value: string; metadata: { contentType: string }; base64: true }> = [];
  for (const [path, html] of Object.entries(files)) {
    const clean = path.replace(/^\/+/, '');
    const value = Buffer.from(html, 'utf8').toString('base64');
    const hash = assetHash(value, 'html');
    manifest[`/${clean}`] = hash;
    assets.push({ key: hash, value, metadata: { contentType: 'text/html; charset=utf-8' }, base64: true });
  }

  // Only upload assets the project does not already have (unchanged pages are skipped).
  const missingRes = await cfRequest<string[]>(
    deps,
    '/pages/assets/check-missing',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hashes: assets.map((a) => a.key) }) },
    jwt,
  );
  const missing = new Set(Array.isArray(missingRes.result) ? missingRes.result : assets.map((a) => a.key));
  const toUpload = assets.filter((a) => missing.has(a.key));
  if (toUpload.length) {
    const upRes = await cfRequest<{ successful_key_count?: number; unsuccessful_keys?: string[] }>(
      deps,
      '/pages/assets/upload',
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(toUpload) },
      jwt,
    );
    const failed = upRes.result?.unsuccessful_keys ?? [];
    if (!upRes.result || failed.length) throw new Error(upRes.error || `Cloudflare rejected ${failed.length} asset(s)`);
  }

  // Deployment create: manifest is a plain text field (not a file part).
  const form = new FormData();
  form.append('manifest', JSON.stringify(manifest));
  form.append('branch', 'main');
  const depRes = await cfRequest<DeploymentResult>(
    deps,
    `/accounts/${acct}/pages/projects/${project}/deployments`,
    { method: 'POST', body: form },
    cfg.token,
  );
  const deployment = depRes.result;
  if (!deployment?.id) throw new Error(depRes.error || 'Cloudflare did not create the deployment');

  // Wait for the deploy stage (the site only updates once it succeeds).
  let stage = deployment.latest_stage;
  for (let attempt = 0; attempt < 20; attempt++) {
    if (stage?.name === 'deploy' && stage.status === 'success') {
      return `https://${cfg.project}.pages.dev`;
    }
    if (stage?.name === 'deploy' && stage.status === 'failure') {
      throw new Error('Cloudflare reported the deployment failed');
    }
    await new Promise((r) => setTimeout(r, 1000));
    const polled = await cfRequest<DeploymentResult>(
      deps,
      `/accounts/${acct}/pages/projects/${project}/deployments/${encodeURIComponent(deployment.id)}`,
      { method: 'GET' },
      cfg.token,
    );
    if (polled.result) stage = polled.result.latest_stage;
  }
  // Deployment was accepted; Cloudflare usually finishes within seconds — return the URL.
  return `https://${cfg.project}.pages.dev`;
}

export interface CfAccount {
  id: string;
  name: string;
}

/** Verify an API token (`/user/tokens/verify` works for account-scoped tokens too). */
export async function verifyToken(token: string, deps: CloudflareDeps = {}): Promise<{ ok: boolean; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'API token is required' };
  try {
    const r = await cfRequest<{ status?: string }>(deps, '/user/tokens/verify', { method: 'GET' }, token.trim());
    if (!r.result) return { ok: false, error: r.error || 'Cloudflare rejected the token' };
    const status = (r.result.status ?? '').toLowerCase();
    if (status && status !== 'active') return { ok: false, error: `Token is ${status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Accounts the token can see (used to auto-fill the Account ID on connect). */
export async function listAccounts(token: string, deps: CloudflareDeps = {}): Promise<CfAccount[]> {
  const r = await cfRequest<CfAccount[]>(deps, '/accounts', { method: 'GET' }, token.trim());
  if (!Array.isArray(r.result)) throw new Error(r.error || 'Could not list Cloudflare accounts');
  return r.result.filter((a) => a && typeof a.id === 'string').map((a) => ({ id: a.id, name: a.name ?? '' }));
}

export interface CloudflareTestResult {
  ok: boolean;
  error?: string;
  accountId?: string;
  accountName?: string;
  project?: string;
  projectExists?: boolean;
}

/**
 * Connector "Test connection": verifies the token, resolves the account (filling it from
 * the token when it was left empty) and checks whether the Pages project exists yet.
 * Never throws — returns a result the setup UI can show.
 */
export async function testCloudflareConnection(
  input: { token?: string; accountId?: string; project?: string },
  deps: CloudflareDeps = {},
): Promise<CloudflareTestResult> {
  const token = (input.token ?? '').trim();
  const verify = await verifyToken(token, deps);
  if (!verify.ok) return { ok: false, error: verify.error || 'Invalid API token' };
  let accounts: CfAccount[] = [];
  try {
    accounts = await listAccounts(token, deps);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  let accountId = (input.accountId ?? '').trim();
  if (!accountId) {
    if (accounts.length === 1) accountId = accounts[0].id;
    else if (accounts.length === 0) return { ok: false, error: 'This token cannot see any Cloudflare account' };
    else {
      return {
        ok: false,
        error: `This token can access ${accounts.length} accounts — paste the Account ID: ${accounts
          .map((a) => `${a.name || 'account'} (${a.id})`)
          .join(', ')}`,
      };
    }
  }
  const account = accounts.find((a) => a.id === accountId);
  const project = (input.project ?? '').trim() || defaultShareProject();
  if (!validShareProject(project)) return { ok: false, error: 'Project name: lowercase letters, digits and hyphens only' };
  const probe = await cfRequest<{ name?: string }>(
    deps,
    `/accounts/${encodeURIComponent(accountId)}/pages/projects/${encodeURIComponent(project)}`,
    { method: 'GET' },
    token,
  );
  if (probe.status === 403) return { ok: false, error: 'Token needs the Account · Cloudflare Pages · Edit permission' };
  return {
    ok: true,
    accountId,
    accountName: account?.name || undefined,
    project,
    projectExists: !!probe.result,
  };
}
