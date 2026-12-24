'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  File as FileIcon,
  Globe,
  Lock,
  MoreVertical,
  Pin,
  Plus,
  RotateCcw,
  Wand2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useStore } from '@/data/store'
import { paneEntityTitle, usePaneStore } from '@/data/paneStore'
import { pageIconColor } from '@/lib/entityColors'
import { resolveEntityTabIcon } from '@/lib/tabIcons'
import { estimateTabWidth, layoutTabs, minTabWidth, type TabLayoutItem } from '@/lib/tabSizing'
import { FadingText } from '@/components/layout/FadingText'
import { ColumnPickerPopup } from '@/components/layout/ColumnPickerPopup'
import {
  FOCUS_TAB_ID,
  orderedStripTabs,
  targetTitle,
  type PaneTab,
  type PaneTarget,
} from '@/lib/pane/tabs'
import { Tooltip } from '@/components/layout/Tooltip'

/** Pseudo entities that have no entity header controls. */
const NO_ENTITY_CONTROLS = new Set(['dashboard', 'chat', 'tracker', 'brain', 'plugins'])

/** Header button look (shared with HeaderBar): 28px box, 8px radius, soft hover. */
export const BAR_BTN =
  'flex items-center justify-center w-8 h-8 shrink-0 rounded-[8px] text-[var(--bone-100)] transition-[opacity,background-color] [-webkit-app-region:no-drag]'
/** In-tab control look: 22px box, 6px radius, appears on the active tab next to ×. */
const CTRL_BTN =
  'flex items-center justify-center w-[22px] h-[22px] shrink-0 rounded-[5px] text-[var(--bone-100)] transition-[opacity,background-color] hover:bg-[var(--hover-bg)] [-webkit-app-region:no-drag]'
const FOCUS_BTN =
  'flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-100)] opacity-60 transition-[opacity,background-color] hover:opacity-100 hover:bg-[var(--hover-bg)] disabled:opacity-25'

/** Title span: one line, hidden overflow (mask applied by FadingText), tiny optical top offset. */
const TAB_TEXT_STYLE: React.CSSProperties = {
  fontSize: 15,
  lineHeight: 1,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  position: 'relative',
  top: 0.5,
}

function labelFor(t: PaneTarget): string {
  return targetTitle(t, t.kind === 'entity' ? paneEntityTitle(t.entityId) : null)
}

/** Page options (⋯) + read/edit toggle for the active entity tab, inside the tab next to ×. */
function PaneEntityControls({ entityId }: { entityId: string }) {
  const entities = useStore((s) => s.entities) as unknown as Array<{ id: string; type?: string }>
  const openContextMenu = useStore((s) => s.openContextMenu)
  const contextMenu = useStore((s) => s.contextMenu)
  if (NO_ENTITY_CONTROLS.has(entityId)) return null
  const ent = entities.find((e) => e.id === entityId)
  if (!ent) return null
  const isOpen = contextMenu?.entityId === entityId && contextMenu?.source === 'tab'
  return (
    <Tooltip content="Options" delay={400} position="bottom">
      <button
        type="button"
        aria-label="Tab options"
        onClick={(e) => {
          e.stopPropagation()
          const r = e.currentTarget.getBoundingClientRect()
          openContextMenu(entityId, r.left, r.bottom + 6, 'tab')
        }}
        className={cn(CTRL_BTN, isOpen ? 'opacity-100 bg-[var(--bone-10)]' : 'opacity-60 hover:opacity-100')}
      >
        <MoreVertical className="block w-[17px] h-[17px]" strokeWidth={2} />
      </button>
    </Tooltip>
  )
}

/**
 * Pane options button (chain icon) — sits in the header's split-controls section next to the
 * split-exit toggle (split mode only). Popup uses the app-standard `.flowr-menu` look.
 */
