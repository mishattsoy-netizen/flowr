import { describe, expect, it } from 'vitest'
import {
  FOCUS_TAB_ID,
  PANE_MAX_NORMAL_TABS,
  activeTarget,
  addNormalTab,
  desiredRightEntityId,
  focusPush,
  focusStep,
  nextActiveAfterClose,
  orderedStripTabs,
  targetKey,
  targetTitle,
  visibleStripTabs,
  type PaneTab,
  type PaneTarget,
} from './tabs'

const note = (id: string): PaneTarget => ({ kind: 'entity', entityId: id })

describe('pane tab rules', () => {
  it('builds stable target keys and titles', () => {
    expect(targetKey(note('e1'))).toBe('entity:e1')
    expect(targetKey({ kind: 'preview' })).toBe('preview')
    expect(targetKey({ kind: 'skill', name: 'TDD' })).toBe('skill:tdd')
    expect(targetKey({ kind: 'file', path: 'C:\\Docs\\Report.PDF' })).toBe('file:c:/docs/report.pdf')
    expect(targetTitle({ kind: 'file', path: 'assets/documents/q3/report.pdf' })).toBe('report.pdf')
    expect(targetTitle({ kind: 'preview', url: 'http://localhost:5173/app' })).toBe('localhost:5173')
    expect(targetTitle({ kind: 'entity', entityId: 'e1' }, 'My note')).toBe('My note')
    expect(targetTitle({ kind: 'skill', name: 'tdd', title: 'TDD' })).toBe('TDD')
  })

  it('dedupes an already open tab instead of duplicating it', () => {
    const first = addNormalTab([], note('e1'), 'Note')
    const again = addNormalTab(first.tabs, note('e1'), 'Note')
    expect(again.tabs).toHaveLength(1)
    expect(again.tab.id).toBe(first.tab.id)
  })

  it('keeps preview as a pinned singleton first and refreshes its url', () => {
    const a = addNormalTab([], note('e1'), 'Note')
    const b = addNormalTab(a.tabs, { kind: 'preview', url: 'http://localhost:5173' }, 'localhost:5173')
    expect(b.tabs[0].id).toBe('preview')
    expect(b.tabs[0].pinned).toBe(true)
    const c = addNormalTab(b.tabs, { kind: 'preview', url: 'http://localhost:3000' }, 'localhost:3000')
    expect(c.tabs.filter((t) => t.id === 'preview')).toHaveLength(1)
    expect(c.tabs[0].title).toBe('localhost:3000')
    expect(c.tabs.find((t) => t.target.kind === 'preview')?.target).toEqual({ kind: 'preview', url: 'http://localhost:3000' })
  })

  it('caps normal tabs at 6 and evicts the oldest unpinned, non-active tab', () => {
    let tabs: PaneTab[] = []
    for (let i = 0; i < PANE_MAX_NORMAL_TABS; i++) tabs = addNormalTab(tabs, note(`e${i}`), `E${i}`).tabs
    expect(tabs).toHaveLength(PANE_MAX_NORMAL_TABS)
    // active is e5: opening a 7th evicts e0 (oldest, not active)
    const r = addNormalTab(tabs, note('e6'), 'E6', { activeId: 'tab-x' })
    expect(r.tabs).toHaveLength(PANE_MAX_NORMAL_TABS)
    expect(r.evicted?.target).toEqual(note('e0'))
    expect(r.tabs.some((t) => t.target.kind === 'entity' && t.target.entityId === 'e0')).toBe(false)
    // pinned tabs are never evicted
    const pinned = tabs.map((t, i) => (i === 0 ? { ...t, pinned: true } : t))
    const r2 = addNormalTab(pinned, note('e6'), 'E6')
    expect(r2.tabs.some((t) => t.target.kind === 'entity' && t.target.entityId === 'e0')).toBe(true)
    expect(r2.evicted?.target).toEqual(note('e1'))
  })

  it('keeps Focus history with back/forward and pushes after navigating back', () => {
    let f = focusPush(null, note('e1'))
    f = focusPush(f, { kind: 'skill', name: 'tdd' })
    f = focusPush(f, { kind: 'file', path: 'assets/a.pdf' })
    expect(f.history).toHaveLength(3)
    expect(f.index).toBe(2)
    // same target twice refreshes, not duplicates
    expect(focusPush(f, { kind: 'file', path: 'assets/a.pdf' }).history).toHaveLength(3)
    const back = focusStep(f, -1)!
    expect(back.target).toEqual({ kind: 'skill', name: 'tdd' })
    expect(back.index).toBe(1)
    const forward = focusStep(back, 1)!
    expect(forward.target).toEqual({ kind: 'file', path: 'assets/a.pdf' })
    // pushing after going back drops the forward tail
    const branched = focusPush(back, note('e2'))
    expect(branched.history.map(targetKey)).toEqual(['entity:e1', 'skill:tdd', 'entity:e2'])
    expect(branched.index).toBe(2)
    expect(focusStep(f, 1)!.index).toBe(2) // clamped at the end
  })

  it('picks the neighbour tab when the active tab closes, else Focus', () => {
    const a = addNormalTab([], note('e1'), 'E1')
    const b = addNormalTab(a.tabs, note('e2'), 'E2')
    const c = addNormalTab(b.tabs, note('e3'), 'E3')
    const tabs = c.tabs
    expect(nextActiveAfterClose(tabs, tabs[1].id, tabs[1].id, true)).toBe(tabs[2].id)
    expect(nextActiveAfterClose(tabs, tabs[2].id, tabs[2].id, true)).toBe(tabs[1].id)
    expect(nextActiveAfterClose(tabs, tabs[0].id, tabs[1].id, true)).toBe(tabs[1].id)
    expect(nextActiveAfterClose([tabs[0]], tabs[0].id, tabs[0].id, true)).toBe(FOCUS_TAB_ID)
    expect(nextActiveAfterClose([tabs[0]], tabs[0].id, tabs[0].id, false)).toBeNull()
  })

  it('resolves the active target and the legacy right entity id', () => {
    const t = addNormalTab([], note('e1'), 'E1')
    const focus = focusPush(null, { kind: 'file', path: 'assets/a.pdf' })
    expect(activeTarget(t.tabs, t.tab.id, focus)).toEqual(note('e1'))
    expect(desiredRightEntityId(t.tabs, t.tab.id, focus)).toBe('e1')
    // viewers and skills mirror null (the legacy static pill hides)
    expect(desiredRightEntityId(t.tabs, FOCUS_TAB_ID, focus)).toBeNull()
    const skillFocus = focusPush(null, { kind: 'skill', name: 'tdd' })
    expect(desiredRightEntityId(t.tabs, FOCUS_TAB_ID, skillFocus)).toBeNull()
    const entityFocus = focusPush(null, note('e9'))
    expect(desiredRightEntityId(t.tabs, FOCUS_TAB_ID, entityFocus)).toBe('e9')
    expect(activeTarget(t.tabs, 'nope', focus)).toBeNull()
  })

  it('orders preview first and limits the strip to 4 visible tabs with the active one always visible', () => {
    const preview = addNormalTab([], { kind: 'preview', url: 'http://localhost:5173' }, 'localhost:5173')
    let tabs = preview.tabs
    for (const id of ['e1', 'e2', 'e3', 'e4', 'e5']) tabs = addNormalTab(tabs, note(id), id).tabs
    const ordered = orderedStripTabs(tabs)
    expect(ordered[0].id).toBe('preview')
    const { visible, hidden } = visibleStripTabs(ordered, null, 4)
    expect(visible).toHaveLength(4)
    expect(hidden).toHaveLength(ordered.length - 4)
    const last = ordered[ordered.length - 1]
    const r2 = visibleStripTabs(ordered, last.id, 4)
    expect(r2.visible.some((t) => t.id === last.id)).toBe(true)
    expect(r2.visible).toHaveLength(4)
    // small sets are all visible
    expect(visibleStripTabs(ordered.slice(0, 2), null, 4)).toEqual({ visible: ordered.slice(0, 2), hidden: [] })
  })

  it('diff targets dedupe by path and title by file name', () => {
    expect(targetKey({ kind: 'diff', path: 'src/App.tsx' })).toBe('diff:src/app.tsx')
    expect(targetTitle({ kind: 'diff', path: 'assets/documents/report.pdf' })).toBe('report.pdf · diff')
  })

})
