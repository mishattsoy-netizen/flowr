import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Snapshots of published shared pages, kept in `.flowr/share/`.
 * Cloudflare Pages deployments are complete site snapshots, so every publish re-sends
 * all shared pages — the HTML stored here is exactly what was last deployed per slug.
 */

export interface ShareRecord {
  slug: string;
  title: string;
  url: string;
  updated: string;
  /** Vault page that owns this slug (keeps the URL stable across re-publishes / renames). */
  pageId?: string;
}

function shareDir(vaultDir: string): string {
  return path.join(path.resolve(vaultDir), '.flowr', 'share');
}

function indexFile(vaultDir: string): string {
  return path.join(shareDir(vaultDir), 'index.json');
}

export function listShares(vaultDir: string): Record<string, ShareRecord> {
  try {
    const raw = fs.readFileSync(indexFile(vaultDir), 'utf8');
    const parsed = JSON.parse(raw) as Record<string, ShareRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Every published page's HTML, keyed by slug (for rebuilding the full deployment). */
export function loadShareFiles(vaultDir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const slug of Object.keys(listShares(vaultDir))) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) continue;
    try {
      out[slug] = fs.readFileSync(path.join(shareDir(vaultDir), `${slug}.html`), 'utf8');
    } catch {
      /* snapshot missing — skip it */
    }
  }
  return out;
}

export function saveShare(vaultDir: string, slug: string, html: string, record: ShareRecord): void {
  const dir = shareDir(vaultDir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${slug}.html`), html, 'utf8');
  const index = listShares(vaultDir);
  index[slug] = record;
  fs.writeFileSync(indexFile(vaultDir), JSON.stringify(index, null, 2), 'utf8');
}
