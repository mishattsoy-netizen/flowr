import * as fs from 'node:fs'
import * as path from 'node:path'
import { getVault, listSkills } from '@/lib/vault/service'
import { fromError, noVault, ok } from '@/lib/vault/http'

export const dynamic = 'force-dynamic'

type NameContext = { params: Promise<{ name: string }> }

/** GET /api/vault/skills/<name> — one skill with its metadata, files list and markdown body. */
export async function GET(_req: Request, ctx: NameContext): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const { name } = await ctx.params
    const key = decodeURIComponent(name).trim().toLowerCase()
    const skill = listSkills(svc.vaultDir).find((s) => s.dir.toLowerCase() === key || s.name.toLowerCase() === key)
    if (!skill) return Response.json({ error: `Skill not found: ${name}` }, { status: 404 })
    const raw = fs.readFileSync(path.join(svc.vaultDir, skill.path), 'utf8')
    const body = raw
      .replace(/^\uFEFF/, '')
      .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
      .trim()
    return ok({ skill: { ...skill, body } })
  } catch (err) {
    return fromError(err)
  }
}
