import * as crypto from 'node:crypto';
import { buildStandalonePage, standalonePageSlug } from '@/lib/pages/exportPage';
import { deploySite, readShareConfig, type CloudflareDeps } from '@/lib/share/cloudflare';
import { loadShareFiles, saveShare } from '@/lib/share/store';

export interface PublishPageInput {
  pageId: string;
  title: string;
  code: string;
  tokensCss: string;
}

export interface PublishPageResult {
  url: string;
  slug: string;
}

/**
 * Publish one interactive page as a public URL on Cloudflare Pages:
 * builds the share HTML (tokens + standalone bridge + noindex + footer buttons with the
 * "Open in Flowr" deep link), re-deploys every previously shared page together with it
 * (Pages deployments are full snapshots), and stores the snapshot in `.flowr/share/`.
 * Re-publishing the same page reuses its slug, so the URL stays stable.
 */
export async function publishSharedPage(
  vaultDir: string,
  input: PublishPageInput,
  deps: CloudflareDeps = {},
): Promise<PublishPageResult> {
  const { config } = readShareConfig(vaultDir);
  if (!config) {
    throw new Error('Cloudflare Pages is not connected — add your Account ID and API token in Settings → System → Share links.');
  }
  const slug = standalonePageSlug(input.title, input.pageId);
  const url = `https://${config.project}.pages.dev/${slug}/`;
  // Stable copy id per share (not the vault page id) so re-publishing the same page with
  // unchanged content hashes to the same Cloudflare asset.
  const copyId = `p_${crypto.createHash('sha256').update(slug).digest('hex').slice(0, 8)}`;
  const html = buildStandalonePage({
    code: input.code,
    title: input.title,
    tokensCss: input.tokensCss,
    storageKey: input.pageId,
    newFlowrId: copyId,
    shareUrl: url,
    footer: true,
  });

  const existing = loadShareFiles(vaultDir);
  const all: Record<string, string> = { ...existing, [slug]: html };
  const files: Record<string, string> = {};
  for (const [s, h] of Object.entries(all)) files[`${s}/index.html`] = h;

  await deploySite(config, files, deps);
  saveShare(vaultDir, slug, html, { slug, title: input.title, url, updated: new Date().toISOString() });
  return { url, slug };
}
