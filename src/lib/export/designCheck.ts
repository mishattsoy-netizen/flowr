import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { listPdfBrowsers } from './browser'

/**
 * `design_check` engine (2026-12-26): deterministic pre-export QA for HTML documents.
 * A temp copy of the HTML (same folder, so relative CSS/font links resolve) gets a
 * measurement script appended; headless Chrome renders it with `--dump-dom`, the script
 * writes a JSON report into a hidden `<script type="application/json">` node and we parse it.
 * No npm dependencies, same browser binary as PDF export.
 */

export interface DesignCheckSheet {
  index: number
  overflowPx: number
  scrollHeight: number
  clientHeight: number
  blank: boolean
  offenders: string[]
  footerClipped: boolean | null
  footerAbsolute: boolean | null
  footerOverlapText: string | null
}

export interface DesignCheckReport {
  ok: boolean
  error?: string
  htmlPath: string
  pageCount: number
  sheets: DesignCheckSheet[]
  fonts: {
    crimson: boolean
    dmSans: boolean
    dmMono: boolean
    headingFamily: string
    bodyFamily: string
    headingWeight: number | null
    bodyWeight: number | null
    bodySizePx: string
    lineHeightRatio: number | null
    loaded: string[]
  }
  latexHits: string[]
  headingBorderHits: string[]
  hrIssues: string[]
  kickerAboveTitle: string | null
  headerFooterDuplicates: string[]
  tableIssues: string[]
  emptyTitle: boolean
}

export interface DesignCheckOptions {
  htmlPath: string
  /** Override the browser binary (tests): undefined = auto-detect, null = none found. */
  browser?: string | null
  timeoutMs?: number
}

const CHECK_ID = '__flowr_design_check__'

