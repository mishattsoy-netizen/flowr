import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { DESIGN_CARD_GRID, DesignsPanel, InstalledDesignCard, LibraryDesignCard } from './DesignsPanel'
import type { DesignLibraryInfo, DesignSystemInfo } from '@/data/vaultClient'

function system(over: Partial<DesignSystemInfo> = {}): DesignSystemInfo {
  return {
    slug: 'flowr',
    name: 'Flowr',
    description: 'Light mono house style.',
    tags: ['light', 'mono'],
    source: 'bundled',
    isDefault: false,
    files: ['DESIGN.md', 'tokens.json', 'tokens.css', 'preview.html'],
    path: 'design/flowr',
    ...over,
  }
}

function libraryItem(over: Partial<DesignLibraryInfo> = {}): DesignLibraryInfo {
  return {
    slug: 'ledger',
    name: 'Ledger',
    description: 'Bookkeeping style.',
    tags: ['finance'],
    default: false,
    installed: false,
    ...over,
  }
}

describe('DesignsPanel', () => {
  it('renders the design manager heading and loading cards on first paint', () => {
    const html = renderToStaticMarkup(<DesignsPanel />)
    expect(html).toContain('Design systems')
    expect(html).toContain('aria-label="Loading design systems"')
    expect(html).not.toContain('Plugins → Design')
    expect(html).not.toContain('Loading design systems…')
  })

  it('uses the 2-column card grid for design cards', () => {
    expect(DESIGN_CARD_GRID).toBe('grid grid-cols-2 gap-3')
  })
})

describe('InstalledDesignCard', () => {
  const noop = () => {}

  it('offers Set default and Remove on a non-default system', () => {
    const html = renderToStaticMarkup(
      <InstalledDesignCard system={system()} busy={false} pending={null} onSetDefault={noop} onRemove={noop} />,
    )
    expect(html).toContain('>Set default<')
    expect(html).not.toContain('Default for new work')
    expect(html).toContain('aria-label="Remove design system Flowr"')
    expect(html).toContain('design/flowr')
  })

  it('renders the preview iframe at a fixed logical width scaled into the card', () => {
    const html = renderToStaticMarkup(
      <InstalledDesignCard system={system()} busy={false} pending={null} onSetDefault={noop} onRemove={noop} />,
    )
    expect(html).toContain('/api/vault/design/files/flowr/preview.html')
    expect(html).toContain('width:720px')
    expect(html).toContain('transform:scale(')
    expect(html).toContain('pointer-events-none')
  })

  it('marks the default system and shows the tick state instead of Set default', () => {
    const html = renderToStaticMarkup(
      <InstalledDesignCard
        system={system({ isDefault: true })}
        busy={false}
        pending={null}
        onSetDefault={noop}
        onRemove={noop}
      />,
    )
    expect(html).toContain('Default for new work')
    expect(html).not.toContain('>Set default<')
  })

  it('disables the actions while an action is running', () => {
    const html = renderToStaticMarkup(
      <InstalledDesignCard system={system()} busy pending="set_default" onSetDefault={noop} onRemove={noop} />,
    )
    expect(html).toContain('Setting…')
    expect(html).toContain('disabled=""')
  })
})

describe('LibraryDesignCard', () => {
  it('offers Add for a library system that is not installed yet', () => {
    const html = renderToStaticMarkup(<LibraryDesignCard item={libraryItem()} busy={false} onAdd={() => {}} />)
    expect(html).toContain('From library')
    expect(html).toContain('>Add<')
    expect(html).toContain('/api/vault/design/files/ledger/preview.html')
  })

  it('shows the busy label while adding', () => {
    const html = renderToStaticMarkup(<LibraryDesignCard item={libraryItem()} busy onAdd={() => {}} />)
    expect(html).toContain('Adding…')
  })
})