export function PaneOptionsButton() {
  const activeId = usePaneStore((s) => s.activeId)
  const tabs = usePaneStore((s) => s.tabs)
  const focus = usePaneStore((s) => s.focus)
  const entities = useStore((s) => s.entities) as unknown as Array<{ id: string; title?: string; type?: string }>
  const locked = useStore((s) => s.splitViewLocked === 'right')
  const btnRef = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null
      if (t && t.closest('[data-pane-menu]')) return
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

  const activeFocus = activeId === FOCUS_TAB_ID
  const activeTab = activeFocus ? null : (tabs.find((t) => t.id === activeId) ?? null)
  const activeTarget: PaneTarget | null = activeFocus ? (focus?.target ?? null) : (activeTab?.target ?? null)
  const activeEntityId = activeTarget?.kind === 'entity' ? activeTarget.entityId : null
  const activeEntity = activeEntityId ? entities.find((e) => e.id === activeEntityId) : undefined
  const canEntityOptions = !!activeEntityId && !NO_ENTITY_CONTROLS.has(activeEntityId!) && !!activeEntity

  const openMenu = (e: React.MouseEvent) => {
    e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const w = 224
    const x = Math.max(8, Math.min(r.left, window.innerWidth - w - 12))
    const y = Math.min(r.bottom + 6, window.innerHeight - 48)
    setMenu((m) => (m ? null : { x, y }))
  }

  // The store's action only locks columns that hold an entity; the pane can hold viewers/skills too.
  const toggleRightLock = () => {
    const st = useStore.getState()
    if (!st.splitViewActive) return
    useStore.setState({ splitViewLocked: st.splitViewLocked === 'right' ? null : 'right' })
  }

  const item = (key: string, Icon: LucideIcon, label: string, onClick: () => void, opts?: { danger?: boolean; active?: boolean }) => (
    <button
      key={key}
      type="button"
      role="menuitem"
      aria-selected={opts?.active}
      onClick={(e) => {
        e.stopPropagation()
        setMenu(null)
        onClick()
      }}
      className={cn(opts?.danger ? 'flowr-menu-item-danger' : 'flowr-menu-item')}
    >
      <Icon strokeWidth={2} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  )

  const menuEl =
    menu && typeof document !== 'undefined'
      ? createPortal(
          <div
            data-pane-menu
            role="menu"
            className="flowr-menu fixed z-[9999] w-[224px] [-webkit-app-region:no-drag]"
            style={{ left: menu.x, top: menu.y }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {canEntityOptions && activeEntityId ? (
              <>
              </>
            ) : null}
            {item('lock', Lock, locked ? 'Unlock column' : 'Lock column', toggleRightLock)}
            {item('reset', RotateCcw, 'Reset ratio', () => useStore.getState().setSplitViewPosition(50))}
            {item('swap', ArrowLeftRight, 'Swap columns', () => useStore.getState().swapColumns())}
            {activeFocus && focus
              ? item('keep', Pin, 'Keep as tab', () => usePaneStore.getState().pinFocus())
              : null}
            {activeTarget ? (
              <>
                <div className="flowr-menu-separator my-0.5 h-px bg-[var(--bone-6)]" />
                {item('close', X, 'Close this tab', () =>
                  usePaneStore.getState().closeTab(activeFocus ? FOCUS_TAB_ID : (activeId ?? '')),
                  { danger: true },
                )}
              </>
            ) : null}
          </div>,
          document.body,
        )
      : null

  return (
    <>
      <Tooltip content="Pane options" delay={400} position="bottom">
        <button
          ref={btnRef}
          type="button"
          aria-label="Pane options"
          aria-haspopup="menu"
          aria-expanded={!!menu}
          onClick={openMenu}
          className={cn(BAR_BTN, menu ? 'bg-[var(--bone-10)] opacity-100' : 'opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]')}
        >
          <MoreVertical className="block w-[18px] h-[18px]" strokeWidth={2} />
        </button>
      </Tooltip>
      {menuEl}
    </>
  )
}

interface IconCache {
  entityId: string
  entities: Array<{ id: string; title?: string; type?: string; icon?: string }>
}

/**
 * Right-pane tab strip (5m.7a5). One component for the desktop header's right half and the
 * in-column strip on web/mobile. Layout: [ clipping tab row ] [ chevron (only when tabs overflow) ]
 * [ + new tab ]. The options button lives in the header's split-controls section (PaneOptionsButton).
 * Smart widths via `layoutTabs`: active keeps its name, inactive keep natural width (short names
 * never shrink), long ones share a fade cap, tabs shrink to one character before hiding.
 */
export function PaneTabStrip({
  variant,
  onNewTab,
}: {
  variant: 'header' | 'inline'
  onNewTab?: (x: number, y: number) => void
}) {
  const tabs = usePaneStore((s) => s.tabs)
  const activeId = usePaneStore((s) => s.activeId)
  const focus = usePaneStore((s) => s.focus)
  const entities = useStore((s) => s.entities) as unknown as IconCache['entities']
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
  const [picker, setPicker] = useState<{ x: number; y: number } | null>(null)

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
      if (t && t.closest('[data-pane-menu]')) return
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

  const ordered = useMemo(() => orderedStripTabs(tabs), [tabs])
  const activeFocus = activeId === FOCUS_TAB_ID

  const tabTitle = (tab: PaneTab): string =>
    tab.target.kind === 'entity'
      ? entities.find((e) => e.id === (tab.target as { entityId: string }).entityId)?.title || paneEntityTitle((tab.target as { entityId: string }).entityId)
      : labelFor(tab.target)

  const tabIcon = (t: PaneTarget): LucideIcon => {
    if (t.kind === 'entity') {
      const ent = entities.find((e) => e.id === t.entityId)
      return resolveEntityTabIcon(t.entityId, ent ?? (t.entityId === 'browser' ? { type: 'browser' } : ent))
    }
    if (t.kind === 'skill') return Wand2
    if (t.kind === 'file') return FileIcon
    return Globe
  }

  const colorFor = (t: PaneTarget): string | undefined =>
    t.kind === 'entity' ? pageIconColor(entities.find((e) => e.id === t.entityId)) : undefined

  const controlsFor = (t: PaneTarget): number => {
    if (t.kind !== 'entity' || NO_ENTITY_CONTROLS.has(t.entityId)) return 0
    const ent = entities.find((e) => e.id === t.entityId)
    if (!ent) return 0
    return 1
  }

  const focusTitle = focus ? labelFor(focus.target) : ''
  const focusControls = focus ? 1 + (activeFocus && focus.history.length > 1 ? 2 : 0) : 0
  const focusKey = 'focus'

  const items: TabLayoutItem[] = []
  for (const tab of ordered) {
    const active = tab.id === activeId
    const controls = active ? controlsFor(tab.target) : 0
    items.push({
      key: tab.id,
      active,
      natural: estimateTabWidth(tabTitle(tab).length, { controls, close: true, max: active ? 250 : 190 }),
      min: minTabWidth({ controls, close: true }),
    })
  }
  if (focus) {
    items.push({
      key: focusKey,
      active: activeFocus,
      natural: estimateTabWidth(focusTitle.length, { controls: focusControls, close: true, max: activeFocus ? 260 : 190 }),
      min: minTabWidth({ controls: focusControls, close: true }),
    })
  }
  const layout = layoutTabs(Math.max(0, clipW - 72), items, 4) // reserve inline chevron + new-tab buttons
  const hiddenKeys = new Set(layout.hidden)
  const shownKeys = layout.visible
  const focusHidden = !!focus && hiddenKeys.has(focusKey)
  const hiddenCount = layout.hidden.length

  const openOverflow = (e: React.MouseEvent) => {
    e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const w = 260
    const x = Math.max(8, Math.min(r.left, window.innerWidth - w - 12))
    const y = Math.min(r.bottom + 6, window.innerHeight - 48)
    setMenu((m) => (m ? null : { x, y }))
  }

  const openNew = (e: React.MouseEvent) => {
    e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const w = 280
    const x = Math.max(8, Math.min(r.left, window.innerWidth - w - 12))
    const y = r.bottom + 8
    if (onNewTab) onNewTab(x, y)
    else setPicker((p) => (p ? null : { x, y }))
  }

  const dragRef = useRef<{ id: string; startX: number; moved: boolean; target?: string } | null>(null)
  const startReorderDrag = (e: React.MouseEvent, id: string) => {
    if (e.button !== 0) return
    if ((e.target as HTMLElement).closest('button[aria-label^="Close"], button[aria-label="Tab options"]')) return
    e.preventDefault()
    dragRef.current = { id, startX: e.clientX, moved: false }
    const onMove = (ev: MouseEvent) => {
      const d = dragRef.current
      if (!d) return
      if (!d.moved && Math.abs(ev.clientX - d.startX) < 4) return
      d.moved = true
      const els = Array.from(document.querySelectorAll('[data-pane-tab]')) as HTMLElement[]
      const over = els.find((el) => {
        const r = el.getBoundingClientRect()
        return ev.clientX >= r.left && ev.clientX <= r.right
      })
      const targetId = over?.getAttribute('data-pane-tab')
      if (targetId) d.target = targetId
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      const d = dragRef.current
      if (d?.moved && d.target && d.target !== d.id) usePaneStore.getState().reorderTab(d.id, d.target)
      setTimeout(() => { dragRef.current = null }, 0)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }
  const renderTab = (tab: PaneTab) => {
    const active = tab.id === activeId
    const Icon = tabIcon(tab.target)
    const title = tabTitle(tab)
    const color = colorFor(tab.target)
    const width = layout.widths[tab.id] ?? 0
    return (
      <div
        key={tab.id}
        data-pane-tab={tab.id}
        onMouseDown={(e) => startReorderDrag(e, tab.id)}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button[aria-label^="Close"]')) return
          if (dragRef.current?.moved) return
          usePaneStore.getState().activate(tab.id)
        }}
        style={{ maxWidth: width, flex: '0 0 auto', cursor: 'pointer', transition: resizing ? 'none' : 'max-width 200ms cubic-bezier(0.2, 0, 0, 1), background-color 150ms ease, border-color 150ms ease, color 150ms ease' }}
        className={cn(
          'group relative flex h-8 min-w-0 items-center gap-1 rounded-[8px] border border-transparent pl-2.5 transition-colors [-webkit-app-region:no-drag]',
          active
            ? 'pr-[4px] border-[var(--bone-10)] bg-sidebar'
            : 'pr-[5px] border border-transparent text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-90)]',
        )}
      >
        <button
          type="button"
          onClick={() => {
            if (dragRef.current?.moved) return
            usePaneStore.getState().activate(tab.id)
          }}
          onAuxClick={(e) => {
            if (e.button === 1) {
              e.preventDefault()
              usePaneStore.getState().closeTab(tab.id)
            }
          }}
          className="flex min-w-0 flex-1 items-center gap-[6px] text-left"
        >
          <Icon
            className={cn('block shrink-0', color ? undefined : active ? 'text-[var(--bone-100)] opacity-90' : 'text-[var(--bone-60)] group-hover:text-[var(--bone-90)]')}
            style={{ width: 18, height: 18, ...(color ? { color } : {}) }}
            strokeWidth={2}
          />
          <FadingText
            text={title}
            className={cn('min-w-0 flex-1 font-normal', active ? 'text-[var(--bone-100)]' : 'text-[var(--bone-60)] group-hover:text-[var(--bone-90)]')}
            style={TAB_TEXT_STYLE}
          />
        </button>
        {tab.target.kind === 'entity' && !NO_ENTITY_CONTROLS.has(tab.target.entityId) ? (
          <div
            className="flex items-center justify-center overflow-hidden shrink-0 transition-[width,opacity] duration-200 ease-out"
            style={{ width: active ? 22 : 0, opacity: active ? 1 : 0 }}
          >
            {active ? <PaneEntityControls entityId={tab.target.entityId} /> : null}
          </div>
        ) : null}
        <button
          type="button"
          aria-label={`Close ${title}`}
          onClick={(e) => {
            e.stopPropagation()
            usePaneStore.getState().closeTab(tab.id)
          }}
          className={cn(CTRL_BTN, active ? 'opacity-60 hover:opacity-100' : 'opacity-0 group-hover:opacity-70 hover:!opacity-100')}
        >
          <X strokeWidth={2.5} className="block w-4 h-4" />
        </button>
      </div>
    )
  }

  const renderFocus = () => {
    if (!focus) return null
    const active = activeFocus
    const Icon = tabIcon(focus.target)
    const title = focusTitle
    const color = colorFor(focus.target)
    const hasHistory = active && focus.history.length > 1
    return (
      <div
        key="focus"
        style={{ maxWidth: layout.widths[focusKey] ?? 0, flex: '0 0 auto' }}
        className={cn(
          'flex h-8 min-w-0 items-center gap-1 rounded-[8px] border border-transparent pl-1 pr-[4px] transition-colors [-webkit-app-region:no-drag]',
          active
            ? 'border border-[var(--bone-10)] bg-sidebar text-[var(--bone-100)]'
            : 'text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-90)]',
        )}
      >
        {hasHistory ? (
          <button
            type="button"
            aria-label="Back"
            disabled={focus.index <= 0}
            onClick={() => usePaneStore.getState().focusBack()}
            className={FOCUS_BTN}
          >
            <ArrowLeft className="block w-4 h-4" strokeWidth={2} />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => usePaneStore.getState().activate(FOCUS_TAB_ID)}
          className="flex min-w-0 flex-1 items-center gap-[6px] pl-1.5 text-left"
        >
          <Icon
            className={cn('block shrink-0', color ? undefined : active ? 'text-[var(--bone-100)] opacity-90' : 'text-[var(--bone-60)]')}
            style={{ width: 18, height: 18, ...(color ? { color } : {}) }}
            strokeWidth={2}
          />
          <FadingText
            text={title}
            className={cn('min-w-0 flex-1 font-normal', active ? 'text-[var(--bone-100)]' : 'text-[var(--bone-60)]')}
            style={TAB_TEXT_STYLE}
          />
        </button>
        {hasHistory ? (
          <button
            type="button"
            aria-label="Forward"
            disabled={focus.index >= focus.history.length - 1}
            onClick={() => usePaneStore.getState().focusForward()}
            className={FOCUS_BTN}
          >
            <ArrowRight className="block w-4 h-4" strokeWidth={2} />
          </button>
        ) : null}
        <Tooltip content="Keep as a tab" delay={400} position="bottom">
          <button
            type="button"
            aria-label="Keep as a tab"
            onClick={() => usePaneStore.getState().pinFocus()}
            className={FOCUS_BTN}
          >
            <Pin className="block w-4 h-4" strokeWidth={2} />
          </button>
        </Tooltip>
        <button
          type="button"
          aria-label="Close focus tab"
          onClick={() => usePaneStore.getState().closeTab(FOCUS_TAB_ID)}
          className={cn(FOCUS_BTN, 'opacity-60 hover:opacity-100')}
        >
          <X strokeWidth={2.5} className="block w-4 h-4" />
        </button>
      </div>
    )
  }

  const menuEl =
    menu && typeof document !== 'undefined'
      ? createPortal(
          <div
            data-pane-menu
            role="menu"
            className="flowr-menu fixed z-[9999] w-[260px] [-webkit-app-region:no-drag]"
            style={{ left: menu.x, top: menu.y, maxHeight: 'min(360px, 70vh)', overflowY: 'auto' }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {ordered.map((tab) => {
              const Icon = tabIcon(tab.target)
              const title = tabTitle(tab)
              const color = colorFor(tab.target)
              const active = tab.id === activeId
              return (
                <div key={tab.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    role="menuitem"
                    aria-selected={active}
                    className="flowr-menu-item min-w-0 flex-1"
                    onClick={() => {
                      usePaneStore.getState().activate(tab.id)
                      setMenu(null)
                    }}
                  >
                    <Icon strokeWidth={2} style={color ? { color, opacity: 1 } : undefined} />
                    <span className="min-w-0 flex-1 truncate">{title}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Close ${title}`}
                    onClick={() => usePaneStore.getState().closeTab(tab.id)}
                    className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-50)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                  >
                    <X className="block h-3.5 w-3.5" strokeWidth={2.5} />
                  </button>
                </div>
              )
            })}
            {focus && focusHidden ? (
              <button
                type="button"
                role="menuitem"
                className="flowr-menu-item"
                onClick={() => {
                  usePaneStore.getState().activate(FOCUS_TAB_ID)
                  setMenu(null)
                }}
              >
                {(() => {
                  const Icon = tabIcon(focus.target)
                  return <Icon strokeWidth={2} />
                })()}
                <span className="min-w-0 flex-1 truncate">Focus · {focusTitle}</span>
              </button>
            ) : null}
          </div>,
          document.body,
        )
      : null

  const orderedKeys = items.map((it) => it.key)
  const keyForTab = (tab: PaneTab) => tab.id
  const visibleTabEls = orderedKeys
    .filter((k) => shownKeys.includes(k))
    .map((k) => {
      if (k === focusKey) return renderFocus()
      const tab = ordered.find((t) => keyForTab(t) === k)
      return tab ? renderTab(tab) : null
    })

  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-1 [-webkit-app-region:no-drag]',
        variant === 'header' ? 'h-full flex-1 overflow-hidden' : 'h-10 shrink-0 border-b border-[var(--bone-6)] px-2',
      )}
    >
      <div ref={clipRef} className="flex h-full min-w-0 flex-1 items-center gap-1 overflow-hidden">
        {visibleTabEls}
{hiddenCount > 0 ? (
        <Tooltip content="More tabs" delay={400} position="bottom">
          <button
            type="button"
            aria-label="More tabs"
            onClick={openOverflow}
            className={cn(BAR_BTN, menu ? 'bg-[var(--bone-10)] opacity-100' : 'opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]')}
          >
            <ChevronDown className="block w-[18px] h-[18px]" strokeWidth={2} />
          </button>
        </Tooltip>
      ) : null}

      <Tooltip content="New tab" delay={400} position="bottom">
        <button
          type="button"
          aria-label="New tab in pane"
          onClick={openNew}
          className={cn(BAR_BTN, picker ? 'bg-[var(--bone-10)] opacity-100' : 'opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]')}
        >
          <Plus className="block w-[18px] h-[18px]" strokeWidth={2} />
        </button>
      </Tooltip>
      </div>

            {menuEl}
      {picker ? (
        <ColumnPickerPopup column="right" anchor={{ x: picker.x, y: picker.y }} contentOnly onClose={() => setPicker(null)} />
      ) : null}
    </div>
  )
}
