import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService } from '@/lib/vault/service';
import { initVault } from '@/lib/vault/repo';
import { createProfile } from '@/lib/profiles/store';

import * as profilesRoute from './route';

let vaultDir: string;
let prevVault: string | undefined;

const post = (body: unknown) =>
  new Request('http://localhost/api/vault/profiles', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
type Any = any;
const json = (r: Response) => r.json() as Promise<Any>;

beforeEach(async () => {
  prevVault = process.env.FLOWR_VAULT;
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-profiles-api-'));
  process.env.FLOWR_VAULT = vaultDir;
  await initVault(vaultDir);
});

afterEach(async () => {
  await closeVaultService();
  await fs.rm(vaultDir, { recursive: true, force: true });
  if (prevVault === undefined) delete process.env.FLOWR_VAULT;
  else process.env.FLOWR_VAULT = prevVault;
});

describe('GET/POST /api/vault/profiles', () => {
  it('lists profiles with bodies, archives, restores and removes', async () => {
    createProfile(vaultDir, { name: 'Flowr Local', description: 'Vault app', body: '## Snapshot\nApp.' });

    const list = await json(await profilesRoute.GET());
    expect(list.profiles).toHaveLength(1);
    expect(list.profiles[0]).toMatchObject({ slug: 'flowr-local', status: 'active', body: '## Snapshot\nApp.' });

    const archived = await json(await profilesRoute.POST(post({ action: 'archive', slug: 'flowr-local' })));
    expect(archived.ok).toBe(true);
    expect(archived.profiles[0].status).toBe('archived');

    const restored = await json(await profilesRoute.POST(post({ action: 'restore', slug: 'flowr-local' })));
    expect(restored.profiles[0].status).toBe('active');

    const removed = await json(await profilesRoute.POST(post({ action: 'remove', slug: 'flowr-local' })));
    expect(removed.profiles).toHaveLength(0);

    const bad = await profilesRoute.POST(post({ action: 'archive', slug: 'nope' }));
    expect(bad.status).toBe(400);
  });
});
