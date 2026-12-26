import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService, initVaultAt } from '@/lib/vault/service';

import * as vaultsRoute from './route';

let root: string;
let storeFile: string;
let vaultA: string;
let vaultB: string;
let prevVault: string | undefined;
let prevConfigPath: string | undefined;

const req = (method: string, body?: unknown) =>
  new Request('http://localhost/api/vaults', {
    method,
    ...(body !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
type Any = any;
const body = (r: Response) => r.json() as Promise<Any>;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-vaults-'));
  storeFile = path.join(root, 'app', 'flowr.json');
  vaultA = path.join(root, 'VaultA');
  vaultB = path.join(root, 'VaultB');
  prevVault = process.env.FLOWR_VAULT;
  prevConfigPath = process.env.FLOWR_CONFIG_PATH;
  process.env.FLOWR_CONFIG_PATH = storeFile;
  delete process.env.FLOWR_DESKTOP;
  await initVaultAt(vaultA);
  await initVaultAt(vaultB);
  process.env.FLOWR_VAULT = vaultA;
  await closeVaultService();
});

afterEach(async () => {
  await closeVaultService();
  if (prevVault === undefined) delete process.env.FLOWR_VAULT;
  else process.env.FLOWR_VAULT = prevVault;
  if (prevConfigPath === undefined) delete process.env.FLOWR_CONFIG_PATH;
  else process.env.FLOWR_CONFIG_PATH = prevConfigPath;
  await fs.rm(root, { recursive: true, force: true });
});

describe('/api/vaults', () => {
  it('lists the active vault as the only entry at first', async () => {
    const res = await vaultsRoute.GET();
    expect(res.status).toBe(200);
    const data = await body(res);
    expect(data.activePath).toBe(vaultA);
    expect(data.vaults.map((v: Any) => v.path)).toEqual([vaultA]);
    expect(data.vaults[0].active).toBe(true);
  });

  it('rejects folders that are not supported Flowr vaults and does not add them', async () => {
    const empty = path.join(root, 'empty');
    await fs.mkdir(empty);
    const plain = path.join(root, 'plain');
    await fs.mkdir(plain);
    await fs.writeFile(path.join(plain, 'notes.txt'), 'hi', 'utf8');
    const file = path.join(root, 'a-file.txt');
    await fs.writeFile(file, 'x', 'utf8');
    const broken = path.join(root, 'broken');
    await fs.mkdir(broken);
    await fs.writeFile(path.join(broken, 'flowr.yaml'), 'version: 99\nvault: 3\n', 'utf8');
    const missing = path.join(root, 'does-not-exist');

    for (const bad of [empty, plain, file, broken, missing]) {
      const res = await vaultsRoute.POST(req('POST', { action: 'add', path: bad }));
      expect(res.status).toBe(400);
      const data = await body(res);
      expect(typeof data.error).toBe('string');
      expect(data.error.length).toBeGreaterThan(10);
    }
    const list = await body(await vaultsRoute.GET());
    expect(list.vaults.map((v: Any) => v.path)).toEqual([vaultA]);
  });

  it('adds an existing vault, sets it as default and switches to it', async () => {
    const added = await vaultsRoute.POST(req('POST', { action: 'add', path: vaultB }));
    expect(added.status).toBe(200);
    expect((await body(added)).vaults.map((v: Any) => v.path)).toEqual([vaultA, vaultB]);

    const def = await vaultsRoute.POST(req('POST', { action: 'set-default', path: vaultB }));
    expect(def.status).toBe(200);
    const defData = await body(def);
    expect(defData.defaultPath).toBe(vaultB);
    expect(defData.vaults.find((v: Any) => v.path === vaultB).isDefault).toBe(true);
    // Desktop boot key mirrors the default.
    const stored = JSON.parse(await fs.readFile(storeFile, 'utf8'));
    expect(stored.vaultPath).toBe(vaultB);
    expect(stored.defaultVaultPath).toBe(vaultB);

    const sw = await vaultsRoute.POST(req('POST', { action: 'switch', path: vaultB }));
    expect(sw.status).toBe(200);
    expect(process.env.FLOWR_VAULT).toBe(vaultB);
    const data = await body(sw);
    expect(data.activePath).toBe(vaultB);
    expect(data.vaults.find((v: Any) => v.path === vaultB).active).toBe(true);
  });

  it('creates a new vault in a new folder and opens it', async () => {
    const fresh = path.join(root, 'BrandNew');
    const res = await vaultsRoute.POST(req('POST', { action: 'create', path: fresh }));
    expect(res.status).toBe(200);
    const data = await body(res);
    expect(data.path).toBe(fresh);
    expect(data.activePath).toBe(fresh);
    expect(data.vaults.map((v: Any) => v.path)).toContain(fresh);
    expect((await fs.stat(path.join(fresh, 'flowr.yaml'))).isFile()).toBe(true);
    // First vault default is remembered for the next launch.
    expect(data.defaultPath).toBe(fresh);
  });

  it('refuses to create a vault inside a non-empty non-vault folder', async () => {
    const plain = path.join(root, 'plain');
    await fs.mkdir(plain);
    await fs.writeFile(path.join(plain, 'notes.txt'), 'hi', 'utf8');
    const res = await vaultsRoute.POST(req('POST', { action: 'create', path: plain }));
    expect(res.status).toBe(400);
    expect((await body(res)).error).toMatch(/already has files/i);
  });
});

describe('/api/vaults remove / delete / open-on-start', () => {
  const addB = async () => {
    const res = await vaultsRoute.POST(req('POST', { action: 'add', path: vaultB }));
    expect(res.status).toBe(200);
  };

  it('removes a vault from the list but keeps its folder', async () => {
    await addB();
    const res = await vaultsRoute.POST(req('POST', { action: 'remove', path: vaultB }));
    expect(res.status).toBe(200);
    const data = await body(res);
    expect(data.vaults.map((v: Any) => v.path)).toEqual([vaultA]);
    await expect(fs.access(vaultB)).resolves.toBeUndefined();
  });

  it('refuses to remove or delete the active vault', async () => {
    await addB();
    const rm = await vaultsRoute.POST(req('POST', { action: 'remove', path: vaultA }));
    expect(rm.status).toBe(400);
    expect((await body(rm)).code).toBe('active-vault');
    const del = await vaultsRoute.POST(req('POST', { action: 'delete', path: vaultA }));
    expect(del.status).toBe(400);
    expect((await body(del)).code).toBe('active-vault');
    await expect(fs.access(vaultA)).resolves.toBeUndefined();
  });

  it('deletes a non-active vault folder from disk and clears it from the list', async () => {
    await addB();
    await vaultsRoute.POST(req('POST', { action: 'set-default', path: vaultB }));
    const res = await vaultsRoute.POST(req('POST', { action: 'delete', path: vaultB }));
    expect(res.status).toBe(200);
    const data = await body(res);
    expect(data.vaults.map((v: Any) => v.path)).toEqual([vaultA]);
    expect(data.defaultPath).toBeFalsy();
    await expect(fs.access(vaultB)).rejects.toThrow();
  });

  it('saves which vault opens at app start', async () => {
    const list = await body(await vaultsRoute.GET());
    expect(list.openOnStart).toBe('last');
    const set = await vaultsRoute.POST(req('POST', { action: 'set-open-on-start', mode: 'default' }));
    expect(set.status).toBe(200);
    expect((await body(set)).openOnStart).toBe('default');
    const g = await body(await vaultsRoute.GET());
    expect(g.openOnStart).toBe('default');
    const bad = await vaultsRoute.POST(req('POST', { action: 'set-open-on-start', mode: 'sometimes' }));
    expect(bad.status).toBe(400);
  });

  it('switching records the last opened vault for the "last opened" startup choice', async () => {
    await addB();
    const sw = await vaultsRoute.POST(req('POST', { action: 'switch', path: vaultB }));
    expect(sw.status).toBe(200);
    const raw = JSON.parse(await fs.readFile(storeFile, 'utf8'));
    expect(raw.lastVaultPath).toBe(vaultB);
  });

  it('toggles agent access for a registered vault (trusted allowlist) and refuses unknown vaults', async () => {
    await addB();
    const list = await body(await vaultsRoute.GET());
    expect(list.vaults.find((v: Any) => v.path === vaultB).agentAccess).toBe('ask');
    const allow = await vaultsRoute.POST(req('POST', { action: 'set-agent-access', path: vaultB, allowed: true }));
    expect(allow.status).toBe(200);
    expect((await body(allow)).vaults.find((v: Any) => v.path === vaultB).agentAccess).toBe('allow');
    const revoke = await vaultsRoute.POST(req('POST', { action: 'set-agent-access', path: vaultB, allowed: false }));
    expect((await body(revoke)).vaults.find((v: Any) => v.path === vaultB).agentAccess).toBe('ask');
    const unknown = await vaultsRoute.POST(req('POST', { action: 'set-agent-access', path: path.join(root, 'nope'), allowed: true }));
    expect(unknown.status).toBe(400);
  });
});
