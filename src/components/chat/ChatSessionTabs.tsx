'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTabPreview } from '@/components/layout/TabPreview'
import { usePopupLayer } from '@/components/ui/menu';
import { createPortal } from 'react-dom'
import { ChevronDown, GitBranch, MessageCircle, MessageCircleDashed, Plus, X, Code2, type LucideIcon } from 'lucide-react'
import { cn, stripHtml } from '@/lib/utils'
import { useChatStore, type ChatSessionState } from '@/data/chatStore'
import { useChatTabsStore } from '@/data/chatTabsStore'
import { useStore } from '@/data/store'
import { entityTypeIcon } from '@/lib/tabIcons'
import { estimateTabWidth, layoutTabs, minTabWidth, type TabLayoutItem } from '@/lib/tabSizing'
import { FadingText } from '@/components/layout/FadingText'
import { Tooltip } from '@/components/layout/Tooltip'
import type { ChatSummary } from '@/lib/vault/repo/types'
import { useTabReorderDrag } from '@/lib/useTabReorderDrag'
import { buildHeaderOrder, chatHeaderKey, parseHeaderKey } from '@/lib/headerTabs'
import { ChatTabContextMenu, type ChatTabMenuTarget } from './ChatTabContextMenu'
import { useChatSwitchStore } from '@/data/chatSwitchStore'

export interface SessionDot {
  cls: string
  label: string
}

export interface SessionTab {
  key: string
  kind: 'chat' | 'temp' | 'new'
  title: string
  active: boolean
  dot: SessionDot | null
  branched?: boolean
  sessionMode?: 'chat' | 'code'
}


const BAR_BTN =
  'flex items-center justify-center w-8 h-8 shrink-0 rounded-[8px] text-[var(--bone-100)] transition-[opacity,background-color] [-webkit-app-region:no-drag]'
const CTRL_BTN =
  'flex items-center justify-center w-[22px] h-[22px] shrink-0 rounded-[5px] text-[var(--bone-100)] transition-[opacity,background-color] hover:bg-[var(--hover-bg)]'
const TAB_TEXT_STYLE: React.CSSProperties = {
  fontSize: 15,
  lineHeight: 1,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  position: 'relative',
  top: 0.5,
}

type ConvExtras = ChatSummary & { needs_input?: boolean; error_pending?: boolean }

/** Same status-dot mapping as the sidebar chat list (blue pulse = running, amber = waiting, red = error). */
function dotFor(conv: ConvExtras | undefined, sess: ChatSessionState | undefined, interrupted: boolean): SessionDot | null {
  const errorPending = conv?.error_pending === true
  const needsInput = conv?.needs_input === true
  const errorLabel = 'Error — open chat to retry or dismiss'
  if (sess) {
    if (sess.error) return { cls: 'bg-danger', label: sess.error.title || 'Needs attention' }
    if (sess.waitingApproval) return { cls: 'bg-amber-500', label: 'Waiting for your confirmation' }
    if (sess.isStreaming) return { cls: 'bg-[var(--brand-blue)] animate-pulse', label: sess.status || 'Working…' }
    if (errorPending) return { cls: 'bg-danger', label: errorLabel }
    if (interrupted) return { cls: 'bg-amber-500', label: 'Interrupted reply — open chat to resume or discard' }
    if (needsInput) return { cls: 'bg-amber-500', label: 'Needs your input — open chat to respond' }
    if (sess.unread) return { cls: 'bg-[var(--bone-100)]', label: 'New reply' }
    return null
  }
  if (errorPending) return { cls: 'bg-danger', label: errorLabel }
  if (interrupted) return { cls: 'bg-amber-500', label: 'Interrupted reply — open chat to resume or discard' }
  if (needsInput) return { cls: 'bg-amber-500', label: 'Needs your input — open chat to respond' }
  return null
}

/** Interrupted chat ids from the vault health endpoint (same source the sidebar dots use). */
function useInterruptedChatIds(): Set<string> {
  const [ids, setIds] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    let alive = true
    const refresh = async () => {
      try {
        const res = await fetch('/api/vault/health')
        if (!res.ok) return
        const data = (await res.json()) as { interrupted?: Array<{ chatId?: string }> }
        if (!alive) return
        const next = new Set<string>()
        for (const t of data.interrupted ?? []) if (t.chatId) next.add(t.chatId)
        setIds(next)
      } catch {
        /* advisory */
      }
    }
    void refresh()
    const onRefresh = () => void refresh()
    window.addEventListener('flowr:health-refresh', onRefresh)
    window.addEventListener('focus', onRefresh)
    const timer = window.setInterval(onRefresh, 30_000)
    return () => {
      alive = false
      window.clearInterval(timer)
      window.removeEventListener('flowr:health-refresh', onRefresh)
      window.removeEventListener('focus', onRefresh)
    }
  }, [])
  return ids
}

