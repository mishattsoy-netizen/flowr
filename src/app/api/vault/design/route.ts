import { getVault } from '@/lib/vault/service'
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http'
import { deleteDesignSystem, listDesignSystems, setDefaultDesignSystem } from '@/lib/design/store'
import { installDesignSystemFromLibrary, listLibraryDesignSystems } from '@/lib/design/library'

export const dynamic = 'force-dynamic'

export interface DesignLibraryEntry {
  slug: string
  name: string
  description: string
  tags: string[]
  default: boolean
  installed: boolean
}

/** GET /api/vault/design — installed design systems + the shipped library (with installed flags). */
export async function GET(): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const systems = listDesignSystems(svc.vaultDir)
    const installed = new Set(systems.map((s) => s.slug))
    const library: DesignLibraryEntry[] = listLibraryDesignSystems().map((l) => ({
      ...l,
      installed: installed.has(l.slug),
    }))
    return ok({ systems, library })
  } catch (err) {
    return fromError(err)
  }
}

/**
 * POST /api/vault/design — manage the vault's design folder.
 * Body: { action: 'add' | 'remove' | 'set_default', slug }
 * Answers with the refreshed installed list + library flags.
 */
export async function POST(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const body = await readJson<{ action?: unknown; slug?: unknown }>(req)
    const action = typeof body.action === 'string' ? body.action.trim() : ''
    const slug = typeof body.slug === 'string' ? body.slug.trim() : ''
    if (!slug) return fail(400, 'slug is required')
    let res: { ok: true; slug: string } | { ok: false; error: string }
    switch (action) {
      case 'add':
        res = installDesignSystemFromLibrary(svc.vaultDir, slug)
        break
      case 'remove':
        res = deleteDesignSystem(svc.vaultDir, slug)
        break
      case 'set_default':
        res = setDefaultDesignSystem(svc.vaultDir, slug)
        break
      default:
        return fail(400, 'unknown action')
    }
    if (!res.ok) return fail(400, res.error)
    const systems = listDesignSystems(svc.vaultDir)
    const installed = new Set(systems.map((s) => s.slug))
    const library: DesignLibraryEntry[] = listLibraryDesignSystems().map((l) => ({ ...l, installed: installed.has(l.slug) }))
    return ok({ ok: true, slug: res.slug, systems, library })
  } catch (err) {
    return fromError(err)
  }
}
