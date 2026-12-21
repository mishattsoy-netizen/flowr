import { watch as chokidarWatch } from 'chokidar';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { VaultWriter } from './writer';
import { brokenDocFor, docFromFile, kindForPath, type DocKind, type VaultIndex } from './index';

/**
 * Watches the vault folders and turns external edits into typed events:
 * parse → index → onEvent. Files written through VaultWriter are skipped
 * (self-echo), broken files never throw — they emit `file_broken`.
 */

export type FileKind = DocKind | 'memory' | 'asset' | 'other';

export type VaultEvent =
  | { type: 'file_changed'; path: string; id: string | null; kind: FileKind }
  | { type: 'file_removed'; path: string; id: string | null; kind?: FileKind }
  | { type: 'file_broken'; path: string; error: string };

const WATCHED = ['notes', 'tasks', 'chats', 'brain', 'memories', 'skills', 'plugins', 'assets', 'flowr.yaml'];

export function fileKindFor(rel: string): FileKind {
  if (rel.startsWith('memories/') && rel.endsWith('.md')) return 'memory';
  const k = kindForPath(rel);
  if (k) return k;
  if (rel.startsWith('assets/')) return 'asset';
  return 'other';
}

function isIgnored(rel: string): boolean {
  const norm = rel.replace(/\\/g, '/');
  const segs = norm.split('/');
  if (segs.some((s) => s === '.flowr' || s === '.git' || s === 'node_modules')) return true;
  const base = segs[segs.length - 1] ?? '';
  return base.startsWith('.') || base.includes('.tmp-');
}

export function createVaultWatcher(deps: {
  vaultDir: string;
  writer: VaultWriter;
  index: VaultIndex;
  onEvent: (e: VaultEvent) => void;
}): { close(): Promise<void> } {
  const { vaultDir, writer, index, onEvent } = deps;
  const watcher = chokidarWatch(WATCHED, {
    cwd: vaultDir,
    ignoreInitial: true,
    ignored: (p: string) => isIgnored(p),
    awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 30 },
  });
  let closed = false;

  const emit = (e: VaultEvent) => {
    if (closed) return;
    try {
      onEvent(e);
    } catch (err) {
      console.error('[vault watcher] onEvent failed', err);
    }
  };

  async function handleFile(rel: string) {
    const norm = rel.replace(/\\/g, '/');
    if (isIgnored(norm) || writer.wasWrittenByApp(norm)) return;
    const kind = fileKindFor(norm);
    if (kind === 'asset' || kind === 'other' || kind === 'memory') {
      emit({ type: 'file_changed', path: norm, id: null, kind });
      return;
    }
    const abs = path.join(vaultDir, norm);
    let raw: string;
    let mtime = 0;
    try {
      const stat = await fs.stat(abs);
      raw = await fs.readFile(abs, 'utf8');
      mtime = Math.round(stat.mtimeMs);
    } catch {
      return; // vanished or unreadable — likely a race with a delete
    }
    try {
      const doc = docFromFile(norm, raw, mtime);
      if (!doc) {
        emit({ type: 'file_changed', path: norm, id: null, kind });
        return;
      }
      index.upsertDoc(doc);
      emit({ type: 'file_changed', path: norm, id: doc.id, kind });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      index.upsertDoc(brokenDocFor(norm, raw, mtime));
      emit({ type: 'file_broken', path: norm, error: message });
    }
  }

  function handleRemove(rel: string) {
    const norm = rel.replace(/\\/g, '/');
    if (isIgnored(norm) || writer.wasWrittenByApp(norm)) return;
    const rec = index.findByPath(norm);
    if (rec) index.removeDoc(rec.id);
    emit({ type: 'file_removed', path: norm, id: rec?.id ?? null, kind: fileKindFor(norm) });
  }

  watcher.on('add', (p: string) => void handleFile(p));
  watcher.on('change', (p: string) => void handleFile(p));
  watcher.on('unlink', (p: string) => handleRemove(p));
  watcher.on('unlinkDir', (p: string) => handleRemove(p));
  watcher.on('error', (err: unknown) => console.error('[vault watcher]', err));

  return {
    async close() {
      closed = true;
      await watcher.close();
    },
  };
}
