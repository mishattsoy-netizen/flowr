import * as fs from 'node:fs';
import * as path from 'node:path';
import { getVault } from '@/lib/vault/service';
import { fromError, noVault, ok } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

/** GET /api/vault/stats — disk usage numbers for Settings → System. */

function dirSize(dir: string): number {
  let total = 0;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) total += dirSize(p);
      else total += fs.statSync(p).size;
    } catch {
      /* skip unreadable entries */
    }
  }
  return total;
}

export async function GET(): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const vaultBytes = dirSize(svc.vaultDir);
    let indexBytes = 0;
    for (const f of ['index.sqlite', 'index.sqlite-wal', 'index.sqlite-shm']) {
      try {
        indexBytes += fs.statSync(path.join(svc.vaultDir, '.flowr', f)).size;
      } catch {
        /* index file may not exist yet */
      }
    }
    let freeBytes = 0;
    let totalBytes = 0;
    try {
      const s = fs.statfsSync(svc.vaultDir);
      freeBytes = Number(s.bavail) * Number(s.bsize);
      totalBytes = Number(s.blocks) * Number(s.bsize);
    } catch {
      /* statfs unavailable on this platform */
    }
    return ok({ vaultBytes, indexBytes, freeBytes, totalBytes });
  } catch (err) {
    return fromError(err);
  }
}
