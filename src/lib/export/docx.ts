import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx'
import { parseMarkdown, plainText, type InlineRun, type MdBlock } from './markdown'

/**
 * Native Word export (no installs): Markdown → .docx via the bundled `docx` library.
 * Clean default look — headings, body text, lists, quotes, code blocks, tables.
 */

const CODE_FONT = 'Consolas'
const BODY_FONT = 'Calibri'

function runs(parts: InlineRun[], opts: { size?: number } = {}): TextRun[] {
  return parts.map(
    (r) =>
      new TextRun({
        text: r.text,
        bold: r.bold,
        italics: r.italic,
        ...(r.code ? { font: CODE_FONT } : {}),
        ...(opts.size ? { size: opts.size } : {}),
      }),
  )
}

function headingLevel(level: 1 | 2 | 3) {
  return level === 1 ? HeadingLevel.HEADING_1 : level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3
}

function blockToChildren(block: MdBlock): Array<Paragraph | Table> {
  switch (block.type) {
    case 'heading':
      return [new Paragraph({ heading: headingLevel(block.level), children: runs(block.runs) })]
    case 'paragraph':
      return [new Paragraph({ children: runs(block.runs), spacing: { after: 160 } })]
    case 'bullet':
      return block.items.map((item) => new Paragraph({ children: runs(item), bullet: { level: 0 }, spacing: { after: 80 } }))
    case 'ordered':
      return block.items.map(
        (item, i) => new Paragraph({ children: [new TextRun(`${i + 1}. `), ...runs(item)], spacing: { after: 80 } }),
      )
    case 'quote':
      return [
        new Paragraph({
          children: runs(block.runs.map((r) => ({ ...r, italic: true }))),
          indent: { left: 480 },
          spacing: { after: 160 },
          border: { left: { style: BorderStyle.SINGLE, size: 12, color: 'BBBBBB', space: 8 } },
        }),
      ]
    case 'code':
      return block.text.split('\n').map(
        (line) =>
          new Paragraph({
            children: [new TextRun({ text: line || ' ', font: CODE_FONT, size: 18 })],
            indent: { left: 360 },
            spacing: { after: 0 },
          }),
      )
    case 'hr':
      return [
        new Paragraph({
          children: [new TextRun({ text: '' })],
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CCCCCC' } },
          spacing: { after: 160 },
        }),
      ]
    case 'table': {
      const cols = Math.max(block.header.length, ...block.rows.map((r) => r.length))
      const cell = (parts: InlineRun[], bold = false) =>
        new TableCell({
          width: { size: Math.floor(100 / cols), type: WidthType.PERCENTAGE },
          children: [new Paragraph({ children: runs(bold ? parts.map((r) => ({ ...r, bold: true })) : parts) })],
        })
      const headerRow = new TableRow({ tableHeader: true, children: block.header.map((c) => cell(c, true)) })
      const bodyRows = block.rows.map((row) => {
        const cells = row.map((c) => cell(c))
        while (cells.length < cols) cells.push(cell([]))
        return new TableRow({ children: cells })
      })
      return [
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [headerRow, ...bodyRows],
        }),
        new Paragraph({ children: [new TextRun({ text: '' })], spacing: { after: 120 } }),
      ]
    }
  }
}

/** Markdown → .docx buffer. */
export async function markdownToDocx(md: string, opts: { title?: string } = {}): Promise<Buffer> {
  const blocks = parseMarkdown(md)
  const children: Array<Paragraph | Table> = []
  for (const b of blocks) children.push(...blockToChildren(b))
  if (!children.length) {
    children.push(new Paragraph({ children: [new TextRun({ text: plainText([]) || ' ' })] }))
  }
  const doc = new Document({
    creator: 'Flowr',
    title: opts.title || plainText(blocks.find((b) => b.type === 'heading')?.runs ?? []) || 'Document',
    styles: {
      default: {
        document: { run: { font: BODY_FONT, size: 22 }, paragraph: { spacing: { line: 276 } } },
      },
    },
    sections: [
      {
        properties: {},
        children,
      },
    ],
  })
  const buf = await Packer.toBuffer(doc)
  return Buffer.from(buf)
}

/** Default page alignment used by the title (kept here so callers don't import docx). */
export const DOCX_CENTER = AlignmentType.CENTER
