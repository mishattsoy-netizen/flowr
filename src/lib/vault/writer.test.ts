import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createVaultWriter } from './writer';

let vaultDir: string;

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-writer-'));
});

afterEach(async () => {
  await fs.rm(vaultDir, { recursive: true, force: true });
});

const read = (rel: string) => fs.readFile(path.join(vaultDir, rel), 'utf8');
const exists = (rel: string) =>
  fs.access(path.join(vaultDir, rel)).then(
    () => true,
    () => false,
  );

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('waitFor timed out');
}

describe('createVaultWriter', () => {
  it('coalesces 5 quick writes to the same path into the final content', async () => {
    const w = createVaultWriter(vaultDir, { debounceMs: 30 });
    const all = Promise.all([
      w.write('notes/a.md', 'v1'),
      w.write('notes/a.md', 'v2'),
      w.write('notes/a.md', 'v3'),
      w.write('notes/a.md', 'v4'),
      w.write('notes/a.md', 'v5'),
    ]);
    await all;
    expect(await read('notes/a.md')).toBe('v5');
    await w.close();
  });

  it('debounces: the file is not on disk before the debounce window ends', async () => {
    const w = createVaultWriter(vaultDir, { debounceMs: 120 });
    const p = w.write('late.md', 'hello');
    await new Promise((r) => setTimeout(r, 40));
    expect(await exists('late.md')).toBe(false);
    await p;
    expect(await read('late.md')).toBe('hello');
    await w.close();
  });

  it('writes concurrent paths independently and creates nested dirs', async () => {
    const w = createVaultWriter(vaultDir, { debounceMs: 10 });
    await Promise.all([
      w.write('notes/ws/one.md', 'one'),
      w.write('tasks/two.md', 'two'),
      w.write('brain/main/three.md', 'three'),
    ]);
    expect(await read('notes/ws/one.md')).toBe('one');
    expect(await read('tasks/two.md')).toBe('two');
    expect(await read('brain/main/three.md')).toBe('three');
    await w.close();
  });

  it('serializes back-to-back writes on one path (second lands after the first)', async () => {
    const w = createVaultWriter(vaultDir, { debounceMs: 5 });
    await w.write('seq.md', 'first');
    const p = w.write('seq.md', 'second');
    await p;
    expect(await read('seq.md')).toBe('second');
    await w.close();
  });

  it('wasWrittenByApp is true from the moment a write is queued (covers the rename window)', async () => {
    const dir2 = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-writer-queue-'));
    try {
      const w = createVaultWriter(dir2, { debounceMs: 60 });
      const pending = w.write('x.md', 'queued');
      // Before the debounce fires and long before the rename happens on disk:
      expect(w.wasWrittenByApp('x.md')).toBe(true);
      await pending;
      expect(w.wasWrittenByApp('x.md')).toBe(true);
      await w.close();
    } finally {
      await fs.rm(dir2, { recursive: true, force: true });
    }
  });

  it('wasWrittenByApp is true right after a write, false for unknown paths', async () => {
    const w = createVaultWriter(vaultDir, { debounceMs: 5 });
    expect(w.wasWrittenByApp('x.md')).toBe(false);
    await w.write('x.md', 'x');
    expect(w.wasWrittenByApp('x.md')).toBe(true);
    expect(w.wasWrittenByApp('x.md', 60_000)).toBe(true);
    await new Promise((r) => setTimeout(r, 25));
    expect(w.wasWrittenByApp('x.md', 10)).toBe(false);
    // normalized: backslashes / leading ./ still match
    await w.write('notes/b.md', 'b');
    expect(w.wasWrittenByApp('./notes\\b.md')).toBe(true);
    await w.close();
  });

  it('flush() lands pending debounced writes immediately', async () => {
    const w = createVaultWriter(vaultDir, { debounceMs: 5000 });
    const pending = w.write('pending.md', 'now');
    const started = Date.now();
    await w.flush();
    expect(Date.now() - started).toBeLessThan(1500);
    expect(await read('pending.md')).toBe('now');
    await pending;
    await w.close();
  });

  it('remove() deletes a file, tolerates a missing file, and wins over a queued write', async () => {
    const w = createVaultWriter(vaultDir, { debounceMs: 15 });
    await w.write('gone.md', 'bye');
    await w.remove('gone.md');
    expect(await exists('gone.md')).toBe(false);
    await w.remove('never-existed.md');

    const wp = w.write('cancelled.md', 'nope');
    const rp = w.remove('cancelled.md');
    await Promise.all([wp, rp]);
    expect(await exists('cancelled.md')).toBe(false);
    await w.close();
  });

  it('rejects paths that escape the vault', async () => {
    const w = createVaultWriter(vaultDir, { debounceMs: 5 });
    await expect(w.write('../escape.md', 'x')).rejects.toThrow(/escapes vault/);
    await expect(w.write('/abs.md', 'x')).rejects.toThrow(/relative/);
    await expect(w.write('C:\\abs.md', 'x')).rejects.toThrow(/relative/);
    await expect(w.remove('../../x')).rejects.toThrow(/escapes vault/);
    await w.close();
  });

  it('rejects when the target cannot be written (parent path is a file)', async () => {
    const w = createVaultWriter(vaultDir, { debounceMs: 5 });
    await w.write('blocker', 'i am a file');
    await expect(w.write('blocker/child.md', 'x')).rejects.toThrow();
    await w.close();
  });

  it('close() flushes pending work and rejects later writes', async () => {
    const w = createVaultWriter(vaultDir, { debounceMs: 5000 });
    void w.write('on-close.md', 'flushed');
    await w.close();
    expect(await read('on-close.md')).toBe('flushed');
    await expect(w.write('after.md', 'x')).rejects.toThrow(/closed/);
  });

  it('leaves no temp files behind after a successful write', async () => {
    const w = createVaultWriter(vaultDir, { debounceMs: 5 });
    await w.write('clean.md', 'clean');
    const entries = await fs.readdir(vaultDir);
    expect(entries.filter((e) => e.includes('.tmp-'))).toEqual([]);
    await w.close();
  });

  it('waitFor helper sanity', async () => {
    let n = 0;
    await waitFor(() => ++n > 2);
    expect(n).toBeGreaterThan(2);
  });
});
