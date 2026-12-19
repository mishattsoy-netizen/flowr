import { describe, it, expect, vi } from 'vitest';

// Same mock set store.addCanvasBlock.test.ts uses — importing ./store pulls in sync/supabase/chat
// at module scope, which must not reach the network in the node test environment.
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

/**
 * The v26 migration is the one-time backfill that gives every pre-existing canvas block a real
 * zIndex, derived from its position in the persisted blocks array (= paint order before this
 * version existed). It is not reachable through any store action, so these tests drive it the way
 * zustand's persist middleware does: `migrate(persistedState, oldVersion)`.
 */
const migrate = useStore.persist.getOptions().migrate as (state: any, version: number) => any;

function block(id: string, canvasId: string | undefined, zIndex?: number) {
  return { id, type: 'shape', shapeKind: 'rect', content: '', canvasId, zIndex };
}

/** All blocks for a canvas, in the order they appear in the persisted array. */
function idsOnCanvas(state: any, canvasId: string) {
  return state.blocks.filter((b: any) => b.canvasId === canvasId).map((b: any) => b.id);
}

describe('v26 migration — backfill zIndex from paint order', () => {
  it('numbers blocks sequentially per canvas, starting at 1, in array order', () => {
    const state = migrate({
      blocks: [
        block('a1', 'c1'),
        block('a2', 'c1'),
        block('b1', 'c2'),
        block('a3', 'c1'),
      ],
    }, 25);

    expect(state.blocks.map((b: any) => [b.id, b.zIndex])).toEqual([
      ['a1', 1],
      ['a2', 2],
      ['b1', 1],
      ['a3', 3],
    ]);
  });

  it('overwrites pre-existing values instead of skipping them', () => {
    // A value written by a past bring-to-front click was visually inert (nothing sorted by
    // zIndex), so it does NOT reflect what is on screen. Deriving fresh from paint order for
    // every block — including non-zero ones — is what keeps a canvas looking identical the
    // first time it opens after this migration.
    const state = migrate({
      blocks: [
        block('back', 'c1', 99),
        block('mid', 'c1', 0),
        block('front', 'c1', 7),
      ],
    }, 25);

    expect(state.blocks.map((b: any) => [b.id, b.zIndex])).toEqual([
      ['back', 1],
      ['mid', 2],
      ['front', 3],
    ]);
  });

  it('does not renumber blocks when the stored version is already current', () => {
    // Which is the point of the guard: a user who has since used Bring Forward must not have
    // their ordering reset every time the app boots.
    const state = migrate({
      blocks: [block('a', 'c1', 40), block('b', 'c1', 12)],
    }, 26);

    expect(state.blocks.map((b: any) => [b.id, b.zIndex])).toEqual([
      ['a', 40],
      ['b', 12],
    ]);
  });

  it('leaves blocks without a canvasId ordered rather than dropping them', () => {
    const state = migrate({
      blocks: [block('orphan', undefined), block('a1', 'c1')],
    }, 25);

    expect(state.blocks).toHaveLength(2);
    expect(state.blocks[0].zIndex).toBe(1);
  });

  it('leaves everything else in the persisted state untouched', () => {
    const entities = [{ id: 'e1', type: 'canvas', name: 'Canvas' }];
    const state = migrate({ blocks: [block('a1', 'c1')], entities, activeSpaceId: 'ws-1' }, 25);

    expect(state.entities).toBe(entities);
    expect(state.activeSpaceId).toBe('ws-1');
  });

  it('keeps blocks in their original array order (paint order must not be reshuffled)', () => {
    const state = migrate({
      blocks: [block('first', 'c1'), block('second', 'c1'), block('third', 'c1')],
    }, 25);

    expect(idsOnCanvas(state, 'c1')).toEqual(['first', 'second', 'third']);
  });
});
