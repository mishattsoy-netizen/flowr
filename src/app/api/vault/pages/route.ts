import { getVault } from '@/lib/vault/service'
import { fromError, noVault, ok, readJson } from '@/lib/vault/http'
import type { CreatePageInput } from '@/lib/vault/repo'

export const dynamic = 'force-dynamic'

/** GET /api/vault/pages — list interactive pages (.page.html under notes/). */
export async function GET(): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    return ok({ pages: await svc.repo.listPages() })
  } catch (err) {
    return fromError(err)
  }
}

/** POST /api/vault/pages — { title, code, parentPath?, id? } → created page. */
export async function POST(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const body = await readJson<CreatePageInput>(req)
    if (!body.title || !body.title.trim()) return Response.json({ error: 'title is required' }, { status: 400 })
    if (typeof body.code !== 'string' || !body.code.trim()) return Response.json({ error: 'code is required' }, { status: 400 })
    return ok(await svc.repo.createPage({ ...body, title: body.title.trim() }), 201)
  } catch (err) {
    return fromError(err)
  }
}
