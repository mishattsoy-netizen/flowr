import { listBackups, restoreBackup } from '@/lib/vault/backups'
import { getVault } from '@/lib/vault/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } })
}

/** GET /api/vault/backups — pre-mutation snapshots (deleted files, config, restores). */
export async function GET(): Promise<Response> {
  try {
    const svc = await getVault()
    if (!svc) return json({ error: 'No vault is open.' }, 400)
    return json({ backups: await listBackups(svc.vaultDir) })
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
}

/** POST /api/vault/backups — { action: 'restore', id } restores a snapshot (after backing up the current file). */
export async function POST(req: Request): Promise<Response> {
  let body: Record<string, unknown> = {}
  try {
    const j = (await req.json()) as unknown
    if (j && typeof j === 'object' && !Array.isArray(j)) body = j as Record<string, unknown>
  } catch {
    /* ignore */
  }
  if (body.action !== 'restore' || typeof body.id !== 'string' || !body.id.trim()) {
    return json({ error: 'Pass { action: "restore", id }.' }, 400)
  }
  try {
    const svc = await getVault()
    if (!svc) return json({ error: 'No vault is open.' }, 400)
    const result = await restoreBackup(svc.vaultDir, body.id.trim())
    svc.repo.rebuildIndex()
    return json({ ok: true, ...result, backups: await listBackups(svc.vaultDir) })
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400)
  }
}
