import JSZip from 'jszip'

/** Slide previews for a .pptx in the file viewer — read-only text extraction from the slide XML. */

export interface PptxSlidePreview {
  title: string
  lines: string[]
}

const MAX_SLIDES = 80

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

/** Text lines of one slide XML: one entry per paragraph, runs joined. */
export function slideLinesFromXml(xml: string): string[] {
  const out: string[] = []
  for (const para of xml.split(/<a:p[ >]/).slice(1)) {
    const texts: string[] = []
    const re = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g
    let m: RegExpExecArray | null
    while ((m = re.exec(para)) !== null) texts.push(decodeXml(m[1]))
    const line = texts.join('').replace(/\s+/g, ' ').trim()
    if (line) out.push(line.slice(0, 400))
  }
  return out
}

/** Parse a .pptx buffer into slide previews (title = first paragraph, rest = body lines). */
export async function pptxPreview(buffer: Buffer): Promise<PptxSlidePreview[]> {
  const zip = await JSZip.loadAsync(buffer)
  const names = Object.keys(zip.files)
    .map((n) => ({ n, m: /^ppt\/slides\/slide(\d+)\.xml$/.exec(n) }))
    .filter((x): x is { n: string; m: RegExpExecArray } => !!x.m)
    .sort((a, b) => Number(a.m[1]) - Number(b.m[1]))
    .slice(0, MAX_SLIDES)
  const slides: PptxSlidePreview[] = []
  for (const { n } of names) {
    const file = zip.file(n)
    if (!file) continue
    const xml = await file.async('string')
    const lines = slideLinesFromXml(xml)
    slides.push({ title: lines[0] ?? '', lines: lines.slice(1) })
  }
  return slides
}
