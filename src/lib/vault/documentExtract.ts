import JSZip from 'jszip'
import mammoth from 'mammoth'
import TurndownService from 'turndown'

/**
 * Node-native extraction for Office/archive attachments (no Python / MarkItDown core dependency).
 * Everything is capped: entry counts, per-entry size, total uncompressed size, output chars and
 * sheet/slide counts so a crafted archive can't exhaust memory.
 */
export const MAX_DOCUMENT_CHARS = 200_000
const MAX_ZIP_ENTRIES = 400
const MAX_ZIP_ENTRY_BYTES = 8 * 1024 * 1024
const MAX_ZIP_TOTAL_BYTES = 60 * 1024 * 1024
const MAX_SLIDES = 80
const MAX_SHEETS = 10
const MAX_ROWS_PER_SHEET = 60
const MAX_COLS_PER_SHEET = 20
const MAX_ZIP_TEXT_ENTRY_CHARS = 60_000
const MAX_EPUB_CHAPTERS = 50

const OFFICE_MIMES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/epub+zip',
  'application/zip',
])

export function isExtractableDocumentMime(mime: string): boolean {
  return OFFICE_MIMES.has(mime.toLowerCase())
}

export function isLegacyOffice(name: string): boolean {
  return /\.(doc|ppt)$/i.test(name)
}

export interface DocumentExtractResult {
  text: string
  notice?: string
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&')
}

function stripXmlTags(xml: string): string {
  return decodeXml(xml.replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').trim()
}

function htmlToMarkdown(html: string): string {
  const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' })
  td.remove(['script', 'style', 'noscript'])
  td.addRule('images-omitted', { filter: 'img', replacement: () => '' })
  td.addRule('markdown-table', {
    filter: 'table',
    replacement: (_content: string, node: unknown) => {
      const rows = Array.from((node as unknown as { querySelectorAll: (s: string) => ArrayLike<Element> }).querySelectorAll('tr'))
      if (!rows.length) return ''
      const grid = rows.slice(0, 200).map((tr) =>
        Array.from(tr.querySelectorAll('th,td'))
          .slice(0, 30)
          .map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()),
      )
      const width = Math.max(...grid.map((r) => r.length))
      if (!width) return ''
      const pad = (r: string[]) => [...r, ...Array(Math.max(0, width - r.length)).fill('')]
      const lines = [
        `| ${pad(grid[0]).join(' | ')} |`,
        `| ${Array(width).fill('---').join(' | ')} |`,
        ...grid.slice(1).map((r) => `| ${pad(r).join(' | ')} |`),
      ]
      return `\n\n${lines.join('\n')}\n\n`
    },
  })
  return td.turndown(html).replace(/\n{3,}/g, '\n\n').trim()
}

