import { getVault } from '@/lib/vault/service';
import { fromError, noVault, ok } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

/** Drop the SQLite index and rebuild it from the files on disk. */
export async function POST(): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    return ok(svc.repo.rebuildIndex());
  } catch (err) {
    return fromError(err);
  }
}
