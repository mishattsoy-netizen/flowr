import { describe, it, expect } from 'vitest'
import { recoverPastedWidgets, recoverPastedPageEdit } from './recover'

const widgetJson = (extra = '') => `Here is the card:

\`\`\`json
${JSON.stringify({
  title: 'ios_weather_widget',
  surface: 'framed',
  width: 'compact',
  widget_code: '<div class="w"><span>18°</span></div>',
})}
\`\`\`
${extra}`

describe('recoverPastedWidgets', () => {
  it('turns a pasted render_widget JSON block into a widget and strips the block', () => {
    const r = recoverPastedWidgets(widgetJson())
    expect(r.text).toBe('Here is the card:')
    expect(r.widgets).toHaveLength(1)
    expect(r.widgets[0]).toMatchObject({ title: 'ios_weather_widget', surface: 'framed', width: 'compact' })
    expect(r.widgets[0].code).toContain('18°')
  })

  it('leaves normal JSON / code blocks untouched', () => {
    const plain = 'Result:\n```json\n{"ok":true,"items":[1,2]}\n```'
    expect(recoverPastedWidgets(plain)).toEqual({ text: plain, widgets: [] })
    const unrelated = '```json\n{"title":"x","widget_code":"<div>x</div>","other":1}\n```'
    expect(recoverPastedWidgets(unrelated).widgets).toHaveLength(0)
    const notHtml = '```json\n{"title":"x","widget_code":"hello world"}\n```'
    expect(recoverPastedWidgets(notHtml).widgets).toHaveLength(0)
  })

  it('recovers SVG bare widgets with inferred surface', () => {
    const svg = '```json\n' + JSON.stringify({ title: 'diagram', widget_code: '<svg viewBox="0 0 10 10"><rect width="5" height="5"/></svg>' }) + '\n```'
    const r = recoverPastedWidgets(svg)
    expect(r.widgets).toHaveLength(1)
    expect(r.widgets[0].surface).toBe('bare')
  })

  it('extracts a fenced XML <call:render_widget> block (Gemini 3.5 failure)', () => {
    const xml = [
      'Here you go:',
      '',
      '```xml',
      '<call:render_widget title="detox_tracker" surface="framed" width="wide" widget_code="<div style=&quot;color:var(--text-primary)&quot;><svg><rect width=&quot;10&quot; height=&quot;10&quot;/></svg></div>" />',
      '```',
    ].join('\n')
    const r = recoverPastedWidgets(xml)
    expect(r.widgets).toHaveLength(1)
    expect(r.widgets[0].title).toBe('detox_tracker')
    expect(r.widgets[0].surface).toBe('framed')
    expect(r.widgets[0].code).toContain('color:var(--text-primary)')
    expect(r.text).toBe('Here you go:')
  })
})

describe('recoverPastedPageEdit', () => {
  it('recovers a fenced update_page JSON edit (id + edits, no widget keys)', () => {
    const md = 'All set!\n\n```json\n' + JSON.stringify({ id: 'p_5bd54c61', edits: [{ find: '<h1>A</h1>', replace: '<h1>B</h1>' }] }) + '\n```'
    const r = recoverPastedPageEdit(md)
    expect(r.edit?.id).toBe('p_5bd54c61')
    expect(r.edit?.edits?.[0]).toEqual({ find: '<h1>A</h1>', replace: '<h1>B</h1>' })
    expect(r.text).toBe('All set!')
  })

  it('ignores unrelated JSON blocks and widget JSON', () => {
    const cfg = '```json\n{"id":"settings","edits":[{"find":"a","replace":"b"}]}\n```'
    expect(recoverPastedPageEdit(cfg).edit).toBeNull()
    const widgetOnly = '```json\n' + JSON.stringify({ id: 'p_12345678', edits: [{ find: 'x', replace: 'y' }] }) + '\n```'
    expect(recoverPastedWidgets(widgetOnly).widgets).toHaveLength(0)
  })
})
