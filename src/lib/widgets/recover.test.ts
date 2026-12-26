import { describe, it, expect } from 'vitest'
import { recoverPastedWidgets } from './recover'

const widgetJson = (extra = '') => `Here is the card:\n\n\`\`\`json\n${JSON.stringify({
  title: 'ios_weather_widget',
  surface: 'framed',
  width: 'compact',
  widget_code: '<div class="w"><span>18°</span></div>',
})}\n\`\`\`\n${extra}`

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
})
