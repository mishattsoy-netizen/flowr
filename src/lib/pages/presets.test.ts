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
      expect(preset.code).toContain('class="flowr-page')
      expect(preset.code).toContain('var(--surface)')
      expect(preset.code).toContain('@media (max-width: 640px)')
      expect(preset.code).not.toMatch(/#[0-9a-fA-F]{3,6}\b/) // tokens only, no raw hex
    }
  })
})