async function loadZip(buffer: Buffer): Promise<{ zip: JSZip; skipped: number }> {
  const zip = await JSZip.loadAsync(buffer)
  let total = 0
  let entries = 0
  let skipped = 0
  for (const [name, file] of Object.entries(zip.files)) {
    if (file.dir) continue
    entries += 1
    if (entries > MAX_ZIP_ENTRIES) {
      skipped += 1
      continue
    }
    const rawSize = (file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize
    const size = typeof rawSize === 'number' ? rawSize : MAX_ZIP_ENTRY_BYTES
    if (size > MAX_ZIP_ENTRY_BYTES || total + size > MAX_ZIP_TOTAL_BYTES) {
      skipped += 1
      try {
        zip.remove(name)
      } catch {
        /* ignore */
      }
      continue
    }
    total += size
  }
  return { zip, skipped }
}

async function extractDocx(buffer: Buffer): Promise<DocumentExtractResult> {
  // Omit embedded images (avoid giant base64 data URIs); text/tables/headings survive.
  const result = await mammoth.convertToHtml(
    { buffer },
    {
      convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
    } as never,
  )
  const md = htmlToMarkdown(result.value ?? '')
  return { text: md }
}

function colLettersToIndex(letters: string): number {
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

async function extractXlsx(buffer: Buffer): Promise<{ result: DocumentExtractResult }> {
  const { zip, skipped } = await loadZip(buffer)
  const sharedXml = await zip.file('xl/sharedStrings.xml')?.async('string')
  const shared: string[] = []
  if (sharedXml) {
    for (const m of sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      const parts = [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => decodeXml(t[1]))
      shared.push(parts.join(''))
    }
  }
  const wbXml = await zip.file('xl/workbook.xml')?.async('string')
  const relsXml = await zip.file('xl/_rels/workbook.xml.rels')?.async('string')
  const rels = new Map<string, string>()
  if (relsXml) {
    for (const m of relsXml.matchAll(/<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"[^>]*\/?>/g)) {
      rels.set(m[1], m[2])
    }
  }
  const sheetDefs: Array<{ name: string; target: string }> = []
  if (wbXml) {
    for (const m of wbXml.matchAll(/<sheet\b[^>]*name="([^"]+)"[^>]*r:id="([^"]+)"[^>]*\/?>/g)) {
      const name = decodeXml(m[1])
      const rid = m[2]
      const target = rels.get(rid) ?? ''
      if (target) {
        const clean = target.replace(/^\/+/, '').replace(/^xl\//, '')
        sheetDefs.push({ name, target: clean.startsWith('worksheets/') ? `xl/${clean}` : `xl/${clean.replace(/^\/+/, '')}` })
      }
    }
  }
  if (!sheetDefs.length) {
    const names = Object.keys(zip.files)
      .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    names.forEach((n, i) => sheetDefs.push({ name: `Sheet${i + 1}`, target: n }))
  }
  const sections: string[] = []
  let truncated = false
  for (const [sheetIdx, def] of sheetDefs.slice(0, MAX_SHEETS).entries()) {
    const xml = await zip.file(def.target)?.async('string')
    if (!xml) continue
    const rowsOut: string[][] = []
    let rowCount = 0
    for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      rowCount += 1
      if (rowsOut.length >= MAX_ROWS_PER_SHEET) {
        truncated = true
        continue
      }
      const cells: string[] = []
      for (const cm of rm[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const attrs = cm[1]
        const ref = /r="([A-Z]+)\d+"/.exec(attrs)?.[1] ?? ''
        const col = ref ? colLettersToIndex(ref) : cells.length
        if (col >= MAX_COLS_PER_SHEET) continue
        while (cells.length < col) cells.push('')
        const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? ''
        let val = ''
        if (type === 'inlineStr') {
          val = [...cm[2].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1])).join('')
        } else {
          const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cm[2])?.[1]
          if (v !== undefined) {
            if (type === 's') val = shared[Number(v)] ?? ''
            else if (type === 'b') val = v === '1' ? 'TRUE' : 'FALSE'
            else val = decodeXml(v)
          } else {
            val = [...cm[2].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1])).join('')
          }
        }
        cells[col] = val.replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()
      }
      if (cells.some((c) => c.trim())) rowsOut.push(cells)
    }
    if (!rowsOut.length) continue
    const width = Math.max(...rowsOut.map((r) => r.length), 1)
    const pad = (r: string[]) => [...r, ...Array(Math.max(0, width - r.length)).fill('')]
    const lines = [
      `## ${def.name || `Sheet ${sheetIdx + 1}`}`,
      `| ${pad(rowsOut[0]).join(' | ')} |`,
      `| ${Array(width).fill('---').join(' | ')} |`,
      ...rowsOut.slice(1).map((r) => `| ${pad(r).join(' | ')} |`),
    ]
    if (rowCount > MAX_ROWS_PER_SHEET || rowsOut.some((r) => r.length >= MAX_COLS_PER_SHEET)) truncated = true
    sections.push(lines.join('\n'))
  }
  if (sheetDefs.length > MAX_SHEETS) truncated = true
  const notes: string[] = []
  if (truncated) notes.push('Some sheets/rows/columns were truncated for length.')
  if (skipped) notes.push(`${skipped} oversized archive entries were skipped.`)
  return { result: { text: sections.join('\n\n'), ...(notes.length ? { notice: notes.join(' ') } : {}) } }
}