/**
 * Open chat sessions as tabs (5m.7b2). The strip shows when ≥2 sessions are open (or a draft /
 * temporary session is active alongside another); the active session is also kept in the tab list
 * automatically. Tabs share the strip look with the header/pane tabs and carry the sidebar's
 * activity dots. Closing a tab never deletes the chat.
 */
export function useChatSessionTabs(): { visible: boolean; tabs: SessionTab[] } {
  const conversations = useChatStore((s) => s.conversations)
  const conversationsLoading = useChatStore((s) => s.conversationsLoading)
  const activeChatId = useChatStore((s) => s.activeChatId)
  const pendingActiveId = useChatSwitchStore((s) => s.pendingActiveId)
  const shownActiveChatId = pendingActiveId ?? activeChatId
  const mode = useChatStore((s) => s.mode)
  const surface = useChatStore((s) => s.surface)
  const sessions = useChatStore((s) => s.sessions)
  const openIds = useChatTabsStore((s) => s.openIds)
  const hydrated = useChatTabsStore((s) => s.hydrated)
  const headerTabOrder = useStore((s) => s.headerTabOrder)
  const interrupted = useInterruptedChatIds()

  useEffect(() => {
    useChatTabsStore.getState().hydrate()
  }, [])

  // Drop stale draft/temp positions once that draft/temp tab is gone, so the next New chat /
  // Temporary chat opens at the end instead of resurrecting an old dragged position.
  useEffect(() => {
    if (!hydrated) return
    const order = useStore.getState().headerTabOrder
    if (!order.some((k) => k === 'chat:new' || k === 'chat:temp')) return
    const next = order.filter((k) => (k !== 'chat:new' || mode === 'new') && (k !== 'chat:temp' || mode === 'temp'))
    if (next.length !== order.length) useStore.setState({ headerTabOrder: next })
  }, [mode, hydrated])

  // Drop tabs for chats that no longer exist (only when the conversation list is authoritative).
  useEffect(() => {
    if (!hydrated || conversationsLoading) return
    if (conversations.length === 0 && openIds.length > 0) return
    const keep = new Set(conversations.map((c) => c.id))
    if (mode === 'chat' && activeChatId) keep.add(activeChatId)
    useChatTabsStore.getState().prune(keep)
  }, [hydrated, conversationsLoading, conversations, openIds.length, mode, activeChatId])

  const tabs = useMemo<SessionTab[]>(() => {
    const list: SessionTab[] = []
    const seen = new Set<string>()
    const pushChat = (conv: ConvExtras, active: boolean) => {
      if (seen.has(conv.id)) return
      seen.add(conv.id)
      list.push({
        key: conv.id,
        kind: 'chat',
        title: stripHtml(conv.title || 'Untitled chat'),
        active,
        dot: dotFor(conv, sessions[conv.id], interrupted.has(conv.id)),
        branched: !!conv.branched_from,
        sessionMode: conv.session_mode === 'code' ? 'code' : 'chat',
      })
    }
    for (const id of openIds) {
      const conv = conversations.find((c) => c.id === id) as ConvExtras | undefined
      if (conv) pushChat(conv, mode !== 'temp' && shownActiveChatId === id)
    }
    // If the conversation list hasn't caught up yet, keep the ACTIVE chat's own open tab visible.
    // Never synthesize an active id that is not in openIds — during a chat-tab replacement it is
    // the old chat id while the new one loads, which would briefly add a phantom tab and shift the strip.
    if (mode === 'chat' && shownActiveChatId && openIds.includes(shownActiveChatId) && !seen.has(shownActiveChatId)) {
      seen.add(shownActiveChatId)
      const conv = conversations.find((c) => c.id === shownActiveChatId) as ConvExtras | undefined
      list.push({
        key: shownActiveChatId,
        kind: 'chat',
        title: stripHtml(conv?.title || 'Untitled chat'),
        active: true,
        dot: conv ? dotFor(conv, sessions[conv.id], interrupted.has(conv.id)) : null,
        branched: !!conv?.branched_from,
        sessionMode: conv?.session_mode === 'code' ? 'code' : 'chat',
      })
    }
    // Sessions picked from the sidebar are viewed without becoming header tabs — only chats
    // added manually (Open in new tab / chat +) appear in the strip.
    // From a draft/temp tab, switching to a real session hides the draft immediately while the
    // session loads (the new tab is already highlighted via pendingActiveId) — no extra draft tab
    // flashing and shifting the strip.
    if (!pendingActiveId) {
      if (mode === 'temp') {
        list.push({ key: 'temp', kind: 'temp', title: 'Temporary chat', active: true, dot: dotFor(undefined, sessions['temp'], false), sessionMode: 'chat' })
      } else if (mode === 'new') {
        list.push({
          key: 'new',
          kind: 'new',
          title: surface === 'code' ? 'New code' : 'New chat',
          active: true,
          dot: dotFor(undefined, sessions['new'], false),
          sessionMode: surface === 'code' ? 'code' : 'chat',
        })
      }
    }
    // Follow the unified header order for chats too — including draft/temp tabs — so a dragged
    // "New chat" / temporary tab stays where it was dropped in both fullscreen and split columns.
    const byKey = new Map(list.map((t) => [t.key, t]))
    const orderedKeys = buildHeaderOrder(headerTabOrder, [], list.map((t) => t.key))
      .map((k) => parseHeaderKey(k)?.id)
      .filter((id): id is string => !!id)
    const ordered = orderedKeys.map((k) => byKey.get(k)).filter((t): t is SessionTab => !!t)
    return ordered.length === list.length ? ordered : list
  }, [openIds, conversations, shownActiveChatId, mode, surface, sessions, interrupted, headerTabOrder, pendingActiveId])

  useEffect(() => {
    if (pendingActiveId && activeChatId === pendingActiveId) {
      useChatSwitchStore.getState().setPendingActiveId(null)
    }
  }, [pendingActiveId, activeChatId])

  return { visible: tabs.length >= 2, tabs }
}

