import * as fs from 'node:fs'
import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'
import { DESIGN_SLUG_RE } from '@/lib/design/store'

const notFound = () => new Response('Not found', { status: 404 })

export const dynamic = 'force-dynamic'

/**
 * GET /api/vault/design/files/<slug>/<file...>
 * Read-only static files for a design system's preview (preview.html, tokens.css, fonts, images).
 * Serves the installed vault copy first, then falls back to the shipped library copy so
 * library systems can be previewed before they are installed. Only whitelisted static
 * extensions inside design/<slug>/ are reachable — no markdown, no traversal, no directory listing.
 */

const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
}

function safeRel(parts: string[]): string | null {
  if (!parts.length) return null
  const clean: string[] = []
  for (const raw of parts) {
    if (!raw || raw === '.' || raw === '..' || raw.includes('/') || raw.includes('\\') || raw.includes('\0')) return null
    if (raw.startsWith('.')) return null
    clean.push(raw)
  }
  return clean.join('/')
}

function readInside(root: string, rel: string): Buffer | null {
  const abs = path.resolve(root, rel)
  const base = path.resolve(root)
  if (abs !== base && !abs.startsWith(base + path.sep)) return null
  try {
    const st = fs.statSync(abs)
    if (!st.isFile()) return null
    return fs.readFileSync(abs)
  } catch {
    return null
  }
}

export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const { path: parts } = await ctx.params
  const list = Array.isArray(parts) ? parts : []
  const slug = list[0] ?? ''
  const rel = safeRel(list.slice(1))
  if (!DESIGN_SLUG_RE.test(slug) || !rel) return notFound()
  const ext = rel.includes('.') ? rel.slice(rel.lastIndexOf('.') + 1).toLowerCase() : ''
  const mime = MIME[ext]
  if (!mime) return notFound()

  const svc = await getVault()
  let buf: Buffer | null = null
  if (svc) buf = readInside(path.join(svc.vaultDir, 'design', slug), rel)
  if (!buf) {
    const libRoot = path.join(process.cwd(), 'src', 'lib', 'design', 'library', slug)
    buf = readInside(libRoot, rel)
  }
  if (!buf) return notFound()

  let body: BodyInit = new Uint8Array(buf)
  if (ext === 'html' || ext === 'htm') {
    let html = buf.toString('utf8')
    const baseHref = `/api/vault/design/files/${slug}/`
    // Library previews use <base href="../../../design/<slug>/"> (file:// layout); repoint them at this route.
    if (/<base\s/i.test(html)) {
      html = html.replace(/<base\s[^>]*href\s*=\s*["'][^"']*["'][^>]*>/i, `<base href="${baseHref}">`)
    } else if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head([^>]*)>/i, `<head$1><base href="${baseHref}">`)
    }
    body = html
  }

  return new Response(body, {
    status: 200,
    headers: {
      'content-type': mime,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}
