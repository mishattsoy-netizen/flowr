import { fail, fromError, ok, readJson } from '@/lib/vault/http';
import { activateVault, addVault, createVault, deleteVault, listVaults, removeVault, setDefaultVault, setOpenOnStart, setVaultTrusted } from '@/lib/vault/registry';

export const dynamic = 'force-dynamic';

/**
 * /api/vaults — the multi-vault registry (Settings → System, sidebar switcher).
 *
 * GET  → { vaults, activePath, defaultPath }
 * POST { action: 'add' | 'create' | 'switch' | 'set-default' | 'remove' | 'delete' | 'set-open-on-start' | 'set-agent-access', path?, mode?, allowed? }
 *      → the same shape on success; 400 { error, code } with a human explanation
 *        when the folder is not a Flowr vault this build can open.
 */

export async function GET(): Promise<Response> {
  try {
    return ok(listVaults());
  } catch (err) {
    return fromError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const body = await readJson<{ action?: string; path?: string; mode?: string; allowed?: boolean }>(req);
    const target = typeof body.path === 'string' ? body.path : '';
    let result: { ok: true; path?: string } | { ok: false; rejection: { code: string; message: string } };
    switch (body.action) {
      case 'add':
        result = addVault(target);
        break;
      case 'create':
        result = await createVault(target);
        break;
      case 'switch':
        result = await activateVault(target);
        break;
      case 'set-default':
        result = setDefaultVault(target);
        break;
      case 'remove':
        result = removeVault(target);
        break;
      case 'delete':
        result = await deleteVault(target);
        break;
      case 'set-open-on-start':
        result = setOpenOnStart(body.mode);
        break;
      case 'set-agent-access':
        result = setVaultTrusted(target, body.allowed === true);
        break;
      default:
        return fail(400, 'unknown action');
    }
    if (!result.ok) {
      return Response.json({ error: result.rejection.message, code: result.rejection.code }, { status: 400 });
    }
    return ok({ ...listVaults(), path: result.path });
  } catch (err) {
    return fromError(err);
  }
}