/** Activate a chat session tab (switch chat / new draft / temp chat). */
export function activateSessionTab(tab: SessionTab): void {
  const store = useChatStore.getState()
  const main = useStore.getState() as unknown as { activeEntityId?: string | null; setActiveEntityId?: (id: string) => void }
  if (main.activeEntityId !== 'chat' && typeof main.setActiveEntityId === 'function') main.setActiveEntityId('chat')
  if (tab.kind === 'chat') {
    if (!tab.active) void store.openChat(tab.key)
  } else if (tab.kind === 'temp') {
    if (store.mode !== 'temp') store.startTempChat()
  } else if (tab.kind === 'new') {
    if (store.mode !== 'new') store.newChat()
  }
}

/** Leaving the chat surface when the last session tab closes: exit split, else go to a document/Home. */
function leaveChatView(): void {
  const m = useStore.getState() as unknown as { splitViewActive?: boolean; toggleSplitView?: () => void; openTabIds?: string[]; setActiveEntityId?: (id: string) => void }
  if (m.splitViewActive && typeof m.toggleSplitView === 'function') {
    m.toggleSplitView()
    return
  }
  const next = (m.openTabIds ?? []).slice(-1)[0]
  if (typeof m.setActiveEntityId === 'function') m.setActiveEntityId(next || 'dashboard')
}

/** Close a chat session tab; closing the last remaining session leaves the chat view. */
export function closeSessionTab(tab: SessionTab): void {
  const store = useChatStore.getState()
  if (tab.kind === 'chat') {
    useChatTabsStore.getState().remove(tab.key)
    if (tab.active) {
      const remaining = useChatTabsStore.getState().openIds
      if (remaining.length) void store.openChat(remaining[remaining.length - 1])
      else leaveChatView()
    }
  } else if (tab.kind === 'temp') {
    if (store.mode === 'temp') {
      const remaining = useChatTabsStore.getState().openIds
      if (remaining.length) void store.openChat(remaining[remaining.length - 1])
      else leaveChatView()
    }
  } else if (tab.kind === 'new') {
    if (store.mode === 'new') {
      const remaining = useChatTabsStore.getState().openIds
      if (remaining.length) void store.openChat(remaining[remaining.length - 1])
      else leaveChatView()
    }
  }
}