async function extractPptx(buffer: Buffer): Promise<DocumentExtractResult> {
  const { zip, skipped } = await loadZip(buffer)
  const slideNames = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const sections: string[] = []
  for (const [i, name] of slideNames.slice(0, MAX_SLIDES).entries()) {
    const xml = await zip.file(name)?.async('string')
    if (!xml) continue
    const paragraphs: string[] = []
    for (const pm of xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
      const text = [...pm[1].matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)].map((m) => decodeXml(m[1])).join('')
      if (text.trim()) paragraphs.push(text.trim())
    }
    if (paragraphs.length) sections.push(`## Slide ${i + 1}\n${paragraphs.join('\n')}`)
  }
  const notes: string[] = []
  if (slideNames.length > MAX_SLIDES) notes.push('Later slides were truncated for length.')
  if (skipped) notes.push(`${skipped} oversized archive entries were skipped.`)
  return { text: sections.join('\n\n'), ...(notes.length ? { notice: notes.join(' ') } : {}) }
}

async function extractEpub(buffer: Buffer): Promise<DocumentExtractResult> {
  const { zip, skipped } = await loadZip(buffer)
  const containerXml = await zip.file('META-INF/container.xml')?.async('string')
  const opfPath = /full-path="([^"]+)"/.exec(containerXml ?? '')?.[1]
  const order: string[] = []
  if (opfPath) {
    const opf = await zip.file(opfPath)?.async('string')
    const base = opfPath.includes('/') ? `${opfPath.slice(0, opfPath.lastIndexOf('/'))}/` : ''
    const manifest = new Map<string, string>()
    for (const tag of (opf ?? '').matchAll(/<item\b[^>]*>/g)) {
      const id = /\bid="([^"]+)"/.exec(tag[0])?.[1]
      const href = /\bhref="([^"]+)"/.exec(tag[0])?.[1]
      if (id && href) manifest.set(id, href.split('#')[0])
    }
    for (const m of (opf ?? '').matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)) {
      const href = manifest.get(m[1])
      if (href) {
        let decoded = href
        try {
          decoded = decodeURIComponent(href)
        } catch {
          /* keep raw href */
        }
        order.push(`${base}${decoded}`.replace(/\/\.\//g, '/').replace(/\/+/g, '/'))
      }
    }
  }
  const names = order.length
    ? order
    : Object.keys(zip.files)
        .filter((n) => /\.(x?html?|htm)$/i.test(n))
        .sort()
  const sections: string[] = []
  const notes: string[] = []
  for (const name of names.slice(0, MAX_EPUB_CHAPTERS)) {
    const html = await zip.file(name)?.async('string')
    if (!html) continue
    const md = htmlToMarkdown(html)
    if (md.trim()) sections.push(md)
  }
  if (names.length > MAX_EPUB_CHAPTERS) notes.push('Later chapters were truncated for length.')
  if (skipped) notes.push(`${skipped} oversized archive entries were skipped.`)
  return { text: sections.join('\n\n'), ...(notes.length ? { notice: notes.join(' ') } : {}) }
}

const ZIP_TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|ya?ml|log|xml|html?|css|js|jsx|ts|tsx|py|rb|go|rs|java|c|h|cpp|sql|ini|toml)$/i
const NESTED_EXT = /\.(docx|xlsx|pptx|epub)$/i

