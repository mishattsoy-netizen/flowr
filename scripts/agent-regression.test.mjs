import { describe, expect, it } from 'vitest';
import { gradeRun } from './agent-regression.mjs';

const base = {
  markupLeaks: 0,
  finalReplyEmpty: false,
  durationMs: 60_000,
  tools: { calls: 12 },
  tokens: { fresh: 120_000 },
  plan: { total: 3, done: 3, skipped: 0 },
  writes: [{ name: 'write_file', target: 'src/a.ts' }],
};

const names = (g) => g.checks.filter((c) => !c.ok).map((c) => c.name);

describe('gradeRun', () => {
  it('passes a clean run that made edits', () => {
    const g = gradeRun(base, { changedFiles: ['src/a.ts'] });
    expect(g.pass).toBe(true);
    expect(names(g)).toEqual([]);
  });

  it('fails on leaked tool markup and an empty final answer', () => {
    expect(names(gradeRun({ ...base, markupLeaks: 1 }, { changedFiles: ['src/a.ts'] }))).toContain('no leaked tool markup');
    expect(names(gradeRun({ ...base, finalReplyEmpty: true }, { changedFiles: ['src/a.ts'] }))).toContain('final answer present');
  });

  it('enforces the wall time, tool call and fresh token budgets', () => {
    const g = gradeRun({ ...base, durationMs: 901_000, tools: { calls: 91 }, tokens: { fresh: 800_001 } }, { changedFiles: ['src/a.ts'] });
    expect(names(g)).toEqual(expect.arrayContaining(['wall time', 'tool calls', 'fresh tokens']));
    expect(g.pass).toBe(false);
  });

  it('fails a stale plan and accepts a run without one', () => {
    expect(names(gradeRun({ ...base, plan: { total: 4, done: 2, skipped: 0 } }, { changedFiles: ['src/a.ts'] }))).toContain('plan complete');
    expect(gradeRun({ ...base, plan: null }, { changedFiles: ['src/a.ts'] }).pass).toBe(true);
    expect(gradeRun({ ...base, plan: { total: 4, done: 3, skipped: 1 } }, { changedFiles: ['src/a.ts'] }).pass).toBe(true);
  });

  it('requires real edits unless writes are not expected', () => {
    expect(names(gradeRun(base, { changedFiles: [] }))).toContain('edits landed');
    expect(names(gradeRun({ ...base, writes: [] }, { changedFiles: ['src/a.ts'] }))).toContain('edits landed');
    expect(gradeRun({ ...base, writes: [] }, { changedFiles: [], expectWrites: false }).pass).toBe(true);
  });
});
