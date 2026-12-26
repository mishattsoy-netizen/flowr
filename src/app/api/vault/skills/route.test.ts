import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService } from '@/lib/vault/service';
import { initVault } from '@/lib/vault/repo';

import * as skillsRoute from './route';
import * as libraryRoute from './library/route';

let vaultDir: string;
let prevVault: string | undefined;

const req = (body: unknown) =>
  new Request('http://localhost/api/vault/skills', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
type Any = any;
const body = (r: Response) => r.json() as Promise<Any>;
const exists = (rel: string) =>
  fs.access(path.join(vaultDir, rel)).then(
    () => true,
    () => false,
  );

beforeEach(async () => {
  prevVault = process.env.FLOWR_VAULT;
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-skills-api-'));
  process.env.FLOWR_VAULT = vaultDir;
  await initVault(vaultDir);
});

afterEach(async () => {
  await closeVaultService();
  await fs.rm(vaultDir, { recursive: true, force: true });
  if (prevVault === undefined) delete process.env.FLOWR_VAULT;
  else process.env.FLOWR_VAULT = prevVault;
});

describe('GET/POST /api/vault/skills', () => {
  it('GET returns the installed skills with metadata', async () => {
    const j = await body(await skillsRoute.GET());
    expect(j.skills).toHaveLength(40);
    const deep = j.skills.find((s: Any) => s.name === 'deep-research');
    expect(deep).toMatchObject({ bundle: 'core', source: 'bundled', enabled: true, path: 'skills/deep-research/SKILL.md' });
    expect(deep.description).toMatch(/^Use when/);
    expect(Array.isArray(deep.files)).toBe(true);
  });

  it('disable / enable round-trip through flowr.yaml', async () => {
    const off = await body(await skillsRoute.POST(req({ action: 'disable', name: 'tdd' })));
    expect(off.ok).toBe(true);
    expect(off.skills.find((s: Any) => s.name === 'tdd').enabled).toBe(false);
    expect(await fs.readFile(path.join(vaultDir, 'flowr.yaml'), 'utf8')).toContain('tdd');

    const on = await body(await skillsRoute.POST(req({ action: 'enable', name: 'tdd' })));
    expect(on.skills.find((s: Any) => s.name === 'tdd').enabled).toBe(true);
  });

  it('remove deletes the folder; add brings the skill back from the library', async () => {
    const removed = await body(await skillsRoute.POST(req({ action: 'remove', name: 'tdd' })));
    expect(removed.ok).toBe(true);
    expect(removed.skills.some((s: Any) => s.name === 'tdd')).toBe(false);
    expect(await exists('skills/tdd')).toBe(false);

    const again = await skillsRoute.POST(req({ action: 'add', name: 'tdd' }));
    expect(again.status).toBe(200);
    const added = await body(again);
    expect(added.installed).toEqual(['tdd']);
    expect(added.skills.some((s: Any) => s.name === 'tdd')).toBe(true);
    expect(await exists('skills/tdd/SKILL.md')).toBe(true);

    // already installed → no duplicate, still ok
    const dup = await body(await skillsRoute.POST(req({ action: 'add', name: 'tdd' })));
    expect(dup.installed).toEqual([]);
  });

  it('add_bundle installs the whole coding bundle; invalid requests are rejected', async () => {
    const dir = path.join(vaultDir, 'skills');
    for (const s of ['tdd', 'verification', 'writing-skills']) await fs.rm(path.join(dir, s), { recursive: true, force: true });

    const added = await body(await skillsRoute.POST(req({ action: 'add_bundle', bundle: 'coding' })));
    expect(added.installed.slice().sort()).toEqual(['tdd', 'verification', 'writing-skills']);

    expect((await skillsRoute.POST(req({ action: 'add_bundle', bundle: 'nope' }))).status).toBe(400);
    expect((await skillsRoute.POST(req({ action: 'add', name: 'nope' }))).status).toBe(400);
    expect((await skillsRoute.POST(req({ action: 'add' }))).status).toBe(400);
    expect((await skillsRoute.POST(req({ action: 'remove', name: 'nope' }))).status).toBe(400);
    expect((await skillsRoute.POST(req({ action: 'frobnicate', name: 'tdd' }))).status).toBe(400);
  });

  it('GET /api/vault/skills/library returns the bundled bundles', async () => {
    const j = await body(await libraryRoute.GET());
    const core = j.bundles.find((b: Any) => b.bundle === 'core');
    const coding = j.bundles.find((b: Any) => b.bundle === 'coding');
    expect(core.skills.map((s: Any) => s.name).sort()).toEqual([
      'deep-research',
      'document-office',
      'document-pdf',
      'flowr-doctor',
      'flowr-guide',
      'flowr-notes',
      'import-to-note',
      'profile-keeper',
      'study-plan',
      'vault-curator',
      'vault-manager',
      'weekly-review',
    ]);
    expect(coding.skills).toHaveLength(16);
    expect(coding.skills.map((s: Any) => s.name)).toEqual(
      expect.arrayContaining(['subagent-driven-development', 'dispatching-parallel-agents', 'receiving-code-review', 'finishing-a-branch']),
    );
    expect(j.skills).toHaveLength(40);
    const design = j.bundles.find((b: Any) => b.bundle === 'design');
    expect(design.skills).toHaveLength(12);
    expect(design.skills.map((s: Any) => s.name)).toEqual(
      expect.arrayContaining(['design-workflow', 'design-foundations', 'design-audit', 'design-web', 'design-slides', 'design-curator']),
    );
  });
});
