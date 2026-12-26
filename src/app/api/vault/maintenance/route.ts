import { getVault } from '@/lib/vault/service'
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http'
import { archiveCategories, auditVault, readLastMaintenance, type MaintenanceCategoryId } from '@/lib/vault/maintenance'

export const dynamic = 'force-dynamic'

const VALID: MaintenanceCategoryId[] = [
  'empty_notes',
  'duplicate_notes',
  'stale_notes',
  'unused_assets',
  'old_chats',
  'old_tasks',
]

/** GET /api/vault/maintenance — live audit + last tidy run (Home → Vault health tab). */
export async function GET(): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    return ok({ audit: auditVault(svc.vaultDir), lastRun: readLastMaintenance(svc.vaultDir) })
  } catch (err) {
    return fromError(err)
  }
}

/**
 * POST /api/vault/maintenance — archive the selected categories into `.flowr/archive/<timestamp>/`.
 * Body: { categories: MaintenanceCategoryId[] }
 */
export async function POST(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const body = await readJson<{ categories?: unknown }>(req)
    const categories = Array.isArray(body.categories)
      ? [...new Set(body.categories.filter((c): c is MaintenanceCategoryId => typeof c === 'string' && VALID.includes(c as MaintenanceCategoryId)))]
      : []
    if (!categories.length) return fail(400, 'Pick at least one category to tidy.')
    const res = archiveCategories(svc.vaultDir, categories)
    if (!res.ok) return fail(400, res.error ?? 'Tidy failed')
    try {
      svc.repo.rebuildIndex()
    } catch {
      /* index refresh is best-effort */
    }
    return ok({ ok: true, run: res.run, audit: auditVault(svc.vaultDir), lastRun: readLastMaintenance(svc.vaultDir) })
  } catch (err) {
    return fromError(err)
  }
}
