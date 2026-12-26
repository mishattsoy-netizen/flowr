import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CARD_GRID, PluginsPage } from './PluginsPage'

function render() {
  return renderToStaticMarkup(<PluginsPage />)
}

describe('PluginsPage', () => {
  it('shows the Connectors and Skills tabs only — no Design, no All, no Profiles', () => {
    const html = render()
    expect(html).toContain('Connectors')
    expect(html).toContain('Skills')
    expect(html).not.toContain('>Design<')
    expect(html).not.toContain('Design systems')
    expect(html).not.toContain('>All<')
    expect(html).not.toContain('>Profiles<')
    // Tab order: Connectors comes first, then Skills.
    const connectors = html.indexOf('>Connectors<')
    const skills = html.indexOf('>Skills<')
    expect(connectors).toBeGreaterThan(-1)
    expect(skills).toBeGreaterThan(-1)
    expect(connectors).toBeLessThan(skills)
  })

  it('opens on the Connectors tab with the catalog card grid', () => {
    const html = render()
    expect(html).toContain('Popular connectors')
    expect(html).toContain(`class="${CARD_GRID}"`)
    expect(html).toContain('Telegram')
    // Skills and design management are gated behind their own views (designs live on Memory).
    expect(html).not.toContain('Loading skills…')
    expect(html).not.toContain('Loading design systems')
  })

  it('keeps design-system management off the page', () => {
    const html = render()
    expect(html).not.toContain('Set default')
    expect(html).not.toContain('Default for new work')
    expect(html).not.toContain('From library')
    expect(html).not.toContain('Remove design system')
    expect(html).not.toContain('Search skills, design')
  })

  it('keeps the shared 3-column card grid', () => {
    expect(CARD_GRID).toBe('grid grid-cols-3 gap-3')
  })

  it('has no profile-related UI left on the page', () => {
    const html = render()
    expect(html).not.toContain('context for ongoing projects')
    expect(html).not.toContain('Search profiles')
  })
})
