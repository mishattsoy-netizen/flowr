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

describe('interactive page templates — page.storage persistence', () => {
  it('every starter/preset saves single keys instead of nesting the whole store', async () => {
    const { flowrKitStarter, flowrPresetHtml } = await import('./flowrKit')
    const { PAGE_KITS, pageKitDocument } = await import('./pageKit')
    const samples: Array<[string, string]> = [
      ['flowr starter', flowrKitStarter()],
      ['dashboard', flowrPresetHtml('dashboard')],
      ['calendar', flowrPresetHtml('calendar')],
      ['landing', flowrPresetHtml('landing')],
      ['study', flowrPresetHtml('study')],
      ...PAGE_KITS.map((k) => [k.id, pageKitDocument(k.id) ?? ''] as [string, string]),
    ]
    for (const [name, html] of samples) {
      // The old pattern was store.set('<blob>', Object.assign({}, cur, patch)) after
      // store.list(), which nested the whole map under one key so reloads never restored.
      expect(html, name).not.toMatch(/store\.set\(['"][a-z]+['"],\s*Object\.assign/)
      expect(html, name).not.toMatch(/store\.list\(\)\.then\(function\s*\(cur\)/)
    }
  })

  it('starter + study preset persist a tick under its own data-k key', async () => {
    const { flowrKitStarter, flowrPresetHtml } = await import('./flowrKit')
    expect(flowrKitStarter()).toContain('store.set(k, next)')
    expect(flowrPresetHtml('study')).toContain("store.set(b.getAttribute('data-k'), n)")
  })
})
