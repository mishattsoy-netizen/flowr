import PptxGenJS from 'pptxgenjs'
import { parseMarkdown, plainText, type InlineRun, type MdBlock } from './markdown'

/**
 * Native PowerPoint export (no installs): Markdown → .pptx via the bundled `pptxgenjs` library.
 * Conventions: the first "# " heading becomes the title slide (with any following paragraph as
 * subtitle); every "## " heading starts a slide; "- " items become bullets; paragraphs become
 * bullet-less lines; tables become rows of text.
 */

interface SlideSpec {
  title: string
  subtitle?: string
  bullets: string[]
  plain: string[]
}

const INK = '1F1F1E'
const MUTED = '6B6B68'
const ACCENT = '4DA3FF'
const PAPER = 'FBFAF7'

function text(runs: InlineRun[]): string {
  return plainText(runs).trim()
}

export function markdownToSlideSpecs(md: string, fallbackTitle = 'Slides'): SlideSpec[] {
  const blocks = parseMarkdown(md)
  const slides: SlideSpec[] = []
  let titleSlide: SlideSpec | null = null
  let current: SlideSpec | null = null
  let seenH1 = false

  const pushText = (line: string, bullet: boolean) => {
    if (!current) {
      if (!titleSlide) {
        titleSlide = { title: fallbackTitle, bullets: [], plain: [] }
      }
      if (line && !titleSlide.subtitle) titleSlide.subtitle = line
      else if (line) (bullet ? titleSlide.bullets : titleSlide.plain).push(line)
      return
    }
    if (line) (bullet ? current.bullets : current.plain).push(line)
  }

  for (const b of blocks) {
    if (b.type === 'heading') {
      const t = text(b.runs)
      if (b.level === 1 && !seenH1 && !slides.length && !current) {
        seenH1 = true
        titleSlide = { title: t, bullets: [], plain: [] }
        continue
      }
      current = { title: t, bullets: [], plain: [] }
      slides.push(current)
      continue
    }
    if (b.type === 'bullet') {
      for (const it of b.items) pushText(text(it), true)
      continue
    }
    if (b.type === 'ordered') {
      b.items.forEach((it, i) => pushText(`${i + 1}. ${text(it)}`, true))
      continue
    }
    if (b.type === 'paragraph' || b.type === 'quote') {
      pushText(text(b.runs), false)
      continue
    }
    if (b.type === 'code') {
      for (const line of b.text.split('\n')) pushText(line, false)
      continue
    }
    if (b.type === 'table') {
      const row = (cells: InlineRun[][]) => cells.map((c) => text(c)).join('  ·  ')
      pushText(row(b.header), true)
      for (const r of b.rows) pushText(row(r), false)
      continue
    }
  }

  if (titleSlide) slides.unshift(titleSlide)
  if (!slides.length) slides.push({ title: fallbackTitle, bullets: [], plain: [] })
  return slides
}

/** Markdown → .pptx buffer. */
export async function markdownToPptx(md: string, opts: { title?: string } = {}): Promise<Buffer> {
  const specs = markdownToSlideSpecs(md, opts.title || 'Slides')
  const pptx = new PptxGenJS()
  pptx.layout = 'LAYOUT_16x9'
  pptx.author = 'Flowr'
  pptx.title = specs[0]?.title || opts.title || 'Slides'

  specs.forEach((spec, idx) => {
    const slide = pptx.addSlide()
    if (idx === 0) {
      slide.background = { color: INK }
      slide.addShape('rect', { x: 0.7, y: 2.55, w: 0.9, h: 0.06, fill: { color: ACCENT }, line: { color: ACCENT } })
      slide.addText(spec.title || 'Slides', {
        x: 0.7,
        y: 1.35,
        w: 8.6,
        h: 1.1,
        fontSize: 38,
        bold: true,
        color: 'FFFFFF',
        fontFace: 'Segoe UI',
        valign: 'bottom',
      })
      const sub = spec.subtitle || spec.plain[0] || ''
      if (sub) {
        slide.addText(sub, {
          x: 0.7,
          y: 2.85,
          w: 8.6,
          h: 0.9,
          fontSize: 18,
          color: 'C9C7C2',
          fontFace: 'Segoe UI',
        })
      }
      return
    }
    slide.background = { color: PAPER }
    slide.addShape('rect', { x: 0.55, y: 0.5, w: 0.07, h: 0.62, fill: { color: ACCENT }, line: { color: ACCENT } })
    slide.addText(spec.title, {
      x: 0.78,
      y: 0.4,
      w: 8.7,
      h: 0.82,
      fontSize: 26,
      bold: true,
      color: INK,
      fontFace: 'Segoe UI',
      valign: 'middle',
    })
    const rows: PptxGenJS.TextProps[] = []
    for (const line of spec.plain) {
      rows.push({ text: line, options: { breakLine: true, bullet: false, fontSize: 16, color: MUTED } })
    }
    for (const line of spec.bullets) {
      rows.push({ text: line, options: { breakLine: true, bullet: { code: '25CF' }, fontSize: 16, color: INK } })
    }
    if (rows.length) {
      slide.addText(rows, {
        x: 0.78,
        y: 1.4,
        w: 8.7,
        h: 3.8,
        fontFace: 'Segoe UI',
        valign: 'top',
        paraSpaceAfter: 8,
      })
    }
  })

  const out = (await pptx.write({ outputType: 'nodebuffer' })) as Buffer | ArrayBuffer | Uint8Array
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer)
}
