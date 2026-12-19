import { getVault } from '@/lib/vault/service';
import { fail, fromError, noVault, ok, readJson, type IdContext } from '@/lib/vault/http';
import type { AppendTurnInput } from '@/lib/vault/repo';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  const chat = await svc.repo.getChat(id);
  if (!chat) return Response.json({ error: `chat not found: ${id}` }, { status: 404 });
  return ok(chat);
}

/** Append a turn: { role: 'user' | 'assistant', content, toolLog? } */
export async function POST(req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  try {
    const body = await readJson<Partial<AppendTurnInput>>(req);
    if ((body.role !== 'user' && body.role !== 'assistant') || typeof body.content !== 'string') {
      return fail(400, 'invalid turn: role and content are required');
    }
    return ok(await svc.repo.appendTurn(id, { role: body.role, content: body.content, toolLog: body.toolLog }), 201);
  } catch (err) {
    return fromError(err);
  }
}

/** Rename: { title } */
export async function PATCH(req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  try {
    const body = await readJson<{ title?: string }>(req);
    if (!body.title || !body.title.trim()) return fail(400, 'title is required');
    return ok(await svc.repo.renameChat(id, body.title.trim()));
  } catch (err) {
    return fromError(err);
  }
}

export async function DELETE(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  try {
    await svc.repo.deleteChat(id);
    return ok({ ok: true });
  } catch (err) {
    return fromError(err);
  }
}
