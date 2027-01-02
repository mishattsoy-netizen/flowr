import { widgetDocumentCss } from '@/lib/widgets/style';

/** Where the shared-copy footer link points. */
export const FLOWR_SHARE_URL = 'https://github.com/mishattsoy-netizen/flowr';

/** "Download Flowr" target for published web pages. */
export const FLOWR_DOWNLOAD_URL = 'https://github.com/mishattsoy-netizen/flowr/releases/latest';

/** `flowr://` deep link that makes the installed Flowr app import a shared page. */
export function flowrImportLink(shareUrl: string): string {
  return `flowr://import?url=${encodeURIComponent(shareUrl)}`;
}

export interface StandalonePageOptions {
  /** The page's raw `.page.html` source. */
  code: string;
  /** Page title (used for the document title when the source has none). */
  title: string;
  /** Design tokens CSS (fonts inlined as data URLs) from `/api/vault/design/tokens`. */
  tokensCss: string;
  /** Stable namespace for the shared copy's localStorage keys (normally the page entity id). */
  storageKey: string;
  /** Fresh Flowr page id written into the copy (defaults to a new random `p_…`). */
  newFlowrId?: string;
  /** Append the small "Made with Flowr" footer line (default true). */
  footer?: boolean;
  /**
   * Set when the file is going to be published at a URL (Cloudflare Pages): adds a
   * `noindex` meta and turns the footer into "Made with Flowr · Open in Flowr · Download
   * Flowr", where "Open in Flowr" deep-links back to this URL.
   */
  shareUrl?: string;
}

/** Fresh `p_<8 hex>` id matching the vault's page id format. */
function freshPageId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const hex = (c?.randomUUID ? c.randomUUID() : `${Date.now().toString(16)}${Math.random().toString(16)}`)
    .replace(/[^a-f0-9]/gi, '')
    .slice(0, 8);
  return `p_${hex.padEnd(8, '0')}`;
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Standalone bridge for a shared page copy. Mirrors the sandbox bridge's API surface
 * (`page.storage` / `widget.storage`, `sendPrompt`, `openLink`, `vault.*`) so page code
 * written for the Flowr app runs unchanged in a plain browser:
 * - storage is backed by localStorage, namespaced per page (browsers share one
 *   localStorage area across all `file://` documents, so unprefixed keys would collide
 *   between two exported copies);
 * - chat/vault features have no backend in a shared file and degrade to no-ops / empty.
 */
function standaloneBridge(storageKey: string): string {
  const ns = `flowr-share:${storageKey}:`;
  return `(function(){
  // Opened inside Flowr (the sandbox bridge runs first): keep the host bridge, which
  // stores into the vault — localStorage is unavailable in the sandboxed iframe anyway.
  if (window.page && window.page.storage) return;
  var NS = ${JSON.stringify(ns)};
  var LIMIT = 90000;
  function all(){
    var out = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(NS) === 0) {
          var raw = localStorage.getItem(k);
          try { out[k.slice(NS.length)] = JSON.parse(raw); } catch (e) { out[k.slice(NS.length)] = raw; }
        }
      }
    } catch (e) {}
    return out;
  }
  function put(key, value, del){
    var state = all();
    if (del) { delete state[key]; } else { state[key] = value; }
    if (!del && JSON.stringify(state).length > LIMIT) throw new Error('page storage limit reached');
    if (del) { localStorage.removeItem(NS + key); } else { localStorage.setItem(NS + key, JSON.stringify(value)); }
  }
  var storageApi = {
    get: function(k){ return Promise.resolve(all()[String(k)]); },
    set: function(k, v){
      return new Promise(function(res, rej){
        var key = String(k == null ? '' : k);
        if (!key || key.length > 100) { rej(new Error('invalid storage key')); return; }
        try { put(key, v, false); res(true); } catch (e) { rej(e); }
      });
    },
    delete: function(k){
      return new Promise(function(res){
        var key = String(k == null ? '' : k);
        try { put(key, null, true); } catch (e) {}
        res(true);
      });
    },
    list: function(){ return Promise.resolve(all()); }
  };
  window.page = { storage: storageApi };
  window.widget = { storage: storageApi };
  // No Flowr chat in a shared copy: never claim a prompt was sent.
  window.sendPrompt = function(){ return false; };
  window.openLink = function(url){
    var u = String(url == null ? '' : url);
    try { if (/^https?:\\/\\//i.test(u) && window.open) window.open(u, '_blank', 'noopener,noreferrer'); } catch (e) {}
  };
  window.vault = {
    notes: {
      list: function(){ return Promise.resolve([]); },
      read: function(){ return Promise.reject(new Error('Vault notes are not available in a shared page')); }
    },
    tasks: { list: function(){ return Promise.resolve([]); } },
    search: function(){ return Promise.resolve([]); },
    image: function(){ return Promise.resolve(''); }
  };
  window.flowrBridgeVersion = 2;
})();`;
}

