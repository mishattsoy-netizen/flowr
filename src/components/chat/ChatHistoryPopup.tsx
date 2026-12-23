'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { useChatStore } from '@/data/chatStore';
import { shortAgo } from '@/lib/chat/timeAgo';
import { cn } from '@/lib/utils';
import { useNowMinute } from './useNowMinute';

/** How many recent chats the collapsed popup shows before "All chats…". */
const MAX_COLLAPSED_ROWS = 5;

/**
 * Chat history popup for the chat pane header (5l.3).
 * Lists the most recent chats (≤5 when collapsed) with the sidebar's activity dot colours
 * (blue + pulse = running, amber = waiting for you, white = unread reply, red = error) and a dim
 * compact time (now · 5m · 2h · 3d). Search appears once there are more than 5 chats; the footer
 * "All chats…" expands the list in place. Picking a row opens that chat in the current pane.
 */
export function ChatHistoryPopup({ onClose }: { onClose: () => void }) {
  const conversations = useChatStore((s) => s.conversations);
  const activeChatId = useChatStore((s) => s.activeChatId);
  const mode = useChatStore((s) => s.mode);
  const sessions = useChatStore((s) => s.sessions);
  const openChat = useChatStore((s) => s.openChat);
  const now = useNowMinute();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Close on outside pointer / Escape.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target && typeof target.closest === 'function' && target.closest('[data-chat-history-trigger]')) return;
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const showSearch = conversations.length > MAX_COLLAPSED_ROWS;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => (c.title || '').toLowerCase().includes(q));
  }, [conversations, query]);
  const visible = expanded || query.trim() ? filtered : filtered.slice(0, MAX_COLLAPSED_ROWS);

  const dotClass = (id: string): string | null => {
    const s = sessions[id];
    if (!s) return null;
    if (s.error) return 'bg-red-500';
    if (s.waitingApproval) return 'bg-amber-500';
    if (s.isStreaming) return 'bg-[var(--brand-blue)] animate-pulse';
    if (s.unread) return 'bg-[var(--bone-100)]';
    return null;
  };

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label="Chat history"
      className="pointer-events-auto absolute left-0 top-[calc(100%+6px)] z-40 w-[340px] overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] shadow-[0_16px_48px_rgba(0,0,0,0.45)]"
    >
      {showSearch ? (
        <div className="border-b border-[var(--bone-10)] p-2">
          <div className="flex items-center gap-2 rounded-[8px] bg-[var(--bone-6)] px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--bone-45)]" strokeWidth={2} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chats…"
              aria-label="Search chats"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-40)]"
            />
          </div>
        </div>
      ) : null}
      <div className={cn('p-1.5', expanded && 'max-h-[min(60vh,420px)] overflow-y-auto scrollbar-thin')}>
        {visible.length === 0 ? (
          <div className="px-2.5 py-3 text-[12.5px] text-[var(--bone-45)]">No chats found</div>
        ) : (
          visible.map((c) => {
            const dot = dotClass(c.id);
            const ts = Date.parse(c.updated || c.created || '');
            const isActive = mode === 'chat' && c.id === activeChatId;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  void openChat(c.id);
                  onClose();
                }}
                className={cn(
                  'flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--hover-bg)]',
                  isActive && 'bg-[var(--bone-6)]',
                )}
              >
                <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--bone-90)]">{c.title || 'Untitled chat'}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {dot ? <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dot)} aria-hidden="true" /> : null}
                  {Number.isFinite(ts) ? (
                    <span className="text-[11px] tabular-nums text-[var(--bone-40)]" title={new Date(ts).toLocaleString()}>
                      {shortAgo(ts, now)}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })
        )}
      </div>
      {conversations.length > MAX_COLLAPSED_ROWS ? (
        <div className="border-t border-[var(--bone-10)] p-1.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="w-full rounded-[8px] px-2.5 py-1.5 text-left text-[12.5px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
          >
            {expanded ? 'Show fewer' : 'All chats…'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
