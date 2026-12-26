import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService, initVaultAt } from '@/lib/vault/service';
import { appendUsage, readUsage } from '@/lib/agent/usageStore';
import * as usageRoute from './route';

let root: string;
let vaultDir: string;
let prevVault: string | undefined;

const req = (method: string, body?: unknown) =>
  new Request('http://localhost/api/vault/usage', {
    method,
    ...(body !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-usage-route-'));
  vaultDir = path.join(root, 'Vault');
  prevVault = process.env.FLOWR_VAULT;
  await initVaultAt(vaultDir);
  process.env.FLOWR_VAULT = vaultDir;
  await closeVaultService();
});

afterEach(async () => {
  await closeVaultService();
  if (prevVault === undefined) delete process.env.FLOWR_VAULT;
  else process.env.FLOWR_VAULT = prevVault;
  await fs.rm(root, { recursive: true, force: true });
});

describe('/api/vault/usage reset', () => {
  it('moves the ledger to a backup and returns an empty history', async () => {
    appendUsage(vaultDir, { at: 1000, provider: 'gemini', model: 'g', promptTokens: 10, completionTokens: 2 });

    const before = await (await usageRoute.GET()).json();
    expect(before.records).toHaveLength(1);

    const res = await usageRoute.POST(req('POST', { action: 'reset' }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.cleared).toBe(1);
    expect(data.records).toEqual([]);
    expect(readUsage(vaultDir)).toEqual([]);

    const after = await (await usageRoute.GET()).json();
    expect(after.records).toEqual([]);
  });

  it('rejects unknown actions', async () => {
    const res = await usageRoute.POST(req('POST', { action: 'nope' }));
    expect(res.status).toBe(400);
  });
});
