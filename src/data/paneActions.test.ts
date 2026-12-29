import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/sync', () => ({
  upsertEntity: vi.fn().mockResolvedValue({ error: null }),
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
vi.mock('@/data/vaultSync', () => ({ hydrateFromVault: vi.fn().mockResolvedValue(undefined) }))

import { useStore } from './store'
import { usePaneStore } from './paneStore'
import { applyUiAction } from './paneActions'

describe('applyUiAction — a finished design opens as a canvas tab beside the chat (S0)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    usePaneStore.setState({ tabs: [], activeId: null, focus: null, hydrated: true })
    useStore.setState({
      entities: [{ id: 'c_poster', kind: 'canvas', title: 'Poster', path: 'notes/poster.flowr.json' }] as never,
      openTabIds: ['chat'],
      activeTabId: 'chat',
      activeEntityId: 'chat',
      splitViewActive: false,
      splitViewLeftId: null,
      splitViewRightId: null,
      splitChatSide: 'right',
      splitActiveColumn: 'left',
    })
  })

  it('open_in_split canvas targets the canvas entity in the right pane, keeping the chat on the left', async () => {
    await applyUiAction({ kind: 'open_in_split', target: { kind: 'canvas', path: 'notes/poster.flowr.json', title: 'Poster' }, keep: true })
    const pane = usePaneStore.getState()
    expect(pane.tabs.some((t) => t.target.kind === 'entity' && t.target.entityId === 'c_poster')).toBe(true)
    expect(pane.activeId).not.toBeNull()
    const s = useStore.getState()
    expect(s.splitViewActive).toBe(true)
    expect(s.splitViewLeftId).toBe('chat')
    expect(s.activeEntityId).toBe('chat')
    expect(s.splitViewRightId).toBe('c_poster')
  })

  it('a malformed action never throws', async () => {
    await expect(applyUiAction({ kind: 'open_in_split' })).resolves.toBeUndefined()
    await expect(applyUiAction(null)).resolves.toBeUndefined()
  })
})
