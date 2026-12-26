import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService } from '@/lib/vault/service';
import { initVault } from '@/lib/vault/repo';
import { setSkillEnabled, removeSkill } from '@/lib/skills/install';
import { createRepo, type VaultRepo } from '@/lib/vault/repo';
import { listEnabledSkills, listSkills } from '@/lib/vault/skills';

import * as fileRoute from './route';
import * as skillsRoute from '../route';

let vaultDir: string;
let prevVault: string | undefined;
let repo: VaultRepo;

type Any = any;
const json = (r: Response) => r.json() as Promise<Any>;
const get = (name: string, file?: string) =>
  fileRoute.GET(
    new Request(`http://localhost/api/vault/skills/file?name=${encodeURIComponent(name)}${file ? `&file=${encodeURIComponent(file)}` : ''}`),
  );
const post = (body: unknown) =>
  new Request('http://localhost/api/vault/skills', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  prevVault = process.env.FLOWR_VAULT;
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-skill-file-'));
  process.env.FLOWR_VAULT = vaultDir;
  await initVault(vaultDir);
  repo = createRepo(vaultDir, { debounceMs: 5 });
});

afterEach(async () => {
  await repo.close();
  await closeVaultService();
  await fs.rm(vaultDir, { recursive: true, force: true });
  if (prevVault === undefined) delete process.env.FLOWR_VAULT;
  else process.env.FLOWR_VAULT = prevVault;
});

describe('GET /api/vault/skills/file', () => {
  it('returns SKILL.md for an installed skill and for an uninstalled library skill', async () => {
    const installed = await json(await get('flowr-guide'));
    expect(installed.source).toBe('vault');
    expect(installed.vital).toBe(true);
    expect(installed.path).toBe('skills/flowr-guide/SKILL.md');
    expect(installed.content).toContain('# Flowr guide');

    await fs.rm(path.join(vaultDir, 'skills', 'study-plan'), { recursive: true, force: true });
    const lib = await json(await get('study-plan'));
    expect(lib.source).toBe('library');
    expect(lib.vital).toBe(false);
    expect(lib.content).toContain('study-plan');
  });

  it('rejects unknown skills, missing files and traversal', async () => {
    expect((await get('nope')).status).toBe(404);
    expect((await get('flowr-guide', 'missing.md')).status).toBe(404);
    expect((await get('flowr-guide', '../SKILL.md')).status).toBe(400);
  });
});

describe('vital skills', () => {
  it('are always enabled and cannot be disabled or removed', async () => {
    const skills = listSkills(vaultDir);
    const vital = skills.filter((s) => s.vital).map((s) => s.name).sort();
    expect(vital).toEqual(['design-curator', 'design-workflow', 'flowr-doctor', 'flowr-guide', 'profile-keeper']);

    const off = await setSkillEnabled(repo, 'flowr-guide', false);
    expect(off.ok).toBe(false);
    expect(off.message).toMatch(/vital skill/);
    const apiOff = await skillsRoute.POST(post({ action: 'disable', name: 'profile-keeper' }));
    expect(apiOff.status).toBe(400);

    const removed = await removeSkill(repo, 'flowr-doctor');
    expect(removed.ok).toBe(false);
    expect(removed.message).toMatch(/vital skill/);
    expect(listSkills(vaultDir).some((s) => s.name === 'flowr-doctor')).toBe(true);

    // Even if flowr.yaml lists a vital skill as disabled, it stays in the agent's index.
    const cfg = await repo.getConfig();
    await repo.updateConfig({ skills: { disabled: [...cfg.skills.disabled, 'flowr-guide'] } });
    expect(listSkills(vaultDir).find((s) => s.name === 'flowr-guide')?.enabled).toBe(true);
    expect(listEnabledSkills(vaultDir).some((s) => s.name === 'flowr-guide')).toBe(true);
  });
});
