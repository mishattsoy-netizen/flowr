import { getVault } from '@/lib/vault/service';
import { fromError, noVault, ok } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

/** Called by Electron on before-quit so debounced writes land before the server dies. */
export async function POST(): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    await svc.repo.flush();
    return ok({ ok: true });
  } catch (err) {
    return fromError(err);
  }
}
