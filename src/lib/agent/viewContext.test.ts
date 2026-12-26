import { describe, it, expect } from 'vitest'
import { describeViewRow, type ViewContext } from './viewContext'

describe('workspace view context prompt block', () => {
  const view: ViewContext = {
    kind: 'interactive',
    id: 'p_1c7d6feb',
    title: 'App Structure Diagram',
    path: 'notes/app-structure-diagram.page.html',
    mode: 'split',
    tabs: [
      { kind: 'page', id: 'p_1c7d6feb', title: 'App Structure Diagram', active: true },
      { kind: 'note', id: 'n_12345678', title: 'Study plan' },
      { kind: 'chat', id: 'chat', title: 'Chat' },
    ],
  }

  it('names the active Interactive Page with id/path and the open tabs', () => {
    const row = describeViewRow(view)!
    expect(row).toContain('## Open workspace')
    expect(row).toContain('split view')
    expect(row).toContain('Interactive Page "App Structure Diagram" id p_1c7d6feb · notes/app-structure-diagram.page.html')
    expect(row).toContain('note "Study plan"')
    expect(row).toContain('Interactive Page "App Structure Diagram" (active)')
  })

  it('teaches implicit references and in-place edits for context-less asks', () => {
    const row = describeViewRow(view)!
    expect(row).toContain('IMPLICIT REFERENCES')
    expect(row).toContain('"explain it"')
    expect(row).toContain('"send me this"')
    expect(row).toContain('read_page')
    expect(row).toContain('update_page with edits')
    expect(row).toContain('telegram_send_file')
    expect(row).toContain('Do NOT ask which one')
  })

  it('handles an open note as the active item', () => {
    const row = describeViewRow({ kind: 'note', id: 'n_12345678', title: 'Study plan', path: 'notes/study-plan.md', mode: 'single' })!
    expect(row).toContain('Active item: note "Study plan" id n_12345678 · notes/study-plan.md')
    expect(row).toContain('single view')
  })

  it('returns null for chat-only context', () => {
    expect(describeViewRow({ kind: 'chat', mode: 'single' })).toBeNull()
  })
})
