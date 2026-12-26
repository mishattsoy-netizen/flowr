import { getVault } from '@/lib/vault/service'
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http'
import { createProfile, deleteProfile, listProfiles, readProfile, setProfileArchived } from '@/lib/profiles/store'

export const dynamic = 'force-dynamic'

export interface ProfileApiEntry {
  slug: string
  name: string
  description: string
  tags: string[]
  status: 'active' | 'archived'
  created: string | null
  updated: string | null
  path: string
  chars: number
  body: string
}

function listWithBodies(vaultDir: string): ProfileApiEntry[] {
  return listProfiles(vaultDir, { includeArchived: true }).flatMap((p) => {
    const got = readProfile(vaultDir, p.slug)
    return got.ok ? [{ ...p, body: got.profile.body }] : []
  })
}

/** GET /api/vault/profiles — every profile (active + archived) with its PROFILE.md body for the UI. */
export async function GET(): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    return ok({ profiles: listWithBodies(svc.vaultDir) })
  } catch (err) {
    return fromError(err)
  }
}

/**
 * POST /api/vault/profiles — manage profiles from the UI.
 * Body: { action: 'archive' | 'restore' | 'remove', slug }
 */
export async function POST(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const body = await readJson<{ action?: unknown; slug?: unknown }>(req)
    const action = typeof body.action === 'string' ? body.action.trim() : ''
    const slug = typeof body.slug === 'string' ? body.slug.trim() : ''
    if (action === 'create') {
      // "New profile" button: create a fresh blank profile with a unique slug.
      const existing = listProfiles(svc.vaultDir, { includeArchived: true }).map((p) => p.slug)
      let n = 1
      let next = 'new-profile'
      while (existing.includes(next)) { n += 1; next = `new-profile-${n}` }
      const name = n === 1 ? 'New profile' : `New profile ${n}`
      const created = createProfile(svc.vaultDir, { name, slug: next, description: '', body: `# ${name}\n\n` })
      if (!created.ok) return fail(400, created.error)
      return ok({ ok: true, slug: created.profile.slug, profiles: listWithBodies(svc.vaultDir) })
    }
    if (!slug) return fail(400, 'slug is required')
    let res: { ok: true } | { ok: false; error: string }
    switch (action) {
      case 'archive':
        res = setProfileArchived(svc.vaultDir, slug, true)
        break
      case 'restore':
        res = setProfileArchived(svc.vaultDir, slug, false)
        break
      case 'remove':
        res = deleteProfile(svc.vaultDir, slug)
        break
      default:
        return fail(400, 'unknown action')
    }
    if (!res.ok) return fail(400, res.error)
    return ok({ ok: true, slug, profiles: listWithBodies(svc.vaultDir) })
  } catch (err) {
    return fromError(err)
  }
}
