import * as fs from 'node:fs';
import * as path from 'node:path';
import { createVaultWriter } from '../writer';
import { openIndex } from '../index';
import { patchReliabilityState } from '../reliabilityState';
import { createVaultWatcher, type VaultEvent } from '../watch';
import { notesOps } from './notes';
import { pagesOps } from './pages';
import { tasksOps } from './tasks';
import { brainOps } from './brain';
import { chatsOps } from './chats';
import { configOps } from './config';
import { memoriesOps } from './memories';
import type { RepoContext } from './util';

export { initVault, ensureVaultDirs, migrateAgentsGuide, AGENTS_MD, LEGACY_AGENTS_MD, LEGACY_AGENTS_MD_V1, DEFAULT_GITIGNORE } from './init';
export { CHAT_SUMMARY_MARKER } from '@/lib/chat/transcript';
export type * from './types';

/**
 * The vault repository: typed CRUD over the files in `vaultDir`.
 * Every write goes through VaultWriter (atomic, debounced, self-echo suppressed)
 * and updates the SQLite index in the same call, so reads see it immediately.
 */
function isIndexCorruption(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null
  const code = e?.code ?? ''
  const message = e?.message ?? ''
  return /SQLITE_CORRUPT|SQLITE_NOTADB|SQLITE_IOERR/i.test(code) || /file is not a database|database disk image is malformed|corrupt|malformed disk image/i.test(message)
}

function quarantineIndex(vaultDir: string, reason: string): void {
  const dir = path.join(vaultDir, '.flowr')
  const stamp = Date.now()
  for (const name of ['index.sqlite', 'index.sqlite-wal', 'index.sqlite-shm']) {
    try {
      fs.renameSync(path.join(dir, name), path.join(dir, `${name}.corrupt-${stamp}`))
    } catch {
      /* file may not exist */
    }
  }
  patchReliabilityState(vaultDir, {
    safeMode: { at: new Date().toISOString(), reason: reason.slice(0, 300) },
  })
}

export function createRepo(
  vaultDir: string,
  opts: { watch?: boolean; debounceMs?: number; onEvent?: (e: VaultEvent) => void } = {},
) {
  const writer = createVaultWriter(vaultDir, { debounceMs: opts.debounceMs });
  let index: ReturnType<typeof openIndex>
  try {
    index = openIndex(vaultDir)
  } catch (err) {
    if (!isIndexCorruption(err)) throw err
    // Safe mode: quarantine the corrupt index, recreate it, and let the service rebuild from files.
    quarantineIndex(vaultDir, err instanceof Error ? err.message : String(err))
    index = openIndex(vaultDir)
    try {
      index.rebuildFromVault()
    } catch {
      /* service will retry when docCount() === 0 */
    }
  }
  const ctx: RepoContext = { vaultDir, writer, index };

  const watcher = opts.watch
    ? createVaultWatcher({ vaultDir, writer, index, onEvent: opts.onEvent ?? (() => {}) })
    : null;

  return {
    vaultDir,
    ...notesOps(ctx),
    ...pagesOps(ctx),
    ...tasksOps(ctx),
    ...brainOps(ctx),
    ...chatsOps(ctx),
    ...configOps(ctx),
    ...memoriesOps(ctx),
    search: (q: string, limit?: number) => index.search(q, limit),
    docByPath: (p: string) => {
      const rel = p.replace(/\\/g, '/').replace(/^\.?\//, '').replace(/^\/+/, '');
      return index.listDocs().find((d) => d.path === rel && !d.broken) ?? null;
    },
    rebuildIndex: () => index.rebuildFromVault(),
    docCount: () => index.listDocs().length,
    flush: () => writer.flush(),
    async close(): Promise<void> {
      if (watcher) await watcher.close();
      await writer.close();
      index.close();
    },
  };
}

export type VaultRepo = ReturnType<typeof createRepo>;
