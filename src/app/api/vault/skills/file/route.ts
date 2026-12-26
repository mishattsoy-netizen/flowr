import * as fs from 'node:fs'
import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'
import { fail, fromError, noVault, ok } from '@/lib/vault/http'
import { listSkills } from '@/lib/vault/skills'
import { libraryRoot, listLibrary } from '@/lib/skills/install'

export const dynamic = 'force-dynamic'

const MAX_CHARS = 80_000

function safeFile(raw: string | null): string | null {
  const f = (raw ?? 'SKILL.md').trim() || 'SKILL.md'
  if (!f || f.includes('..') || f.includes('/') || f.includes('\\') || f.includes('\0')) return null
  if (f.startsWith('.')) return null
  return f
}

/**
 * GET /api/vault/skills/file?name=<skill>&file=SKILL.md
 * Read-only view of a skill's SKILL.md (or a linked file in its folder) for the Plugins → Skills
 * "View" popup. Looks in the vault first, then the shipped library so uninstalled skills can be
 * previewed too.
 */
export async function GET(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const url = new URL(req.url)
    const wanted = (url.searchParams.get('name') ?? '').trim().toLowerCase()
    const file = safeFile(url.searchParams.get('file'))
    if (!wanted) return fail(400, 'name is required')
    if (!file) return fail(400, 'invalid file')

    const installed = listSkills(svc.vaultDir).find(
      (s) => s.name.toLowerCase() === wanted || s.dir.toLowerCase() === wanted,
    )
    if (installed) {
      if (file !== 'SKILL.md' && !installed.files.includes(file)) return fail(404, 'File not found in this skill.')
      const abs = path.join(svc.vaultDir, 'skills', installed.dir, file)
      if (!fs.existsSync(abs)) return fail(404, 'File not found.')
      const raw = fs.readFileSync(abs, 'utf8')
      const content = raw.length > MAX_CHARS ? `${raw.slice(0, MAX_CHARS)}\n… [truncated]` : raw
      return ok({
        name: installed.name,
        description: installed.description,
        path: `skills/${installed.dir}/${file}`,
        source: 'vault',
        vital: installed.vital,
        content,
      })
    }

    const root = libraryRoot()
    const lib = listLibrary(root).find(
      (s) => s.name.toLowerCase() === wanted || s.dir.toLowerCase() === wanted,
    )
    if (!lib) return fail(404, `Unknown skill "${wanted}".`)
    const abs = path.join(root, lib.dir, file)
    const base = path.resolve(root, lib.dir)
    const resolved = path.resolve(abs)
    if (!resolved.startsWith(base + path.sep) || !fs.existsSync(resolved)) return fail(404, 'File not found.')
    const raw = fs.readFileSync(resolved, 'utf8')
    const content = raw.length > MAX_CHARS ? `${raw.slice(0, MAX_CHARS)}\n… [truncated]` : raw
    return ok({
      name: lib.name,
      description: lib.description,
      path: `library/${lib.dir}/${file}`,
      source: 'library',
      vital: lib.vital,
      content,
    })
  } catch (err) {
    return fromError(err)
  }
}
