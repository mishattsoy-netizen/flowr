import { describe, expect, it } from 'vitest';
import {
  buildStandalonePage,
  standalonePageFileName,
  standalonePageSlug,
  stripSharedPage,
  flowrImportLink,
  FLOWR_SHARE_URL,
  FLOWR_DOWNLOAD_URL,
} from './exportPage';
import { PAGE_PRESETS } from './presets';

const SAMPLE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="flowr-id" content="p_abc12345">
<meta name="flowr-title" content="Test page">
<meta name="flowr-bridge" content="1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'">
<title>Test page</title>
<style>body{font-family:var(--f-sans)}</style>
</head>
<body><div class="page">hi</div><script>window.x = 1;</script></body>
</html>`;

const build = (over: Partial<Parameters<typeof buildStandalonePage>[0]> = {}) =>
  buildStandalonePage({
    code: SAMPLE,
    title: 'Test page',
    tokensCss: ':root{--fr-ink:#eeeee8}',
    storageKey: 'p_abc12345',
    ...over,
  });

describe('buildStandalonePage', () => {
  it('strips the sandbox CSP and swaps flowr-id for a fresh copy id, keeping the other metas', () => {
    const html = build();
    expect(html).not.toContain('Content-Security-Policy');
    expect(html).not.toContain('<meta name="flowr-id" content="p_abc12345">');
    expect(html.match(/<meta name="flowr-id"/g)?.length).toBe(1);
    expect(html).toMatch(/<meta name="flowr-id" content="p_[0-9a-f]{8}">/);
    expect(html).toContain('<meta name="flowr-title" content="Test page">');
    expect(html).toContain('<meta name="flowr-bridge" content="1">');
    // Deterministic override for callers/tests.
    expect(build({ newFlowrId: 'p_deadbeef' })).toContain('<meta name="flowr-id" content="p_deadbeef">');
  });

  it('injects tokens + theme + bridge scripts right after <head>, before the page style', () => {
    const html = build();
    expect(html).toContain('<style id="flowr-share-tokens">');
    expect(html).toContain('--fr-ink:#eeeee8');
    expect(html).toContain('<script id="flowr-share-theme">');
    expect(html).toContain('<script id="flowr-share-bridge">');
    const head = html.indexOf('<head>');
    const tokens = html.indexOf('<style id="flowr-share-tokens">');
    const pageStyle = html.indexOf('<style>body{font-family:var(--f-sans)}</style>');
    expect(head).toBeGreaterThan(-1);
    expect(tokens).toBeGreaterThan(head);
    expect(tokens).toBeLessThan(pageStyle);
    // Original page script is preserved.
    expect(html).toContain('<script>window.x = 1;</script>');
  });

  it('provides the sandbox API surface: namespaced localStorage storage, disabled chat, empty vault', () => {
    const html = build();
    expect(html).toContain('"flowr-share:p_abc12345:"');
    expect(html).toContain('window.page = { storage: storageApi };');
    expect(html).toContain('window.widget = { storage: storageApi };');
    expect(html).toContain('window.sendPrompt = function(){ return false; };');
    expect(html).toContain('window.vault = {');
    expect(html).toContain('localStorage.setItem');
    expect(html).toContain('window.flowrBridgeVersion = 2;');
    // Inside Flowr the sandbox bridge is already installed first (it stores in the vault);
    // the standalone bridge must not overwrite it.
    expect(html).toContain('if (window.page && window.page.storage) return;');
    // No postMessage bridge left over from the sandbox.
    expect(html).not.toContain('postMessage');
  });

  it('adds the "Made with Flowr" footer last in the body', () => {
    const html = build();
    expect(html).toContain('class="flowr-share-footer"');
    expect(html).toContain(`href="${FLOWR_SHARE_URL}"`);
    expect(html).toContain('Made with');
    expect(html.indexOf('flowr-share-footer">Made with')).toBeGreaterThan(html.indexOf('<script>window.x = 1;</script>'));
    expect(html.indexOf('flowr-share-footer">Made with')).toBeLessThan(html.indexOf('</body>'));
  });

  it('omits the footer when footer is false', () => {
    const html = build({ footer: false });
    expect(html).not.toContain('flowr-share-footer');
    expect(html).not.toContain('Made with');
  });

  it('wraps a bare HTML fragment in a full document', () => {
    const html = buildStandalonePage({
      code: '<div class="page">fragment</div>',
      title: 'Frag',
      tokensCss: '',
      storageKey: 'p_frag',
    });
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<title>Frag</title>');
    expect(html).toContain('<div class="page">fragment</div>');
    expect(html).toContain('<script id="flowr-share-bridge">');
    expect(html).toContain('flowr-share-footer');
  });

  it('keeps a real preset page intact (styles + script preserved, single html root)', () => {
    const preset = PAGE_PRESETS[0];
    const html = build({ code: preset.code, title: preset.title });
    expect(html.match(/<html[\s>]/gi)?.length).toBe(1);
    expect(html).toContain('<meta name="flowr-style" content="flowr">');
    expect(html.match(/<meta name="flowr-id"/g)?.length).toBe(1);
    expect(html).toContain('<script id="flowr-share-bridge">');
    expect(html).toContain('page.storage');
  });
});

describe('standalonePageFileName', () => {
  it('slugifies the title for a safe download name', () => {
    expect(standalonePageFileName('Moje stránka — plán!')).toBe('moje-stranka-plan.html');
    expect(standalonePageFileName('')).toBe('interactive-page.html');
  });
});

describe('share link variant (shared web page)', () => {
  const shareUrl = 'https://flowr-share.pages.dev/study-page-75d7a61c/';
  const html = build({
    shareUrl,
    newFlowrId: 'p_c0ffee00',
    code: PAGE_PRESETS[0].code,
    title: PAGE_PRESETS[0].title,
  });

  it('adds noindex and the Open in Flowr / Download Flowr footer buttons', () => {
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('class="flowr-share-btn"');
    expect(html).toContain('Open in Flowr');
    expect(html).toContain('Download Flowr');
    expect(html).toContain(`href="${flowrImportLink(shareUrl)}"`);
    expect(html).toContain(`href="${FLOWR_DOWNLOAD_URL}"`);
    expect(flowrImportLink(shareUrl)).toBe('flowr://import?url=' + encodeURIComponent(shareUrl));
    // File copies (no shareUrl) keep the simple "Made with Flowr" line only.
    expect(build()).not.toContain('Open in Flowr');
    expect(build()).not.toContain('noindex');
  });

  it('stripSharedPage removes everything the share step injected', () => {
    const stripped = stripSharedPage(html);
    expect(stripped).not.toContain('flowr-share-tokens');
    expect(stripped).not.toContain('flowr-share-theme');
    expect(stripped).not.toContain('flowr-share-bridge');
    expect(stripped).not.toContain('flowr-share-footer');
    expect(stripped).not.toContain('noindex');
    expect(stripped).not.toContain('flowr-id');
    expect(stripped).not.toContain('Open in Flowr');
    // The page itself survives: its style, script and title metas are untouched.
    expect(stripped).toContain('<meta name="flowr-style" content="flowr">');
    expect(stripped).toContain('<title>');
    expect(stripped).toContain('var store = window.page && window.page.storage ? window.page.storage : null;');
    expect(stripped.length).toBeLessThan(html.length - 1000);
  });

  it('standalonePageSlug is stable per page and uses a short id suffix', () => {
    expect(standalonePageSlug('Study Page', 'p_75d7a61c')).toBe('study-page-75d7a61c');
    expect(standalonePageSlug('Moje stránka!', 'p_AB12cd34')).toBe('moje-stranka-ab12cd34');
    expect(standalonePageSlug('', 'p_75d7a61c')).toBe('interactive-page-75d7a61c');
  });
});
