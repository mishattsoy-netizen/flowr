"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Square,
  Terminal,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { chatSessionKey, useChatStore } from "@/data/chatStore";
import { useStore } from "@/data/store";
import { useIslandEnabled, loadIslandSetting } from "@/data/islandSettings";
import {
  attentionKey,
  buildIslandItems,
  islandSummary,
  topIslandItems,
  type IslandItem,
  type IslandItemKind,
} from "@/lib/island/items";

/**
 * Sidebar activity island (Slice 5i.1–5i.3, docs/dynamic-island-scope.md).
 *
 * Floats above the sidebar's bottom block (Search / Plugins / vault) and shows
 * the most useful live thing right now: a chat waiting for approval, an open
 * question / delete card, an errored chat, running turns (with Stop), or an
 * unread reply. Compact = one pill; expanded = up to three rows.
 */

const CARD_SHADOW = "shadow-[0_8px_24px_rgba(0,0,0,0.35)]";
const ROW_LIMIT = 3;

const KIND_ICON: Record<IslandItemKind, typeof Activity> = {
  approval: Terminal,
  input: CircleHelp,
  error: AlertTriangle,
  running: Activity,
  ready: Check,
};

function kindColor(kind: IslandItemKind): string {
  if (kind === "approval") return "text-amber-400";
  if (kind === "input") return "text-blue-400";
  if (kind === "error") return "text-danger";
  if (kind === "ready") return "text-emerald-400";
  return "text-blue-400";
}

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function openItem(item: IslandItem) {
  if (!item.chatId) return;
  void useChatStore.getState().openChat(item.chatId);
  useStore.getState().setActiveEntityId("chat");
}

