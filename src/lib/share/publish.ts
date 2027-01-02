import * as crypto from 'node:crypto';
import { buildStandalonePage, sharedPageSlug } from '@/lib/pages/exportPage';
import { deploySite, readShareConfig, type CloudflareDeps } from '@/lib/share/cloudflare';
import { listShares, loadShareFiles, saveShare, type ShareRecord } from '@/lib/share/store';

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
    throw new Error('Cloudflare is not connected — open Plugins → Connectors → Cloudflare and connect your account.');
  }
  const shares = listShares(vaultDir);
  const slug = shareSlugFor(input.title, input.pageId, shares);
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
  // Root page lists every shared page, so the bare project URL is useful too.
  const records: ShareRecord[] = Object.values({
    ...shares,
    [slug]: { slug, title: input.title, url, updated: new Date().toISOString(), pageId: input.pageId },
  }).filter((r) => r.slug in all);
  files['index.html'] = buildShareIndexHtml(records, config.project);

  await deploySite(config, files, deps);
  saveShare(vaultDir, slug, html, { slug, title: input.title, url, updated: new Date().toISOString(), pageId: input.pageId });
  return { url, slug };
}

/**
 * Pick the URL slug for a page: the title slug (`reseni-krok-za-krokem`), frozen once
 * published (a renamed page keeps its link), with `-2`, `-3`… when another page already
 * owns that slug.
 */
export function shareSlugFor(title: string, pageId: string, shares: Record<string, ShareRecord>): string {
  const mine = Object.values(shares).find((r) => r.pageId === pageId);
  if (mine) return mine.slug;
  const base = sharedPageSlug(title);
  if (!shares[base]) return base;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base}-${n}`;
    if (!shares[candidate]) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Minimal landing page at the project root: a plain list of every shared page. */
export function buildShareIndexHtml(records: ShareRecord[], project: string): string {
  const items = [...records]
    .sort((a, b) => (a.updated < b.updated ? 1 : -1))
    .map((r) => {
      const when = (r.updated || '').slice(0, 10);
      return `<li><a href="/${escapeHtml(r.slug)}/"><span class="t">${escapeHtml(r.title || r.slug)}</span><span class="d">/${escapeHtml(r.slug)}/${when ? ` &middot; ${escapeHtml(when)}` : ''}</span></a></li>`;
    })
    .join('');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Shared pages &middot; ${escapeHtml(project)}</title>
<style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#faf9f7;color:#1b1b1a;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif}
@media (prefers-color-scheme:dark){body{background:#141413;color:#e9e9e2}}
main{width:min(560px,calc(100vw - 48px));padding:32px 0}
h1{margin:0 0 4px;font-size:22px;font-weight:600;letter-spacing:-.01em}
p.sub{margin:0 0 24px;font-size:13px;opacity:.55}
ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
a{display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding:12px 14px;border:1px solid rgba(127,127,127,.22);border-radius:10px;text-decoration:none;color:inherit;transition:background .15s}
a:hover{background:rgba(127,127,127,.09)}
.t{font-weight:500}
.d{font-size:12px;opacity:.5;white-space:nowrap}
footer{margin-top:28px;font-size:12px;opacity:.45}
footer a{display:inline;padding:0;border:none;background:none;text-decoration:underline}
</style></head><body><main>
<h1>Shared pages</h1>
<p class="sub">Interactive pages shared with Flowr &middot; ${escapeHtml(project)}.pages.dev</p>
<ul>${items}</ul>
<footer>Made with <a href="https://github.com/mishattsoy-netizen/flowr/releases/latest">Flowr</a></footer>
</main></body></html>`;
}
