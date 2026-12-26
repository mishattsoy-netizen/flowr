import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'
import { fail, noVault, ok } from '@/lib/vault/http'
import { safeVaultRel } from '@/lib/agent/tools/util'

export const dynamic = 'force-dynamic'

const MAX_ASSET_BYTES = 3_000_000
const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
}

/**
 * GET /api/vault/asset?path=assets/… — read-only image/font bytes for the sandboxed
 * widget/page bridge (`vault.image(path)`), returned as a data: URL. Only files under
 * assets/ are served, resolved inside the vault with the realpath guard (no .flowr/.env).
 */
export async function GET(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const url = new URL(req.url)
    const raw = (url.searchParams.get('path') ?? '').trim()
    if (!raw) return fail(400, 'path is required')
    const rel = safeVaultRel(svc.vaultDir, raw, '.flowr')
    if (!rel || !rel.startsWith('assets/')) return fail(400, 'only files under assets/ can be loaded')
    const mime = MIME[path.extname(rel).toLowerCase()]
    if (!mime) return fail(400, 'unsupported asset type')
    const abs = path.join(svc.vaultDir, rel)
    const stat = await fs.stat(abs).catch(() => null)
    if (!stat || !stat.isFile()) return fail(404, 'asset not found')
    if (stat.size > MAX_ASSET_BYTES) return fail(413, `asset is too large (limit ${Math.round(MAX_ASSET_BYTES / 1_000_000)} MB)`)
    const buf = await fs.readFile(abs)
    return ok({ path: rel, mime, bytes: buf.length, dataUrl: `data:${mime};base64,${buf.toString('base64')}` })
  } catch {
    return fail(400, 'asset could not be read')
  }
}
