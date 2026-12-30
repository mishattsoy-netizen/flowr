"use client";

import { Tooltip } from "@/components/layout/Tooltip"
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Pin, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import { chatSessionKey, lastUserRequestFor, pendingApprovalsFor, useChatStore } from "@/data/chatStore";
import { useStore } from "@/data/store";
import { useIslandEnabled, loadIslandSetting } from "@/data/islandSettings";
import {
  attentionKey,
  buildIslandItems,
  filterStaleIslandFailures,
  islandSummary,
  topIslandItems,
  type IslandItem,
  type IslandItemKind,
} from "@/lib/island/items";
import type { ApprovalChoice } from "@/data/chatStore";

/**
 * Sidebar activity island (Slice 5i.1–5i.3, docs/dynamic-island-scope.md).
 *
 * Floats above the sidebar's bottom block (Search / Plugins / vault) and shows
 * the most useful live thing right now: a chat waiting for approval, an open
 * question / delete card, an errored chat, running turns (with Stop), or an
 * unread reply. Compact = one pill; expanded = up to three rows.
 *
 * Status dots match the sidebar chat list: blue + pulse = running, amber =
 * waiting for you, white = new reply, red = error. The island hides itself when
 * there is nothing to show and can be pinned open until it empties.
 */

const ROW_LIMIT = 3;
const PIN_KEY = "flowr.island.pinned";

