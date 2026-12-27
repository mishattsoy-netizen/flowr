import { describe, it, expect } from 'vitest'
import { PAGE_PRESETS, blankPageHtml, pageIsEmpty, pageTemplateName } from './presets'

describe('interactive page presets', () => {
  it('ships the five agreed presets', () => {
    expect(PAGE_PRESETS.map((p) => p.id)).toEqual(['dashboard', 'calendar', 'landing', 'study', 'blank'])
  })

  it('blank page is detected as empty; templates are responsive and token-styled', () => {
    expect(pageIsEmpty(blankPageHtml())).toBe(true)
    for (const preset of PAGE_PRESETS) {
      if (preset.id === 'blank') {
        expect(pageIsEmpty(preset.code)).toBe(true)
        continue
      }
      expect(pageIsEmpty(preset.code)).toBe(false)
      expect(pageTemplateName(preset.code)).toBe(preset.id)
      expect(preset.code).toContain('var(--')
      expect(preset.code).toContain('@media')
      expect(preset.code).toContain('data-theme="dark"')
      expect(preset.code).toContain('<script')
      expect(preset.code.length).toBeGreaterThan(4000)
    }
  })
})
