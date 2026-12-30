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

/** Rename: { title } and/or favourite: { favorite: boolean } */
export async function PATCH(req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();
  const { id } = await ctx.params;
  try {
    const body = await readJson<{
      title?: string;
      favorite?: boolean;
      model?: { provider?: string; model?: string; label?: string };
      projectRoot?: string | null;
      projectName?: string | null;
    }>(req);
    const hasFavorite = body.favorite !== undefined;
    const hasTitle = typeof body.title === 'string' && body.title.trim().length > 0;
    const hasModel = body.model !== undefined;
    const hasProject = body.projectRoot !== undefined || body.projectName !== undefined;
    if (!hasFavorite && !hasTitle && !hasModel && !hasProject) return fail(400, 'title, favorite, model or project is required');
    if (hasFavorite && typeof body.favorite !== 'boolean') return fail(400, 'favorite must be a boolean');
    if (body.projectRoot !== undefined && body.projectRoot !== null && typeof body.projectRoot !== 'string') {
      return fail(400, 'projectRoot must be a string or null');
    }
    if (body.projectName !== undefined && body.projectName !== null && typeof body.projectName !== 'string') {
      return fail(400, 'projectName must be a string or null');
    }
    if (hasModel) {
      const m = body.model;
      if (!m || typeof m.provider !== 'string' || typeof m.model !== 'string' || !m.provider.trim() || !m.model.trim()) {
        return fail(400, 'model.provider and model.model are required');
      }
    }
    let chat = hasTitle ? await svc.repo.renameChat(id, body.title!.trim()) : await svc.repo.getChat(id);
    if (!chat) return fail(404, `chat not found: ${id}`);
    if (hasModel) {
      const m = body.model!;
      chat = await svc.repo.setChatModel(id, {
        provider: m.provider!.trim(),
        model: m.model!.trim(),
        label: typeof m.label === 'string' && m.label.trim() ? m.label.trim() : `${m.provider} · ${m.model}`,
      });
    }
    if (hasFavorite) chat = await svc.repo.setChatFavorite(id, body.favorite as boolean);
    if (hasProject) {
      const root = typeof body.projectRoot === 'string' && body.projectRoot.trim() ? body.projectRoot.trim() : null;
      chat = await svc.repo.setChatProject(id, root
        ? { root, name: typeof body.projectName === 'string' && body.projectName.trim() ? body.projectName.trim() : undefined }
        : { root: null });
    }
    return ok(chat);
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
