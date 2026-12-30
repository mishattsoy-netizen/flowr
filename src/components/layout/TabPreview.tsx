'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { File as FileIcon, FileText, Frame, Folder, Globe, MessageCircle, MousePointerClick } from 'lucide-react'
import { useStore } from '@/data/store'
import { useCanvasEngine } from '@/data/canvasEngine'
import { useChatStore, fetchChatPreview, type ChatPreviewData } from '@/data/chatStore'
import { NoteBlockPreview, CanvasMiniPreview } from '@/components/preview/ContentPreview'
import { vaultClient } from '@/data/vaultClient'

/**
 * Hover preview for an unfocused tab (note, canvas, browser, file / preview).
 * Card layout matches the Dashboard's recent-note cards: a content preview on top, then a
 * folder/type + date row, then the title. Pointer-events none — it never steals the hover.
 */

export type TabPreviewTarget =
  | { kind: 'entity'; id: string; title?: string }
  | { kind: 'browser'; title: string; url?: string }
  | { kind: 'file'; title: string; path?: string; preview?: boolean }
  | { kind: 'chat'; key: string; title: string }

function cleanSnippet(raw: string): string {
  return (raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~|-]{1,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const OPEN_DELAY_MS = 380
const CARD_W = 300

function formatDay(ts: number | undefined): string {
  if (!ts) return ''
  try {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(ts))
  } catch {
    return ''
  }
}

function hostOf(url: string | undefined): string {
  if (!url) return ''
  try {
    return new URL(url).host
  } catch {
    return url.slice(0, 40)
  }
}

export function useTabPreview() {
  const [state, setState] = useState<{ target: TabPreviewTarget; left: number; top: number } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearTimer = () => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
  }

  const open = useCallback((target: TabPreviewTarget, el: HTMLElement) => {
    clearTimer()
    timer.current = setTimeout(() => {
      if (!document.body.contains(el)) return
      const r = el.getBoundingClientRect()
      // Centered under the hovered tab (clamped into the viewport).
      const left = Math.max(8, Math.min(r.left + r.width / 2 - CARD_W / 2, window.innerWidth - CARD_W - 8))
      const top = r.bottom + 6
      setState({ target, left, top })
    }, OPEN_DELAY_MS)
  }, [])

  const close = useCallback(() => {
    clearTimer()
    setState(null)
  }, [])

  useEffect(() => {
    if (!state) return
    const hide = () => setState(null)
    window.addEventListener('resize', hide)
    window.addEventListener('blur', hide)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('mousedown', hide, true)
    return () => {
      window.removeEventListener('resize', hide)
      window.removeEventListener('blur', hide)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('mousedown', hide, true)
    }
  }, [state])

  return {
    open,
    close,
    node: state ? <TabPreviewPortal target={state.target} left={state.left} top={state.top} /> : null,
  }
}

function StatCard({
  children,
  icon,
  label,
  right,
  title,
}: {
  children: React.ReactNode
  icon: React.ReactNode
  label: string
  right?: string
  title: string
}) {
  return (
    <div className="pointer-events-none rounded-[14px] border border-[var(--bone-12)] bg-[var(--app-panel)] p-2 shadow-[0_10px_26px_var(--popup-shadow-color)]">
      <div className="relative h-[168px] overflow-hidden rounded-[10px] border border-[var(--bone-6)] bg-[var(--surface-nested)] px-3.5 py-3">
        {children}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-11 bg-gradient-to-b from-transparent to-[var(--surface-nested)]" />
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 px-0.5 text-[12px] font-medium leading-none text-[var(--bone-35)]">
        <span className="flex min-w-0 items-center gap-1.5">
          {icon}
          <span className="truncate">{label}</span>
        </span>
        {right ? <span className="shrink-0">{right}</span> : null}
      </div>
      <div className="mt-[7px] line-clamp-2 px-0.5 pb-0.5 text-[14.5px] font-medium leading-snug text-[var(--bone-100)]">
        {title}
      </div>
    </div>
  )
}

