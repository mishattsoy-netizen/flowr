import * as fs from 'node:fs'
import { Readable } from 'node:stream'
import { getVault } from '@/lib/vault/service'
import { fail, noVault } from '@/lib/vault/http'
import { mimeFor, resolveFileTarget } from '@/lib/files/access'

export const dynamic = 'force-dynamic'

/**
 * GET /api/files/raw?path=… — stream a file under the allowed roots (vault + home) to the viewer.
 * Supports single-range requests so <video>/<audio> can seek. Never caches.
 */
export async function GET(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  const raw = new URL(req.url).searchParams.get('path') ?? ''
  const res = resolveFileTarget(svc.vaultDir, raw)
  if (!res.ok) return fail(res.error.includes('outside') ? 403 : 404, res.error)
  const { abs, size } = res.file
  const headers: Record<string, string> = {
    'Content-Type': mimeFor(abs),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'Content-Disposition': 'inline',
  }
  const range = req.headers.get('range')
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
    if (m && (m[1] || m[2])) {
      let start = m[1] ? parseInt(m[1], 10) : Math.max(0, size - parseInt(m[2], 10))
      let end = m[2] ? parseInt(m[2], 10) : size - 1
      if (!Number.isFinite(start) || start < 0) start = 0
      if (!Number.isFinite(end) || end >= size) end = size - 1
      if (start > end || start >= size) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
      }
      const stream = fs.createReadStream(abs, { start, end })
      return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
        status: 206,
        headers: {
          ...headers,
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${size}`,
        },
      })
    }
  }
  const stream = fs.createReadStream(abs)
  return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
    headers: { ...headers, 'Content-Length': String(size) },
  })
}
