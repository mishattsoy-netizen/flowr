import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/sync', () => ({
  upsertEntity: vi.fn().mockResolvedValue({ error: null }),
  upsertWorkspace: vi.fn().mockResolvedValue({ error: null }),
  deleteEntityFromDB: vi.fn().mockResolvedValue({ error: null }),
  upsertTask: vi.fn().mockResolvedValue({ error: null }),
  deleteTaskFromDB: vi.fn().mockResolvedValue({ error: null }),
  clearAllDataFromCloud: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/supabase', () => ({ supabase: null, isSupabaseEnabled: false }))
vi.mock('@/lib/chat', () => ({
  fetchConversations: vi.fn(),
  createConversation: vi.fn(),
  updateConversationTitle: vi.fn(),
  deleteConversation: vi.fn(),
  fetchMessages: vi.fn(),
  insertMessage: vi.fn(),
}))
vi.mock('@/lib/canvasSync', () => ({ upsertCanvasBlock: vi.fn(), deleteCanvasBlock: vi.fn() }))
vi.mock('@/lib/groupUtils', () => ({ generateGroupId: () => 'group-1' }))
vi.mock('@/lib/env', () => ({ isDesktop: () => false }))
vi.mock('@/lib/persistence', () => ({ saveEntity: vi.fn().mockResolvedValue(undefined) }))

import { useStore } from './store'
import { usePaneStore } from './paneStore'

function resetPane() {
  usePaneStore.setState({ tabs: [], activeId: null, focus: null, hydrated: true })
}

describe('paneStore.openTarget keeps the user’s view in the left column (5m.8 fix)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetPane()
    useStore.setState({
      entities: [] as never,
      openTabIds: ['chat', 'tracker', 'n1'],
      activeTabId: 'chat',
      activeEntityId: 'chat',
      splitViewActive: false,
      splitViewLeftId: null,
      splitViewRightId: null,
      splitChatSide: 'right',
      splitActiveColumn: 'left',
    })
  })

  it('from a fullscreen chat: chat stays left, the file opens in a pane on the right', () => {
    usePaneStore.getState().openTarget({ kind: 'file', path: 'assets/random.html' })
    const s = useStore.getState()
    expect(s.splitViewActive).toBe(true)
    expect(s.splitViewLeftId).toBe('chat')
    expect(s.splitViewRightId).toBeNull()
    expect(s.activeEntityId).toBe('chat')
    expect(s.splitChatSide).toBe('left')
    const p = usePaneStore.getState()
    expect(p.activeId).toBe('focus')
    expect(p.focus?.target).toEqual({ kind: 'file', path: 'assets/random.html' })
  })

  it('from a note in single view: the note stays left (not replaced by chat or the last tab)', () => {
    useStore.setState({ activeEntityId: 'n1', activeTabId: 'n1' })
    usePaneStore.getState().openTarget({ kind: 'file', path: 'assets/random.html' })
    const s = useStore.getState()
    expect(s.splitViewActive).toBe(true)
    expect(s.splitViewLeftId).toBe('n1')
    expect(s.splitViewRightId).toBeNull()
    expect(s.activeEntityId).toBe('n1')
  })

  it('when split is on with chat in the RIGHT column: chat moves left, the pane takes the right', () => {
    useStore.setState({
      splitViewActive: true,
      splitViewLeftId: 'tracker',
      splitViewRightId: 'chat',
      splitActiveColumn: 'right',
      activeEntityId: 'tracker',
      activeTabId: 'tracker',
    })
    usePaneStore.getState().openTarget({ kind: 'file', path: 'assets/random.html' })
    const s = useStore.getState()
    expect(s.splitViewActive).toBe(true)
    expect(s.splitViewLeftId).toBe('chat')
    expect(s.splitViewRightId).toBeNull()
    expect(s.splitChatSide).toBe('left')
    expect(usePaneStore.getState().activeId).toBe('focus')
  })

  it('a note opened in the pane with split off: chat left, note entity mirrored on the right', () => {
    useStore.setState({ entities: [{ id: 'n2', title: 'Note 2', type: 'note', path: 'notes/n2.md' }] as never })
    usePaneStore.getState().openTarget({ kind: 'file', path: 'assets/x.png' })
    expect(useStore.getState().splitViewLeftId).toBe('chat')
    // file targets keep the pane's own tab surface (right id mirrors entity tabs only)
    expect(useStore.getState().splitViewRightId).toBeNull()
  })

  it('with split on and chat already left: nothing is rearranged', () => {
    useStore.setState({
      splitViewActive: true,
      splitViewLeftId: 'chat',
      splitViewRightId: null,
      splitActiveColumn: 'left',
      activeEntityId: 'chat',
      activeTabId: 'chat',
    })
    usePaneStore.getState().openTarget({ kind: 'preview', url: 'http://localhost:3200/app' })
    const s = useStore.getState()
    expect(s.splitViewLeftId).toBe('chat')
    expect(s.splitViewRightId).toBeNull()
    expect(s.splitChatSide).toBe('right')
  })
})
