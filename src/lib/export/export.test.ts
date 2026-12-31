import { afterEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import JSZip from 'jszip'
import { parseInline, parseMarkdown, plainText } from './markdown'
import { markdownToDocx } from './docx'
import { markdownToPptx, markdownToSlideSpecs } from './pptx'
import { findPdfBrowser, htmlToPdf, listPdfBrowsers, pdfBrowserCandidates } from './browser'

const tmpDirs: string[] = []
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-export-'))
  tmpDirs.push(d)
  return d
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

describe('markdown reader', () => {
  it('parses inline bold, italic, code and links', () => {
    expect(parseInline('a **b** *i* `c` [x](https://e.com)')).toEqual([
      { text: 'a ' },
      { text: 'b', bold: true },
      { text: ' ' },
      { text: 'i', italic: true },
      { text: ' ' },
      { text: 'c', code: true },
      { text: ' ' },
      { text: 'x (https://e.com)' },
    ])
  })

  it('parses the block subset', () => {
    const md = [
      '# Title',
      '',
      'Intro paragraph with **bold**.',
      '',
      '- one',
      '- two',
      '',
      '1. first',
      '2. second',
      '',
      '> quoted',
      '',
      '```js',
      'const x = 1',
      '```',
      '',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '---',
    ].join('\n')
    const blocks = parseMarkdown(md)
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'bullet',
      'ordered',
      'quote',
      'code',
      'table',
      'hr',
    ])
    const heading = blocks[0]
    if (heading.type === 'heading') expect(plainText(heading.runs)).toBe('Title')
    const table = blocks[6]
    if (table.type === 'table') {
      expect(table.header.map((c) => plainText(c))).toEqual(['A', 'B'])
      expect(table.rows[0].map((c) => plainText(c))).toEqual(['1', '2'])
    }
  })
})

describe('markdownToDocx (bundled docx lib, no installs)', () => {
  it('produces a valid .docx zip containing the text', async () => {
    const buf = await markdownToDocx('# Report\n\nHello **world**.\n\n- item one\n\n| K | V |\n| --- | --- |\n| a | b |\n')
    expect(Buffer.isBuffer(buf)).toBe(true)
    expect(buf.subarray(0, 2).toString()).toBe('PK')
    const zip = await JSZip.loadAsync(buf)
    const doc = await zip.file('word/document.xml')?.async('string')
    expect(doc).toBeTruthy()
    expect(doc).toContain('Report')
    expect(doc).toContain('world')
    expect(doc).toContain('item one')
    expect(doc).toContain('Hello')
  })
})

describe('markdownToPptx (bundled pptxgenjs, no installs)', () => {
  it('maps "# title", "## slides" and bullets to a deck', () => {
    const specs = markdownToSlideSpecs('# Deck title\n\nSubtitle line\n\n## First\n\n- a\n- b\n\n## Second\n\nBody text\n')
    expect(specs[0]).toMatchObject({ title: 'Deck title', subtitle: 'Subtitle line' })
    expect(specs[1]).toMatchObject({ title: 'First', bullets: ['a', 'b'] })
    expect(specs[2]).toMatchObject({ title: 'Second', plain: ['Body text'] })
  })

  it('produces a valid .pptx zip with one slide per heading', async () => {
    const buf = await markdownToPptx('# Deck\n\n## One\n\n- a\n\n## Two\n\n- b\n')
    expect(buf.subarray(0, 2).toString()).toBe('PK')
    const zip = await JSZip.loadAsync(buf)
    const names = Object.keys(zip.files)
    expect(names).toContain('ppt/slides/slide1.xml')
    expect(names).toContain('ppt/slides/slide2.xml')
    expect(names).toContain('ppt/slides/slide3.xml')
    const s2 = await zip.file('ppt/slides/slide2.xml')?.async('string')
    expect(s2).toContain('One')
  })
})

describe('PDF browser discovery', () => {
  it('returns the first existing candidate and respects FLOWR_PDF_BROWSER', () => {
    const env = { ProgramFiles: 'P', 'ProgramFiles(x86)': 'P86', LOCALAPPDATA: 'L' } as unknown as NodeJS.ProcessEnv
    const cands = pdfBrowserCandidates('win32', env)
    expect(cands[0]).toContain('Microsoft')
    expect(findPdfBrowser({ platform: 'win32', env, exists: (p) => p === cands[1] })).toBe(cands[1])
    expect(findPdfBrowser({ platform: 'win32', env: { ...env, FLOWR_PDF_BROWSER: '/x/browser' }, exists: (p) => p === '/x/browser' })).toBe('/x/browser')
    expect(findPdfBrowser({ platform: 'win32', env, exists: () => false })).toBeNull()
  })

  it('lists every installed browser in fallback order with the override first', () => {
    const env = { ProgramFiles: 'P', 'ProgramFiles(x86)': 'P86', LOCALAPPDATA: 'L' } as unknown as NodeJS.ProcessEnv
    const cands = pdfBrowserCandidates('win32', env)
    const installed = new Set([cands[0], cands[2], cands[3]])
    expect(listPdfBrowsers({ platform: 'win32', env, exists: (p) => installed.has(p) })).toEqual([cands[0], cands[2], cands[3]])
    expect(
      listPdfBrowsers({ platform: 'win32', env: { ...env, FLOWR_PDF_BROWSER: '/x/browser' } as unknown as NodeJS.ProcessEnv, exists: (p) => p === '/x/browser' || installed.has(p) }),
    ).toEqual(['/x/browser', cands[0], cands[2], cands[3]])
  })
})

describe('htmlToPdf', () => {
  const browser = findPdfBrowser()
  it('reports a clear error when no browser exists', async () => {
    const dir = tmp()
    const res = await htmlToPdf({ html: '<p>x</p>', outAbs: path.join(dir, 'x.pdf'), browser: null })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain('No Chromium-based browser')
  })

  it.skipIf(!browser)('renders inline HTML to a real PDF file', async () => {
    const dir = tmp()
    const out = path.join(dir, 'out.pdf')
    const res = await htmlToPdf({
      html: '<html><head><style>@page{size:A4;margin:15mm}</style></head><body><h1>Export test</h1><p>Hello PDF</p></body></html>',
      outAbs: out,
      browser,
    })
    expect(res).toEqual({ ok: true })
    const bytes = fs.readFileSync(out)
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(2000)
  }, 60_000)
})
