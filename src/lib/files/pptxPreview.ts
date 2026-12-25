import JSZip from 'jszip'

/**
 * Slide geometry for the pane's presentation preview (2026-12-25): reads the slide XML of a .pptx
 * (shape positions in EMU, fills, text runs with size/bold/color, bullets, alignment) so the viewer
 * can draw real slide canvases instead of a text list. Read-only, no installs, no external renderer.
 */

export interface PptxRun {
  text: string
  /** Font size in points (as stored in the file). */
  size?: number
  bold?: boolean
  italic?: boolean
  /** 6-digit hex color without '#'. */
  color?: string
}

export interface PptxParagraph {
  runs: PptxRun[]
  bullet?: string
  align?: 'l' | 'ctr' | 'r'
  /** Space after the paragraph in points. */
  spaceAfter?: number
}

export interface PptxShape {
  /** Fractions of the slide (0..1). */
  x: number
  y: number
  w: number
  h: number
  /** 6-digit hex fill, undefined for no fill. */
  fill?: string
  /** Preset geometry name (rect, roundRect, ellipse, line, …). */
  shape?: string
  paragraphs?: PptxParagraph[]
  anchor?: 't' | 'ctr' | 'b'
}

export interface PptxSlide {
  background?: string
  shapes: PptxShape[]
  /** First text of the slide (fallback title). */
  title: string
  /** Remaining text lines (fallback body). */
  lines: string[]
}

export interface PptxDoc {
  /** Slide size in EMU. */
  width: number
  height: number
  slides: PptxSlide[]
}

const MAX_SLIDES = 80
const MAX_SHAPES_PER_SLIDE = 150

const SCHEME_COLORS: Record<string, string> = {
  tx1: '000000', bg1: 'FFFFFF', tx2: '44546A', bg2: 'E7E6E6', dk1: '000000', lt1: 'FFFFFF',
  dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5',
  accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1',
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
}

/** Fill color from a fragment: srgbClr, or a schemeClr mapped to its common hex value. */
function fillFrom(xml: string): string | undefined {
  if (!xml || /<a:noFill\s*\/>/.test(xml)) return undefined
  const srgb = /<a:srgbClr\s+val="([0-9A-Fa-f]{6})"/.exec(xml)
  if (srgb) return srgb[1].toUpperCase()
  const scheme = /<a:schemeClr\s+val="([a-zA-Z0-9]+)"/.exec(xml)
  if (scheme) return SCHEME_COLORS[scheme[1]] ?? '888888'
  return undefined
}

function parseParagraphs(txBody: string): PptxParagraph[] {
  const out: PptxParagraph[] = []
  const paraRe = /<a:p>([\s\S]*?)<\/a:p>/g
  let pm: RegExpExecArray | null
  while ((pm = paraRe.exec(txBody)) !== null) {
    const p = pm[1]
    const pPr = /<a:pPr([^>]*)>([\s\S]*?)<\/a:pPr>/.exec(p)
    const pPrAttrs = pPr ? pPr[1] : ''
    const pPrBody = pPr ? pPr[2] : ''
    const alignRaw = /\balgn="(l|ctr|r|just)"/.exec(pPrAttrs)?.[1]
    const align: PptxParagraph['align'] = alignRaw === 'ctr' ? 'ctr' : alignRaw === 'r' ? 'r' : alignRaw ? 'l' : undefined
    let bullet: string | undefined
    if (/<a:buNone\b/.test(pPrBody)) bullet = undefined
    else if (/<a:buAutoNum\b/.test(pPrBody)) bullet = '•'
    else {
      const buChar = /<a:buChar\s+char="([^"]*)"/.exec(pPrBody)
      if (buChar) bullet = decodeXml(buChar[1]) || '•'
    }
    const spaceAfter = /<a:spcAft>[\s\S]*?<a:spcPts\s+val="(\d+)"/.exec(pPrBody)?.[1]
    const runs: PptxRun[] = []
    const tokenRe = /<a:r>([\s\S]*?)<\/a:r>|<a:br[^>]*\/>/g
    let rm: RegExpExecArray | null
    while ((rm = tokenRe.exec(p)) !== null) {
      if (!rm[1]) {
        runs.push({ text: '\n' })
        continue
      }
      const r = rm[1]
      const rPrBlock = /<a:rPr([^>]*?)(?:\/>|>([\s\S]*?)<\/a:rPr>)/.exec(r)
      const attrs = rPrBlock ? rPrBlock[1] : ''
      const body = rPrBlock && rPrBlock[2] ? rPrBlock[2] : ''
      const sz = /\bsz="(\d+)"/.exec(attrs)?.[1]
      const t = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/.exec(r)
      const text = t ? decodeXml(t[1]) : ''
      if (!text) continue
      runs.push({
        text,
        ...(sz ? { size: Number(sz) / 100 } : {}),
        ...(/\bb="1"/.test(attrs) ? { bold: true } : {}),
        ...(/\bi="1"/.test(attrs) ? { italic: true } : {}),
        ...(fillFrom(body) ? { color: fillFrom(body) } : {}),
      })
    }
    if (!runs.length) continue
    out.push({
      runs,
      ...(bullet !== undefined ? { bullet } : {}),
      ...(align ? { align } : {}),
      ...(spaceAfter ? { spaceAfter: Number(spaceAfter) / 100 } : {}),
    })
  }
  return out
}

