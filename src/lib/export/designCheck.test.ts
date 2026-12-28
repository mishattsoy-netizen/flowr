import { describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { findPdfBrowser } from './browser'
import { formatDesignCheck, inspectHtml, scanLatex } from './designCheck'

const hasBrowser = !!findPdfBrowser()

function tmpHtml(name: string, html: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-dcheck-test-'))
  const p = path.join(dir, name)
  fs.writeFileSync(p, html, 'utf8')
  return p
}

const BAD = `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: A4; margin: 0 }
body { font-family: 'Crimson Text', Georgia, serif; font-weight: 700; font-size: 16px; line-height: 1.8; margin: 0 }
.sheet { width: 210mm; height: 297mm; padding: 18mm; box-sizing: border-box; overflow: hidden; }
h1, h2 { font-family: 'Crimson Text', Georgia, serif; font-weight: 600; }
h2 { border-bottom: 1px solid #222; }
.kicker { font-size: 11px; text-transform: uppercase; letter-spacing: .08em; }
hr { margin: 4px 0; }
table { width: 100%; table-layout: fixed; }
td, th { padding: 8px; }
.num { text-align: right; }
</style></head><body>
<section class="sheet">
  <div class="kicker">STUDENT EDITION</div>
  <h1>Bad document</h1>
  <hr>
  <h2>Section one</h2>
  <p style="font-family: 'DM Sans', sans-serif">Formula \\\\frac{7!}{5!} and $x^2$ in text.</p>
  <table><thead><tr><th>Item</th><th class="num">Price</th></tr></thead>
  <tbody><tr><td>Tea</td><td class="num">50</td></tr></tbody></table>
  <p>$(\\cdot)$</p>
  <div style="height: 950px">Filler pushing the footer and content off the sheet</div>
  <footer style="position:absolute; bottom: 8mm; left: 18mm">Bad document · Page 1 / 1</footer>
</section>
</body></html>`

describe('design_check', () => {
  it('scans raw HTML for TeX/LaTeX source', () => {
    const hits = scanLatex('<p>Value \\frac{1}{2} and $x^2$</p><style>.a{}</style>')
    expect(hits.join(' ')).toContain('\\frac')
    expect(hits.join(' ')).toContain('$x^2$')
  })

  it('formats a failing report without running a browser', () => {
    const out = formatDesignCheck({
      ok: true,
      htmlPath: '/x/doc.html',
      pageCount: 2,
      sheets: [
        { index: 1, overflowPx: 40, scrollHeight: 1200, clientHeight: 1123, blank: false, offenders: ['last paragraph'], footerClipped: true, footerAbsolute: true, footerOverlapText: 'formula' },
        { index: 2, overflowPx: 0, scrollHeight: 1123, clientHeight: 1123, blank: true, offenders: [], footerClipped: null, footerAbsolute: null, footerOverlapText: null },
      ],
      fonts: { crimson: false, dmSans: false, dmMono: true, headingFamily: 'Arial', bodyFamily: 'Arial', headingWeight: 700, bodyWeight: 700, bodySizePx: '16px', lineHeightRatio: 1.8, loaded: [] },
      latexHits: ['\\frac{7!}{5!}'],
      headingBorderHits: ['Section one'],
      hrIssues: ['hr #1 directly under heading "Bad document"'],
      kickerAboveTitle: 'STUDENT EDITION',
      headerFooterDuplicates: ['page 1: header and footer repeat "Bad document"'],
      tableIssues: ['table 1 col 2: data is right-aligned but header is left'],
      emptyTitle: false,
    })
    expect(out.passed).toBe(false)
    expect(out.text).toContain('Page 1: content overflows the sheet by 40px')
    expect(out.text).toContain('Page 2: blank sheet')
    expect(out.text).toContain('footer is clipped')
    expect(out.text).toContain('Web fonts not loaded: Crimson Text, DM Sans')
    expect(out.text).toContain('kicker/eyebrow above the title')
    expect(out.text).toContain('Heading has a bottom rule')
    expect(out.text).toContain('TeX/LaTeX source')
    expect(out.text).toContain('Headings use weight 700')
    expect(out.text).toContain('line-height is 1.8')
    expect(out.text).toContain('RESULT: FAIL')
  })

  it('reports PASS for a clean sheet', () => {
    const out = formatDesignCheck({
      ok: true,
      htmlPath: '/x/good.html',
      pageCount: 1,
      sheets: [{ index: 1, overflowPx: 0, scrollHeight: 1123, clientHeight: 1123, blank: false, offenders: [], footerClipped: false, footerAbsolute: false, footerOverlapText: null }],
      fonts: { crimson: true, dmSans: true, dmMono: true, headingFamily: 'Crimson Text', bodyFamily: 'DM Sans', headingWeight: 400, bodyWeight: 400, bodySizePx: '16px', lineHeightRatio: 1.55, loaded: [] },
      latexHits: [],
      headingBorderHits: [],
      hrIssues: [],
      kickerAboveTitle: null,
      headerFooterDuplicates: [],
      tableIssues: [],
      emptyTitle: false,
    })
    expect(out.passed).toBe(true)
    expect(out.text).toContain('RESULT: PASS')
  })

  it.skipIf(!hasBrowser)('renders HTML in the real browser and catches overflow, fallback fonts, kicker, heading border, LaTeX and footer overlap', async () => {
    const file = tmpHtml('bad.html', BAD)
    const rep = await inspectHtml({ htmlPath: file })
    expect(rep.ok).toBe(true)
    expect(rep.pageCount).toBe(1)
    expect(rep.sheets[0].overflowPx).toBeGreaterThan(5)
    expect(rep.fonts.crimson).toBe(false)
    expect(rep.fonts.dmSans).toBe(false)
    expect(rep.kickerAboveTitle).toContain('STUDENT EDITION')
    expect(rep.headingBorderHits.length).toBeGreaterThan(0)
    expect(rep.hrIssues.length).toBeGreaterThan(0)
    expect(rep.latexHits.length).toBeGreaterThan(0)
    expect(rep.sheets[0].footerAbsolute).toBe(true)
    expect(rep.sheets[0].footerClipped || rep.sheets[0].footerOverlapText).toBeTruthy()
    expect(formatDesignCheck(rep).passed).toBe(false)
  }, 60_000)
})

const GOOD_FLOWR = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="../../../design/flowr/tokens.css">
<style>
@page { size: A4; margin: 0 }
* { box-sizing: border-box }
html, body { margin: 0; background: var(--fr-ground); color: var(--fr-ink); print-color-adjust: exact; -webkit-print-color-adjust: exact }
body { font-family: var(--fr-font-body); font-weight: 400; font-size: 16px; line-height: 1.55; letter-spacing: -0.005em }
.sheet { width: 210mm; height: 297mm; padding: 18mm 18mm 12mm; background: var(--fr-ground); overflow: hidden; display: flex; flex-direction: column }
.sheet + .sheet { break-before: page }
.sheet-body { flex: 1 1 auto; min-height: 0 }
.sheet-footer { flex: 0 0 auto; margin-top: 10px; padding-top: 6px; border-top: 1px solid var(--fr-rule-12); display: flex; justify-content: space-between; font-size: 11px; color: var(--fr-bone-60) }
h1 { font-family: var(--fr-font-display); font-weight: 500; font-size: 30px; line-height: 1.2; margin: 0 0 8px }
h2 { font-family: var(--fr-font-display); font-weight: 500; font-size: 22px; line-height: 1.3; margin: 22px 0 8px }
p { margin: 0 0 10px }
strong { font-weight: 600 }
hr { border: 0; border-top: 1px solid var(--fr-rule-12); margin: 24px 0 }
table { width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; font-size: 14px; line-height: 1.5 }
th, td { padding: 8px 12px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--fr-rule-10) }
th { background: var(--fr-header-fill); font-weight: 600; color: var(--fr-bone-90) }
.num { text-align: right; font-variant-numeric: tabular-nums }
</style></head><body>
<section class="sheet"><div class="sheet-body">
  <h1>Clean Flowr document</h1>
  <p>A title, a deck-free intro, one section — <strong>600 strong</strong> and 400 body.</p>
  <h2>Numbers</h2>
  <table><thead><tr><th>Item</th><th class="num">Value</th></tr></thead>
  <tbody><tr><td>Pages</td><td class="num">1</td></tr></tbody></table>
  <hr>
  <h2>Next section</h2>
  <p>Rules separate sections; never under a heading.</p>
