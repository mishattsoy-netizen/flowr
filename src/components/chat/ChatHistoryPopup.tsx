'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { useChatStore } from '@/data/chatStore';
import { shortAgo } from '@/lib/chat/timeAgo';
import { cn } from '@/lib/utils';
import { useNowMinute } from './useNowMinute';
import { ScrollFade } from '@/components/ui/ScrollFade';

/** How many recent chats the collapsed popup shows before "All chats…". */
const MAX_COLLAPSED_ROWS = 5;

/**
 * Chat history popup for the chat pane header (5l.3).
 * Uses the same popup as the fullscreen "+" / column picker (flowr-menu): boxed search
 * field, flowr-menu rows and colours. Lists the most recent chats (≤5 when collapsed) with
 * the sidebar's activity-dot colours (blue + pulse = running, amber = waiting for you,
 * white = unread reply, red = error) and a dim compact time (now · 5m · 2h · 3d).
 * Search appears once there are more than 5 chats; the footer "All chats…" expands the
 * list in place. Picking a row opens that chat in the current pane.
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
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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

  // Focus the search field on open when it is shown (after the opening click settles).
  useEffect(() => {
    if (!showSearch) return;
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [showSearch]);

  // Keep the highlight on the top match for every new query.
  useEffect(() => {
    setActiveIndex(0);
  }, [query, expanded]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => (c.title || '').toLowerCase().includes(q));
  }, [conversations, query]);
  const visible = expanded || query.trim() ? filtered : filtered.slice(0, MAX_COLLAPSED_ROWS);

  const pick = (id: string) => {
    void openChat(id);
    onClose();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!visible.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % visible.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + visible.length) % visible.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const c = visible[Math.min(activeIndex, visible.length - 1)];
      if (c) pick(c.id);
    }
  };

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
      className="flowr-menu pointer-events-auto absolute left-0 top-[calc(100%+6px)] z-40 w-[300px] [-webkit-app-region:no-drag]"
    >
      {showSearch ? (
        <div className="relative mb-1">
          <Search strokeWidth={1.75} className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--bone-35)]" />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Search chats…"
            aria-label="Search chats"
            className="h-8 w-full rounded-[8px] border border-[var(--bone-6)] bg-[var(--bone-3)] pl-8 pr-2.5 text-[12.5px] text-[var(--bone-100)] placeholder:text-[var(--bone-35)] outline-none transition-colors focus:border-[var(--brand-blue)]"
          />
        </div>
      ) : null}
      <ScrollFade
        className={cn(
          'flex flex-col gap-[1px]',
          (expanded || query.trim().length > 0) && 'max-h-[min(60vh,420px)] overflow-y-auto flowr-menu-scroll',
        )}
      >
        {visible.length === 0 ? (
          <div className="px-2 py-2 text-[12.5px] text-[var(--bone-35)]">No chats found</div>
        ) : (
          visible.map((c, i) => {
            const dot = dotClass(c.id);
            const ts = Date.parse(c.updated || c.created || '');
            const isActive = mode === 'chat' && c.id === activeChatId;
            return (
              <button
                key={c.id}
                type="button"
                aria-current={isActive ? 'true' : undefined}
                onMouseEnter={() => setActiveIndex(i)}
                onClick={() => pick(c.id)}
                className={cn('flowr-menu-item', i === activeIndex && 'bg-[var(--hover-bg)]')}
              >
                <span className="min-w-0 flex-1 truncate">{c.title || 'Untitled chat'}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {dot ? <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dot)} aria-hidden="true" /> : null}
                  {Number.isFinite(ts) ? (
                    <span className="text-[11px] tabular-nums text-[var(--bone-35)]" title={new Date(ts).toLocaleString()}>
                      {shortAgo(ts, now)}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })
        )}
      </ScrollFade>
      {conversations.length > MAX_COLLAPSED_ROWS ? (
        <div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flowr-menu-item text-[var(--bone-60)]"
          >
            <span className="min-w-0 flex-1 truncate">{expanded ? 'Show fewer' : 'All chats…'}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
