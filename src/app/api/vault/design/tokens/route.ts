import * as fs from 'node:fs'
import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'
import { noVault, ok } from '@/lib/vault/http'
import { designRoot, readDesignConfig, safeDesignFile, validDesignSlug } from '@/lib/design/store'

export const dynamic = 'force-dynamic'

/**
 * GET /api/vault/design/tokens — tokens.css of the vault's default design system
 * (injected into sandboxed widgets/pages so agent HTML follows the active design system).
 * Returns { slug: null, css: '' } when no design system is installed.
 */
export async function GET(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    const url = new URL(req.url)
    const wanted = (url.searchParams.get('slug') ?? '').trim()
    const cfg = readDesignConfig(svc.vaultDir)
    const slug = wanted && validDesignSlug(wanted) ? wanted : cfg.default
    if (!slug || !validDesignSlug(slug)) return ok({ slug: null, css: '' })
    const dirAbs = path.join(designRoot(svc.vaultDir), slug)
    const abs = safeDesignFile(dirAbs, 'tokens.css')
    if (!abs) return ok({ slug: null, css: '' })
    try {
      const css = fs.readFileSync(abs, 'utf8')
      // Strip @import/url() so injected CSS cannot pull remote resources into the sandbox.
      const safe = css.replace(/@import[^;]*;?/gi, '').replace(/url\(\s*(['"]?)(?:https?:)?\/\/[^)]*\)/gi, 'url(about:blank)')
      return ok({ slug, css: safe })
    } catch {
      return ok({ slug: null, css: '' })
    }
  } catch {
    return ok({ slug: null, css: '' })
  }
}
