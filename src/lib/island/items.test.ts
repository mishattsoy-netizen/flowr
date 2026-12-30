import { describe, expect, it } from 'vitest';
import {
  attentionKey,
  buildIslandItems,
  filterStaleIslandFailures,
  islandSummary,
  topIslandItems,
  type IslandConversation,
  type IslandSession,
} from './items';

function session(patch: Partial<IslandSession> & { key: string }): IslandSession {
  const mode = patch.mode ?? 'chat';
  return {
    chatId: mode === 'chat' ? (patch.chatId !== undefined ? patch.chatId : patch.key) : null,
    mode,
    isStreaming: false,
    status: null,
    waitingApproval: false,
    unread: false,
    error: null,
    updatedAt: 100,
    ...patch,
  };
}

function conv(id: string, title: string, extra: Partial<IslandConversation> = {}): IslandConversation {
  return { id, title, updated: '2026-12-22T10:00:00.000Z', ...extra };
}

describe('buildIslandItems', () => {
  it('returns nothing when there are no sessions or flags', () => {
    expect(buildIslandItems({ sessions: {}, conversations: [conv('c1', 'Trip plan')] })).toEqual([]);
  });

  it('orders approval before input, error, running and ready', () => {
    const items = buildIslandItems({
      sessions: {
        c1: session({ key: 'c1', unread: true, updatedAt: 5 }),
        c2: session({ key: 'c2', isStreaming: true, status: 'Searching the web…', updatedAt: 4 }),
        c3: session({ key: 'c3', error: { title: 'Provider error', message: 'Rate limited' }, updatedAt: 3 }),
        c4: session({ key: 'c4', isStreaming: true, waitingApproval: true, updatedAt: 2 }),
      },
      conversations: [
        conv('c1', 'Unread chat'),
        conv('c2', 'Running chat'),
        conv('c3', 'Failed chat'),
        conv('c4', 'Approval chat'),
        conv('c5', 'Question chat', { needs_input: true }),
      ],
    });
    expect(items.map((i) => i.kind)).toEqual(['approval', 'input', 'error', 'running', 'ready']);
    expect(items[0].title).toBe('Approval chat');
    expect(items[1].title).toBe('Question chat');
    expect(items[3].detail).toBe('Searching the web…');
    expect(items[4].detail).toBe('Reply ready');
  });

  it('does not double-list a chat that has a live session and needs_input flag', () => {
    const items = buildIslandItems({
      sessions: { c1: session({ key: 'c1', isStreaming: true, status: 'Thinking…' }) },
      conversations: [conv('c1', 'Live chat', { needs_input: true, error_pending: true })],
    });
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('running');
  });

  it('uses conversation flags without a session (after reload)', () => {
    const items = buildIslandItems({
      sessions: {},
      conversations: [
        conv('c1', 'Delete request', { needs_input: true }),
        conv('c2', 'Broken chat', { error_pending: true }),
      ],
    });
    expect(items.map((i) => [i.chatId, i.kind])).toEqual([
      ['c1', 'input'],
      ['c2', 'error'],
    ]);
  });

  it('keeps only the highest-priority row per chat', () => {
    // A chat that is streaming AND errored (stale error flag) shows as running, not twice.
    const items = buildIslandItems({
      sessions: {
        c1: session({ key: 'c1', isStreaming: true, unread: true, error: { message: 'old error' } }),
      },
      conversations: [conv('c1', 'Chat')],
    });
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('running');
  });

  it('skips sessions that are stopping', () => {
    const items = buildIslandItems({
      sessions: { c1: session({ key: 'c1', isStreaming: false, stopping: true, unread: true }) },
      conversations: [conv('c1', 'Chat')],
    });
    expect(items).toEqual([]);
  });

  it('names unsaved chats and falls back when a title is missing', () => {
    const items = buildIslandItems({
      sessions: {
        new: session({ key: 'new', chatId: null, mode: 'new', isStreaming: true }),
        temp: session({ key: 'temp', chatId: null, mode: 'temp', isStreaming: true }),
      },
      conversations: [],
    });
    expect(items.map((i) => i.title).sort()).toEqual(['New chat', 'Temp chat']);
    expect(items[0].chatId).toBeNull();
  });

  it('falls back to the error title when no message is present', () => {
    const items = buildIslandItems({
      sessions: { c1: session({ key: 'c1', error: { title: 'No API key' } }) },
      conversations: [],
    });
    expect(items[0].detail).toBe('No API key');
  });

  it('adds a ready row for a chat that just finished in the background', () => {
    const items = buildIslandItems({
      sessions: {},
      conversations: [conv('c1', 'Essay draft')],
      readyChats: [{ id: 'c1', updatedAt: 50 }, { id: 'c2', title: 'Fresh chat', updatedAt: 60 }],
    });
    expect(items.map((i) => [i.id, i.kind, i.title])).toEqual([
      ['c2', 'ready', 'Fresh chat'],
      ['c1', 'ready', 'Essay draft'],
    ]);
  });

  it('does not add a ready row when the chat already needs the user', () => {
    const items = buildIslandItems({
      sessions: { c1: session({ key: 'c1', error: { message: 'Boom' } }) },
      conversations: [conv('c1', 'Broken')],
      readyChats: [{ id: 'c1' }],
    });
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('error');
  });

  it('marks a recovered interrupted turn as status "interrupted"', () => {
    const items = buildIslandItems({
      sessions: {
        c1: session({
          key: 'c1',
          error: { title: 'Interrupted reply', message: 'Interrupted — open the chat to continue or discard it.' },
        }),
      },
      conversations: [],
    });
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('error');
    expect(items[0].status).toBe('interrupted');
  });
});

