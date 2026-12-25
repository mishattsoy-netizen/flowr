import * as fs from 'node:fs'
import mammoth from 'mammoth'
import { getVault } from '@/lib/vault/service'
import { fail, ok, noVault } from '@/lib/vault/http'
import { classifyFile, resolveFileTarget } from '@/lib/files/access'

export const dynamic = 'force-dynamic'

const DOCX_MAX_BYTES = 25 * 1024 * 1024

/**
 * GET /api/files/docx?path=… — HTML preview for a Word document in the file viewer.
 * Converted in-process with the bundled `mammoth` library (no installs); images are omitted,
 * text, headings, lists and tables survive. The client renders the HTML in a sandboxed frame.
 */
export async function GET(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const raw = new URL(req.url).searchParams.get('path') ?? ''
    const res = resolveFileTarget(svc.vaultDir, raw)
    if (!res.ok) return fail(res.error.includes('outside') ? 403 : 404, res.error)
    if (classifyFile(res.file.abs) !== 'docx') return fail(400, 'Not a .docx document.')
    if (res.file.size > DOCX_MAX_BYTES) return fail(413, 'This document is too large to preview (over 25 MB).')
    const buffer = fs.readFileSync(res.file.abs)
    const result = await mammoth.convertToHtml({ buffer } as never, {
      convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
    } as never)
    return ok({ html: result.value ?? '' })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return fail(400, `Could not preview this Word document: ${message}`)
  }
}
