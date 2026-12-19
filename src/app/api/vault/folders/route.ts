import { getVault } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

/** POST /api/vault/folders { path } — create a group/workspace folder on disk (mkdir -p). */
export async function POST(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const body = await readJson<{ path?: string }>(req);
    if (!body.path || !body.path.trim()) return fail(400, 'path is required');
    const path = await svc.repo.createFolder(body.path.trim());
    return ok({ path }, 201);
  } catch (err) {
    return fromError(err);
  }
}

/** PATCH /api/vault/folders { from, to } — rename/move a group folder on disk. */
export async function PATCH(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return noVault();
    const body = await readJson<{ from?: string; to?: string }>(req);
    if (!body.from || !body.to) return fail(400, 'from and to are required');
    const path = await svc.repo.renameFolder(body.from.trim(), body.to.trim());
    return ok({ path });
  } catch (err) {
    return fromError(err);
  }
}