/** Same dot language as the sidebar chat rows. */
function dotClass(kind: IslandItemKind): string {
  if (kind === "running") return "bg-[var(--brand-blue)] animate-pulse";
  if (kind === "approval" || kind === "input") return "bg-amber-500";
  if (kind === "error") return "bg-danger";
  return "bg-[var(--bone-100)]";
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
  const splitViewActive = useStore((s) => s.splitViewActive);
  const splitActiveColumn = useStore((s) => s.splitActiveColumn);
  const splitViewLeftId = useStore((s) => s.splitViewLeftId);
  const splitViewRightId = useStore((s) => s.splitViewRightId);
  /** The chat the user is actually looking at right now (chat view open on it). */
  const viewingChatId = activeEntityId === "chat" && mode === "chat" ? activeChatId : null;
  /** Fullscreen chat has its own status/approval UI — the island only shows outside it (split view keeps it). */
  const hideForChat = activeEntityId === "chat" && !splitViewActive;
  /** In split view the island lives on the chat sidebar tab only; hide it on the Home tab. */
  const activeSplitColId = splitActiveColumn === "right" ? splitViewRightId : splitViewLeftId;
  const hideForSplitSidebar = splitViewActive && activeSplitColId !== "chat";

  // Chats whose turn finished in the background while the user was elsewhere.
  const [readyChats, setReadyChats] = useState<Record<string, { title: string; at: number }>>({});
  const prevRunningRef = useRef<Set<string>>(new Set());

  const [pinned, setPinned] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [hover, setHover] = useState(false);
  const [now, setNow] = useState(0);
  const startedAtRef = useRef<Map<string, number>>(new Map());
  const lastAttentionRef = useRef<string | null>(null);

  useEffect(() => {
    void loadIslandSetting();
    // The chat list (needs-input / error flags) is otherwise only loaded by the Chat view.
    void useChatStore.getState().loadConversations();
    try {
      if (window.localStorage.getItem(PIN_KEY) === "1") setPinned(true);
    } catch {
      /* ignore storage failures */
    }
  }, []);

  // Server inbox: recovers turns / approvals that kept running after a refresh.
  useEffect(() => {
    if (!enabled) return;
    const tick = () => void useChatStore.getState().syncServerInbox();
    tick();
    const t = window.setInterval(tick, 2500);
    return () => window.clearInterval(t);
  }, [enabled]);

  const togglePin = useCallback(() => {
    setPinned((cur) => {
      const next = !cur;
      try {
        window.localStorage.setItem(PIN_KEY, next ? "1" : "0");
      } catch {
        /* ignore storage failures */
      }
      return next;
    });
  }, []);

  // Inline approval decisions (allow once / always / deny) go straight to the server by id.
  const [approvalBusy, setApprovalBusy] = useState<string | null>(null);
  const decideApproval = useCallback((approvalId: string, choice: ApprovalChoice) => {
    setApprovalBusy(approvalId);
    void useChatStore
      .getState()
      .resolveApproval(approvalId, choice)
      .finally(() => setApprovalBusy((cur) => (cur === approvalId ? null : cur)));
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

  // Slow clock so stale (24h+) failed / interrupted rows age out while the page stays open.
  const [staleClock, setStaleClock] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setStaleClock(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const items = useMemo(
    () =>
      filterStaleIslandFailures(
        buildIslandItems({ sessions, conversations, readyChats: readyList }),
        staleClock,
      ),
    [sessions, conversations, readyList, staleClock],
  );
  const hasRunning = items.some((i) => i.kind === "running");
  const attention = attentionKey(items);

  // Keep the last non-empty list while the island animates out (the last item clearing
  // must not unmount its own row mid-transition).
  const [lastItems, setLastItems] = useState<IslandItem[]>([]);
  useEffect(() => {
    if (items.length > 0) setLastItems(items);
  }, [items]);
  // Label rows with the user's latest request in that chat instead of the chat title.
  const displayItems = useMemo(() => {
    const base = items.length > 0 ? items : lastItems;
    return base.map((item) => {
      const req = lastUserRequestFor(item.chatId, item.sessionKey);
      return req ? { ...item, title: req } : item;
    });
    // Labels refresh whenever the item list is rebuilt (sessions/conversations are its inputs).
  }, [items, lastItems]);

  // Keep rows from jumping around while they are on screen: rows already shown hold their
  // order, new rows slot in by priority. Without this, two chats with the same priority
  // (e.g. two pending approvals) swap places whenever a poll bumps their updatedAt.
  const orderRef = useRef<string[]>([]);
  const orderedItems = useMemo(() => {
    const keyOf = (i: IslandItem) => `${i.id}:${i.kind}`;
    const prevIndex = new Map(orderRef.current.map((k, i) => [k, i]));
    const list = [...displayItems].sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      const pa = prevIndex.get(keyOf(a));
      const pb = prevIndex.get(keyOf(b));
      if (pa !== undefined && pb !== undefined) return pa - pb;
      if (pa !== undefined) return -1;
      if (pb !== undefined) return 1;
      return 0;
    });
    orderRef.current = list.map(keyOf);
    return list;
  }, [displayItems]);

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

  // Collapse "+N more" again once the list fits.
  useEffect(() => {
    if (displayItems.length <= ROW_LIMIT && showAll) setShowAll(false);
  }, [displayItems.length, showAll]);

  // Pull the island open when a new needs-you item shows up (never steals focus).
  useEffect(() => {
    if (attention && attention !== lastAttentionRef.current) setExpanded(true);
    lastAttentionRef.current = attention;
  }, [attention]);

  // Fold back to the capsule a few seconds after the last item clears.
  useEffect(() => {
    if (items.length > 0 || !expanded) return;
    const t = window.setTimeout(() => setExpanded(false), 4000);
    return () => window.clearTimeout(t);
  }, [items.length, expanded]);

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

  if (!enabled || hideForChat || hideForSplitSidebar) return null;

  const { shown, more } = topIslandItems(orderedItems, showAll ? orderedItems.length : ROW_LIMIT);
  const top = orderedItems[0] ?? null;
  const hasItems = items.length > 0;
  const open = hasItems && (pinned || expanded || hover);

  const elapsedFor = (item: IslandItem): string | null => {
    if (item.kind !== "running") return null;
    const start = startedAtRef.current.get(item.id);
    if (!start) return null;
    const base = now || start;
    return formatElapsed(base - start);
  };

  const card = (
    <div
      className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-1"
    >
      <div className="flex items-center justify-between pl-2 pr-2 pb-0.5">
        <span className="text-[11.5px] font-medium text-[var(--bone-60)]">Activity</span>
        <Tooltip
          content={pinned ? "Unpin — closes when the pointer leaves" : "Pin open until empty"}
          delay={400}
          ignoreSuppression
        >
          <button
            type="button"
            aria-label={pinned ? "Unpin activity island" : "Pin activity island"}
            aria-pressed={pinned}
            onClick={(e) => {
              e.stopPropagation();
              togglePin();
            }}
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] transition-colors hover:text-[var(--bone-100)]",
              pinned ? "text-[var(--bone-100)]" : "text-[var(--bone-60)]",
            )}
          >
            <Pin strokeWidth={2} className={cn("h-3.5 w-3.5", pinned && "fill-current")} />
          </button>
        </Tooltip>
      </div>

      <div className="flex flex-col gap-[2px]">
        {shown.map((item) => {
          const elapsed = elapsedFor(item);
          const canOpen = !!item.chatId;
          const canStop = item.kind === "running" && (!!item.chatId || !!item.sessionKey);
          const openButton = canOpen ? (
            <Tooltip content="Open chat" delay={400} ignoreSuppression>
              <button
                type="button"
                aria-label={`Open ${item.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  openItem(item);
                  if (!pinned) setExpanded(false);
                }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
              >
                <ArrowRight strokeWidth={2} className="h-4 w-4" />
              </button>
            </Tooltip>
          ) : null;

          if (item.kind === "approval") {
            const approvals = pendingApprovalsFor(item.chatId);
            return (
              <div key={`${item.id}:${item.kind}`} className="rounded-[10px] px-2 py-1.5">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    openItem(item);
                    if (!pinned) setExpanded(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openItem(item);
                      if (!pinned) setExpanded(false);
                    }
                  }}
                  className="flex cursor-pointer items-center gap-2"
                >
                  <span aria-hidden className={cn("h-[6px] w-[6px] shrink-0 rounded-full", dotClass(item.kind))} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium leading-[17px] text-[var(--bone-90)]">
                      {item.title}
                    </div>
                    <div className="truncate text-[11.5px] leading-[15px] text-[var(--bone-60)]">
                      {approvals.length > 1
                        ? `Wants to run ${approvals.length} commands`
                        : "Wants to run a command"}
                    </div>
                  </div>
                  {openButton}
                </div>
                {approvals.map((approval, idx) => {
                  const busy = approvalBusy === approval.id;
                  return (
                    <div key={approval.id} className={idx > 0 ? "mt-1.5" : undefined}>
                      <Tooltip content={approval.description || approval.command} delay={400} ignoreSuppression>
                        <div className="ml-[22px] mt-1 line-clamp-2 break-all rounded-[8px] bg-[var(--bone-6)] px-2 py-1.5 font-mono text-[11.5px] leading-[16px] text-[var(--bone-90)]">
                          {approval.command}
                        </div>
                      </Tooltip>
                      <div className="ml-[22px] mt-1.5 flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            decideApproval(approval.id, "deny");
                          }}
                          className="btn-cancel h-7 rounded-[8px] px-2 text-[11.5px] disabled:opacity-50"
                        >
                          Deny
                        </button>
                        <Tooltip content={`Always allow commands starting with: ${approval.prefix}`} delay={400} ignoreSuppression>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              decideApproval(approval.id, "allow_always");
                            }}
                            className="h-7 rounded-[8px] bg-[var(--bone-10)] px-2 text-[11.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
                          >
                            Always allow
                          </button>
                        </Tooltip>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            decideApproval(approval.id, "allow_once");
                          }}
                          className="btn-pop h-7 rounded-[8px] bg-[var(--brand-blue)] px-2 text-[11.5px] font-medium text-white transition-[background-color,border-color,color,filter,box-shadow] hover:brightness-110 disabled:opacity-50"
                        >
                          Run once
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          }

          return (
            <div
              key={`${item.id}:${item.kind}`}
              role="button"
              tabIndex={0}
              onClick={() => {
                openItem(item);
                if (!pinned) setExpanded(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openItem(item);
                  if (!pinned) setExpanded(false);
                }
              }}
              className="flex cursor-pointer items-center gap-2 rounded-[10px] px-2 py-1.5 transition-colors hover:bg-[var(--hover-bg)]"
            >
              <span
                aria-hidden
                className={cn("h-[6px] w-[6px] shrink-0 rounded-full", dotClass(item.kind))}
              />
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
              {canStop ? (
                <Tooltip content="Stop" delay={400} ignoreSuppression>
                  <button
                    type="button"
                    aria-label={`Stop ${item.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      stopItem(item);
                    }}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
                  >
                    <Square strokeWidth={2} className="h-3 w-3 fill-current" />
                  </button>
                </Tooltip>
              ) : (
                openButton
              )}
            </div>
          );
        })}
        {!showAll && more > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowAll(true);
            }}
            className="w-full cursor-pointer rounded-[10px] px-2 pb-1 pt-0.5 text-left text-[11.5px] text-[var(--bone-35)] transition-colors hover:text-[var(--bone-70)]"
          >
            +{more} more
          </button>
        )}
      </div>
    </div>
  );

  const runningCount = orderedItems.filter((i) => i.kind === "running").length;
  const topTitle = top?.title ?? "";
  const topStatus = top
    ? top.kind === "running" && runningCount > 1
      ? `${runningCount} chats working`
      : top.detail
    : "";
  const readyTop = top?.kind === "ready";
  const pillSummary = top ? islandSummary(orderedItems) : "";
  const pill = (
    <Tooltip content={pillSummary} delay={400} disabled={!pillSummary} ignoreSuppression>
      <button
        type="button"
        onClick={() => setExpanded(true)}
        aria-label="Activity island"
        className="flex h-9 w-full items-center gap-2 rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-3 text-left transition-colors hover:border-[var(--bone-15)]"
      >
      {top && (
        <span
          aria-hidden
          className={cn("h-[6px] w-[6px] shrink-0 rounded-full", dotClass(top.kind))}
        />
      )}
      <span className="flex min-w-0 flex-1 items-center gap-1.5 leading-none">
        {readyTop ? (
          <>
            <span className="shrink-0 text-[12.5px] font-normal leading-none text-[var(--bone-60)]">
              Reply ready
            </span>
            <span className="shrink-0 text-[12.5px] leading-none text-[var(--bone-35)]">·</span>
            <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium leading-none text-[var(--bone-90)]">
              {topTitle}
            </span>
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium leading-none text-[var(--bone-90)]">
              {topTitle}
            </span>
            {topStatus && (
              <>
                <span className="shrink-0 text-[12.5px] leading-none text-[var(--bone-35)]">·</span>
                <span className="min-w-0 max-w-[45%] shrink-0 truncate text-[12.5px] font-normal leading-none text-[var(--bone-60)]">
                  {topStatus}
                </span>
              </>
            )}
          </>
        )}
      </span>
      {orderedItems.length > 1 && (
        <span className="shrink-0 rounded-[6px] bg-[var(--bone-6)] px-1.5 py-[1px] text-[11px] font-medium leading-none tabular-nums text-[var(--bone-70)]">
          {orderedItems.length}
        </span>
      )}
      <ArrowRight strokeWidth={2} className="h-3.5 w-3.5 shrink-0 text-[var(--bone-60)]" />
    </button>
    </Tooltip>
  );

  return (
    <div
      className={cn(
        "absolute bottom-full left-2 right-2 z-20 mb-2 transition-[opacity,transform] duration-200 ease-out",
        hasItems ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-1 opacity-0",
      )}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => {
        setHover(false);
        if (!pinned) setExpanded(false);
      }}
    >
      {displayItems.length > 0 && (open ? card : pill)}
    </div>
  );
}