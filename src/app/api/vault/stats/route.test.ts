import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService } from '@/lib/vault/service';
import { initVault } from '@/lib/vault/repo';
import * as statsRoute from './route';

let vaultDir: string;
let prevVault: string | undefined;

beforeEach(async () => {
  prevVault = process.env.FLOWR_VAULT;
  delete process.env.FLOWR_DESKTOP;
  delete process.env.FLOWR_CONFIG_PATH;
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-stats-route-'));
  process.env.FLOWR_VAULT = vaultDir;
});

afterEach(async () => {
  await closeVaultService();
  await fs.rm(vaultDir, { recursive: true, force: true });
  if (prevVault === undefined) delete process.env.FLOWR_VAULT;
  else process.env.FLOWR_VAULT = prevVault;
});

describe('/api/vault/stats', () => {
  it('counts vault bytes, index bytes and free disk space', async () => {
    await initVault(vaultDir);
    await fs.mkdir(path.join(vaultDir, 'notes'), { recursive: true });
    await fs.writeFile(path.join(vaultDir, 'notes', 'a.md'), 'x'.repeat(2048), 'utf8');
    const res = await statsRoute.GET();
    expect(res.status).toBe(200);
    const j = (await res.json()) as { vaultBytes: number; indexBytes: number; freeBytes: number; totalBytes: number };
    expect(j.vaultBytes).toBeGreaterThanOrEqual(2048);
    expect(j.indexBytes).toBeGreaterThanOrEqual(0);
    expect(j.freeBytes).toBeGreaterThan(0);
    expect(j.totalBytes).toBeGreaterThanOrEqual(j.freeBytes);
  });
});
