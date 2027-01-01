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
vi.mock('@/components/browser/BrowserPane', () => ({ getBrowserUrl: () => 'https://example.com' }));

import { useStore } from './store';
import { usePaneStore } from './paneStore';
import { currentViewContext } from './viewContext';
import { describeViewRow } from '@/lib/agent/viewContext';

const canvas = {
  id: 'cv1',
  title: 'Canvas example — the flow diagram note',
  type: 'canvas' as const,
  filePath: 'notes/canvas-example.flowr.json',
  parentId: null,
  lastModified: 0,
};

describe('currentViewContext — only visible surfaces count', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePaneStore.setState({ tabs: [], activeId: 'focus', focus: null } as any);
    useStore.setState({
      entities: [canvas],
      splitViewActive: false,
      splitViewLeftId: null,
      splitViewRightId: null,
      splitActiveColumn: 'left',
      activeEntityId: 'chat',
      activeTabId: null,
      // The canvas is an INACTIVE tab in the header strip — not on screen.
      openTabIds: ['cv1'],
    } as any);
  });

  it('chat in single view with a canvas background tab reports chat only (no canvas)', () => {
    const view = currentViewContext()!;
    expect(view.kind).toBe('chat');
    expect(view.mode).toBe('single');
    expect(view.id).toBeUndefined();
    expect(view.title).toBeUndefined();
    // The background tab is not a visible surface: only the chat itself is listed.
    expect(view.tabs).toEqual([{ kind: 'chat', id: 'chat', title: 'chat', active: true }]);
    expect(view.tabs?.some((t) => t.id === 'cv1')).toBe(false);
    // …and the agent gets no "open workspace" block, so it cannot open with "you've got the Canvas open".
    expect(describeViewRow(view)).toBeNull();
  });

  it('a stale activeTabId next to the chat page does not resurrect the background tab', () => {
    useStore.setState({ activeEntityId: 'chat', activeTabId: 'cv1', openTabIds: ['cv1'] } as any);
    const view = currentViewContext()!;
    expect(view.kind).toBe('chat');
    expect(view.tabs?.some((t) => t.id === 'cv1')).toBe(false);
    expect(describeViewRow(view)).toBeNull();
  });

  it('the canvas IS reported once it is the active item', () => {
    useStore.setState({ activeEntityId: 'cv1', activeTabId: 'cv1', openTabIds: ['cv1'] } as any);
    const view = currentViewContext()!;
    expect(view).toMatchObject({ kind: 'canvas', id: 'cv1', title: canvas.title, path: canvas.filePath, mode: 'single' });
    expect(view.tabs).toEqual([
      { kind: 'canvas', id: 'cv1', title: canvas.title, active: true },
    ]);
    const row = describeViewRow(view)!;
    expect(row).toContain('Active item: canvas');
    expect(row).toContain('Canvas example — the flow diagram note');
  });

  it('split view still reports the workspace column beside the chat', () => {
    useStore.setState({
      splitViewActive: true,
      splitViewLeftId: 'chat',
      splitViewRightId: 'cv1',
      splitActiveColumn: 'left',
      activeEntityId: 'chat',
      activeTabId: null,
      openTabIds: ['cv1'],
    } as any);
    const view = currentViewContext()!;
    expect(view).toMatchObject({ kind: 'canvas', id: 'cv1', mode: 'split', chatFocused: true });
    expect(view.tabs).toEqual([
      { kind: 'canvas', id: 'cv1', title: canvas.title, active: true },
      { kind: 'chat', id: 'chat', title: 'chat' },
    ]);
    expect(describeViewRow(view)!).toContain('split view');
  });

  it('a split-only launcher column is not mistaken for a page', () => {
    useStore.setState({
      splitViewActive: true,
      splitViewLeftId: 'chat',
      splitViewRightId: 'launcher',
      splitActiveColumn: 'left',
      activeEntityId: 'chat',
      activeTabId: null,
      openTabIds: ['cv1'],
    } as any);
    const view = currentViewContext()!;
    expect(view.kind).toBe('chat');
    expect(view.tabs?.some((t) => t.id === 'launcher')).toBe(true);
    expect(view.tabs?.some((t) => t.id === 'cv1')).toBe(false);
  });
});
