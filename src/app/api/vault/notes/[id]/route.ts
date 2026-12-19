import { getVault } from '@/lib/vault/service';
import { fromError, noVault, ok, readJson, type IdContext } from '@/lib/vault/http';
import type { UpdateNotePatch } from '@/lib/vault/repo';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  const entity = await svc.repo.getEntity(id);
  if (!entity) return Response.json({ error: `note not found: ${id}` }, { status: 404 });
  if ('blocks' in entity) return ok(entity);
  return Response.json({ error: `not a note: ${id}` }, { status: 404 });
}

export async function PATCH(req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  try {
    const body = await readJson<UpdateNotePatch & { parentPath?: string }>(req);
    if (typeof body.parentPath === 'string') {
      const path = await svc.repo.moveEntity(id, body.parentPath);
      return ok({ id, path });
    }
    return ok(await svc.repo.updateNote(id, body));
  } catch (err) {
    return fromError(err);
  }
}

export async function DELETE(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  try {
    await svc.repo.deleteEntity(id);
    return ok({ ok: true });
  } catch (err) {
    return fromError(err);
  }
}
