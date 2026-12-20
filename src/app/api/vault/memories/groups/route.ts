import { getVault } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

/** POST /api/vault/memories/groups — add or remove a memory group. */
export async function POST(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const body = await readJson<{ action?: unknown; name?: unknown; id?: unknown }>(req);
    const action = body.action === 'remove' ? 'remove' : 'add';
    if (action === 'remove') {
      const key = typeof body.id === 'string' ? body.id.trim() : typeof body.name === 'string' ? body.name.trim() : '';
      if (!key) return fail(400, 'group is required');
      const res = await svc.repo.removeGroup(key);
      return ok({ groups: res.groups, moved: res.moved });
    }
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 40) : '';
    if (!name) return fail(400, 'group name is required');
    const groups = await svc.repo.addGroup(name);
    return ok({ groups });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/required|already exists|limit reached|not found|fallback/.test(msg)) return fail(400, msg);
    return fromError(err);
  }
}