export function parseSlideXml(xml: string, slideW: number, slideH: number): PptxSlide {
  const bgBlock = /<p:bg>([\s\S]*?)<\/p:bg>/.exec(xml)?.[1] ?? ''
  const background = fillFrom(bgBlock)
  const shapes: PptxShape[] = []
  const spRe = /<p:sp>([\s\S]*?)<\/p:sp>/g
  let m: RegExpExecArray | null
  while ((m = spRe.exec(xml)) !== null && shapes.length < MAX_SHAPES_PER_SLIDE) {
    const sp = m[1]
    const off = /<a:off\s+x="(-?\d+)"\s+y="(-?\d+)"\s*\/>/.exec(sp)
    const ext = /<a:ext\s+cx="(\d+)"\s+cy="(\d+)"\s*\/>/.exec(sp)
    if (!off || !ext) continue
    const x = Number(off[1]) / slideW
    const y = Number(off[2]) / slideH
    const w = Number(ext[1]) / slideW
    const h = Number(ext[2]) / slideH
    if (w <= 0 || h <= 0) continue
    const shape = /<a:prstGeom\s+prst="([^"]+)"/.exec(sp)?.[1]
    const spPr = /<p:spPr>([\s\S]*?)<\/p:spPr>/.exec(sp)?.[1] ?? ''
    // The shape's own fill lives in spPr before the <a:ln> outline block.
    const spPrFillPart = spPr.replace(/<a:ln[\s>][\s\S]*?<\/a:ln>|<a:ln\s*\/>/g, '')
    const fill = fillFrom(spPrFillPart)
    const txBody = /<p:txBody>([\s\S]*?)<\/p:txBody>/.exec(sp)?.[1]
    const anchorRaw = txBody ? /<a:bodyPr[^>]*\banchor="(t|ctr|b)"/.exec(txBody)?.[1] : undefined
    const paragraphs = txBody ? parseParagraphs(txBody) : []
    shapes.push({
      x, y, w, h,
      ...(fill ? { fill } : {}),
      ...(shape ? { shape } : {}),
      ...(paragraphs.length ? { paragraphs } : {}),
      ...(anchorRaw === 'ctr' || anchorRaw === 'b' ? { anchor: anchorRaw } : {}),
    })
  }
  const texts: string[] = []
  for (const s of shapes) {
    for (const p of s.paragraphs ?? []) {
      const line = p.runs.map((r) => r.text).join('').replace(/\s+/g, ' ').trim()
      if (line) texts.push(line)
    }
  }
  return {
    ...(background ? { background } : {}),
    shapes,
    title: texts[0] ?? '',
    lines: texts.slice(1),
  }
}

/** Order slides by presentation.xml sldIdLst when available, else numeric file order. */
async function orderedSlideNames(zip: JSZip): Promise<string[]> {
  const pres = zip.file('ppt/presentation.xml')
  const rels = zip.file('ppt/_rels/presentation.xml.rels')
  if (pres && rels) {
    const presXml = await pres.async('string')
    const relsXml = await rels.async('string')
    const targetById = new Map<string, string>()
    const relRe = /<Relationship\s+[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g
    let rm: RegExpExecArray | null
    while ((rm = relRe.exec(relsXml)) !== null) {
      if (/slide\d+\.xml$/i.test(rm[2])) targetById.set(rm[1], rm[2].replace(/^\.?\//, '').replace(/^slides\//, 'slides/'))
    }
    const order: string[] = []
    const idRe = /<p:sldId\s+[^>]*r:id="([^"]+)"/g
    let im: RegExpExecArray | null
    while ((im = idRe.exec(presXml)) !== null) {
      const target = targetById.get(im[1])
      if (target) order.push(target.startsWith('ppt/') ? target : `ppt/${target}`)
    }
    const existing = order.filter((n) => !!zip.file(n))
    if (existing.length) return existing.slice(0, MAX_SLIDES)
  }
  return Object.keys(zip.files)
    .map((n) => ({ n, m: /^ppt\/slides\/slide(\d+)\.xml$/.exec(n) }))
    .filter((x): x is { n: string; m: RegExpExecArray } => !!x.m)
    .sort((a, b) => Number(a.m[1]) - Number(b.m[1]))
    .map((x) => x.n)
    .slice(0, MAX_SLIDES)
}

/** Parse a .pptx buffer into slide geometry for the viewer. */
export async function pptxPreview(buffer: Buffer): Promise<PptxDoc> {
  const zip = await JSZip.loadAsync(buffer)
  const presXml = (await zip.file('ppt/presentation.xml')?.async('string')) ?? ''
  const sz = /<p:sldSz\s+cx="(\d+)"\s+cy="(\d+)"/.exec(presXml)
  const width = sz ? Number(sz[1]) : 9_144_000
  const height = sz ? Number(sz[2]) : 5_143_500
  const slides: PptxSlide[] = []
  for (const name of await orderedSlideNames(zip)) {
    const file = zip.file(name)
    if (!file) continue
    const xml = await file.async('string')
    slides.push(parseSlideXml(xml, width, height))
  }
  return { width, height, slides }
}
