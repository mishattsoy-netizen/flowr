import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'
import { fail, fromError, noVault, ok, readJson, type IdContext } from '@/lib/vault/http'

export const dynamic = 'force-dynamic'

const MAX_STATE_BYTES = 60_000
const SAFE_ID = /^[A-Za-z0-9_:-]{1,100}$/

function stateFile(vaultDir: string, id: string): string {
  return path.join(vaultDir, '.flowr', 'widget-state', `${id}.json`)
}

async function readState(vaultDir: string, id: string): Promise<Record<string, unknown>> {
  try {
    const raw = await fs.readFile(stateFile(vaultDir, id), 'utf8')
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** GET /api/vault/widgets/[id]/state — per-widget persistent storage (window.widget.storage bridge, ≤60 KB). */
export async function GET(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  const { id } = await ctx.params
  if (!SAFE_ID.test(id)) return fail(400, 'invalid widget id')
  return ok({ state: await readState(svc.vaultDir, id) })
}

/** PUT /api/vault/widgets/[id]/state — replace the widget state object (≤ 60 KB). */
export async function PUT(req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  const { id } = await ctx.params
  if (!SAFE_ID.test(id)) return fail(400, 'invalid widget id')
  try {
    const body = await readJson<{ state?: unknown }>(req)
    const state = body.state
    if (!state || typeof state !== 'object' || Array.isArray(state)) return fail(400, 'state must be an object')
    const raw = JSON.stringify(state)
    if (Buffer.byteLength(raw, 'utf8') > MAX_STATE_BYTES) {
      return fail(400, `widget state is too large (limit ${Math.round(MAX_STATE_BYTES / 1024)} KB)`)
    }
    const file = stateFile(svc.vaultDir, id)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, raw, 'utf8')
    return ok({ ok: true })
  } catch (err) {
    return fromError(err)
  }
}

/** DELETE /api/vault/widgets/[id]/state — reset/clear the widget state (Reset state menu item). */
export async function DELETE(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  const { id } = await ctx.params
  if (!SAFE_ID.test(id)) return fail(400, 'invalid widget id')
  try {
    await fs.rm(stateFile(svc.vaultDir, id), { force: true })
    return ok({ ok: true })
  } catch (err) {
    return fromError(err)
  }
}
