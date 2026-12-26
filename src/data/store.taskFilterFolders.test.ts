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

describe('folder visibility in task filters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStore.setState({ hiddenTaskFilterFolderIds: [], trackerFilterEntityIds: [] });
  });

  it('shows folders by default (nothing hidden)', () => {
    expect(useStore.getState().hiddenTaskFilterFolderIds).toEqual([]);
  });

  it('toggles a folder hidden and back, and clears an active filter when hiding', () => {
    const s = useStore.getState();
    s.toggleTrackerFilterEntityId('folder:notes/QA');
    s.toggleTaskFilterFolderHidden('folder:notes/QA');
    expect(useStore.getState().hiddenTaskFilterFolderIds).toEqual(['folder:notes/QA']);
    expect(useStore.getState().trackerFilterEntityIds).toEqual([]);

    useStore.getState().toggleTaskFilterFolderHidden('folder:notes/QA');
    expect(useStore.getState().hiddenTaskFilterFolderIds).toEqual([]);
    expect(useStore.getState().trackerFilterEntityIds).toEqual([]);
  });
});
