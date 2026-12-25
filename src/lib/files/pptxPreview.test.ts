import { describe, expect, it } from 'vitest'
import { markdownToPptx } from '@/lib/export/pptx'
import { pptxPreview, slideLinesFromXml } from './pptxPreview'

describe('pptxPreview (file viewer slide previews)', () => {
  it('reads paragraphs from slide XML runs and decodes entities', () => {
    const xml = '<a:p><a:r><a:t>Hello </a:t></a:r><a:r><a:t>world</a:t></a:r></a:p><a:p><a:r><a:t>A &amp; B &lt;ok&gt;</a:t></a:r></a:p>'
    expect(slideLinesFromXml(xml)).toEqual(['Hello world', 'A & B <ok>'])
  })

  it('turns a generated .pptx into slide previews (title + body lines)', async () => {
    const buf = await markdownToPptx('# Deck title\n\nSubtitle line\n\n## One\n\n- alpha\n- beta\n\n## Two\n\n- gamma\n')
    const slides = await pptxPreview(buf)
    expect(slides).toHaveLength(3)
    expect(slides[0]).toMatchObject({ title: 'Deck title' })
    expect(slides[0].lines).toContain('Subtitle line')
    expect(slides[1]).toMatchObject({ title: 'One' })
    expect(slides[1].lines).toEqual(['alpha', 'beta'])
    expect(slides[2]).toMatchObject({ title: 'Two', lines: ['gamma'] })
  })
})