function TabPreviewPortal({ target, left, top }: { target: TabPreviewTarget; left: number; top: number }) {
  const entities = useStore((s) => s.entities)
  const chatActiveId = useChatStore((s) => s.activeChatId)
  const chatMode = useChatStore((s) => s.mode)
  const chatActiveMessages = useChatStore((s) => s.messages)
  const chatConversations = useChatStore((s) => s.conversations)

  // Inactive chats: fetch the chat once on hover (cached in chatStore).
  const [fetched, setFetched] = useState<Record<string, ChatPreviewData | null>>({})
  const chatKey = target.kind === 'chat' ? target.key : null
  const chatIsActive =
    chatKey != null &&
    ((chatKey === 'new' && chatMode === 'new') ||
      (chatKey === 'temp' && chatMode === 'temp') ||
      chatActiveId === chatKey)
  useEffect(() => {
    if (!chatKey || chatIsActive || chatKey === 'new' || chatKey === 'temp' || chatKey in fetched) return
    let alive = true
    void fetchChatPreview(chatKey).then((data) => {
      if (alive) setFetched((f) => ({ ...f, [chatKey]: data }))
    })
    return () => {
      alive = false
    }
  }, [chatKey, chatIsActive, fetched])

  let card: React.ReactNode = null

  if (target.kind === 'chat') {
    const conv = chatConversations.find((c) => c.id === target.key)
    const isActive =
      (target.key === 'new' && chatMode === 'new') ||
      (target.key === 'temp' && chatMode === 'temp') ||
      chatActiveId === target.key
    const pre = fetched[target.key]
    const all: Array<{ id: string; role: 'user' | 'assistant'; content: string }> = isActive
      ? chatActiveMessages.map((m) => ({ id: m.id, role: m.role, content: m.content }))
      : pre?.messages || []
    const msgs = all.filter((m) => m.role === 'user' || m.role === 'assistant').slice(-4)
    const ts = isActive
      ? (conv?.updated ? Date.parse(conv.updated) || undefined : undefined)
      : (pre?.updated ?? (conv?.updated ? Date.parse(conv.updated) || undefined : undefined))
    const kindLabel = target.key === 'temp' ? 'Temporary chat' : target.key === 'new' ? 'New chat' : 'Chat'
    card = (
      <StatCard
        icon={<MessageCircle className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />}
        label={kindLabel}
        right={formatDay(ts)}
        title={target.title}
      >
        {msgs.length === 0 ? (
          <span className="text-[12px] italic text-[var(--bone-35)]">No messages yet</span>
        ) : (
          <div className="flex flex-col gap-2.5">
            {msgs.map((m) => (
              <div key={m.id} className="flex flex-col gap-0.5">
                <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--bone-30)]">
                  {m.role === 'user' ? 'You' : 'Flowr'}
                </span>
                <span
                  className={
                    m.role === 'user'
                      ? 'line-clamp-2 text-[12px] font-medium leading-snug text-[var(--bone-90)]'
                      : 'line-clamp-2 text-[12px] leading-snug text-[var(--bone-60)]'
                  }
                >
                  {cleanSnippet(m.content) || '…'}
                </span>
              </div>
            ))}
          </div>
        )}
      </StatCard>
    )
  } else if (target.kind === 'entity') {
    const entity = entities.find((e) => e.id === target.id)
    const isCanvas = entity?.type === 'canvas'
    const isPage = entity?.type === 'page'
    const title = entity?.title || target.title || 'Untitled'
    const parent = entity?.parentId ? entities.find((e) => e.id === entity.parentId) : null
    const location = parent?.title || 'Unsorted'
    const Icon = parent ? Folder : isCanvas ? Frame : isPage ? MousePointerClick : FileText
    if (entity) {
      card = (
        <StatCard
          icon={<Icon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />}
          label={location}
          right={formatDay(entity.lastModified)}
          title={title}
        >
          {isCanvas ? (
            <CanvasTabPreview canvasId={entity.id} />
          ) : isPage ? (
            <PageTabPreview pageId={entity.id} />
          ) : (
            <NoteBlockPreview
              blocks={(Array.isArray(entity.content) ? entity.content : []).filter(
                (b) => !['shape', 'frame', 'column'].includes(b.type),
              )}
            />
          )}
        </StatCard>
      )
    } else {
      card = (
        <StatCard
          icon={<FileText className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />}
          label={isCanvas ? 'Design page' : isPage ? 'Interactive' : 'Note'}
          title={title}
        >
          <span className="text-[12px] italic text-[var(--bone-35)]">No preview available</span>
        </StatCard>
      )
    }
  } else if (target.kind === 'browser') {
    const host = hostOf(target.url)
    card = (
      <StatCard
        icon={<Globe className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />}
        label="Browser"
        right={host}
        title={target.title || host || 'Browser'}
      >
        <div className="flex h-full flex-col items-center justify-center gap-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--bone-10)] bg-[var(--bone-5)]">
            <Globe className="h-5 w-5 text-[var(--bone-60)]" strokeWidth={2} />
          </div>
          <div className="max-w-full truncate text-[13px] font-medium text-[var(--bone-90)]">{host || 'Local page'}</div>
          {target.url ? (
            <div className="line-clamp-2 max-w-full break-all text-center font-mono text-[11px] leading-snug text-[var(--bone-35)]">
              {target.url}
            </div>
          ) : null}
        </div>
      </StatCard>
    )
  } else {
    const p = target.path || ''
    const fileName = target.title || p.split('/').pop() || 'File'
    const dir = p.split('/').slice(0, -1).join('/')
    card = (
      <StatCard
        icon={<FileIcon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />}
        label={target.preview ? 'Preview' : 'File'}
        right={dir ? dir.split('/').pop() : ''}
        title={fileName}
      >
        <div className="flex h-full flex-col items-center justify-center gap-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--bone-10)] bg-[var(--bone-5)]">
            <FileIcon className="h-5 w-5 text-[var(--bone-60)]" strokeWidth={2} />
          </div>
          <div className="max-w-full truncate text-[13px] font-medium text-[var(--bone-90)]">{fileName}</div>
          {p ? (
            <div className="line-clamp-2 max-w-full break-all text-center font-mono text-[11px] leading-snug text-[var(--bone-35)]">
              {p}
            </div>
          ) : null}
        </div>
      </StatCard>
    )
  }

  if (typeof document === 'undefined') return null
  return createPortal(
    <div
      data-tab-preview
      data-popup-state="open"
      className="flowr-tab-preview pointer-events-none fixed z-[9998]"
      style={{ left, top, width: CARD_W }}
    >
      {card}
    </div>,
    document.body,
  )
}

