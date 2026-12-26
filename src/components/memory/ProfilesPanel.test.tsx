import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ProfilesPanel } from './ProfilesPanel'

describe('ProfilesPanel', () => {
  it('renders with no props: heading, count caption, search and skeleton loading state', () => {
    const html = renderToStaticMarkup(<ProfilesPanel />)
    expect(html).toContain('>Profiles<')
    expect(html).toContain('context for ongoing projects')
    expect(html).toContain('aria-label="Search profiles"')
    expect(html).not.toContain('Loading profiles…')
    expect(html).toContain('skeleton-shimmer-container')
  })

  it('renders no cards or popups until profiles load', () => {
    const html = renderToStaticMarkup(<ProfilesPanel />)
    expect(html).not.toContain('Remove profile')
    expect(html).not.toContain('role="dialog"')
  })
})
