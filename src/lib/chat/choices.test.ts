import { describe, it, expect } from 'vitest'
import { normalizeChoicesInput, parseChoicesPayload, latestChoices, formatChoicesFollowUp } from './toolCards'

describe('present_choices payloads', () => {
  it('normalizes single/multi options with previews and rejects invalid input', () => {
    const ok = normalizeChoicesInput({
      title: 'Pick a layout',
      mode: 'multi',
      submit_label: 'Use these',
      options: [
        { id: 'clean', title: 'Clean dashboard', description: 'KPIs first', preview: { widget_code: '<div class="x">1</div>', surface: 'framed' } },
        { id: 'bold', title: 'Bold hero', preview: { widget_code: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>' } },
      ],
    })
    expect(ok.ok).toBe(true)
    if (!ok.ok) return
    expect(ok.payload.mode).toBe('multi')
    expect(ok.payload.submitLabel).toBe('Use these')
    expect(ok.payload.options).toHaveLength(2)
    expect(ok.payload.options[0].preview?.widget_code).toContain('class="x"')
    expect(ok.payload.options[1].preview?.surface).toBe('framed')
    expect(normalizeChoicesInput({ title: 'x', options: [] }).ok).toBe(false)
    expect(normalizeChoicesInput({ title: 'x', options: [{ id: 'a' }] }).ok).toBe(false)
  })

  it('round-trips through the tool detail and builds one follow-up prompt', () => {
    const r = normalizeChoicesInput({ title: 'Layout', options: [{ id: 'a', title: 'Alpha' }, { id: 'b', title: 'Beta', description: 'two col' }] })
    if (!r.ok) throw new Error('bad')
    const parsed = parseChoicesPayload(JSON.stringify(r.payload))
    expect(parsed?.id).toBe(r.payload.id)
    expect(parsed?.mode).toBe('single')
    const latest = latestChoices([{ name: 'render_widget', detail: '{}' }, { name: 'present_choices', detail: JSON.stringify(r.payload) }])
    expect(latest?.id).toBe(r.payload.id)
    const prompt = formatChoicesFollowUp(parsed!, [parsed!.options[1]], 'make it green')
    expect(prompt).toContain('My choice from "Layout"')
    expect(prompt).toContain('Beta (id: b) — two col')
    expect(prompt).toContain('Note: make it green')
  })
})
