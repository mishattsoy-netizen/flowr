import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeVaultService } from '@/lib/vault/service';
import { initVault } from '@/lib/vault/repo';
import { listSkills } from '@/lib/vault/skills';
import { addPendingProposals, addPendingSkills, readActivity, readPending } from '@/lib/memory/store';
import { normalizeProposal } from '@/lib/memory/service';
import { normalizeSkillProposal } from '@/lib/skills/agent';

import * as pendingRoute from './route';

let vaultDir: string;
let prevVault: string | undefined;

type Any = any;
const body = (r: Response) => r.json() as Promise<Any>;
const post = (payload: unknown) =>
  pendingRoute.POST(
    new Request('http://localhost/api/vault/memories/pending', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  );
const exists = (rel: string) =>
  fs.access(path.join(vaultDir, rel)).then(
    () => true,
    () => false,
  );

function skillBody(): string {
  const rules = Array.from(
    { length: 18 },
    (_, i) => `- Rule ${i + 1}: keep each step small and prove it with a check you actually ran.`,
  ).join('\n');
  return [
    '# Sample Skill',
    '',
    'Core principle: do the thing the right way.',
    '',
    '## When to Use',
    '',
    'Use when the sample workflow runs.',
    '',
    '## Steps',
    '',
    '1. Read the files.',
    '2. Make one small edit.',
    '3. Run the checks.',
    '',
    '## Rules',
    '',
    rules,
    '',
    '## Common rationalizations',
    '',
    '| Excuse | Reality |',
    '|---|---|',
    '| "Just this once" | No exceptions. |',
    '',
    '## Red flags',
    '',
    '- Skipping the checks.',
    '',
  ].join('\n');
}

const makeSkill = (name = 'weekly-desk-tidy') =>
  normalizeSkillProposal(
    { op: 'skill', name, description: 'Use when tidying the desk each Friday.', body: skillBody(), reason: 'repeatable' },
    { chatId: 'k_1' },
  )!;

beforeEach(async () => {
  prevVault = process.env.FLOWR_VAULT;
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-pending-skill-'));
  process.env.FLOWR_VAULT = vaultDir;
  await initVault(vaultDir);
});

afterEach(async () => {
  await closeVaultService();
  await fs.rm(vaultDir, { recursive: true, force: true });
  if (prevVault === undefined) delete process.env.FLOWR_VAULT;
  else process.env.FLOWR_VAULT = prevVault;
});

describe('pending skill proposals — approve / edit / discard', () => {
  it('approve writes skills/<name>/SKILL.md with source: agent and clears Pending', async () => {
    const sp = makeSkill();
    await addPendingSkills(vaultDir, [sp]);

    const res = await post({ id: sp.id, action: 'approve' });
    expect(res.status).toBe(200);
    const j = await body(res);
    expect(j).toMatchObject({ ok: true, result: { slug: 'weekly-desk-tidy', kind: 'skill' } });

    const md = await fs.readFile(path.join(vaultDir, 'skills', 'weekly-desk-tidy', 'SKILL.md'), 'utf8');
    expect(md).toContain('name: weekly-desk-tidy');
    expect(md).toContain('source: agent');
    expect(md).toContain('## Red flags');
    const s = listSkills(vaultDir).find((x) => x.name === 'weekly-desk-tidy');
    expect(s).toMatchObject({ source: 'agent', enabled: true });
    expect((await readPending(vaultDir)).skills ?? []).toEqual([]);
    expect((await readActivity(vaultDir))[0]).toMatchObject({
      action: 'created',
      title: 'weekly-desk-tidy',
      detail: 'Skill created from Pending',
    });
  });

  it('approve with edits validates them; a bad body is refused and the proposal stays pending', async () => {
    const sp = makeSkill();
    await addPendingSkills(vaultDir, [sp]);

    const bad = await post({ id: sp.id, action: 'approve', edits: { body: 'too short' } });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain('skill structure');
    expect((await readPending(vaultDir)).skills).toHaveLength(1);
    expect(await exists('skills/weekly-desk-tidy')).toBe(false);

    const okRes = await post({
      id: sp.id,
      action: 'approve',
      edits: { name: 'friday-desk-tidy', description: 'Use when running the Friday desk tidy.' },
    });
    expect(okRes.status).toBe(200);
    const s = listSkills(vaultDir).find((x) => x.name === 'friday-desk-tidy');
    expect(s).toMatchObject({ source: 'agent', description: 'Use when running the Friday desk tidy.' });
    expect((await readPending(vaultDir)).skills ?? []).toEqual([]);
  });

  it('edit updates the description; discard removes the proposal and logs it', async () => {
    const a = makeSkill('skill-a');
    const b = makeSkill('skill-b');
    await addPendingSkills(vaultDir, [a, b]);

    const ed = await post({ id: a.id, action: 'edit', edits: { description: 'Use when reviewing the desk tidy checklist.' } });
    expect(ed.status).toBe(200);
    expect((await body(ed)).proposal.description).toBe('Use when reviewing the desk tidy checklist.');
    expect((await readPending(vaultDir)).skills?.find((s) => s.id === a.id)?.description).toBe(
      'Use when reviewing the desk tidy checklist.',
    );

    const dis = await post({ id: b.id, action: 'discard' });
    expect(dis.status).toBe(200);
    expect(((await readPending(vaultDir)).skills ?? []).map((s) => s.name)).toEqual(['skill-a']);
    expect((await readActivity(vaultDir)).some((x) => x.action === 'discarded' && x.title === 'skill-b')).toBe(true);
  });

  it('approving a skill whose name is already taken fails without eating the proposal', async () => {
    const sp = makeSkill('tdd'); // bundled skill already installed
    await addPendingSkills(vaultDir, [sp]);
    const res = await post({ id: sp.id, action: 'approve' });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('already exists');
    expect((await readPending(vaultDir)).skills).toHaveLength(1);
    // the bundled skill was not overwritten
    const md = await fs.readFile(path.join(vaultDir, 'skills', 'tdd', 'SKILL.md'), 'utf8');
    expect(md).toContain('source: bundled');
  });

  it('memory proposals still approve through the same route', async () => {
    const mp = normalizeProposal(
      { op: 'create', title: 'Prefers tea', body: 'Tea in the morning.', group: 'Preferences', reason: 'stated' },
      { chatId: 'k_1', perMemoryTokens: 300 },
    )!;
    await addPendingProposals(vaultDir, [mp]);
    const res = await post({ id: mp.id, action: 'approve' });
    expect(res.status).toBe(200);
    expect((await readPending(vaultDir)).proposals).toEqual([]);
  });
});
