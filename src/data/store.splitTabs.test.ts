import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/sync', () => ({
  upsertEntity: vi.fn().mockResolvedValue({ error: null }),
  upsertWorkspace: vi.fn().mockResolvedValue({ error: null }),
  deleteEntityFromDB: vi.fn().mockResolvedValue({ error: null }),
  upsertTask: vi.fn().mockResolvedValue({ error: null }),
  deleteTaskFromDB: vi.fn().mockResolvedValue({ error: null }),
  clearAllDataFromCloud: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/supabase', () => ({ supabase: null, isSupabaseEnabled: false }));
vi.mock('@/lib/chat', () => ({
  fetchConversations: vi.fn(), createConversation: vi.fn(), updateConversationTitle: vi.fn(),
  deleteConversation: vi.fn(), fetchMessages: vi.fn(), insertMessage: vi.fn(),
}));
vi.mock('@/lib/canvasSync', () => ({ upsertCanvasBlock: vi.fn(), deleteCanvasBlock: vi.fn() }));
vi.mock('@/lib/groupUtils', () => ({ generateGroupId: () => 'group-1' }));
vi.mock('@/lib/env', () => ({ isDesktop: () => false }));
vi.mock('@/lib/persistence', () => ({ saveEntity: vi.fn().mockResolvedValue(undefined) }));

import { useStore } from './store';

const note = (id: string) => ({ id, title: id, type: 'note' as const, parentId: null, lastModified: 0 });

describe('split tabs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStore.setState({
      entities: [note('a'), note('b'), note('c')],
      splitViewActive: true,
      splitViewLeftId: 'a',
      splitViewRightId: 'chat',
      splitActiveColumn: 'left',
      openTabIds: ['a', 'b'],
      activeEntityId: 'a',
      activeTabId: 'a',
      navigationHistory: ['a'],
      historyIndex: 0,
    } as any);
  });

  it('sidebar page switch in split does not add a header tab', () => {
    useStore.getState().setActiveEntityId('c', { keepTabs: true });
    const s = useStore.getState();
    expect(s.openTabIds).toEqual(['a', 'b']);
    expect(s.splitViewLeftId).toBe('c');
    expect(s.activeEntityId).toBe('c');
  });

  it('closing the focused document tab in split switches to a sibling tab and keeps split', () => {
    useStore.getState().removeTab('a');
    const s = useStore.getState();
    expect(s.splitViewActive).toBe(true);
    expect(s.openTabIds).toEqual(['b']);
    expect(s.activeEntityId).toBe('b');
    expect(s.splitViewLeftId).toBe('b');
  });

  it('open-in-new-tab document in split focuses the workspace column', () => {
    useStore.setState({ splitViewLeftId: 'chat', splitViewRightId: 'a', splitActiveColumn: 'left' } as any);
    useStore.getState().addTab('c');
    const s = useStore.getState();
    expect(s.openTabIds).toEqual(['a', 'b', 'c']);
    expect(s.splitViewRightId).toBe('c');
    expect(s.splitActiveColumn).toBe('right');
  });
});