/** Light/dark from the system preference, since a shared file has no Flowr theme switch. */
const THEME_INIT = `(function(){
  var m = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function apply(){ try { document.documentElement.setAttribute('data-theme', m && m.matches ? 'dark' : 'light'); } catch (e) {} }
  apply();
  if (m) { if (m.addEventListener) m.addEventListener('change', apply); else if (m.addListener) m.addListener(apply); }
})();`;

const FOOTER_CSS = `
.flowr-share-footer { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px 16px; padding: 28px 16px 30px; font: 500 11.5px/1.4 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; letter-spacing: -0.005em; color: rgba(0, 0, 0, 0.45); }
:root[data-theme="dark"] .flowr-share-footer { color: rgba(233, 233, 226, 0.45); }
.flowr-share-footer a { color: inherit; text-decoration: underline; text-decoration-color: currentColor; text-underline-offset: 2.5px; }
.flowr-share-footer a:hover { color: rgba(0, 0, 0, 0.72); }
:root[data-theme="dark"] .flowr-share-footer a:hover { color: rgba(233, 233, 226, 0.78); }
.flowr-share-actions { display: inline-flex; align-items: center; gap: 8px; }
.flowr-share-footer a.flowr-share-btn { display: inline-flex; align-items: center; height: 26px; padding: 0 10px; border-radius: 6px; background: rgba(0, 0, 0, 0.06); color: rgba(0, 0, 0, 0.72); font-weight: 500; text-decoration: none; }
.flowr-share-footer a.flowr-share-btn:hover { background: rgba(0, 0, 0, 0.1); color: rgba(0, 0, 0, 0.88); }
:root[data-theme="dark"] .flowr-share-footer a.flowr-share-btn { background: rgba(233, 233, 226, 0.06); color: rgba(233, 233, 226, 0.78); }
:root[data-theme="dark"] .flowr-share-footer a.flowr-share-btn:hover { background: rgba(233, 233, 226, 0.1); color: rgba(233, 233, 226, 0.92); }
`;

function footerHtml(shareUrl?: string): string {
  const made = `Made with <a href="${FLOWR_SHARE_URL}" target="_blank" rel="noopener noreferrer">Flowr</a>`;
  if (!shareUrl) return `<footer class="flowr-share-footer">${made}</footer>`;
  return `<footer class="flowr-share-footer"><span>${made}</span><span class="flowr-share-actions"><a class="flowr-share-btn" href="${flowrImportLink(shareUrl)}">Open in Flowr</a><a class="flowr-share-btn" href="${FLOWR_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer">Download Flowr</a></span></footer>`;
}

/**
 * Turn a vault page's `.page.html` into a self-contained file that runs in any browser:
 * design tokens + fonts inlined, sandbox bridge replaced by the localStorage-backed
 * standalone bridge, theme taken from the system preference, `flowr-id` stripped (so
 * importing the copy into another vault never collides with the original page id), and
 * an optional small footer line.
 */
