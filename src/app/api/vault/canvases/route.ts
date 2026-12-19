import { getVault } from '@/lib/vault/service';
import { fromError, noVault, ok, readJson } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  try {
    const body = await readJson<{ id?: string; title?: string; parentPath?: string }>(req);
    if (!body.title || !body.title.trim()) return Response.json({ error: 'title is required' }, { status: 400 });
    return ok(await svc.repo.createCanvas({ id: body.id, title: body.title.trim(), parentPath: body.parentPath }), 201);
  } catch (err) {
    return fromError(err);
  }
}
