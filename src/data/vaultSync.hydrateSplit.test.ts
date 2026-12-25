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
vi.mock('./vaultClient', () => ({
  vaultClient: { bootstrap: vi.fn(), getNote: vi.fn(), getCanvas: vi.fn() },
  subscribeVaultEvents: vi.fn(() => () => {}),
}))

import { vaultClient } from './vaultClient'
import { useStore } from './store'
import { hydrateFromVault } from './vaultSync'

const boot = {
  vault: { exists: true, path: '/tmp/v', name: 'T' },
  config: { vault: { name: 'T' }, ui: {} },
  tree: [],
  tasks: [],
}

beforeEach(() => {
  vi.clearAllMocks()
  ;(vaultClient.bootstrap as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(boot)
})

describe('hydrateFromVault keeps the split layout (5m.8 fix)', () => {
  it('keeps an active chat + pane split when the chat store re-hydrates after a reply', async () => {
    useStore.setState({
      entities: [] as never,
      tasks: [] as never,
      blocks: [] as never,
      favoriteIds: [],
      recentEntityIds: [],
      openTabIds: ['chat'],
      activeTabId: 'chat',
      activeEntityId: 'chat',
      splitViewActive: true,
      splitViewLeftId: 'chat',
      splitViewRightId: null,
    })
    await hydrateFromVault()
    const s = useStore.getState()
    expect(s.splitViewActive).toBe(true)
    expect(s.splitViewLeftId).toBe('chat')
    expect(s.splitViewRightId).toBeNull()
  })

  it('drops a split whose columns no longer exist (vault switch / deleted note)', async () => {
    useStore.setState({
      entities: [] as never,
      openTabIds: [],
      activeTabId: 'chat',
      activeEntityId: 'chat',
      splitViewActive: true,
      splitViewLeftId: 'gone-note-id',
      splitViewRightId: null,
    })
    await hydrateFromVault()
    const s = useStore.getState()
    expect(s.splitViewActive).toBe(false)
    expect(s.splitViewLeftId).toBeNull()
  })

  it('keeps a split when the right column still exists', async () => {
    useStore.setState({
      entities: [] as never,
      openTabIds: [],
      activeTabId: 'chat',
      activeEntityId: 'chat',
      splitViewActive: true,
      splitViewLeftId: null,
      splitViewRightId: 'tracker',
    })
    await hydrateFromVault()
    expect(useStore.getState().splitViewActive).toBe(true)
    expect(useStore.getState().splitViewRightId).toBe('tracker')
  })
})
