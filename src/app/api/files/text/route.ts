import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'
import { fail, ok, noVault } from '@/lib/vault/http'
import { classifyFile, displayPath, mimeFor, readTextFile, resolveFileTarget } from '@/lib/files/access'

export const dynamic = 'force-dynamic'

/**
 * GET /api/files/text?path=… — metadata for the file viewer.
 * Text files come back inline (capped); media/pdf/html return a `url` to /api/files/raw instead.
 * `path` may be vault-relative or an absolute path under the allowed roots (vault + home).
 */
export async function GET(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const raw = new URL(req.url).searchParams.get('path') ?? ''
    const res = resolveFileTarget(svc.vaultDir, raw)
    if (!res.ok) return fail(res.error.includes('outside') ? 403 : 404, res.error)
    const file = res.file
    const kind = classifyFile(file.abs)
    const display = displayPath(file)
    const base = {
      name: path.basename(file.abs),
      path: display,
      size: file.size,
      mime: mimeFor(file.abs),
      inVault: file.inVault,
      url: `/api/files/raw?path=${encodeURIComponent(display)}`,
    }
    if (kind === 'text') {
      const read = readTextFile(file.abs)
      if (read.binary) return ok({ ...base, kind: 'unsupported' })
      return ok({ ...base, kind: 'text', text: read.text, truncated: read.truncated })
    }
    return ok({ ...base, kind })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return fail(500, message)
  }
}