describe('filterStaleIslandFailures', () => {
  const HOUR = 60 * 60 * 1000;
  const NOW = 1_800_000_000_000;
  const iso = (ms: number) => new Date(ms).toISOString();

  it('shows a fresh interrupted row (< 24h) and hides a stale one (> 24h)', () => {
    const fresh = buildIslandItems({
      sessions: {
        c1: session({ key: 'c1', updatedAt: NOW - 2 * HOUR, error: { title: 'Interrupted reply' } }),
      },
      conversations: [],
    });
    expect(filterStaleIslandFailures(fresh, NOW).map((i) => i.id)).toEqual(['c1']);

    const stale = buildIslandItems({
      sessions: {
        c1: session({ key: 'c1', updatedAt: NOW - 25 * HOUR, error: { title: 'Interrupted reply' } }),
      },
      conversations: [],
    });
    expect(stale[0].status).toBe('interrupted');
    expect(filterStaleIslandFailures(stale, NOW)).toEqual([]);
  });

  it('hides a stale error row (conversation error_pending and session error)', () => {
    const fromConversation = buildIslandItems({
      sessions: {},
      conversations: [conv('c1', 'Broken', { error_pending: true, updated: iso(NOW - 30 * HOUR) })],
    });
    expect(filterStaleIslandFailures(fromConversation, NOW)).toEqual([]);

    const fromSession = buildIslandItems({
      sessions: { c2: session({ key: 'c2', updatedAt: NOW - 26 * HOUR, error: { message: 'Rate limited' } }) },
      conversations: [],
    });
    expect(filterStaleIslandFailures(fromSession, NOW)).toEqual([]);

    // Still fresh → stays.
    const freshError = buildIslandItems({
      sessions: {},
      conversations: [conv('c3', 'Just failed', { error_pending: true, updated: iso(NOW - 1 * HOUR) })],
    });
    expect(filterStaleIslandFailures(freshError, NOW).map((i) => i.id)).toEqual(['c3']);
  });

  it('keeps stale completed (ready) and running rows regardless of age', () => {
    const items = buildIslandItems({
      sessions: {
        c1: session({ key: 'c1', isStreaming: true, status: 'Working…', updatedAt: NOW - 72 * HOUR }),
        c2: session({ key: 'c2', unread: true, updatedAt: NOW - 72 * HOUR }),
      },
      conversations: [conv('c1', 'Running'), conv('c2', 'Done')],
    });
    expect(items.map((i) => [i.id, i.kind])).toEqual([
      ['c1', 'running'],
      ['c2', 'ready'],
    ]);
    expect(filterStaleIslandFailures(items, NOW).map((i) => i.id)).toEqual(['c1', 'c2']);
  });

  it('keeps queued / awaiting rows and failures with an unknown timestamp', () => {
    const items = [
      {
        id: 'q1',
        kind: 'input' as const,
        priority: 2,
        chatId: 'q1',
        sessionKey: null,
        title: 'Question',
        detail: 'Needs your answer',
        status: 'queued',
        updatedAt: NOW - 48 * HOUR,
      },
      {
        id: 'u1',
        kind: 'error' as const,
        priority: 3,
        chatId: 'u1',
        sessionKey: null,
        title: 'Undated failure',
        detail: 'Last reply failed',
        status: 'error',
        updatedAt: 0,
      },
      {
        id: 'i1',
        kind: 'ready' as const,
        priority: 5,
        chatId: 'i1',
        sessionKey: null,
        title: 'Interrupted (status only)',
        detail: 'Interrupted',
        status: 'interrupted',
        updatedAt: NOW - 48 * HOUR,
      },
    ];
    expect(filterStaleIslandFailures(items, NOW).map((i) => i.id)).toEqual(['q1', 'u1']);
  });
});

describe('topIslandItems / summary / attentionKey', () => {
  const items = buildIslandItems({
    sessions: {
      c1: session({ key: 'c1', isStreaming: true, status: 'Thinking…' }),
      c2: session({ key: 'c2', isStreaming: true, status: 'Reading notes' }),
      c3: session({ key: 'c3', unread: true }),
      c4: session({ key: 'c4', unread: true }),
    },
    conversations: [conv('c1', 'A'), conv('c2', 'B'), conv('c3', 'C'), conv('c4', 'D')],
  });

  it('limits to 3 rows and reports the rest', () => {
    const { shown, more } = topIslandItems(items);
    expect(shown).toHaveLength(3);
    expect(more).toBe(1);
  });

  it('summarises running chats together and attention items individually', () => {
    expect(islandSummary(items)).toBe('2 chats working');
    expect(islandSummary([])).toBe('Nothing running');
    const approval = buildIslandItems({
      sessions: { c1: session({ key: 'c1', isStreaming: true, waitingApproval: true }) },
      conversations: [conv('c1', 'Deploy')],
    });
    expect(islandSummary(approval)).toBe('Deploy · Waiting for your approval');
  });

  it('only flags needs-you items as new attention', () => {
    expect(attentionKey(items)).toBeNull();
    const approval = buildIslandItems({
      sessions: { c1: session({ key: 'c1', isStreaming: true, waitingApproval: true }) },
      conversations: [conv('c1', 'Deploy')],
    });
    expect(attentionKey(approval)).toBe('c1:approval');
  });
});
