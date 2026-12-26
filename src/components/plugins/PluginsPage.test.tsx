import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CARD_GRID, PluginsPage } from './PluginsPage'

function render() {
  return renderToStaticMarkup(<PluginsPage />)
}

describe('PluginsPage', () => {
  it('shows Connectors, Skills and Design tabs only — no All, no Profiles', () => {
    const html = render()
    expect(html).toContain('Connectors')
    expect(html).toContain('Skills')
    expect(html).toContain('Design')
    expect(html).not.toContain('>All<')
    expect(html).not.toContain('>Profiles<')
    // Tab order: Connectors comes first, then Skills, then Design.
    const connectors = html.indexOf('>Connectors<')
    const skills = html.indexOf('>Skills<')
    const design = html.indexOf('>Design<')
    expect(connectors).toBeGreaterThan(-1)
    expect(connectors).toBeLessThan(skills)
    expect(skills).toBeLessThan(design)
  })

  it('opens on the Connectors tab (live Telegram + routines panel)', () => {
    const html = render()
    // Connectors is now the live runtime panel (ConnectorsPanel loads /api/connectors on mount).
    expect(html).toContain('Loading connectors…')
    expect(html).not.toContain('Popular connectors')
    // Skills and Design sections are gated behind their own tabs.
    expect(html).not.toContain('Loading skills…')
    expect(html).not.toContain('Loading design systems…')
  })

  it('keeps the shared 3-column card grid for skills/design', () => {
    expect(CARD_GRID).toBe('grid grid-cols-3 gap-3')
  })

  it('has no profile-related UI left on the page', () => {
    const html = render()
    expect(html).not.toContain('context for ongoing projects')
    expect(html).not.toContain('Search profiles')
  })
})
