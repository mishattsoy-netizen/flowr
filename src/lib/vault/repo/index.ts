import { createVaultWriter } from '../writer';
import { openIndex } from '../index';
import { createVaultWatcher, type VaultEvent } from '../watch';
import { notesOps } from './notes';
import { tasksOps } from './tasks';
import { brainOps } from './brain';
import { chatsOps } from './chats';
import { configOps } from './config';
import { memoriesOps } from './memories';
import type { RepoContext } from './util';

export { initVault, AGENTS_MD, DEFAULT_GITIGNORE } from './init';
export { CHAT_SUMMARY_MARKER } from '@/lib/chat/transcript';
export type * from './types';

/**
 * The vault repository: typed CRUD over the files in `vaultDir`.
 * Every write goes through VaultWriter (atomic, debounced, self-echo suppressed)
 * and updates the SQLite index in the same call, so reads see it immediately.
 */
export function createRepo(
  vaultDir: string,
  opts: { watch?: boolean; debounceMs?: number; onEvent?: (e: VaultEvent) => void } = {},
) {
  const writer = createVaultWriter(vaultDir, { debounceMs: opts.debounceMs });
  const index = openIndex(vaultDir);
  const ctx: RepoContext = { vaultDir, writer, index };

  const watcher = opts.watch
    ? createVaultWatcher({ vaultDir, writer, index, onEvent: opts.onEvent ?? (() => {}) })
    : null;

  return {
    vaultDir,
    ...notesOps(ctx),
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
