import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/sync', () => ({
  upsertEntity: vi.fn().mockResolvedValue({ error: null }),
  upsertWorkspace: vi.fn().mockResolvedValue({ error: null }),
  deleteEntityFromDB: vi.fn().mockResolvedValue({ error: null }),
  upsertTask: vi.fn().mockResolvedValue({ error: null }),
  deleteTaskFromDB: vi.fn().mockResolvedValue({ error: null }),
  clearAllDataFromCloud: vi.fn().mockResolvedValue(undefined),
  upsertSetting: vi.fn().mockResolvedValue(undefined),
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

describe('seedDefaults', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStore.setState({ entities: [], defaultsSeeded: false, activeSpaceId: 'ws-personal' });
  });

  it('creates exactly one empty, local-only default workspace', () => {
    useStore.getState().seedDefaults();
    const entities = useStore.getState().entities;
    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({
      title: 'My Workspace',
      type: 'workspace',
      syncMode: 'local-only',
    });
  });

  it('does nothing on a second call (already seeded)', () => {
    useStore.getState().seedDefaults();
    useStore.getState().seedDefaults();
    expect(useStore.getState().entities).toHaveLength(1);
  });
});

describe('onboarding tour-seen flags', () => {
  beforeEach(() => {
    useStore.setState({ onboarding: { tourSeen: false, proTourSeen: false } });
  });

  it('defaults both flags to false', () => {
    expect(useStore.getState().onboarding).toEqual({ tourSeen: false, proTourSeen: false });
  });

  it('setOnboardingTourSeen updates only tourSeen', () => {
    useStore.getState().setOnboardingTourSeen(true);
    expect(useStore.getState().onboarding).toEqual({ tourSeen: true, proTourSeen: false });
  });

  it('setOnboardingProTourSeen updates only proTourSeen', () => {
    useStore.getState().setOnboardingProTourSeen(true);
    expect(useStore.getState().onboarding).toEqual({ tourSeen: false, proTourSeen: true });
  });
});
