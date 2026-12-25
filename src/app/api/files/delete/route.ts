import { getVault } from '@/lib/vault/service'
import { fail, ok, noVault, readJson } from '@/lib/vault/http'
import { resolveFileTarget } from '@/lib/files/access'
import { trashVaultPath } from '@/lib/vault/trash'

export const dynamic = 'force-dynamic'

/**
 * POST /api/files/delete — { path } moves a file inside the vault to the OS Recycle Bin / Trash.
 * Used by the delete confirmation card (agent delete_vault_items kind "file"). Vault files only —
 * files outside the vault and Flowr's own config/state are refused.
 */
export async function POST(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const body = await readJson<{ path?: unknown }>(req)
    const raw = typeof body.path === 'string' ? body.path.trim() : ''
    if (!raw) return fail(400, 'path is required.')
    const res = resolveFileTarget(svc.vaultDir, raw)
    if (!res.ok) return fail(res.error.includes('outside') ? 403 : 404, res.error)
    if (!res.file.rel) return fail(403, 'Only files inside the vault can be deleted here.')
    const rel = res.file.rel
    if (rel === 'flowr.yaml' || rel.startsWith('.flowr/') || rel.startsWith('.git/')) {
      return fail(403, 'That file is protected.')
    }
    const outcome = await trashVaultPath(svc.vaultDir, rel)
    if (outcome === 'missing') return fail(404, 'File not found.')
    return ok({ ok: true, path: rel })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return fail(400, message)
  }
}
