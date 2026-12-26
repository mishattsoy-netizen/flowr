import { getVault } from '@/lib/vault/service'
import { fromError, noVault, ok, readJson, type IdContext } from '@/lib/vault/http'
import type { UpdatePagePatch } from '@/lib/vault/repo'

export const dynamic = 'force-dynamic'

/** GET /api/vault/pages/[id] — full page (code + metadata + version). */
export async function GET(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  const { id } = await ctx.params
  try {
    return ok(await svc.repo.readPage(id))
  } catch (err) {
    return fromError(err)
  }
}

/** PATCH /api/vault/pages/[id] — { edits[] } preferred; { code, baseVersion } for a full rewrite; { title }. */
export async function PATCH(req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  const { id } = await ctx.params
  try {
    const body = await readJson<UpdatePagePatch>(req)
    return ok(await svc.repo.updatePage(id, body))
  } catch (err) {
    return fromError(err)
  }
}

/** DELETE /api/vault/pages/[id] — trash the page file. */
export async function DELETE(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  const { id } = await ctx.params
  try {
    await svc.repo.deleteEntity(id)
    return ok({ ok: true })
  } catch (err) {
    return fromError(err)
  }
}
