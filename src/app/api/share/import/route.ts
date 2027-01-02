import { getVault } from '@/lib/vault/service'
import { fail, fromError, noVault, ok, readJson } from '@/lib/vault/http'
import { stripSharedPage } from '@/lib/pages/exportPage'

export const dynamic = 'force-dynamic'

const MAX_BYTES = 6 * 1024 * 1024

function metaContent(html: string, name: string): string {
  const re = new RegExp(`<meta[^>]+name=["']${name}["'][^>]*>`, 'i')
  const tag = re.exec(html)?.[0] ?? ''
  const content = /content=["']([^"']*)["']/i.exec(tag)?.[1] ?? ''
  return content.trim()
}

/**
 * POST /api/share/import — { url } → download a shared page (the "Open in Flowr" deep
 * link target), strip the share-only extras, and save it as a new page in this vault.
 * Only http(s) URLs that look like a Flowr page are accepted.
 */
export async function POST(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const body = await readJson<{ url?: unknown }>(req)
    let target: URL
    try {
      target = new URL(String(body.url ?? ''))
    } catch {
      return fail(400, 'url is required')
    }
    if (target.protocol !== 'https:' && target.protocol !== 'http:') return fail(400, 'only http(s) URLs can be imported')

    const res = await fetch(target.toString(), { signal: AbortSignal.timeout(15000), redirect: 'follow' })
    if (!res.ok) return fail(502, `Could not download the shared page (${res.status})`)
    const html = await res.text()
    if (html.length > MAX_BYTES) return fail(413, 'The shared page is too large to import')
    if (!/<html[\s>]/i.test(html)) return fail(422, 'That link is not a Flowr page')
    if (!metaContent(html, 'flowr-title') && !metaContent(html, 'flowr-style') && !/<meta[^>]+name=["']flowr-bridge["']/i.test(html)) {
      return fail(422, 'That link is not a Flowr page')
    }

    const title = metaContent(html, 'flowr-title') || (/<title>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').trim() || 'Shared page'
    const code = stripSharedPage(html)
    const page = await svc.repo.createPage({ title, code })
    return ok({ id: page.id, title: page.title, path: page.path }, 201)
  } catch (err) {
    return fromError(err)
  }
}