/** Injected measurement script. Kept ES5-flavoured and dependency-free. */
function measureScript(): string {
  return `
<script>
(function () {
  function textOf(el) { return ((el && (el.innerText || el.textContent)) || '').replace(/\\s+/g, ' ').trim(); }
  function visible(el) {
    if (!el) return false;
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function measure() {
    var out = { sheets: [], kickerAboveTitle: null, headingBorderHits: [], hrIssues: [], tableIssues: [], headerFooterDuplicates: [], fonts: {} };
    var sheets = Array.prototype.slice.call(document.querySelectorAll('.sheet, .page, .page-sheet, [data-sheet]'));
    sheets.forEach(function (s, i) {
      var cs = getComputedStyle(s);
      var r = s.getBoundingClientRect();
      var padBottom = parseFloat(cs.paddingBottom) || 0;
      var borderBottom = parseFloat(cs.borderBottomWidth) || 0;
      var safeBottom = r.bottom - borderBottom - padBottom;
      var footer = s.querySelector('footer, .sheet-footer, [class*="footer"]');
      var footerRect = footer ? footer.getBoundingClientRect() : null;
      var footerClipped = null, footerAbsolute = null;
      if (footer && visible(footer) && footerRect) {
        var fcs = getComputedStyle(footer);
        footerAbsolute = fcs.position === 'absolute' || fcs.position === 'fixed';
        footerClipped = footerRect.bottom > r.bottom + 0.5 || footerRect.top > safeBottom + 1;
      } else if (s.querySelector('footer, .sheet-footer')) {
        footerClipped = true;
        footerAbsolute = false;
      }
      var maxOverflow = Math.max(0, s.scrollHeight - s.clientHeight);
      var offenders = [];
      var all = s.querySelectorAll('*');
      for (var k = 0; k < all.length; k++) {
        var el = all[k];
        if (!visible(el)) continue;
        if (footer && (el === footer || footer.contains(el) || el.contains(footer))) continue;
        var r2 = el.getBoundingClientRect();
        var over = r2.bottom - safeBottom;
        if (over > 1.5) {
          if (over > maxOverflow) maxOverflow = over;
          if (offenders.length < 4) {
            var t = textOf(el);
            if (t && el.children.length <= 2) offenders.push(t.slice(0, 70));
          }
        }
      }
      // footer overlapping any visible text block (when footer is absolute it prints through content)
      var overlapText = null;
      if (footer && footerRect && visible(footer)) {
        var blocks = s.querySelectorAll('p, li, td, th, h1, h2, h3, h4, div, section, table, pre, blockquote');
        for (var b = 0; b < blocks.length; b++) {
          var be = blocks[b];
          if (be === footer || footer.contains(be) || be.contains(footer) || !visible(be)) continue;
          if (be.children.length > 0) continue;
          var br = be.getBoundingClientRect();
          var overlap = Math.min(br.bottom, footerRect.bottom) - Math.max(br.top, footerRect.top);
          if (overlap > 4) { overlapText = textOf(be).slice(0, 60); break; }
        }
      }
      out.sheets.push({
        index: i + 1,
        overflowPx: Math.round(maxOverflow),
        scrollHeight: s.scrollHeight,
        clientHeight: s.clientHeight,
        blank: textOf(s).length < 20 && s.querySelectorAll('img, svg, canvas').length === 0,
        offenders: offenders,
        footerClipped: footerClipped,
        footerAbsolute: footerAbsolute,
        footerOverlapText: overlapText
      });
    });

    // Kicker / eyebrow directly above the main title
    var h1 = document.querySelector('h1');
    if (h1) {
      var host = h1.parentElement;
      var prev = h1.previousElementSibling;
      var hops = 0;
      while (!prev && host && hops < 3) {
        prev = host.previousElementSibling;
        host = host.parentElement;
        hops++;
      }
      if (prev && visible(prev)) {
        var pt = textOf(prev);
        var pcs = getComputedStyle(prev);
        var cls = (prev.className || '') + ' ' + ((prev.parentElement && prev.parentElement.className) || '');
        var looksKicker = /kicker|eyebrow|overline|pretitle|pre-title|meta|label|tag/i.test(String(cls));
        var smallCaps = parseFloat(pcs.fontSize) < 13.5 && pt.length > 0 && pt.length <= 60 && (pcs.textTransform === 'uppercase' || pcs.letterSpacing !== 'normal');
        var tinyMeta = parseFloat(pcs.fontSize) < 13.5 && pt.length > 0 && pt.length <= 60 && prev.querySelector('a, span, b, strong') !== null && prev.tagName !== 'P';
        if (pt && (looksKicker || smallCaps || tinyMeta) && !/^deck|subtitle/i.test(String(prev.className || ''))) {
          out.kickerAboveTitle = pt.slice(0, 60);
        }
      }
    }

    // Heading border-bottom rules
    Array.prototype.slice.call(document.querySelectorAll('h1, h2, h3, h4')).forEach(function (h) {
      var cs = getComputedStyle(h);
      var bw = parseFloat(cs.borderBottomWidth) || 0;
      if (bw > 0 && cs.borderBottomStyle !== 'none') {
        out.headingBorderHits.push(textOf(h).slice(0, 50) || h.tagName);
      }
    });

    // hr placement
    Array.prototype.slice.call(document.querySelectorAll('hr')).forEach(function (hr, i) {
      var prev = hr.previousElementSibling;
      var next = hr.nextElementSibling;
      var isHeading = function (el) { return el && /^H[1-4]$/.test(el.tagName); };
      if (isHeading(prev)) out.hrIssues.push('hr #' + (i + 1) + ' directly under heading "' + textOf(prev).slice(0, 40) + '" — rules separate sections, never a heading from its text');
      if (isHeading(next)) {
        var gap = next.getBoundingClientRect().top - hr.getBoundingClientRect().bottom;
        if (gap < 12) out.hrIssues.push('hr #' + (i + 1) + ' sits ' + Math.round(gap) + 'px above heading "' + textOf(next).slice(0, 40) + '" — crowded; give 22-24px space above the heading');
      }
      // hr + another full-width border stacked close together
      if (next && visible(next)) {
        var ncs = getComputedStyle(next);
        var nb = parseFloat(ncs.borderTopWidth) || 0;
        var ngap = next.getBoundingClientRect().top - hr.getBoundingClientRect().bottom;
        if (nb > 0 && ncs.borderTopStyle !== 'none' && ngap < 20) out.hrIssues.push('hr #' + (i + 1) + ' stacked ' + Math.round(ngap) + 'px above another full-width border — keep only one divider');
      }
    });

    // Tables: numeric header alignment + clipped cells
    Array.prototype.slice.call(document.querySelectorAll('table')).forEach(function (table, ti) {
      var ths = Array.prototype.slice.call(table.querySelectorAll('thead th, tr:first-child th'));
      var firstRow = table.querySelector('tbody tr') || table.querySelector('tr');
      var tds = firstRow ? Array.prototype.slice.call(firstRow.children) : [];
      tds.forEach(function (td, ci) {
        var th = ths[ci];
        if (!th) return;
        var tdAlign = getComputedStyle(td).textAlign;
        var thAlign = getComputedStyle(th).textAlign;
        var tdNum = /num|numeric|money|right/i.test(String(td.className || '')) || tdAlign === 'right' || tdAlign === 'end';
        if (tdNum && thAlign !== 'right' && thAlign !== 'end') {
          out.tableIssues.push('table ' + (ti + 1) + ' col ' + (ci + 1) + ': data is right-aligned (' + textOf(td).slice(0, 24) + ') but header "' + textOf(th).slice(0, 24) + '" is ' + thAlign + ' — add class="num" to both th and td');
        }
      });
      var cells = table.querySelectorAll('td, th');
      for (var c = 0; c < cells.length; c++) {
        var cell = cells[c];
        if (cell.scrollWidth > cell.clientWidth + 2 && cell.clientWidth > 0) {
          out.tableIssues.push('table ' + (ti + 1) + ': cell text clipped/overflowing (' + textOf(cell).slice(0, 40) + ') — ' + (cell.scrollWidth - cell.clientWidth) + 'px wider than its box');
          break;
        }
      }
    });

    // Header / footer duplicate title
    var sheetsAll = sheets.length ? sheets : [document.body];
    sheetsAll.forEach(function (s, i) {
      var heads = Array.prototype.slice.call(s.querySelectorAll('header, .sheet-header, .running-head, .runhead, [class*="running-head"], [class*="runhead"]'));
      var foots = Array.prototype.slice.call(s.querySelectorAll('footer, .sheet-footer, [class*="footer"]'));
      var headText = heads.map(textOf).join(' ').toLowerCase();
      var footText = foots.map(textOf).join(' ').toLowerCase();
      if (!headText || !footText) return;
      var words = footText.split(/[^a-z0-9]+/).filter(function (w) { return w.length > 3; });
      var shared = words.filter(function (w, idx) { return words.indexOf(w) === idx && headText.indexOf(w) !== -1; });
      var dupWords = shared.filter(function (w) { return !/^page$|^strana$|^section$/.test(w); });
      // Only flag when the shared words form the doc title (2+ significant words, or exact match)
      if (dupWords.length >= 2 || (footText.length > 6 && headText.indexOf(footText.trim()) !== -1)) {
        out.headerFooterDuplicates.push('page ' + (i + 1) + ': header and footer repeat "' + dupWords.slice(0, 4).join(' ') + '" — use the header for section info only or drop one');
      }
    });

    // Fonts + metrics — webfont faces actually declared and loaded (document.fonts.check() is
    // true even for unknown families, so inspect the FontFaceSet itself).
    var loaded = [];
    var loadedSet = {};
    var declaredSet = {};
    try {
      document.fonts.forEach(function (f) {
        var fam = String(f.family || '').replace(/["']/g, '').trim();
        declaredSet[fam] = true;
        if (f.status === 'loaded') { loaded.push(fam); loadedSet[fam] = true; }
      });
    } catch (e) {}
    function checkFont(name) { return loadedSet[name] === true; }
    var h1el = document.querySelector('h2') || document.querySelector('h1');
    var pel = document.querySelector('p') || document.body;
    var hcs = h1el ? getComputedStyle(h1el) : null;
    var pcs = pel ? getComputedStyle(pel) : null;
    var lhRatio = null;
    if (pcs) {
      var fs = parseFloat(pcs.fontSize) || 0;
      var lh = parseFloat(pcs.lineHeight);
      if (fs > 0 && lh > 0) lhRatio = Math.round((lh / fs) * 100) / 100;
    }
    var usesMono = !!document.querySelector('code, pre, kbd, samp');
    out.fonts = {
      crimson: checkFont('Crimson Text'),
      dmSans: checkFont('DM Sans'),
      dmMono: checkFont('DM Mono') || !usesMono,
      headingFamily: hcs ? hcs.fontFamily.split(',')[0].replace(/["']/g, '').trim() : '',
      bodyFamily: pcs ? pcs.fontFamily.split(',')[0].replace(/["']/g, '').trim() : '',
      headingWeight: hcs ? parseInt(hcs.fontWeight, 10) || null : null,
      bodyWeight: pcs ? parseInt(pcs.fontWeight, 10) || null : null,
      bodySizePx: pcs ? pcs.fontSize : '',
      lineHeightRatio: lhRatio,
      loaded: loaded.filter(function (v, i, a) { return a.indexOf(v) === i; }).slice(0, 12)
    };
    out.emptyTitle = !h1 || textOf(h1).length === 0;
    return out;
  }
  function emit() {
    var data;
    try { data = measure(); } catch (e) { data = { error: String(e && e.message || e) }; }
    var el = document.createElement('script');
    el.type = 'application/json';
    el.id = '${CHECK_ID}';
    el.textContent = JSON.stringify(data);
    (document.body || document.documentElement).appendChild(el);
  }
  function afterFonts() { setTimeout(emit, 80); }
  function ready() {
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(afterFonts, afterFonts);
    } else afterFonts();
  }
  if (document.readyState === 'complete') ready();
  else window.addEventListener('load', ready);
})();
</script>`
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

/** Raw-source LaTeX/TeX scan (style/script stripped) + visible-text scan. */
export function scanLatex(html: string): string[] {
  const stripped = html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<script[\s\S]*?<\/script>/gi, ' ')
  const hits: string[] = []
  const cmd = /\\[a-zA-Z]{2,}/g
  let m: RegExpExecArray | null
  while ((m = cmd.exec(stripped)) && hits.length < 6) {
    hits.push(stripped.slice(Math.max(0, m.index - 20), m.index + 28).replace(/\s+/g, ' ').trim())
  }
  const dollar = /\$\$?[^$\n]{1,120}\$?\$?/g
  while ((m = dollar.exec(stripped)) && hits.length < 10) {
    hits.push(stripped.slice(Math.max(0, m.index - 12), m.index + m[0].length + 12).replace(/\s+/g, ' ').trim())
  }
  return hits
}

