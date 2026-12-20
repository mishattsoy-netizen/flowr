import { getVault } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

/** POST /api/vault/memories/groups — add a custom group (defaults are fixed). */
export async function POST(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const body = await readJson<{ name?: unknown }>(req);
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 40) : '';
    if (!name) return fail(400, 'group name is required');
    const current = await svc.repo.listGroups();
    const defaults = new Set(['personal', 'preferences', 'work', 'design', 'health', 'development', 'other']);
    const custom = current
      .filter((g) => !defaults.has(g.id))
      .map((g) => ({ id: g.id, name: g.name, order: g.order }));
    if (current.some((g) => g.name.toLowerCase() === name.toLowerCase())) return fail(400, 'already exists');
    if (custom.length >= 20) return fail(400, 'group limit reached (20 custom groups)');
    const groups = await svc.repo.saveGroups([...custom, { name, order: 100 + custom.length }]);
    return ok({ groups });
  } catch (err) {
    return fromError(err);
  }
}
