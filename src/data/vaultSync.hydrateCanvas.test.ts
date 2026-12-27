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
  fetchConversations: vi.fn(),
  createConversation: vi.fn(),
  updateConversationTitle: vi.fn(),
  deleteConversation: vi.fn(),
  fetchMessages: vi.fn(),
  insertMessage: vi.fn(),
}));
vi.mock('@/lib/canvasSync', () => ({ upsertCanvasBlock: vi.fn(), deleteCanvasBlock: vi.fn() }));
vi.mock('@/lib/groupUtils', () => ({ generateGroupId: () => 'group-1' }));
vi.mock('@/lib/env', () => ({ isDesktop: () => false }));
vi.mock('@/lib/persistence', () => ({ saveEntity: vi.fn().mockResolvedValue(undefined) }));
vi.mock('./vaultClient', () => ({
  vaultClient: { bootstrap: vi.fn(), getNote: vi.fn(), getCanvas: vi.fn(), updateCanvas: vi.fn() },
  subscribeVaultEvents: vi.fn(() => () => {}),
}));

import { vaultClient } from './vaultClient';
import { hydrateFromVault, reloadCanvasFromVault, startVaultEvents, startVaultSync } from './vaultSync';
import { subscribeVaultEvents } from './vaultClient';
import { peekCanvasEngine, resetCanvasEngines } from '@/lib/canvas/engine/registry';

const CANVAS_ID = 'c_aaaaaaaa';

const boot = {
  vault: { exists: true, path: '/tmp/v', name: 'T' },
  config: { vault: { name: 'T' }, ui: {} },
  tree: [
    { path: 'notes/Board.flowr.json', parent: 'notes', kind: 'canvas', id: CANVAS_ID, title: 'Board' },
  ],
  tasks: [],
};

const canvasScene = {
  formatVersion: 2 as const,
  id: CANVAS_ID,
  title: 'Board',
  background: { pattern: 'dots' as const },
  scene: {
    pages: [
      {
        id: `${CANVAS_ID}:page-1`,
        name: 'Page 1',
        shapes: [
          { id: 'S1', type: 'shape', shapeKind: 'rect', content: '', x: 10, y: 20, width: 100, height: 50 },
          {
            id: 'A1', type: 'shape', shapeKind: 'arrow', content: '', points: [[0, 0], [50, 50]],
          },
        ],
        bindings: [{ id: 'b_A1_end', shapeId: 'A1', end: 'end' as const, targetId: 'S1', side: 'right' as const }],
      },
    ],
    activePageId: `${CANVAS_ID}:page-1`,
    camera: { x: 3, y: 4, scale: 2 },
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  resetCanvasEngines();
  (vaultClient.bootstrap as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(boot);
  (vaultClient.getCanvas as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(canvasScene);
});

describe('hydrateFromVault → canvas engine (whiteboard S1)', () => {
  it('loads the canvas scene into the per-canvas engine store (not the global blocks array)', async () => {
    await hydrateFromVault();
    const engine = peekCanvasEngine(CANVAS_ID);
    expect(engine).toBeDefined();
    const s = engine!.getState();
    expect(s.hydrated).toBe(true);
    expect(s.blocks.map((b) => b.id)).toEqual(['S1', 'A1']);
    expect(s.blocks.every((b) => b.canvasId === CANVAS_ID)).toBe(true);
    expect(s.camera).toEqual({ x: 3, y: 4, scale: 2 });
    // v2 bindings arrive as records and are re-attached to the arrow shape.
    expect(s.blocks.find((b) => b.id === 'A1')!.endBinding).toEqual({ blockId: 'S1', side: 'right' });
    expect(s.background).toEqual({ pattern: 'dots' });
  });

  it('re-hydrating an unchanged document keeps the same engine (no state wipe, revision stable)', async () => {
    await hydrateFromVault();
    const engine = peekCanvasEngine(CANVAS_ID)!;
    const rev = engine.getState().revision;
    await hydrateFromVault();
    expect(peekCanvasEngine(CANVAS_ID)).toBe(engine);
    expect(engine.getState().revision).toBe(rev);
    expect(engine.getState().blocks).toHaveLength(2);
  });

  it('drops engines whose canvas no longer exists in the vault', async () => {
    await hydrateFromVault();
    expect(peekCanvasEngine(CANVAS_ID)).toBeDefined();
    (vaultClient.bootstrap as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ ...boot, tree: [] });
    await hydrateFromVault();
    expect(peekCanvasEngine(CANVAS_ID)).toBeUndefined();
  });

  it('engine changes schedule a v2 canvas PATCH (pages + camera, no Excalidraw elements)', async () => {
    await hydrateFromVault();
    const engine = peekCanvasEngine(CANVAS_ID)!;
    (vaultClient.updateCanvas as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: CANVAS_ID, title: 'Board', path: 'notes/Board.flowr.json', background: { pattern: 'dots' }, scene: canvasScene.scene,
    });
    const stop = startVaultSync();
    try {
      engine.getState().addCanvasBlock({
        id: 'S2', type: 'shape', shapeKind: 'ellipse', content: '', x: 300, y: 300, width: 80, height: 80,
      } as never);
      // flush is debounced (400ms for canvas engine changes)
      await new Promise((r) => setTimeout(r, 600));
      const calls = (vaultClient.updateCanvas as unknown as ReturnType<typeof vi.fn>).mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const patch = calls[0][1] as Record<string, unknown>;
      expect(patch.pages).toBeDefined();
      expect('elements' in patch).toBe(false);
      const pages = patch.pages as { shapes: { id: string }[] }[];
      expect(pages[0].shapes.map((s) => s.id)).toEqual(['S1', 'A1', 'S2']);
      // The save dot clears only after the write landed: flushed revision === current revision.
      expect(engine.getState().savedRevision).toBe(engine.getState().revision);
      expect(engine.getState().savedRevision).toBeGreaterThan(0);
    } finally {
      stop();
    }
  });
});

