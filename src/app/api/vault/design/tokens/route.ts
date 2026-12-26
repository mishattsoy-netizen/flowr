import * as fs from 'node:fs'
import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'
import { noVault, ok } from '@/lib/vault/http'
import { designRoot, readDesignConfig, validDesignSlug } from '@/lib/design/store'
import { inlineDesignTokens } from '@/lib/design/sandboxTokens'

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
    const abs = path.join(dirAbs, 'tokens.css')
    try {
      const css = fs.readFileSync(abs, 'utf8')
      // Fonts/images under design/<slug>/ are inlined as data: URLs so they load inside the
      // sandboxed iframe (no network, opaque origin); remote refs are neutralised.
      return ok({ slug, css: inlineDesignTokens(dirAbs, css) })
    } catch {
      return ok({ slug: null, css: '' })
    }
  } catch {
    return ok({ slug: null, css: '' })
  }
}
