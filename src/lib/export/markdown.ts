/**
 * Minimal Markdown reader for native document export (Slice 5m.7c/export, 2026-12-25).
 * Handles the subset the agent writes: H1–H3, paragraphs, bullet/ordered lists, blockquotes,
 * fenced code, pipe tables, rules and inline **bold** / *italic* / `code` / [links](url).
 * Pure — no I/O, no dependencies.
 */

export interface InlineRun {
  text: string
  bold?: boolean
  italic?: boolean
  code?: boolean
}

export type MdBlock =
  | { type: 'heading'; level: 1 | 2 | 3; runs: InlineRun[] }
  | { type: 'paragraph'; runs: InlineRun[] }
  | { type: 'bullet'; items: InlineRun[][] }
  | { type: 'ordered'; items: InlineRun[][] }
  | { type: 'quote'; runs: InlineRun[] }
  | { type: 'code'; lang: string; text: string }
  | { type: 'table'; header: InlineRun[][]; rows: InlineRun[][][] }
  | { type: 'hr' }

/** Inline Markdown → runs (bold, italic, inline code, links become "label (url)"). */
export function parseInline(text: string): InlineRun[] {
  const runs: InlineRun[] = []
  let i = 0
  let buf = ''
  const flush = () => {
    if (buf) {
      runs.push({ text: buf })
      buf = ''
    }
  }
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length) {
      buf += text[i + 1]
      i += 2
      continue
    }
    if (ch === '`') {
      const end = text.indexOf('`', i + 1)
      if (end > i + 1) {
        flush()
        runs.push({ text: text.slice(i + 1, end), code: true })
        i = end + 1
        continue
      }
    }
    if (text.startsWith('**', i) || text.startsWith('__', i)) {
      const marker = text.slice(i, i + 2)
      const end = text.indexOf(marker, i + 2)
      if (end > i + 2) {
        flush()
        for (const inner of parseInline(text.slice(i + 2, end))) runs.push({ ...inner, bold: true })
        i = end + 2
        continue
      }
    }
    if (ch === '*' || (ch === '_' && (i === 0 || /\s|[([{]/.test(text[i - 1])))) {
      const end = text.indexOf(ch, i + 1)
      if (end > i + 1) {
        flush()
        for (const inner of parseInline(text.slice(i + 1, end))) runs.push({ ...inner, italic: true })
        i = end + 1
        continue
      }
    }
    if (ch === '[') {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(text.slice(i))
      if (m) {
        flush()
        const label = m[1]
        const url = m[2]
        runs.push({ text: url && url !== label && !url.startsWith('flowr:') && !url.startsWith('#') ? `${label} (${url})` : label })
        i += m[0].length
        continue
      }
    }
    buf += ch
    i++
  }
  flush()
  return runs
}

export function plainText(runs: InlineRun[]): string {
  return runs.map((r) => r.text).join('')
}

function splitRow(line: string): string[] {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return t.split('|').map((c) => c.trim())
}

const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/

/** Parse Markdown into blocks (never throws; unknown lines become paragraphs). */
export function parseMarkdown(md: string): MdBlock[] {
  const lines = (md || '').replace(/\r\n/g, '\n').split('\n')
  const blocks: MdBlock[] = []
  let para: string[] = []
  const flushPara = () => {
    if (!para.length) return
    blocks.push({ type: 'paragraph', runs: parseInline(para.join(' ')) })
    para = []
  }

  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      flushPara()
      i++
      continue
    }

    // Fenced code
    const fence = /^```\s*([\w-]*)/.exec(trimmed)
    if (fence) {
      flushPara()
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        body.push(lines[i])
        i++
      }
      i++ // closing fence
      blocks.push({ type: 'code', lang: fence[1] || '', text: body.join('\n') })
      continue
    }

    // Headings
    const h = /^(#{1,6})\s+(.*)$/.exec(trimmed)
    if (h) {
      flushPara()
      const level = Math.min(3, h[1].length) as 1 | 2 | 3
      blocks.push({ type: 'heading', level, runs: parseInline(h[2].replace(/\s+#+\s*$/, '')) })
      i++
      continue
    }

    // Horizontal rule
    if (/^([-*_])\s*\1\s*\1[\s\-*_]*$/.test(trimmed)) {
      flushPara()
      blocks.push({ type: 'hr' })
      i++
      continue
    }

    // Table: header row + separator row
    if (trimmed.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      flushPara()
      const header = splitRow(trimmed).map((c) => parseInline(c))
      i += 2
      const rows: InlineRun[][][] = []
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(splitRow(lines[i]).map((c) => parseInline(c)))
        i++
      }
      blocks.push({ type: 'table', header, rows })
      continue
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      flushPara()
      const parts: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        parts.push(lines[i].trim().replace(/^>\s?/, ''))
        i++
      }
      blocks.push({ type: 'quote', runs: parseInline(parts.join(' ')) })
      continue
    }

    // Bullet list
    if (/^[-*+]\s+/.test(trimmed)) {
      flushPara()
      const items: InlineRun[][] = []
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(parseInline(lines[i].replace(/^\s*[-*+]\s+/, '')))
        i++
      }
      blocks.push({ type: 'bullet', items })
      continue
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      flushPara()
      const items: InlineRun[][] = []
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(parseInline(lines[i].replace(/^\s*\d+[.)]\s+/, '')))
        i++
      }
      blocks.push({ type: 'ordered', items })
      continue
    }

    para.push(trimmed)
    i++
  }
  flushPara()
  return blocks
}