/** Chat session tab strip (rendered at the top of the chat surface when ≥2 sessions are open). */
export function ChatSessionTabs({ tabs, alwaysShow = false }: { tabs: SessionTab[]; alwaysShow?: boolean }) {
  const tabPreview = useTabPreview()
  const clipRef = useRef<HTMLDivElement>(null)
  const [clipW, setClipW] = useState(0)
  const [resizing, setResizing] = useState(false)
  const resizeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const markResizing = () => {
    setResizing(true)
    if (resizeTimer.current) clearTimeout(resizeTimer.current)
    resizeTimer.current = setTimeout(() => setResizing(false), 140)
  }
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [tabMenu, setTabMenu] = useState<(ChatTabMenuTarget & { key: string }) | null>(null)
  usePopupLayer(menu !== null, () => setMenu(null))

  useEffect(() => {
    const el = clipRef.current
    if (!el) return
    const measure = (w: number) => setClipW((prev) => { if (Math.abs(prev - w) > 1) { markResizing(); return w } return prev })
    measure(el.getBoundingClientRect().width)
    const ro = new ResizeObserver((entries) => measure(entries[0]?.contentRect.width ?? 0))
    ro.observe(el)
    const onWinResize = () => measure(el.getBoundingClientRect().width)
    window.addEventListener('resize', onWinResize)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', onWinResize)
    }
  }, [])

  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null
      if (t && t.closest('[data-chat-tabs-menu]')) return
      setMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

  const items: TabLayoutItem[] = tabs.map((t) => ({
    key: t.key,
    active: t.active,
    // Same max width for active/inactive so activating a tab or creating a draft never resizes
    // (and shifts) the existing tabs; identical to the fullscreen chat chips.
    natural: estimateTabWidth(t.title.length, { controls: 0, close: true, max: 190 }),
    min: minTabWidth({ close: true }),
  }))
  const layout = layoutTabs(Math.max(0, clipW - 78), items, 6)
  const shown = layout.visible
  const hiddenCount = layout.hidden.length

  const activate = activateSessionTab
  const close = closeSessionTab

  const { onMouseDown: onTabMouseDown, styleFor: tabDragStyle, wasDragged } = useTabReorderDrag({
    containerRef: clipRef,
    selector: '[data-session-tab]',
    attr: 'data-session-tab',
    reorder: (from, to) => {
      // Draft/temp chat tabs are draggable too; reorderHeaderTab keeps their positions in the
      // unified order (chat preview/draft keys included in the base order).
      useStore.getState().reorderHeaderTab(chatHeaderKey(from), chatHeaderKey(to))
    },
  })

  const iconFor = (tab: SessionTab): LucideIcon => (tab.kind === 'temp' ? MessageCircleDashed : tab.sessionMode === 'code' ? Code2 : entityTypeIcon('chat'))

  const openMenu = (e: React.MouseEvent) => {
    e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const w = 250
    const x = Math.max(8, Math.min(r.left, window.innerWidth - w - 12))
    const y = Math.min(r.bottom + 6, window.innerHeight - 48)
    setMenu((m) => (m ? null : { x, y }))
  }

  const menuEl =
    menu && typeof document !== 'undefined'
      ? createPortal(
          <div
            data-chat-tabs-menu
            role="menu"
            data-popup-state="open"
            data-popup-motion="down-left"
            className="flowr-menu fixed z-[9999] w-[250px] [-webkit-app-region:no-drag]"
            style={{ left: menu.x, top: menu.y, maxHeight: 'min(360px, 70vh)', overflowY: 'auto' }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {tabs.map((tab) => {
              const Icon = iconFor(tab)
              return (
                <div
                  key={tab.key}
                  role="menuitem"
                  tabIndex={0}
                  aria-selected={tab.active}
                  className="flowr-menu-item group"
                  onClick={() => {
                    activate(tab)
                    setMenu(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click() }
                  }}
                >
                  <Icon strokeWidth={2} className={tab.active ? 'text-[var(--bone-100)]' : 'text-[var(--bone-100)] opacity-60'} />
                  <span className="min-w-0 flex-1 truncate">{tab.title}</span>
                  <button
                    type="button"
                    aria-label={`Close ${tab.title}`}
                    onClick={(e) => { e.stopPropagation(); close(tab) }}
                    className="chip-btn opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <X className="block h-3.5 w-3.5" strokeWidth={2.5} />
                  </button>
                </div>
              )
            })}
          </div>,
          document.body,
        )
      : null

  if (!alwaysShow && tabs.length < 2) return null

  return (
    <div className="flex h-full min-w-0 flex-1 items-center gap-1 [-webkit-app-region:no-drag]">
      <div ref={clipRef} className="flex h-full min-w-0 flex-1 items-center gap-[6px] overflow-hidden">
        {shown.map((key) => {
          const tab = tabs.find((t) => t.key === key)
          if (!tab) return null
          const Icon = iconFor(tab)
          const previewTarget = tab.active ? null : { kind: 'chat' as const, key: tab.key, title: tab.title }
          return (
            <div
              key={tab.key}
              data-session-tab={tab.key}
              onMouseEnter={previewTarget ? (e) => tabPreview.open(previewTarget, e.currentTarget) : undefined}
              onMouseLeave={previewTarget ? tabPreview.close : undefined}
              onMouseDown={(e) => { tabPreview.close(); onTabMouseDown(e, tab.key) }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault()
                  close(tab)
                }
              }}
              onContextMenu={(e) => {
                if (tab.kind === 'new' || tab.kind === 'temp') return
                e.preventDefault()
                e.stopPropagation()
                setTabMenu({ key: tab.key, x: e.clientX, y: e.clientY })
              }}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('button[aria-label^="Close"]')) return
                if (wasDragged()) return
                activate(tab)
              }}
              style={{
                height: '100%',
                zIndex: tab.active ? 20 : 10,
                maxWidth: layout.widths[tab.key] ?? 0,
                flex: '0 0 auto',
                cursor: 'pointer',
                transition: resizing ? 'none' : 'max-width 200ms cubic-bezier(0.2, 0, 0, 1)',
                ...tabDragStyle(tab.key, shown.indexOf(tab.key)),
              }}
              className="relative flex min-w-0 [-webkit-app-region:no-drag] cursor-pointer select-none group"
            >
              <div
                className={cn(
                  'absolute inset-x-0 top-[6px] bottom-[6px] rounded-[8px] border border-transparent transition-colors pointer-events-none',
                  tab.active ? 'border-[var(--bone-10)] bg-sidebar' : 'group-hover:bg-[var(--hover-bg)]',
                )}
              />
              <div
                className="relative z-10 w-full h-full flex items-center gap-[6px]"
                style={{ paddingLeft: 10, paddingRight: 5 }}
              >
                {tab.dot ? (
                  <span
                    aria-label={tab.dot.label}
                    className={cn('block h-[6px] w-[6px] shrink-0 rounded-full mr-1', tab.dot.cls)}
                  />
                ) : (
                  <Icon
                    className={cn('block shrink-0', tab.active ? 'text-[var(--bone-100)] opacity-90' : 'text-[var(--bone-100)] opacity-60 group-hover:opacity-90')}
                    style={{ width: 18, height: 18 }}
                    strokeWidth={2}
                  />
                )}
                <FadingText
                  text={tab.title}
                  className={cn(
                    'min-w-0 flex-1 font-normal',
                    tab.active ? 'text-[var(--bone-100)]' : 'text-[var(--bone-60)] group-hover:text-[var(--bone-90)]',
                  )}
                  style={TAB_TEXT_STYLE}
                />
                {tab.branched ? <GitBranch className="block h-3 w-3 shrink-0 text-[var(--bone-100)] opacity-35" strokeWidth={2} /> : null}
                <div className="flex items-center gap-1 shrink-0">
                  <span aria-hidden className="block w-0 shrink-0" />
                  <button
                    type="button"
                    aria-label={`Close ${tab.title}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      close(tab)
                    }}
                    className={cn(
                      'flex items-center justify-center w-[22px] h-[22px] shrink-0 rounded-[5px] text-[var(--bone-100)] transition-[opacity,background-color] hover:bg-[var(--hover-bg)]',
                      tab.active ? 'opacity-60 hover:opacity-100' : 'opacity-0 group-hover:opacity-70 hover:!opacity-100',
                    )}
                  >
                    <X strokeWidth={2.5} className="block w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )
        })}
{hiddenCount > 0 ? (
        <Tooltip content="More sessions" delay={400} position="bottom">
          <button
            type="button"
            aria-label="More sessions"
            onClick={openMenu}
            className={cn(BAR_BTN, menu ? 'bg-[var(--bone-10)] opacity-100' : 'opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]')}
          >
            <ChevronDown className="block w-[18px] h-[18px]" strokeWidth={2} />
          </button>
        </Tooltip>
      ) : null}

      <Tooltip content="New chat" delay={400} position="bottom">
        <button
          type="button"
          aria-label="New chat tab"
          onClick={() => useChatStore.getState().newChat()}
          className={cn(BAR_BTN, 'opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]')}
        >
          <Plus className="block w-[18px] h-[18px]" strokeWidth={2} />
        </button>
      </Tooltip>
      </div>

            {menuEl}
            <ChatTabContextMenu menu={tabMenu} onClose={() => setTabMenu(null)} />
            {tabPreview.node}
    </div>
  )
}