export function ActivityIsland() {
  const enabled = useIslandEnabled();
  const sessions = useChatStore((s) => s.sessions);
  const conversations = useChatStore((s) => s.conversations);
  const stopChat = useChatStore((s) => s.stopChat);
  const activeChatId = useChatStore((s) => s.activeChatId);
  const mode = useChatStore((s) => s.mode);
  const activeEntityId = useStore((s) => s.activeEntityId);
  /** The chat the user is actually looking at right now (chat view open on it). */
  const viewingChatId = activeEntityId === "chat" && mode === "chat" ? activeChatId : null;

  // Chats whose turn finished in the background while the user was elsewhere.
  const [readyChats, setReadyChats] = useState<Record<string, { title: string; at: number }>>({});
  const prevRunningRef = useRef<Set<string>>(new Set());

  const [expanded, setExpanded] = useState(false);
  const [hover, setHover] = useState(false);
  const [now, setNow] = useState(0);
  const startedAtRef = useRef<Map<string, number>>(new Map());
  const lastAttentionRef = useRef<string | null>(null);

  useEffect(() => {
    void loadIslandSetting();
  }, []);

  // A reply that finishes off-screen shows as "Reply ready" until that chat is opened.
  useEffect(() => {
    const prev = prevRunningRef.current;
    const nowRunning = new Set(
      Object.values(sessions)
        .filter((sess) => sess.isStreaming && !!sess.chatId && !sess.error)
        .map((sess) => sess.chatId as string),
    );
    const finished = [...prev].filter((id) => !nowRunning.has(id));
    prevRunningRef.current = nowRunning;
    if (finished.length === 0) return;
    setReadyChats((cur) => {
      const next = { ...cur };
      for (const id of finished) {
        if (id === viewingChatId) continue;
        if (sessions[id]?.error) continue;
        next[id] = { title: "", at: Date.now() };
      }
      return next;
    });
  }, [sessions, viewingChatId]);

  // Opening the chat clears its ready row.
  useEffect(() => {
    if (!viewingChatId) return;
    setReadyChats((cur) => {
      if (!(viewingChatId in cur)) return cur;
      const next = { ...cur };
      delete next[viewingChatId];
      return next;
    });
  }, [viewingChatId]);

  const readyList = useMemo(
    () => Object.entries(readyChats).map(([id, v]) => ({ id, title: v.title, updatedAt: v.at })),
    [readyChats],
  );

  const items = useMemo(
    () => buildIslandItems({ sessions, conversations, readyChats: readyList }),
    [sessions, conversations, readyList],
  );
  const hasRunning = items.some((i) => i.kind === "running");
  const attention = attentionKey(items);

  // Remember when each running chat was first seen so the timer can count up.
  useEffect(() => {
    const starts = startedAtRef.current;
    const liveIds = new Set(items.filter((i) => i.kind === "running").map((i) => i.id));
    const stamp = Date.now();
    for (const id of liveIds) if (!starts.has(id)) starts.set(id, stamp);
    for (const id of [...starts.keys()]) if (!liveIds.has(id)) starts.delete(id);
  }, [items]);

  // Tick the elapsed timer only while something is running.
  useEffect(() => {
    if (!hasRunning) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [hasRunning]);

  // Pull the island open when a new needs-you item shows up (never steals focus).
  useEffect(() => {
    if (attention && attention !== lastAttentionRef.current) setExpanded(true);
    lastAttentionRef.current = attention;
  }, [attention]);

  const close = useCallback(() => {
    setExpanded(false);
    setHover(false);
  }, []);

  /** Stop a running turn from the island (saved chats by id, unsaved new/temp through the active session). */
  const stopItem = useCallback(
    (item: IslandItem) => {
      if (item.chatId) {
        stopChat(item.chatId);
        return;
      }
      const st = useChatStore.getState();
      if (item.sessionKey && chatSessionKey(st) === item.sessionKey) st.stop();
    },
    [stopChat],
  );

  // Fold back to the capsule a few seconds after the last item clears.
  useEffect(() => {
    if (items.length > 0 || !expanded) return;
    const t = window.setTimeout(() => setExpanded(false), 4000);
    return () => window.clearTimeout(t);
  }, [items.length, expanded]);

  if (!enabled) return null;

  const { shown, more } = topIslandItems(items, ROW_LIMIT);
  const top = items[0] ?? null;
  const open = expanded || hover;

  const elapsedFor = (item: IslandItem): string | null => {
    if (item.kind !== "running") return null;
    const start = startedAtRef.current.get(item.id);
    if (!start) return null;
    const base = now || start;
    return formatElapsed(base - start);
  };

  const card = (
    <div
      className={cn(
        "rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-1",
        CARD_SHADOW,
      )}
    >
      <div className="flex items-center justify-between px-2 pb-1 pt-0.5">
        <span className="text-[11.5px] font-medium text-[var(--bone-60)]">Activity</span>
        <button
          type="button"
          aria-label="Collapse activity"
          title="Collapse"
          onClick={(e) => {
            e.stopPropagation();
            close();
          }}
          className="flex h-5 w-5 items-center justify-center rounded-[6px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
        >
          <ChevronDown strokeWidth={2} className="h-3.5 w-3.5" />
        </button>
      </div>

      {shown.length === 0 ? (
        <div className="px-2 pb-1.5 text-[12px] text-[var(--bone-60)]">Nothing running</div>
      ) : (
        <div className="flex flex-col gap-[2px]">
          {shown.map((item) => {
            const Icon = KIND_ICON[item.kind];
            const elapsed = elapsedFor(item);
            return (
              <div
                key={`${item.id}:${item.kind}`}
                role="button"
                tabIndex={0}
                onClick={() => {
                  openItem(item);
                  close();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openItem(item);
                    close();
                  }
                }}
                className="flex cursor-pointer items-center gap-2 rounded-[10px] px-2 py-1.5 transition-colors hover:bg-[var(--hover-bg)]"
              >
                <Icon strokeWidth={2} className={cn("h-3.5 w-3.5 shrink-0", kindColor(item.kind))} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-medium leading-[17px] text-[var(--bone-90)]">
                    {item.title}
                  </div>
                  <div className="flex items-center gap-1.5 truncate text-[11.5px] leading-[15px] text-[var(--bone-60)]">
                    <span className="truncate">{item.detail}</span>
                    {elapsed && (
                      <span className="shrink-0 tabular-nums text-[var(--bone-35)]">{elapsed}</span>
                    )}
                  </div>
                </div>
                {item.kind === "running" && (item.chatId || item.sessionKey) && (
                  <button
                    type="button"
                    aria-label={`Stop ${item.title}`}
                    title="Stop"
                    onClick={(e) => {
                      e.stopPropagation();
                      stopItem(item);
                    }}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
                  >
                    <Square strokeWidth={2} className="h-3 w-3 fill-current" />
                  </button>
                )}
              </div>
            );
          })}
          {more > 0 && (
            <div className="px-2 pb-1 pt-0.5 text-[11.5px] text-[var(--bone-35)]">+{more} more</div>
          )}
        </div>
      )}
    </div>
  );

  const pillSummary = top ? islandSummary(items) : "Nothing running";
  const TopIcon = top ? KIND_ICON[top.kind] : Activity;
  const pill = (
    <button
      type="button"
      onClick={() => setExpanded(true)}
      aria-label="Activity island"
      title={pillSummary}
      className={cn(
        "flex h-9 w-full items-center gap-2 rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-2.5 text-left transition-colors hover:border-[var(--bone-15)]",
        CARD_SHADOW,
      )}
    >
      <TopIcon
        strokeWidth={2}
        className={cn("h-3.5 w-3.5 shrink-0", top ? kindColor(top.kind) : "text-[var(--bone-35)]")}
      />
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-[12.5px] font-medium",
          top ? "text-[var(--bone-90)]" : "font-normal text-[var(--bone-60)]",
        )}
      >
        {pillSummary}
      </span>
      {items.length > 1 && (
        <span className="shrink-0 rounded-[6px] bg-[var(--bone-6)] px-1.5 py-[1px] text-[11px] font-medium tabular-nums text-[var(--bone-70)]">
          {items.length}
        </span>
      )}
      <ChevronUp strokeWidth={2} className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" />
    </button>
  );

  return (
    <div
      className="absolute bottom-full left-2 right-2 z-20 mb-2 flex flex-col"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {open ? card : pill}
    </div>
  );
}
