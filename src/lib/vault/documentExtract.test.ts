import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { extractDocumentText } from './documentExtract'
import { readAttachmentText, resolveAttachmentsForSend, storeAttachment } from './attachments'
import { attachmentState } from '@/lib/attachments/rules'
import { attachmentTypeLabel, type ModelCapabilities } from '@/lib/attachments/types'

async function zipOf(files: Record<string, string | Buffer>): Promise<Buffer> {
  const z = new JSZip()
  for (const [k, v] of Object.entries(files)) z.file(k, v)
  return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

function docxFiles(bodyXml: string): Record<string, string> {
  return {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyXml}</w:body></w:document>`,
  }
}

const MODEL: ModelCapabilities = {
  provider: 'ollama',
  model: 'text',
  vision: false,
  video: false,
  pdf: false,
  maxImageCount: 0,
  maxImageBytes: 0,
}

let dir = ''
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-doc-'))
})
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true })
})

describe('Office and archive extraction', () => {
  it('extracts DOCX text and tables to markdown', async () => {
    const buf = await zipOf(
      docxFiles(`
        <w:p><w:r><w:t>Quarterly Plan</w:t></w:r></w:p>
        <w:p><w:r><w:t>Ship the thing.</w:t></w:r></w:p>
        <w:tbl>
          <w:tr><w:tc><w:p><w:r><w:t>Item</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Owner</w:t></w:r></w:p></w:tc></w:tr>
          <w:tr><w:tc><w:p><w:r><w:t>Docs</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Misha</w:t></w:r></w:p></w:tc></w:tr>
        </w:tbl>`),
    )
    const res = await extractDocumentText(buf, 'plan.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    expect(res.text).toContain('Quarterly Plan')
    expect(res.text).toContain('Ship the thing.')
    expect(res.text).toContain('| Item | Owner |')
    expect(res.text).toContain('| Docs | Misha |')
    const meta = await storeAttachment(dir, { name: 'plan.docx', bytes: buf })
    expect(meta.kind).toBe('text')
    expect(meta.mime).toContain('wordprocessingml')
    expect(meta.error).toBeUndefined()
    expect(meta.chars).toBeGreaterThan(20)
    expect(attachmentTypeLabel(meta)).toBe('Word document')
    expect(attachmentState(meta, MODEL)).toMatchObject({ status: 'ready', label: 'Word document · extracted', mode: 'text' })
    const text = await readAttachmentText(dir, meta)
    expect(text).toContain('Quarterly Plan')
  })

  it('extracts XLSX sheets with shared strings and numbers', async () => {
    const buf = await zipOf({
      'xl/workbook.xml': `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      'xl/sharedStrings.xml': `<sst><si><t>Item</t></si><si><t>Cost</t></si><si><t>Hosting</t></si></sst>`,
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData>
        <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
        <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>120</v></c></row>
        <row r="3"><c r="A3" t="inlineStr"><is><t>Total</t></is></c><c r="B3"><v>120</v></c></row>
      </sheetData></worksheet>`,
    })
    const res = await extractDocumentText(buf, 'budget.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(res.text).toContain('## Budget')
    expect(res.text).toContain('| Item | Cost |')
    expect(res.text).toContain('| Hosting | 120 |')
    expect(res.text).toContain('| Total | 120 |')
    const meta = await storeAttachment(dir, { name: 'budget.xlsx', bytes: buf })
    expect(meta.kind).toBe('text')
    expect(attachmentTypeLabel(meta)).toBe('Spreadsheet')
    expect(attachmentState(meta, MODEL).label).toBe('Spreadsheet · extracted')
  })

  it('extracts PPTX slide text', async () => {
    const buf = await zipOf({
      'ppt/slides/slide1.xml': `<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Roadmap</a:t></a:r></a:p><a:p><a:r><a:t>Ship 5f.5</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
      'ppt/slides/slide2.xml': `<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Questions &amp; answers</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
    })
    const res = await extractDocumentText(buf, 'deck.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation')
    expect(res.text).toContain('## Slide 1')
    expect(res.text).toContain('Roadmap')
    expect(res.text).toContain('Ship 5f.5')
    expect(res.text).toContain('## Slide 2')
    expect(res.text).toContain('Questions & answers')
    const meta = await storeAttachment(dir, { name: 'deck.pptx', bytes: buf })
    expect(attachmentTypeLabel(meta)).toBe('Presentation')
  })

  it('extracts EPUB chapters in spine order as markdown', async () => {
    const buf = await zipOf({
      'META-INF/container.xml': `<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`,
      'OEBPS/content.opf': `<package><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c2"/><itemref idref="c1"/></spine></package>`,
      'OEBPS/ch1.xhtml': `<html><body><h1>First</h1><p>Hello <b>world</b>.</p></body></html>`,
      'OEBPS/ch2.xhtml': `<html><body><h2>Preface</h2><p>Intro text.</p></body></html>`,
    })
    const res = await extractDocumentText(buf, 'book.epub', 'application/epub+zip')
    expect(res.text.indexOf('Preface')).toBeLessThan(res.text.indexOf('First'))
    expect(res.text).toContain('# First')
    expect(res.text).toContain('Hello **world**.')
    const meta = await storeAttachment(dir, { name: 'book.epub', bytes: buf })
    expect(attachmentTypeLabel(meta)).toBe('EPUB')
    expect(meta.kind).toBe('text')
  })

  it('extracts ZIP text entries and nested Office docs, skips binaries safely', async () => {
    const innerDocx = await zipOf(docxFiles('<w:p><w:r><w:t>Nested note</w:t></w:r></w:p>'))
    const buf = await zipOf({
      'notes.md': '# Archive notes\n\nRead me.',
      'inside/plan.docx': innerDocx,
      'image.bin': Buffer.from([0, 1, 2, 3, 255, 254]),
    })
    const res = await extractDocumentText(buf, 'bundle.zip', 'application/zip')
    expect(res.text).toContain('## notes.md')
    expect(res.text).toContain('# Archive notes')
    expect(res.text).toContain('## inside/plan.docx')
    expect(res.text).toContain('Nested note')
    expect(res.notice).toMatch(/binary entry was not extracted/i)
    const meta = await storeAttachment(dir, { name: 'bundle.zip', bytes: buf })
    expect(attachmentTypeLabel(meta)).toBe('Archive')
    expect(meta.chars).toBeGreaterThan(10)
    expect(attachmentState(meta, MODEL).label).toBe('Archive · extracted')
  })

  it('handles a renamed EPUB .zip, legacy .doc and unreadable docs honestly', async () => {
    const epub = await zipOf({
      'META-INF/container.xml': `<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>`,
      'content.opf': `<package><manifest><item id="c1" href="ch1.xhtml"/></manifest><spine><itemref idref="c1"/></spine></package>`,
      'ch1.xhtml': `<html><body><p>Renamed epub works.</p></body></html>`,
    })
    const renamed = await extractDocumentText(epub, 'book.zip', 'application/zip')
    expect(renamed.text).toContain('Renamed epub works.')
    const doc = await storeAttachment(dir, { name: 'old.doc', bytes: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]) })
    expect(doc.kind).toBe('other')
    expect(doc.notice).toMatch(/Legacy \.doc\/\.ppt/)
    const xls = await extractDocumentText(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), 'old.xls', 'application/vnd.ms-excel')
    expect(xls.text).toBe('')
    expect(xls.notice).toMatch(/\.xls/)
    // Sending resolved legacy doc stays blocked with the honest notice.
    const resolved = await resolveAttachmentsForSend(dir, [{ id: doc.id }])
    expect(attachmentState(resolved[0], MODEL).status).toBe('unsupported')
  })

  it('skips oversized zip entries and reports truncation', async () => {
    const big = Buffer.alloc(9 * 1024 * 1024, 65)
    const buf = await zipOf({ 'huge.txt': big, 'small.txt': 'kept text' })
    const res = await extractDocumentText(buf, 'bomb.zip', 'application/zip')
    expect(res.text).toContain('kept text')
    expect(res.text).not.toContain('AAAAAAAAAA')
    expect(res.notice).toMatch(/oversized archive entries were skipped/i)
  }, 20_000)
})
