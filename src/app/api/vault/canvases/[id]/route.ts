import { getVault } from '@/lib/vault/service';
import { fromError, noVault, ok, readJson, type IdContext } from '@/lib/vault/http';
import type { CanvasFile } from '@/lib/vault/canvasFormat';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  const entity = await svc.repo.getEntity(id);
  if (entity && 'scene' in entity) return ok(entity);
  return Response.json({ error: `canvas not found: ${id}` }, { status: 404 });
}

export async function PATCH(req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  try {
    const body = await readJson<{ title?: string; elements?: Record<string, unknown>[]; background?: CanvasFile['background'] }>(req);
    return ok(await svc.repo.updateCanvas(id, body));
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
