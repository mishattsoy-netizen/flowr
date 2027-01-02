import { vaultClient } from '@/data/vaultClient';
import { downloadFile } from '@/lib/noteExport';
import { buildStandalonePage, standalonePageFileName } from '@/lib/pages/exportPage';

/**
 * Export an interactive page as a self-contained `.page.html` the user can send to
 * someone else (opens in any browser, keeps its own local state). Fetches the latest
 * saved page source plus the design tokens/fonts CSS the sandbox would inject.
 */
export async function exportPageAsHtml(entityId: string, title: string): Promise<void> {
  const [page, tokens] = await Promise.all([
    vaultClient.getPage(entityId),
    vaultClient.getDesignTokens().catch(() => ({ slug: null, css: '' })),
  ]);
  const pageTitle = page.title || title || 'Interactive page';
  const html = buildStandalonePage({
    code: page.code ?? '',
    title: pageTitle,
    tokensCss: tokens.css ?? '',
    storageKey: page.id || entityId,
    footer: true,
  });
  downloadFile(standalonePageFileName(pageTitle), html, 'text/html;charset=utf-8');
}
