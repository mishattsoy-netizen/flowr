import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { RoutinesPage } from './RoutinesPage'

describe('RoutinesPage', () => {
  it('renders the page header, search field and blue New routine button', () => {
    const html = renderToStaticMarkup(<RoutinesPage />)
    expect(html).toContain('>Routines<')
    expect(html).toContain('Scheduled prompts Flowr runs on its own')
    expect(html).toContain('aria-label="Search routines"')
    expect(html).toContain('New routine')
  })

  it('shows a skeleton (never Loading… text) when there is no cached list', () => {
    const html = renderToStaticMarkup(<RoutinesPage />)
    expect(html).not.toContain('Loading routines…')
    expect(html).toContain('skeleton-shimmer-container')
  })
})