</div><footer class="sheet-footer"><span>Clean document</span><span>Page 1 / 1</span></footer></section>
</body></html>`

describe('design_check with the real Flowr tokens.css (local fonts)', () => {
  it.skipIf(!hasBrowser)('loads Crimson Text + DM Sans + DM Mono from design/flowr/tokens.css and passes a clean sheet', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-dcheck-good-'))
    const lib = path.join(process.cwd(), 'src', 'lib', 'design', 'library', 'flowr')
    const dest = path.join(root, 'design', 'flowr')
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.cpSync(lib, dest, { recursive: true })
    const docDir = path.join(root, 'assets', 'documents', 'clean')
    fs.mkdirSync(docDir, { recursive: true })
    const html = path.join(docDir, 'document.html')
    fs.writeFileSync(html, GOOD_FLOWR, 'utf8')
    const rep = await inspectHtml({ htmlPath: html })
    expect(rep.ok).toBe(true)
    expect(rep.pageCount).toBe(1)
    expect(rep.sheets[0].overflowPx).toBeLessThanOrEqual(1)
    expect(rep.sheets[0].footerClipped).toBe(false)
    expect(rep.sheets[0].footerAbsolute).toBe(false)
    expect(rep.fonts.crimson).toBe(true)
    expect(rep.fonts.dmSans).toBe(true)
    expect(rep.fonts.headingWeight).toBe(500)
    expect(rep.fonts.bodyWeight).toBe(400)
    expect(rep.kickerAboveTitle).toBeNull()
    expect(rep.hrIssues).toEqual([])
    const out = formatDesignCheck(rep)
    if (!out.passed) console.log(out.text)
    expect(out.passed).toBe(true)
  }, 60_000)
})