/** Tab preview canvas thumbnail — reads the per-canvas engine store (whiteboard S1). */
function CanvasTabPreview({ canvasId }: { canvasId: string }) {
  const blocks = useCanvasEngine(canvasId, (s) => s.blocks)
  return <CanvasMiniPreview canvasBlocks={blocks} />
}

// Interactive pages live as HTML documents in the vault; cache the fetched HTML per hover.
const PAGE_PREVIEW_CACHE = new Map<string, string | null>()

/** Tab preview for an interactive page — a scaled, non-interactive snapshot in a sandboxed iframe. */
function PageTabPreview({ pageId }: { pageId: string }) {
  const [code, setCode] = useState<string | null | undefined>(() =>
    PAGE_PREVIEW_CACHE.has(pageId) ? PAGE_PREVIEW_CACHE.get(pageId) : undefined,
  )
  const wrapRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.32)

  useEffect(() => {
    if (PAGE_PREVIEW_CACHE.has(pageId)) {
      setCode(PAGE_PREVIEW_CACHE.get(pageId) ?? null)
      return
    }
    let alive = true
    void vaultClient
      .getPage(pageId)
      .then((page) => {
        const html = page?.code || null
        PAGE_PREVIEW_CACHE.set(pageId, html)
        if (alive) setCode(html)
      })
      .catch(() => {
        PAGE_PREVIEW_CACHE.set(pageId, null)
        if (alive) setCode(null)
      })
    return () => {
      alive = false
    }
  }, [pageId])

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => setScale(Math.max(0.1, el.clientWidth / 780))
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [code])

  if (code === undefined) {
    return <div className="h-full w-full animate-pulse rounded-[8px] bg-[var(--bone-4)]" />
  }
  if (!code) {
    return <span className="text-[12px] italic text-[var(--bone-35)]">No preview available</span>
  }
  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden rounded-[8px] bg-white">
      <iframe
        title=""
        aria-hidden="true"
        tabIndex={-1}
        srcDoc={code}
        sandbox="allow-scripts"
        loading="lazy"
        scrolling="no"
        style={{
          width: 780,
          height: 1200,
          border: 0,
          transform: `scale(${scale})`,
          transformOrigin: '0 0',
          pointerEvents: 'none',
          background: '#fff',
        }}
      />
    </div>
  )
}