function runBrowser(browser: string, args: string[], timeoutMs: number): Promise<{ ok: boolean; stdout: string; error?: string }> {
  return new Promise((resolve) => {
    let settled = false
    let stdout = ''
    let stderr = ''
    let timer: ReturnType<typeof setTimeout> | null = null
    const finish = (res: { ok: boolean; stdout: string; error?: string }) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve(res)
    }
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(browser, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    } catch (err) {
      finish({ ok: false, stdout: '', error: `Could not start the browser: ${err instanceof Error ? err.message : String(err)}` })
      return
    }
    timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* ignore */
      }
      finish({ ok: false, stdout, error: `design_check timed out while rendering the HTML${stderr.trim() ? ` — ${stderr.trim().slice(-300)}` : ''}.` })
    }, timeoutMs)
    child.stdout?.on('data', (d: Buffer) => {
      stdout += d.toString('utf8')
    })
    child.stderr?.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString('utf8')).slice(-2000)
    })
    child.on('error', (err) => finish({ ok: false, stdout: '', error: `Could not start the browser: ${err.message}` }))
    child.on('close', () => finish({ ok: true, stdout, ...(stdout ? {} : { error: stderr.trim().slice(-300) || 'The browser produced no DOM.' }) }))
  })
}

export async function inspectHtml(opts: DesignCheckOptions): Promise<DesignCheckReport> {
  const empty: DesignCheckReport = {
    ok: false,
    htmlPath: opts.htmlPath,
    pageCount: 0,
    sheets: [],
    fonts: {
      crimson: false,
      dmSans: false,
      dmMono: false,
      headingFamily: '',
      bodyFamily: '',
      headingWeight: null,
      bodyWeight: null,
      bodySizePx: '',
      lineHeightRatio: null,
      loaded: [],
    },
    latexHits: [],
    headingBorderHits: [],
    hrIssues: [],
    kickerAboveTitle: null,
    headerFooterDuplicates: [],
    tableIssues: [],
    emptyTitle: false,
  }
  let html: string
  try {
    html = fs.readFileSync(opts.htmlPath, 'utf8')
  } catch (err) {
    return { ...empty, error: `Could not read the HTML: ${err instanceof Error ? err.message : String(err)}` }
  }
  const browsers = opts.browser === undefined ? listPdfBrowsers() : opts.browser ? [opts.browser] : []
  if (browsers.length === 0) return { ...empty, error: 'No Chromium-based browser (Edge, Chrome or Chromium) was found — design_check needs the same renderer as PDF export.' }
  const latexHits = scanLatex(html)
  const dir = path.dirname(opts.htmlPath)
  const tmpHtml = path.join(dir, `.flowr-check-${process.pid}-${Date.now()}.html`)
  let stdout = ''
  let lastError: string | undefined
  const baseTimeout = Math.max(12_000, opts.timeoutMs ?? 45_000)
  const attemptTimeout = browsers.length > 1 ? Math.min(baseTimeout, 30_000) : baseTimeout
  try {
    const injected = /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${measureScript()}\n</body>`) : `${html}\n${measureScript()}`
    fs.writeFileSync(tmpHtml, injected, 'utf8')
    for (const browser of browsers) {
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-dcheck-'))
      try {
        const res = await runBrowser(
          browser,
          [
            '--headless',
            '--disable-gpu',
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-extensions',
            '--disable-background-networking',
            '--disable-component-update',
            '--disable-sync',
            '--metrics-recording-only',
            '--disable-background-timer-throttling',
            '--disable-renderer-backgrounding',
            '--disable-features=Translate,BackForwardCache,OptimizationHints',
            '--allow-file-access-from-files',
            `--user-data-dir=${profile}`,
            '--virtual-time-budget=6000',
            '--dump-dom',
            pathToFileURL(tmpHtml).href,
          ],
          attemptTimeout,
        )
        if (res.ok) {
          stdout = res.stdout
          lastError = undefined
          break
        }
        lastError = res.error ?? 'design_check render failed.'
      } finally {
        try {
          fs.rmSync(profile, { recursive: true, force: true })
        } catch {
          /* ignore */
        }
      }
    }
    if (!stdout) {
      const base = lastError ?? 'design_check render failed.'
      return { ...empty, latexHits, error: browsers.length > 1 ? `${base} Tried ${browsers.length} installed browsers.` : base }
    }
  } finally {
    try {
      fs.rmSync(tmpHtml, { force: true })
    } catch {
      /* ignore */
    }
  }
  const m = new RegExp(`<script[^>]*id="${CHECK_ID}"[^>]*>([\\s\\S]*?)<\\/script>`, 'i').exec(stdout)
  if (!m) {
    return { ...empty, latexHits, error: 'The measurement script did not report — the HTML may be blocked by a script error or never finished loading fonts.' }
  }
  let measured: Record<string, unknown>
  try {
    measured = JSON.parse(decodeEntities(m[1])) as Record<string, unknown>
  } catch (err) {
    return { ...empty, latexHits, error: `Could not parse the measurement result: ${err instanceof Error ? err.message : String(err)}` }
  }
  if (typeof measured.error === 'string') return { ...empty, latexHits, error: `Measurement failed: ${measured.error}` }
  const sheets = (Array.isArray(measured.sheets) ? measured.sheets : []) as DesignCheckSheet[]
  const report: DesignCheckReport = {
    ok: true,
    htmlPath: opts.htmlPath,
    pageCount: sheets.length,
    sheets,
    fonts: (measured.fonts as DesignCheckReport['fonts']) ?? empty.fonts,
    latexHits,
    headingBorderHits: (measured.headingBorderHits as string[]) ?? [],
    hrIssues: (measured.hrIssues as string[]) ?? [],
    kickerAboveTitle: (measured.kickerAboveTitle as string | null) ?? null,
    headerFooterDuplicates: (measured.headerFooterDuplicates as string[]) ?? [],
    tableIssues: (measured.tableIssues as string[]) ?? [],
    emptyTitle: measured.emptyTitle === true,
  }
  return report
}

/** Human-readable tool output + PASS/FAIL verdict. Pure (unit-testable). */
export function formatDesignCheck(report: DesignCheckReport): { passed: boolean; text: string } {
  if (!report.ok) return { passed: false, text: `DESIGN CHECK — could not run: ${report.error ?? 'unknown error'}` }
  const issues: string[] = []
  if (report.pageCount === 0) {
    issues.push('No page containers found — wrap each A4 page in .sheet (see the design system page recipe); page fit cannot be verified without them.')
  }
  report.sheets.forEach((s) => {
    if (s.overflowPx > 1) {
      const who = s.offenders.length ? ` — content runs past the bottom padding: "${s.offenders.join('" / "')}"` : ''
      issues.push(`Page ${s.index}: content overflows the sheet by ${s.overflowPx}px${who}. Cut content or move a block to the next sheet (overflow:hidden is swallowing it).`)
    }
    if (s.blank) issues.push(`Page ${s.index}: blank sheet — remove the empty page block or the trailing break.`)
    if (s.footerClipped === true) issues.push(`Page ${s.index}: footer is clipped/pushed out of the sheet — put it in normal flow (.sheet-footer, flex:0 0 auto) and trim content.`)
    if (s.footerAbsolute === true) issues.push(`Page ${s.index}: footer uses position:absolute/fixed — move it into the sheet flex column so it cannot collide or get clipped.`)
    if (s.footerOverlapText) issues.push(`Page ${s.index}: footer prints over content ("${s.footerOverlapText}") — footer must sit below the content in flow.`)
  })
  if (report.emptyTitle) issues.push('No <h1> title found — every document starts with its title (no kicker row above it).')
  if (report.kickerAboveTitle) issues.push(`Decorative kicker/eyebrow above the title: "${report.kickerAboveTitle}" — remove it; a title + optional deck is enough.`)
  report.headingBorderHits.forEach((h) => issues.push(`Heading has a bottom rule/border ("${h}") — rules separate sections, never underline headings.`))
  report.hrIssues.forEach((h) => issues.push(`Divider: ${h}`))
  report.headerFooterDuplicates.forEach((h) => issues.push(`Running header/footer: ${h}`))
  report.tableIssues.forEach((t) => issues.push(`Table: ${t}`))
  report.latexHits.forEach((l) => issues.push(`TeX/LaTeX source left in HTML: "${l.slice(0, 80)}" — typeset formulas as HTML/CSS.`))
  const f = report.fonts
  const missing: string[] = []
  if (!f.crimson) missing.push('Crimson Text')
  if (!f.dmSans) missing.push('DM Sans')
  if (!f.dmMono) missing.push('DM Mono')
  if (missing.length) {
    issues.push(`Web fonts not loaded: ${missing.join(', ')} — link the design system tokens.css (it ships the font files) or the Google Fonts stylesheet with the right weights; body would render in ${f.bodyFamily || 'a fallback'} instead.`)
  }
  if (f.headingWeight !== null && f.headingWeight > 600) issues.push(`Headings use weight ${f.headingWeight} — Flowr headings are Crimson Text 500 (600 only for rare emphasis; bold serif looks chunky).`)
  if (f.bodyWeight !== null && f.bodyWeight > 500) issues.push(`Body text uses weight ${f.bodyWeight} — keep 400 (light mode uses the same weights as dark, never heavier).`)
  if (f.lineHeightRatio !== null && f.lineHeightRatio > 1.62) issues.push(`Body line-height is ${f.lineHeightRatio} — a bit loose; 1.45–1.55 reads tighter and saves vertical room.`)
  const header = [
    `DESIGN CHECK — ${path.basename(report.htmlPath)}`,
    `pages (sheets): ${report.pageCount}${report.sheets.some((s) => s.blank) ? ` (blank: ${report.sheets.filter((s) => s.blank).map((s) => s.index).join(', ')})` : ''}`,
    `fonts: Crimson Text ${f.crimson ? 'ok' : 'MISSING'} (${f.headingFamily || '?'} ${f.headingWeight ?? '?'}) · DM Sans ${f.dmSans ? 'ok' : 'MISSING'} (${f.bodyFamily || '?'} ${f.bodyWeight ?? '?'}, ${f.bodySizePx || '?'} / ${f.lineHeightRatio ?? '?'}) · DM Mono ${f.dmMono ? 'ok' : 'MISSING'}`,
    `sheets: ${report.sheets.map((s) => `#${s.index} overflow ${s.overflowPx}px${s.footerClipped ? ', footer clipped' : ''}`).join(' · ') || 'none'}`,
  ]
  if (!issues.length) {
    return { passed: true, text: `${header.join('\n')}\nRESULT: PASS — no layout, font, divider, header/footer, table or LaTeX issues found.` }
  }
  const lines = [...header, `RESULT: FAIL — ${issues.length} issue(s) to fix before export:`, ...issues.map((i, n) => `${n + 1}. ${i}`)]
  return { passed: false, text: lines.join('\n') }
}