export function buildStandalonePage(opts: StandalonePageOptions): string {
  const withFooter = opts.footer !== false;
  let html = (opts.code ?? '').trim();
  if (!/<html[\s>]/i.test(html)) {
    html = `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>${escapeText(opts.title || 'Interactive page')}</title>\n</head>\n<body>\n${html}\n</body>\n</html>`;
  }

  // The sandbox injects its own CSP; a shared copy is a plain document and needs none.
  // flowr-id is replaced (never kept) so importing the copy into another vault gives it
  // a fresh identity: no clash with the original page id, and the copy still opens as a
  // proper Flowr page (a missing/foreign id would break page storage on import).
  const copyId = opts.newFlowrId || freshPageId();
  html = html
    .replace(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>\s*/gi, '')
    .replace(/<meta[^>]+name=["']flowr-id["'][^>]*>\s*/gi, '');

  // Same tokens CSS the sandbox injects (light vars → design tokens → dark overrides),
  // placed right after <head> like the sandbox does so the page's own <style> still wins.
  const tokensStyle = `<style id="flowr-share-tokens">\n${widgetDocumentCss({ tokensCss: opts.tokensCss || '', mode: 'page' })}\n</style>`;
  const headInject = [
    `<meta name="flowr-id" content="${copyId}">`,
    ...(opts.shareUrl ? ['<meta name="robots" content="noindex">'] : []),
    tokensStyle,
    `<script id="flowr-share-theme">${THEME_INIT}</script>`,
    `<script id="flowr-share-bridge">${standaloneBridge(opts.storageKey)}</script>`,
    ...(withFooter ? [`<style id="flowr-share-footer-style">${FOOTER_CSS}</style>`] : []),
  ].join('\n');

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${headInject}`);
  } else {
    html = html.replace(/<html[^>]*>/i, (m) => `${m}\n<head>\n<meta charset="utf-8">\n${headInject}\n</head>`);
  }

  if (withFooter) {
    const footer = footerHtml(opts.shareUrl);
    if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, (m) => `${footer}\n${m}`);
    else html += `\n${footer}`;
  }

  return html;
}

/**
 * Inverse of buildStandalonePage for a page imported by the `flowr://` deep link:
 * removes everything the share step injected (tokens, standalone bridge, theme script,
 * footer, noindex, copy id) so the vault stores the original page and Flowr's own
 * sandbox bridge/tokens take over.
 */
export function stripSharedPage(html: string): string {
  return html
    .replace(/<meta[^>]+name=["']robots["'][^>]*noindex[^>]*>\s*/gi, '')
    .replace(/<meta[^>]+name=["']flowr-id["'][^>]*>\s*/gi, '')
    .replace(/<style id="flowr-share-tokens">[\s\S]*?<\/style>\s*/i, '')
    .replace(/<style id="flowr-share-footer-style">[\s\S]*?<\/style>\s*/i, '')
    .replace(/<script id="flowr-share-theme">[\s\S]*?<\/script>\s*/i, '')
    .replace(/<script id="flowr-share-bridge">[\s\S]*?<\/script>\s*/i, '')
    .replace(/<footer class="flowr-share-footer">[\s\S]*?<\/footer>\s*/i, '');
}

/** Public path segment for a shared page: `<title-slug>-<page-id-short>` (stable across re-publishes). */
/**
 * URL slug for a published share link — just the page title, lowercase, diacritics
 * stripped (`„Řešení krok za krokem"` → `reseni-krok-za-krokem`). Uniqueness is handled
 * by the share store (suffix `-2`, `-3`…) and the slug is frozen on the first publish.
 */
export function sharedPageSlug(title: string): string {
  return standalonePageFileName(title).replace(/\.html$/, '');
}

/** Download filename for a shared copy: `<page-title-slug>.html`. */
export function standalonePageFileName(title: string): string {
  const slug = (title || 'interactive-page')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'interactive-page'}.html`;
}
