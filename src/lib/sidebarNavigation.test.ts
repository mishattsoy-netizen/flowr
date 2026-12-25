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

// Minimal chat store double (sidebarNavigation only reads mode/activeChatId/openChat).
const chatState: any = {
  mode: 'chat',
  activeChatId: null,
  openChat: async (id: string) => {
    chatState.activeChatId = id;
    chatState.mode = 'chat';
  },
};
vi.mock('@/data/chatStore', () => ({
  useChatStore: {
    getState: () => chatState,
    setState: (patch: any) => Object.assign(chatState, patch),
  },
}));

// Minimal pane store double (sidebarNavigation only probes focused preview tabs + closeTab).
const paneState: any = {
  tabs: [],
  activeId: null,
  focus: null,
  closeTab: vi.fn((id: string) => {
    paneState.tabs = paneState.tabs.filter((t: any) => t.id !== id);
    if (paneState.activeId === id) paneState.activeId = null;
  }),
};
vi.mock('@/data/paneStore', () => ({
  usePaneStore: { getState: () => paneState },
  isPaneSurfaceId: (id: string | null | undefined) =>
    !!id && ['chat', 'tracker', 'dashboard', 'plugins', 'browser', 'brain'].includes(id),
}));

import { useStore } from '@/data/store';
import { useChatTabsStore } from '@/data/chatTabsStore';
import { useBrowserTabsStore } from '@/data/browserTabsStore';
import { useLauncherTabsStore } from '@/data/launcherTabsStore';
import {
  selectSidebarEntity,
  selectSidebarChat,
  selectSidebarMainPage,
  openEntityInNewTab,
  openChatInNewTab,
} from './sidebarNavigation';

const note = (id: string) => ({ id, title: id, type: 'note' as const, parentId: null, lastModified: 0 });

