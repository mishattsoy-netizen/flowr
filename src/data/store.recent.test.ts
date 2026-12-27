import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/sync', () => ({
  upsertEntity: vi.fn().mockResolvedValue({ error: null }),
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

const doc = (id: string, type: 'note' | 'canvas' | 'page' = 'note') => ({
  id, title: id, type, parentId: null, lastModified: 0,
});

describe('dashboard recents (recentEntityIds)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStore.setState({
      entities: [doc('a'), doc('b', 'canvas'), doc('c', 'page')],
      recentEntityIds: [],
      activeEntityId: 'dashboard',
      activeTabId: null,
      openTabIds: [],
    } as any);
  });

  it('records a document opened by setting activeEntityId directly (sidebar navigation path)', () => {
    // Sidebar entity clicks bypass setActiveEntityId — the module-level store subscriber records
    // the opened view instead, otherwise Dashboard → Recents never lists sidebar-opened notes.
    useStore.setState({ activeEntityId: 'a', activeTabId: null } as any);
    expect(useStore.getState().recentEntityIds).toEqual(['a']);
  });

  it('moves a re-opened document to the front without duplicates', () => {
    useStore.setState({ activeEntityId: 'a' } as any);
    useStore.setState({ activeEntityId: 'b' } as any);
    useStore.setState({ activeEntityId: 'a' } as any);
    expect(useStore.getState().recentEntityIds).toEqual(['a', 'b']);
  });

  it('ignores main pages and unknown ids, keeps canvases and pages', () => {
    useStore.setState({ activeEntityId: 'chat' } as any);
    useStore.setState({ activeEntityId: 'nope' } as any);
    useStore.setState({ activeEntityId: 'b' } as any);
    useStore.setState({ activeEntityId: 'c' } as any);
    expect(useStore.getState().recentEntityIds).toEqual(['c', 'b']);
  });

  it('caps the list at 10 entries (newest first)', () => {
    const ents = Array.from({ length: 12 }, (_, i) => doc('n' + i));
    useStore.setState({
      entities: ents,
      recentEntityIds: [],
      activeEntityId: 'dashboard',
    } as any);
    for (let i = 0; i < 12; i++) useStore.getState().recordRecentEntity('n' + i);
    const recent = useStore.getState().recentEntityIds;
    expect(recent).toHaveLength(10);
    expect(recent[0]).toBe('n11');
    expect(recent).not.toContain('n0');
  });

  it('no-ops for the already-first id (no redundant state writes)', () => {
    useStore.getState().recordRecentEntity('a');
    const first = useStore.getState().recentEntityIds;
    useStore.getState().recordRecentEntity('a');
    expect(useStore.getState().recentEntityIds).toBe(first);
  });
});
