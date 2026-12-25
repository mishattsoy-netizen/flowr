import { describe, expect, it } from 'vitest'
import { stepTextLines } from './stepText'

function flat(raw: string) {
  return stepTextLines(raw).map((l) => l.tokens)
}

describe('stepTextLines (step citations: pills for Flowr items, mono paths for files)', () => {
  it('copy_asset: path becomes a mono path chip and the model-only embed line is dropped', () => {
    const raw =
      'Copied "Timothee Chalamet Cinema GIF.gif" to assets/Timothee-Chalamet-Cinema.gif (image · 2.6 MB).\nEmbed it in a note with ![caption](assets/Timothee-Chalamet-Cinema.gif).'
    const lines = flat(raw)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toEqual([
      { t: 'text', text: 'Copied "Timothee Chalamet Cinema GIF.gif" to ' },
      { t: 'path', text: 'assets/Timothee-Chalamet-Cinema.gif' },
      { t: 'text', text: ' (image · 2.6 MB).' },
    ])
  })

  it('write_file result: flowr:file pill link to a plain file renders as a mono path, not a pill', () => {
    const lines = flat('Wrote assets/documents/q3/report.pdf (41 KB).\n[report.pdf](flowr:file/assets/documents/q3/report.pdf)')
    expect(lines[1]).toEqual([{ t: 'path', text: 'assets/documents/q3/report.pdf' }])
  })

  it('native Flowr items become pills (explicit flowr: link or plain vault path)', () => {
    expect(flat('[Weekly plan](flowr:note/notes/weekly-plan.md)')[0]).toEqual([
      { t: 'ref', kind: 'note', path: 'notes/weekly-plan.md', title: 'Weekly plan' },
    ])
    expect(flat('Created notes/idea.md')[0]).toEqual([
      { t: 'text', text: 'Created ' },
      { t: 'ref', kind: 'note', path: 'notes/idea.md', title: 'idea' },
    ])
    expect(flat('Saved canvases/board.excalidraw')[0][1]).toMatchObject({ t: 'ref', kind: 'canvas' })
    expect(flat('Updated tasks/todo.md')[0][1]).toMatchObject({ t: 'ref', kind: 'task' })
    expect(flat('Wrote memories/pref.md')[0][1]).toMatchObject({ t: 'ref', kind: 'brain' })
  })

  it('absolute paths, html sources and URLs: paths are mono chips, URLs stay text', () => {
    const win = flat('Exported to C:\\Users\\misha\\report.pdf done')[0]
    expect(win[1]).toEqual({ t: 'path', text: 'C:\\Users\\misha\\report.pdf' })
    const url = flat('Fetched https://example.com/a/b.html ok')[0]
    expect(url.every((t) => t.t === 'text')).toBe(true)
    expect(url.map((t) => (t.t === 'text' ? t.text : '')).join('')).toBe('Fetched https://example.com/a/b.html ok')
  })

  it('drops leading/trailing blank lines and keeps multi-line text', () => {
    const lines = flat('\nline one\nline two\n')
    const joined = lines.map((l) => l.map((t) => (t.t === 'text' ? t.text : t.t === 'path' ? t.text : t.title)).join(''))
    expect(joined).toEqual(['line one', 'line two'])
  })
})

describe('stepTextLines: Pill label cleanup', () => {
  it('drops the internal "Pill:" label from open_in_split results', () => {
    const lines = stepTextLines('Opened document.pdf in the right side pane (the Focus tab).\nPill: [document.pdf](flowr:file/assets/documents/x/document.pdf)')
    const joined = lines.map((l) => l.tokens.map((t) => (t.t === 'text' ? t.text : t.t === 'path' ? t.text : t.title)).join(''))
    expect(joined[0]).toBe('Opened document.pdf in the right side pane (the Focus tab).')
    expect(joined[1]).toBe('assets/documents/x/document.pdf')
    expect(lines[1].tokens).toEqual([{ t: 'path', text: 'assets/documents/x/document.pdf' }])
    expect(stepTextLines('Opened x. Pill: [x](flowr:file/assets/x.pdf)')[0].tokens.some((t) => t.t === 'text' && /Pill:/.test(t.text))).toBe(false)
  })
})
