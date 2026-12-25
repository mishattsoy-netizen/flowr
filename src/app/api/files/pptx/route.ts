import * as fs from 'node:fs'
import { getVault } from '@/lib/vault/service'
import { fail, ok, noVault } from '@/lib/vault/http'
import { classifyFile, resolveFileTarget } from '@/lib/files/access'
import { pptxPreview } from '@/lib/files/pptxPreview'

export const dynamic = 'force-dynamic'

const PPTX_MAX_BYTES = 60 * 1024 * 1024

/**
 * GET /api/files/pptx?path=… — slide geometry for the presentation viewer in the pane:
 * { width, height, slides: [{ background?, shapes: [{ x, y, w, h, fill?, shape?, paragraphs?, anchor? }], title, lines }] }.
 * Read from the slide XML with the bundled `jszip` (no installs).
 */
export async function GET(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const raw = new URL(req.url).searchParams.get('path') ?? ''
    const res = resolveFileTarget(svc.vaultDir, raw)
    if (!res.ok) return fail(res.error.includes('outside') ? 403 : 404, res.error)
    if (classifyFile(res.file.abs) !== 'pptx') return fail(400, 'Not a .pptx presentation.')
    if (res.file.size > PPTX_MAX_BYTES) return fail(413, 'This presentation is too large to preview (over 60 MB).')
    const doc = await pptxPreview(fs.readFileSync(res.file.abs))
    return ok(doc)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return fail(400, `Could not preview this presentation: ${message}`)
  }
}