describe('hydrateFromVault → canvas engine: external writes (S8.3)', () => {
  it('dirty engine keeps local edits and fires a notice; clean engine rehydrates from the file', async () => {
    const dispatched: { type: string; detail?: { id?: string } }[] = [];
    const win = {
      dispatchEvent: (ev: { type: string; detail?: { id?: string } }) => { dispatched.push({ type: ev.type, detail: ev.detail }); return true; },
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    (globalThis as unknown as { window?: unknown }).window = win;
    try {
      await hydrateFromVault();
      const engine = peekCanvasEngine(CANVAS_ID)!;
      // unsaved local edit: revision moves, savedRevision does not (inside the flush debounce)
      engine.getState().addCanvasBlock({ id: 'LOCAL', type: 'shape', shapeKind: 'rect', content: '', x: 1, y: 1, width: 20, height: 20 } as never);
      expect(engine.getState().revision).not.toBe(engine.getState().savedRevision);

      const remote = {
        ...canvasScene,
        path: 'notes/Board.flowr.json',
        scene: {
          ...canvasScene.scene,
          pages: [{
            ...canvasScene.scene.pages[0],
            shapes: [...canvasScene.scene.pages[0].shapes, { id: 'S_REMOTE', type: 'shape', shapeKind: 'rect', content: '', x: 5, y: 5, width: 10, height: 10 }],
          }],
        },
      };
      (vaultClient.getCanvas as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(remote);

      const stop = startVaultEvents();
      try {
        const cb = (subscribeVaultEvents as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0] as (e: unknown) => void;
        cb({ type: 'file_changed', kind: 'canvas', id: CANVAS_ID, path: 'notes/Board.flowr.json' });
        await new Promise((r) => setTimeout(r, 60));
        // local edits survived, no remote shape mixed in, and the board was told to show a notice
        expect(engine.getState().blocks.map((b) => b.id)).toEqual(['S1', 'A1', 'LOCAL']);
        expect(dispatched.some((d) => d.type === 'flowr:canvas-remote-dirty' && d.detail?.id === CANVAS_ID)).toBe(true);

        // clean engine (nothing pending) → the same event rehydrates from the remote file
        engine.setState({ savedRevision: engine.getState().revision });
        cb({ type: 'file_changed', kind: 'canvas', id: CANVAS_ID, path: 'notes/Board.flowr.json' });
        await new Promise((r) => setTimeout(r, 100));
        expect(peekCanvasEngine(CANVAS_ID)!.getState().blocks.map((b) => b.id)).toContain('S_REMOTE');
      } finally {
        stop();
      }

      // manual reload helper does the same hydrate on demand
      const ok = await reloadCanvasFromVault(CANVAS_ID);
      expect(ok).toBe(true);
    } finally {
      delete (globalThis as unknown as { window?: unknown }).window;
    }
  });
});