describe('sidebar tab workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(chatState, { mode: 'chat', activeChatId: null });
    Object.assign(paneState, { tabs: [], activeId: null, focus: null });
    useChatTabsStore.setState({ openIds: [], hydrated: true });
    useBrowserTabsStore.setState({ tabs: [{ id: 'browser-1', url: 'https://example.com' }], activeId: 'browser-1', hydrated: true } as any);
    useLauncherTabsStore.setState({ tabs: [], activeId: null, hydrated: true } as any);
    useStore.setState({
      entities: [note('a'), note('b'), note('c')],
      openTabIds: ['a', 'b'],
      headerTabOrder: ['doc:a', 'doc:b'],
      activeEntityId: 'a',
      activeTabId: 'a',
      splitViewActive: false,
      splitViewLeftId: null,
      splitViewRightId: null,
      splitChatSide: 'right',
      splitActiveColumn: 'left',
      navigationHistory: ['a'],
      historyIndex: 0,
    } as any);
  });

  it('switching to an already-open page focuses its tab without closing the current tab', () => {
    selectSidebarEntity('b');
    const s = useStore.getState();
    expect(s.openTabIds).toEqual(['a', 'b']);
    expect(s.activeEntityId).toBe('b');
    expect(s.activeTabId).toBe('b');
  });

  it('switching to an already-open chat focuses its tab without closing the current document tab', () => {
    useChatTabsStore.setState({ openIds: ['chat-a'], hydrated: true } as any);
    Object.assign(chatState, { mode: 'chat', activeChatId: 'chat-a' });
    selectSidebarChat('chat-a');
    const s = useStore.getState();
    expect(s.openTabIds).toEqual(['a', 'b']);
    expect(useChatTabsStore.getState().openIds).toEqual(['chat-a']);
    expect(s.activeEntityId).toBe('chat');
  });

  it('middle-click page opens a new tab first in header order; existing tab just focuses at front', () => {
    openEntityInNewTab('c');
    let s = useStore.getState();
    expect(s.openTabIds).toEqual(['a', 'b', 'c']);
    expect(s.headerTabOrder[0]).toBe('doc:c');
    expect(s.activeEntityId).toBe('c');

    openEntityInNewTab('b');
    s = useStore.getState();
    expect(s.openTabIds).toEqual(['a', 'b', 'c']);
    expect(s.headerTabOrder[0]).toBe('doc:b');
    expect(s.activeEntityId).toBe('b');
  });

  it('middle-click chat opens a new tab first in header order; existing tab focuses at front', () => {
    openChatInNewTab('chat-x');
    let s = useStore.getState();
    expect(useChatTabsStore.getState().openIds).toEqual(['chat-x']);
    expect(s.headerTabOrder[0]).toBe('chat:chat-x');
    expect(s.activeEntityId).toBe('chat');

    openChatInNewTab('chat-x');
    s = useStore.getState();
    expect(useChatTabsStore.getState().openIds).toEqual(['chat-x']);
    expect(s.headerTabOrder[0]).toBe('chat:chat-x');
    expect(chatState.activeChatId).toBe('chat-x');
  });

  it('fullscreen: sidebar page replaces the focused document tab', () => {
    selectSidebarEntity('c');
    const s = useStore.getState();
    expect(s.openTabIds).toEqual(['c', 'b']);
    expect(s.headerTabOrder).toEqual(['doc:c', 'doc:b']);
    expect(s.activeEntityId).toBe('c');
    expect(s.splitViewActive).toBe(false);
  });

  it('fullscreen: sidebar chat replaces the focused document tab', () => {
    selectSidebarChat('chat-new');
    const s = useStore.getState();
    expect(s.openTabIds).toEqual(['b']);
    expect(useChatTabsStore.getState().openIds).toEqual(['chat-new']);
    expect(s.headerTabOrder).toContain('chat:chat-new');
    expect(s.headerTabOrder).not.toContain('doc:a');
    expect(s.activeEntityId).toBe('chat');
    expect(s.activeTabId).toBeNull();
  });

  it('fullscreen: switching chat sessions replaces the focused chat tab', () => {
    useStore.setState({ activeEntityId: 'chat', activeTabId: null, openTabIds: ['b'] } as any);
    useChatTabsStore.setState({ openIds: ['chat-a'], hydrated: true } as any);
    Object.assign(chatState, { mode: 'chat', activeChatId: 'chat-a' });
    selectSidebarChat('chat-b');
    expect(useChatTabsStore.getState().openIds).toEqual(['chat-b']);
    expect(useStore.getState().activeEntityId).toBe('chat');
  });

  it('fullscreen: sidebar page replaces the focused chat tab', () => {
    useStore.setState({ activeEntityId: 'chat', activeTabId: null, openTabIds: ['b'] } as any);
    useChatTabsStore.setState({ openIds: ['chat-a'], hydrated: true } as any);
    Object.assign(chatState, { mode: 'chat', activeChatId: 'chat-a' });
    selectSidebarEntity('c');
    const s = useStore.getState();
    expect(useChatTabsStore.getState().openIds).toEqual([]);
    expect(s.openTabIds).toContain('c');
    expect(s.activeEntityId).toBe('c');
  });

  it('split: sidebar page replaces the focused workspace note tab', () => {
    useStore.setState({ splitViewActive: true, splitViewLeftId: 'a', splitViewRightId: 'chat' } as any);
    selectSidebarEntity('c');
    const s = useStore.getState();
    expect(s.splitViewActive).toBe(true);
    expect(s.splitViewLeftId).toBe('c');
    expect(s.openTabIds).toEqual(['c', 'b']);
    expect(s.splitViewRightId).toBe('chat');
  });

  it('split: browser tab is protected and a new tab is added instead', () => {
    useStore.setState({
      splitViewActive: true,
      splitViewLeftId: 'browser',
      splitViewRightId: 'chat',
      openTabIds: ['a'],
    } as any);
    selectSidebarEntity('c');
    const s = useStore.getState();
    expect(s.splitViewActive).toBe(true);
    expect(s.openTabIds).toEqual(['a', 'c']);
    expect(s.splitViewLeftId).toBe('c');
    expect(useBrowserTabsStore.getState().tabs).toHaveLength(1);
  });

  it('split: launcher tab is replaced by the page', () => {
    useLauncherTabsStore.setState({ tabs: [{ id: 'lt1' }], activeId: 'lt1', hydrated: true } as any);
    useStore.setState({
      splitViewActive: true,
      splitViewLeftId: 'launcher',
      splitViewRightId: 'chat',
      openTabIds: [],
    } as any);
    selectSidebarEntity('c');
    const s = useStore.getState();
    expect(useLauncherTabsStore.getState().tabs).toEqual([]);
    expect(s.openTabIds).toEqual(['c']);
    expect(s.splitViewLeftId).toBe('c');
    expect(s.splitViewActive).toBe(true);
  });

  it('split: main page opens in the workspace column, leaves workspace tabs unfocused and keeps chat', () => {
    useChatTabsStore.setState({ openIds: ['chat-x'], hydrated: true } as any);
    Object.assign(chatState, { mode: 'chat', activeChatId: 'chat-x' });
    useStore.setState({
      splitViewActive: true,
      splitViewLeftId: 'a',
      splitViewRightId: 'chat',
      openTabIds: ['a'],
      activeTabId: 'a',
    } as any);
    selectSidebarMainPage('tracker');
    const s = useStore.getState();
    expect(s.splitViewActive).toBe(true);
    expect(s.splitViewLeftId).toBe('tracker');
    expect(s.splitViewRightId).toBe('chat');
    expect(s.openTabIds).toEqual(['a']);
    expect(s.activeTabId).toBeNull();
    expect(s.activeEntityId).toBe('tracker');
    expect(useChatTabsStore.getState().openIds).toEqual(['chat-x']);
  });

  it('fullscreen: main page opens with all tabs unfocused and no tab entry', () => {
    selectSidebarMainPage('dashboard');
    const s = useStore.getState();
    expect(s.activeEntityId).toBe('dashboard');
    expect(s.activeTabId).toBeNull();
    expect(s.openTabIds).toEqual(['a', 'b']);
    expect(s.splitViewActive).toBe(false);
  });
});