async function extractZip(buffer: Buffer, depth: number): Promise<DocumentExtractResult> {
  const { zip, skipped } = await loadZip(buffer)
  const files = Object.values(zip.files).filter((f) => !f.dir)
  const sections: string[] = []
  const notes: string[] = []
  let totalChars = 0
  let binaryCount = 0
  let extracted = 0
  let truncated = false
  const root = files.find((f) => f.name.toLowerCase() === 'meta-inf/container.xml') && files.some((f) => /\.(epub|xhtml)$/i.test(f.name)) ? true : false
  if (root && depth === 0) {
    // Looks like an EPUB renamed to .zip
    const epub = await extractEpub(buffer)
    return epub
  }
  for (const f of files.slice(0, MAX_ZIP_ENTRIES)) {
    const name = f.name
    const bytes = await f.async('nodebuffer')
    if (NESTED_EXT.test(name) && depth < 1) {
      const nested = await extractDocumentBuffer(bytes, name, '', depth + 1)
      if (nested.text.trim()) {
        const chunk = nested.text.slice(0, MAX_ZIP_TEXT_ENTRY_CHARS)
        sections.push(`## ${name}\n${chunk}`)
        totalChars += chunk.length
        extracted += 1
        if (nested.text.length > chunk.length) truncated = true
      }
      continue
    }
    if (ZIP_TEXT_EXT.test(name)) {
      const remaining = MAX_DOCUMENT_CHARS - totalChars
      if (remaining <= 0) {
        truncated = true
        continue
      }
      const raw = bytes.toString('utf8').replace(/\u0000/g, '')
      let piece = raw
      if (/\.html?$/i.test(name)) piece = htmlToMarkdown(raw)
      const cap = Math.min(MAX_ZIP_TEXT_ENTRY_CHARS, remaining)
      if (piece.length > cap) {
        piece = piece.slice(0, cap)
        truncated = true
      }
      if (piece.trim()) {
        sections.push(`## ${name}\n${piece.trim()}`)
        totalChars += piece.length
        extracted += 1
      }
    } else {
      binaryCount += 1
    }
  }
  if (files.length > MAX_ZIP_ENTRIES) truncated = true
  if (skipped) notes.push(`${skipped} oversized archive entries were skipped.`)
  if (binaryCount) notes.push(`${binaryCount} binary entr${binaryCount === 1 ? 'y was' : 'ies were'} not extracted.`)
  if (truncated) notes.push('Archive contents were truncated for length.')
  if (!extracted) {
    return { text: '', notice: notes.length ? `No readable text extracted. ${notes.join(' ')}` : 'No readable text files found in this archive.' }
  }
  return { text: sections.join('\n\n'), ...(notes.length ? { notice: notes.join(' ') } : {}) }
}

async function extractDocumentBuffer(
  buffer: Buffer,
  name: string,
  mime: string,
  depth: number,
): Promise<DocumentExtractResult> {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  const kind = mime || ''
  const norm = `${kind} ${ext}`
  let res: DocumentExtractResult
  if (/wordprocessingml|docx/.test(norm)) res = await extractDocx(buffer)
  else if (/spreadsheetml|\.xlsx\b/.test(norm)) res = await extractXlsx(buffer).then((r) => r.result)
  else if (/presentationml|pptx/.test(norm)) res = await extractPptx(buffer)
  else if (/epub/.test(norm)) res = await extractEpub(buffer)
  else if (/ms-excel|\.xls\b/.test(norm) && !/\.xlsx\b/.test(norm)) {
    return { text: '', notice: 'Legacy .xls spreadsheets are not supported — save as .xlsx or PDF.' }
  } else if (isLegacyOffice(name)) {
    return { text: '', notice: 'Legacy .doc/.ppt files are not supported — save as .docx/.pptx or PDF.' }
  } else if (/zip/.test(norm)) res = await extractZip(buffer, depth)
  else return { text: '', notice: 'Unsupported document type.' }
  const text = res.text.replace(/\u0000/g, '').trim()
  const noticeParts = [res.notice].filter(Boolean)
  if (text.length > MAX_DOCUMENT_CHARS) {
    noticeParts.push(`Extracted text is long; the first ${MAX_DOCUMENT_CHARS.toLocaleString()} characters were kept in the cache.`)
  }
  return {
    text: text.slice(0, MAX_DOCUMENT_CHARS),
    ...(noticeParts.length ? { notice: noticeParts.join(' ') } : {}),
  }
}

/** Extract readable text/markdown from a supported document or archive buffer. */
export async function extractDocumentText(buffer: Buffer, name: string, mime = ''): Promise<DocumentExtractResult> {
  try {
    return await extractDocumentBuffer(buffer, name, mime, 0)
  } catch (err) {
    return { text: '', notice: `Couldn’t extract text from this file: ${err instanceof Error ? err.message : String(err)}` }
  }
}
