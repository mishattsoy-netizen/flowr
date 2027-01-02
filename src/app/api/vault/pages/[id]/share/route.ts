import * as fs from 'node:fs'
import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'
import { fromError, noVault, ok } from '@/lib/vault/http'
import { designRoot, readDesignConfig, validDesignSlug } from '@/lib/design/store'
import { inlineDesignTokens } from '@/lib/design/sandboxTokens'
import { publishSharedPage } from '@/lib/share/publish'
import type { IdContext } from '@/lib/vault/http'

export const dynamic = 'force-dynamic'

/** Same CSS the sandbox injects into pages: default design system tokens with fonts inlined. */
function readTokensCss(vaultDir: string): string {
  try {
    const cfg = readDesignConfig(vaultDir)
    const slug = cfg.default
    if (!slug || !validDesignSlug(slug)) return ''
    const dirAbs = path.join(designRoot(vaultDir), slug)
    const css = fs.readFileSync(path.join(dirAbs, 'tokens.css'), 'utf8')
    return inlineDesignTokens(dirAbs, css)
  } catch {
    return ''
  }
}

/**
 * POST /api/vault/pages/[id]/share — publish the page to Cloudflare Pages and return its
 * public URL. Re-publishing the same page updates the same URL (stable slug).
 */
export async function POST(_req: Request, ctx: IdContext): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  const { id } = await ctx.params
  try {
    const page = await svc.repo.readPage(id)
    const result = await publishSharedPage(svc.vaultDir, {
      pageId: page.id,
      title: page.title,
      code: page.code ?? '',
      tokensCss: readTokensCss(svc.vaultDir),
    })
    return ok(result)
  } catch (err) {
    return fromError(err)
  }
}
