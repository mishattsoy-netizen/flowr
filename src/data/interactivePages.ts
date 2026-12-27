import { vaultClient } from '@/data/vaultClient'
import { hydrateFromVault } from '@/data/vaultSync'
import { blankPageHtml } from '@/lib/pages/presets'

/**
 * Create a fresh Interactive page in the vault. Every "New Interactive" entry point ('+' / new-tab
 * menu, column picker, dashboard New page, sidebar New Page menu, column placeholder) goes through
 * here so the stored document always starts as the EMPTY page (the `flowr-empty` marker from
 * `blankPageHtml()`): PageView then shows the "Ask the agent to create anything" picker + template
 * cards instead of a blank document. Existing (non-empty) pages are untouched.
 *
 * Resolves to the new page id, or null when creation fails.
 */
export async function createEmptyInteractivePage(): Promise<string | null> {
  try {
    const page = await vaultClient.createPage({ title: 'Untitled Interactive', code: blankPageHtml() })
    await hydrateFromVault().catch(() => {})
    return page.id
  } catch {
    return null
  }
}
