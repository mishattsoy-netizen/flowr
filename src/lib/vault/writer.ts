import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { backupFile } from '@/lib/vault/backups';
import { trashVaultPath } from '@/lib/vault/trash';

/**
 * The one write path into the vault.
 *
 * - queued per path, debounced (default 150 ms) so a burst of edits is one disk write
 * - atomic: write `<file>.tmp-<rand>` in the same folder, then rename over the target
 * - `wasWrittenByApp` remembers recent app writes so the watcher can ignore its own echo
 * - every promise resolves only once its content is on disk; failures reject
 */

export interface VaultWriter {
  write(relPath: string, content: string): Promise<void>;
  /** Permanent removal, used only for rename/move cleanup (the content lives at the new path). */
  remove(relPath: string): Promise<void>;
  /** User-visible deletion: move the vault file/folder to the OS Trash / Recycle Bin. */
  trash(relPath: string): Promise<void>;
  flush(): Promise<void>;
  wasWrittenByApp(relPath: string, withinMs?: number): boolean;
  close(): Promise<void>;
}

interface PathState {
  rel: string;
  abs: string;
  content: string | null;
  remove: boolean;
  trash: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  running: boolean;
  waiters: Array<{ resolve: () => void; reject: (err: unknown) => void }>;
}

export function createVaultWriter(vaultDir: string, opts: { debounceMs?: number } = {}): VaultWriter {
  const root = path.resolve(vaultDir);
  const debounceMs = opts.debounceMs ?? 150;
  const states = new Map<string, PathState>();
  const inflight = new Map<PathState, Promise<void>>();
  const writeTimes = new Map<string, number>();
  let closed = false;

  function resolvePath(relPath: string): { rel: string; abs: string } {
    const cleaned = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
    if (!cleaned || cleaned.startsWith('/') || /^[A-Za-z]:/.test(cleaned)) {
      throw new Error(`vault writer: path must be relative: ${relPath}`);
    }
    const abs = path.resolve(root, cleaned);
    if (abs !== root && !abs.startsWith(root + path.sep)) {
      throw new Error(`vault writer: path escapes vault: ${relPath}`);
    }
    return { rel: path.relative(root, abs).split(path.sep).join('/'), abs };
  }

  function stateFor(rel: string, abs: string): PathState {
    let st = states.get(rel);
    if (!st) {
      st = { rel, abs, content: null, remove: false, trash: false, timer: null, running: false, waiters: [] };
      states.set(rel, st);
    }
    return st;
  }

  async function atomicWrite(abs: string, content: string): Promise<void> {
    await fs.mkdir(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.tmp-${randomBytes(4).toString('hex')}`;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    try {
      const handle = await fs.open(tmp, 'w');
      try {
        await handle.writeFile(content, 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
      }
      // Windows can briefly lock the target (antivirus/watcher) — retry rename on EPERM/EBUSY/EACCES.
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          await fs.rename(tmp, abs);
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          const code = (err as NodeJS.ErrnoException).code;
          if (process.platform !== 'win32' || !code || !['EPERM', 'EBUSY', 'EACCES'].includes(code)) break;
          await wait(15 * (attempt + 1));
        }
      }
      if (lastErr) throw lastErr;
      // Best-effort directory fsync so the rename survives a power loss.
      try {
        const dir = await fs.open(path.dirname(abs), 'r');
        try {
          await dir.sync();
        } finally {
          await dir.close();
        }
      } catch {
        /* directory fsync is unsupported on some platforms */
      }
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
  }

  function schedule(st: PathState): void {
    if (st.timer || st.running) return;
    st.timer = setTimeout(() => {
      st.timer = null;
      void processPath(st);
    }, debounceMs);
  }

  function processPath(st: PathState): Promise<void> {
    if (st.running) return inflight.get(st) ?? Promise.resolve();
    if (st.timer) {
      clearTimeout(st.timer);
      st.timer = null;
    }
    if (st.content === null && !st.remove && !st.trash) return Promise.resolve();

    const content = st.content;
    const remove = st.remove;
    const trash = st.trash;
    st.content = null;
    st.remove = false;
    st.trash = false;
    const waiters = st.waiters;
    st.waiters = [];
    st.running = true;

    const run = (async () => {
      try {
        // Remember the path as "written by the app" BEFORE the disk operation starts: an atomic
        // replace (tmp + rename) can surface as an unlink/add pair on Windows watchers *while*
        // the rename is happening — before any post-write bookkeeping would have run.
        writeTimes.set(st.rel, Date.now());
        if (content !== null) {
          if (st.rel === 'flowr.yaml') await backupFile(root, 'flowr.yaml', 'config').catch(() => null);
          await atomicWrite(st.abs, content);
          const now = Date.now();
          writeTimes.set(st.rel, now);
          for (const [k, t] of writeTimes) if (now - t > 60_000) writeTimes.delete(k);
        } else if (remove) {
          // Pre-mutation snapshot for every deleted vault file (restore via Settings → System / backups API).
          await backupFile(root, st.rel, 'deleted').catch(() => null);
          await fs.unlink(st.abs).catch((err: NodeJS.ErrnoException) => {
            if (err.code !== 'ENOENT') throw err;
          });
          // remember the removal too, so the watcher ignores our own unlink echo
          writeTimes.set(st.rel, Date.now());
        } else if (trash) {
          await backupFile(root, st.rel, 'deleted').catch(() => null);
          await trashVaultPath(root, st.abs);
          writeTimes.set(st.rel, Date.now());
        }
        for (const w of waiters) w.resolve();
      } catch (err) {
        for (const w of waiters) w.reject(err);
      } finally {
        st.running = false;
        inflight.delete(st);
        // new work arrived while this write was in flight
        if (st.content !== null || st.remove || st.trash) schedule(st);
      }
    })();

    inflight.set(st, run);
    return run;
  }

  function enqueue(relPath: string, content: string | null, remove: boolean, trash = false): Promise<void> {
    if (closed) return Promise.reject(new Error('vault writer: closed'));
    let resolved: { rel: string; abs: string };
    try {
      resolved = resolvePath(relPath);
    } catch (err) {
      return Promise.reject(err);
    }
    const { rel, abs } = resolved;
    const st = stateFor(rel, abs);
    st.content = content;
    st.remove = remove;
    st.trash = trash;
    // Self-echo suppression covers the whole life of the write (queued → debounce → rename).
    writeTimes.set(rel, Date.now());
    const promise = new Promise<void>((resolve, reject) => {
      st.waiters.push({ resolve, reject });
    });
    schedule(st);
    return promise;
  }

  async function flush(): Promise<void> {
    for (;;) {
      const pending = [...states.values()].filter((s) => s.content !== null || s.remove || s.trash);
      for (const st of pending) void processPath(st);
      const running = [...inflight.values()];
      if (!pending.length && !running.length) return;
      if (running.length) await Promise.all(running);
      else await new Promise((r) => setImmediate(r));
    }
  }

  return {
    write: (relPath, content) => enqueue(relPath, content, false),
    remove: (relPath) => enqueue(relPath, null, true),
    trash: (relPath) => enqueue(relPath, null, false, true),
    flush,
    wasWrittenByApp(relPath, withinMs = 2000) {
      let rel: string;
      try {
        rel = resolvePath(relPath).rel;
      } catch {
        return false;
      }
      const t = writeTimes.get(rel);
      return t !== undefined && Date.now() - t <= withinMs;
    },
    async close() {
      await flush();
      closed = true;
    },
  };
}
