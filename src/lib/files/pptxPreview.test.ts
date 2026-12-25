import { describe, expect, it } from 'vitest'
import { markdownToPptx } from '@/lib/export/pptx'
import { parseSlideXml, pptxPreview } from './pptxPreview'

describe('parseSlideXml (slide geometry for the viewer)', () => {
  const slideW = 9144000
  const slideH = 5143500
  const xml = [
    '<p:sld><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="1F1F1E"/></a:solidFill></p:bgPr></p:bg><p:spTree>',
    '<p:sp><p:spPr><a:xfrm><a:off x="914400" y="0"/><a:ext cx="914400" cy="514350"/></a:xfrm>',
    '<a:prstGeom prst="rect"><a:avLst></a:avLst></a:prstGeom><a:solidFill><a:srgbClr val="4DA3FF"/></a:solidFill>',
    '<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:sp>',
    '<p:sp><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4572000" cy="1028700"/></a:xfrm><a:noFill/></p:spPr>',
    '<p:txBody><a:bodyPr anchor="ctr"/><a:p><a:pPr algn="ctr"><a:buNone/></a:pPr>',
    '<a:r><a:rPr sz="3800" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>Hello </a:t></a:r>',
    '<a:r><a:rPr sz="3800"><a:t>world</a:t></a:rPr></a:r></a:p>',
    '<a:p><a:pPr><a:buChar char="&#x25CF;"/><a:spcAft><a:spcPts val="800"/></a:spcAft></a:pPr>',
    '<a:r><a:rPr sz="1600"><a:solidFill><a:srgbClr val="1F1F1E"/></a:solidFill></a:rPr><a:t>bullet line</a:t></a:r></a:p>',
    '</p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
  ].join('')
  const slide = parseSlideXml(xml, slideW, slideH)

  it('reads background and shape geometry as slide fractions', () => {
    expect(slide.background).toBe('1F1F1E')
    expect(slide.shapes).toHaveLength(2)
    expect(slide.shapes[0]).toMatchObject({ x: 0.1, y: 0, w: 0.1, h: 0.1, fill: '4DA3FF', shape: 'rect' })
    expect(slide.shapes[0].paragraphs).toBeUndefined()
    expect(slide.shapes[1].fill).toBeUndefined()
    expect(slide.shapes[1].anchor).toBe('ctr')
  })

  it('reads runs (size, bold, color), alignment and bullets', () => {
    const paras = slide.shapes[1].paragraphs ?? []
    expect(paras).toHaveLength(2)
    expect(paras[0].align).toBe('ctr')
    expect(paras[0].runs).toEqual([
      { text: 'Hello ', size: 38, bold: true, color: 'FFFFFF' },
      { text: 'world', size: 38 },
    ])
    expect(paras[1].bullet).toBe('●')
    expect(paras[1].spaceAfter).toBe(8)
    expect(paras[1].runs[0]).toMatchObject({ text: 'bullet line', size: 16, color: '1F1F1E' })
  })

  it('keeps fallback title/lines text', () => {
    expect(slide.title).toBe('Hello world')
    expect(slide.lines).toEqual(['bullet line'])
  })
})

describe('pptxPreview on a generated deck', () => {
  it('returns slide size and real slide shapes (title slide dark, accent bar, bullets)', async () => {
    const buf = await markdownToPptx('# Deck title\n\nSubtitle line\n\n## One\n\n- alpha\n- beta\n\n## Two\n\n- gamma\n')
    const doc = await pptxPreview(buf)
    expect(doc.width).toBeGreaterThan(0)
    expect(doc.height).toBeGreaterThan(0)
    expect(doc.slides).toHaveLength(3)
    expect(doc.slides[0].background).toBe('1F1F1E')
    const accent = doc.slides[0].shapes.find((s) => s.fill === '4DA3FF')
    expect(accent).toBeTruthy()
    const titleShape = doc.slides[0].shapes.find((s) => (s.paragraphs ?? []).some((p) => p.runs.some((r) => r.text === 'Deck title')))
    expect(titleShape).toBeTruthy()
    expect(titleShape?.paragraphs?.[0].runs[0]).toMatchObject({ size: 38, bold: true, color: 'FFFFFF' })
    expect(doc.slides[1].background).toBe('FBFAF7')
    expect(doc.slides[1].title).toBe('One')
    const bullets = doc.slides[1].shapes.flatMap((s) => s.paragraphs ?? []).filter((p) => p.bullet)
    expect(bullets.map((p) => p.runs.map((r) => r.text).join(''))).toEqual(['alpha', 'beta'])
    expect(doc.slides[2].title).toBe('Two')
  })
})
