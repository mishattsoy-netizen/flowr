import { describe, it, expect, vi, beforeEach } from 'vitest';

// Same mock set store.duplicateBlocks.test.ts uses — addCanvasBlock reaches into canvasSync
// (and, via get().entities lookup, would touch sync/supabase if a matching entity existed).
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
vi.mock('@/lib/groupUtils', () => ({ generateGroupId: () => 'g1' }));
vi.mock('@/lib/env', () => ({ isDesktop: () => false }));
vi.mock('@/lib/persistence', () => ({ saveEntity: vi.fn().mockResolvedValue(undefined) }));

import { useStore } from './store';
import type { EditorBlock } from './store.types';

function shape(id: string, canvasId: string, zIndex?: number): EditorBlock {
  return { id, type: 'shape', shapeKind: 'rect', content: '', canvasId, zIndex } as EditorBlock;
}

describe('addCanvasBlock assigns zIndex', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // No entities means the sync branch inside addCanvasBlock (canvas.syncMode !== 'local-only')
    // never fires — this test is only about the zIndex assignment, not sync behavior.
    useStore.setState({ blocks: [], entities: [] } as any);
  });

  it('gives the first block on a canvas zIndex 1', () => {
    useStore.getState().addCanvasBlock(shape('b1', 'c1'));
    expect(useStore.getState().blocks.find(b => b.id === 'b1')?.zIndex).toBe(1);
  });

  it('places each new block above the current highest ON THE SAME CANVAS', () => {
    useStore.getState().addCanvasBlock(shape('b1', 'c1', 5));
    useStore.getState().addCanvasBlock(shape('b2', 'c1'));
    expect(useStore.getState().blocks.find(b => b.id === 'b2')?.zIndex).toBe(6);
  });

  it('does not let an unrelated canvas inflate the assigned value', () => {
    useStore.getState().addCanvasBlock(shape('other', 'c2', 999));
    useStore.getState().addCanvasBlock(shape('b1', 'c1'));
    expect(useStore.getState().blocks.find(b => b.id === 'b1')?.zIndex).toBe(1);
  });

  it('respects an explicitly provided zIndex instead of overwriting it', () => {
    useStore.getState().addCanvasBlock(shape('b1', 'c1', 42));
    expect(useStore.getState().blocks.find(b => b.id === 'b1')?.zIndex).toBe(42);
  });
});
