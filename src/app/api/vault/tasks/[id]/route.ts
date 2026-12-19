import { getVault } from '@/lib/vault/service';
import { fromError, noVault, ok, readJson, type IdContext } from '@/lib/vault/http';
import type { UpdateTaskPatch } from '@/lib/vault/repo';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  const task = await svc.repo.getTask(id);
  if (!task) return Response.json({ error: `task not found: ${id}` }, { status: 404 });
  return ok(task);
}

export async function PATCH(req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  try {
    const body = await readJson<UpdateTaskPatch>(req);
    return ok(await svc.repo.updateTask(id, body));
  } catch (err) {
    return fromError(err);
  }
}

export async function DELETE(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  try {
    await svc.repo.deleteTask(id);
    return ok({ ok: true });
  } catch (err) {
    return fromError(err);
  }
}
