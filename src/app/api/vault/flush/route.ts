import { getApprovalBridge } from '@/lib/agent/approvalBridge';
import { cleanupOrphanProcesses } from '@/lib/agent/processRegistry';
import { getTurnSessionRegistry } from '@/lib/agent/sessions';
import { getVault } from '@/lib/vault/service';
import { fromError, noVault, ok } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

/**
 * Called by Electron on before-quit: abort active turns (their journals stay recoverable),
 * deny pending approvals, kill tracked shell children and flush debounced writes before the server dies.
 */
export async function POST(): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    getTurnSessionRegistry().abortAll();
    getApprovalBridge().denyAll();
    cleanupOrphanProcesses(svc.vaultDir, { kill: true });
    await svc.repo.flush();
    return ok({ ok: true });
  } catch (err) {
    return fromError(err);
  }
}
