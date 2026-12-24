'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  ChevronDown,
  File as FileIcon,
  FileText,
  Globe,
  Lock,
  Maximize2,
  MoreHorizontal,
  MoreVertical,
  Pencil,
  Pin,
  RotateCcw,
  Wand2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useStore } from '@/data/store'
import { paneEntityTitle, usePaneStore } from '@/data/paneStore'
import { pageIconColor } from '@/lib/entityColors'
import { estimateTabWidth, planStrip } from '@/lib/tabSizing'
import { FadingText } from '@/components/layout/FadingText'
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

interface MenuState {
  kind: 'overflow' | 'more'
  x: number
  y: number
  width: number
}

/** Header button look (shared with HeaderBar): 28px box, 8px radius, soft hover. */
const BAR_BTN =
  'flex items-center justify-center w-7 h-7 shrink-0 rounded-[8px] text-[var(--bone-100)] transition-[opacity,background-color] [-webkit-app-region:no-drag]'
/** In-tab control look: 22px box, 6px radius, appears on the active tab next to ×. */
const CTRL_BTN =
  'flex items-center justify-center w-[22px] h-[22px] shrink-0 rounded-[6px] text-[var(--bone-100)] transition-[opacity,background-color] hover:bg-[var(--hover-bg)] [-webkit-app-region:no-drag]'
const FOCUS_BTN =
  'flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-100)] opacity-60 transition-[opacity,background-color] hover:opacity-100 hover:bg-[var(--hover-bg)] disabled:opacity-25'

const TAB_TEXT_STYLE: React.CSSProperties = { fontSize: 13.5, lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden' }

/** Flex sizing: active chip keeps its natural width (shrinks last), inactive chips share evenly. */
const ACTIVE_FLEX: React.CSSProperties = { flex: '0 1 auto', minWidth: 96 }
const INACTIVE_FLEX: React.CSSProperties = { flex: '1 1 0%', minWidth: 0, maxWidth: 190 }

function iconFor(t: PaneTarget): LucideIcon {
  switch (t.kind) {
    case 'preview':
      return Globe
    case 'skill':
      return Wand2
    case 'file':
      return FileIcon
    default:
      return FileText
  }
}

function labelFor(t: PaneTarget): string {
  return targetTitle(t, t.kind === 'entity' ? paneEntityTitle(t.entityId) : null)
}

/** Page options (⋯) + read/edit toggle for the active entity tab, inside the tab next to ×. */
function PaneEntityControls({ entityId }: { entityId: string }) {
  const entities = useStore((s) => s.entities) as unknown as Array<{ id: string; type?: string }>
  const readModeStates = useStore((s) => s.readModeStates)
  const setReadMode = useStore((s) => s.setReadMode)
  const openContextMenu = useStore((s) => s.openContextMenu)
  const contextMenu = useStore((s) => s.contextMenu)
  if (NO_ENTITY_CONTROLS.has(entityId)) return null
  const ent = entities.find((e) => e.id === entityId)
  if (!ent) return null
  const isNote = ent.type === 'note'
  const isRead = !!readModeStates[entityId]
  const isOpen = contextMenu?.entityId === entityId && contextMenu?.source === 'tab'
  return (
    <>
      {isNote ? (
        <Tooltip content={isRead ? 'Switch to Edit mode' : 'Switch to Read mode'} delay={400} position="bottom">
          <button
            type="button"
            aria-label={isRead ? 'Switch to edit mode' : 'Switch to read mode'}
            onClick={(e) => {
              e.stopPropagation()
              setReadMode(entityId, !isRead)
            }}
            className={cn(CTRL_BTN, 'opacity-60 hover:opacity-100')}
          >
            {isRead ? <BookOpen className="w-4 h-4" strokeWidth={2} /> : <Pencil className="w-4 h-4" strokeWidth={2} />}
          </button>
        </Tooltip>
      ) : null}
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
          <MoreHorizontal className="w-4 h-4" strokeWidth={2} />
        </button>
      </Tooltip>
    </>
  )
}

/**
 * Right-pane tab strip (5m.7a4). One component for the desktop header's right half
 * (`variant="header"`) and the in-column strip on web/mobile (`variant="inline"`).
 *
 * Layout: [ clipping tab row (flex-1, min-w-0, overflow hidden) ] [ chevron ] [ ⋯ ]
 * The chevron and ⋯ are always visible and pinned at the strip's right edge (next to the header's
 * split-exit toggle). Tabs shrink instead of hiding:
 *  - the active tab keeps its full title (up to 250px, longer titles fade out);
 *  - inactive tabs share the remaining space equally (same shrunk width, grow up to 190px);
 *  - when even the minimum width (88px) no longer fits, extra tabs move into the chevron menu.
 */
export function PaneTabStrip({
  variant,
  onOpenColumnPicker,
}: {
  variant: 'header' | 'inline'
  onOpenColumnPicker?: (x: number, y: number) => void
}) {
  const tabs = usePaneStore((s) => s.tabs)
  const activeId = usePaneStore((s) => s.activeId)
  const focus = usePaneStore((s) => s.focus)
  const entities = useStore((s) => s.entities) as unknown as Array<{ id: string; title?: string; type?: string }>
  const locked = useStore((s) => s.splitViewLocked === 'right')
  const readModeStates = useStore((s) => s.readModeStates)
  const clipRef = useRef<HTMLDivElement>(null)
  const [clipW, setClipW] = useState(0)
  const [menu, setMenu] = useState<MenuState | null>(null)

  useEffect(() => {
    const el = clipRef.current
    if (!el) return
    const measure = (w: number) => setClipW((prev) => (Math.abs(prev - w) > 1 ? w : prev))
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
  const activeTab = activeFocus ? null : (tabs.find((t) => t.id === activeId) ?? null)
  const focusAsInactive = !!focus && !activeFocus

  const tabTitle = (tab: PaneTab): string =>
    tab.target.kind === 'entity'
      ? entities.find((e) => e.id === (tab.target as { entityId: string }).entityId)?.title || paneEntityTitle((tab.target as { entityId: string }).entityId)
      : labelFor(tab.target)

  const colorFor = (t: PaneTarget): string | undefined =>
    t.kind === 'entity' ? pageIconColor(entities.find((e) => e.id === t.entityId)) : undefined

  const controlsFor = (t: PaneTarget): number => {
    if (t.kind !== 'entity' || NO_ENTITY_CONTROLS.has(t.entityId)) return 0
    const ent = entities.find((e) => e.id === t.entityId)
    if (!ent) return 0
    return ent.type === 'note' ? 2 : 1
  }

  const activeWidthEst = activeFocus && focus
    ? estimateTabWidth(labelFor(focus.target).length, {
        controls: 1 + (focus.history.length > 1 ? 2 : 0),
        close: false,
        max: 270,
      })
    : activeTab
      ? estimateTabWidth(tabTitle(activeTab).length, { controls: controlsFor(activeTab.target), close: true, max: 250 })
      : null

  const inactiveTabs = ordered.filter((t) => t.id !== activeId)
  const inactiveCount = inactiveTabs.length + (focusAsInactive ? 1 : 0)
  const plan = planStrip({ containerWidth: clipW, activeWidth: activeWidthEst, inactiveMin: 88, inactiveCount, gap: 4 })

  const showFocusInactive = focusAsInactive && plan.showInactive > 0
  const shownInactive = inactiveTabs.slice(0, Math.max(0, plan.showInactive - (showFocusInactive ? 1 : 0)))
  const visibleTabs = ordered.filter((t) => t.id === activeId || shownInactive.some((s) => s.id === t.id))
  const hiddenTabs = ordered.filter((t) => !visibleTabs.some((v) => v.id === t.id))
  const focusHidden = focusAsInactive && !showFocusInactive
  const hiddenCount = hiddenTabs.length + (focusHidden ? 1 : 0)

  const openMenu = (kind: MenuState['kind'], e: React.MouseEvent) => {
    e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const w = kind === 'overflow' ? 260 : 224
    const x = Math.max(8, Math.min(r.left, window.innerWidth - w - 12))
    const y = Math.min(r.bottom + 6, window.innerHeight - 48)
    setMenu((m) => (m && m.kind === kind ? null : { kind, x, y, width: w }))
  }

  const openEntityOptions = (entityId: string, x: number, y: number) => {
    useStore.getState().openContextMenu(entityId, x, y + 24, 'tab')
  }

  // The store's action only locks columns that hold an entity; the pane can hold viewers/skills too.
  const toggleRightLock = () => {
    const st = useStore.getState()
    if (!st.splitViewActive) return
    useStore.setState({ splitViewLocked: st.splitViewLocked === 'right' ? null : 'right' })
  }

  const renderTab = (tab: PaneTab) => {
    const active = tab.id === activeId
    const Icon = iconFor(tab.target)
    const title = tabTitle(tab)
    const color = colorFor(tab.target)
    return (
      <div
        key={tab.id}
        style={active ? ACTIVE_FLEX : INACTIVE_FLEX}
        className={cn(
          'group relative flex h-[30px] min-w-0 items-center gap-0.5 rounded-[8px] pl-2.5 transition-colors [-webkit-app-region:no-drag]',
          active
            ? 'pr-1 border border-[var(--bone-10)] bg-[var(--app-background)]'
            : 'pr-2 text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-90)]',
        )}
      >
        <button
          type="button"
          onClick={() => usePaneStore.getState().activate(tab.id)}
          onAuxClick={(e) => {
            if (e.button === 1) {
              e.preventDefault()
              usePaneStore.getState().closeTab(tab.id)
            }
          }}
          className="flex min-w-0 flex-1 items-center gap-[6px] text-left"
        >
          <Icon
            className={cn('h-[15px] w-[15px] shrink-0', color ? undefined : active ? 'text-[var(--bone-100)] opacity-90' : 'text-[var(--bone-60)] group-hover:text-[var(--bone-90)]')}
            strokeWidth={2}
            style={color ? { color } : undefined}
          />
          <FadingText
            text={title}
            className={cn('flex-1 min-w-0 font-medium', active ? 'text-[var(--bone-100)]' : 'text-[var(--bone-60)] group-hover:text-[var(--bone-90)]')}
            style={TAB_TEXT_STYLE}
          />
        </button>
        {active ? (
          <>
            {tab.target.kind === 'entity' ? <PaneEntityControls entityId={tab.target.entityId} /> : null}
            <button
              type="button"
              aria-label={`Close ${title}`}
              onClick={() => usePaneStore.getState().closeTab(tab.id)}
              className={cn(CTRL_BTN, 'opacity-60 hover:opacity-100')}
            >
              <X strokeWidth={2.5} className="w-3.5 h-3.5" />
            </button>
          </>
        ) : (
          <button
            type="button"
            aria-label={`Close ${title}`}
            onClick={(e) => {
              e.stopPropagation()
              usePaneStore.getState().closeTab(tab.id)
            }}
            className="absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-[6px] bg-[var(--hover-bg)] text-[var(--bone-100)] opacity-0 transition-opacity hover:opacity-100 group-hover:opacity-70"
          >
            <X strokeWidth={2.5} className="w-3 h-3" />
          </button>
        )}
      </div>
    )
  }

  const renderFocus = () => {
    if (!focus) return null
    const active = activeFocus
    const Icon = iconFor(focus.target)
    const title = labelFor(focus.target)
    const color = colorFor(focus.target)
    const hasHistory = active && focus.history.length > 1
    return (
      <div
        key="focus"
        style={active ? { ...ACTIVE_FLEX, minWidth: 120 } : INACTIVE_FLEX}
        className={cn(
          'flex h-[30px] min-w-0 items-center gap-0.5 rounded-[8px] pl-1 pr-1 transition-colors [-webkit-app-region:no-drag]',
          active
            ? 'border border-[var(--bone-10)] bg-[var(--app-background)] text-[var(--bone-100)]'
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
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={2} />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => usePaneStore.getState().activate(FOCUS_TAB_ID)}
          className="flex min-w-0 flex-1 items-center gap-[6px] pl-1.5 text-left"
          title={title}
        >
          <Icon
            className={cn('h-[15px] w-[15px] shrink-0', color ? undefined : active ? 'text-[var(--bone-100)] opacity-90' : 'text-[var(--bone-60)]')}
            strokeWidth={2}
            style={color ? { color } : undefined}
          />
          <FadingText
            text={title}
            className={cn('flex-1 min-w-0 font-medium', active ? 'text-[var(--bone-100)]' : 'text-[var(--bone-60)]')}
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
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={2} />
          </button>
        ) : null}
        <Tooltip content="Keep as a tab" delay={400} position="bottom">
          <button
            type="button"
            aria-label="Keep as a tab"
            onClick={() => usePaneStore.getState().pinFocus()}
            className={FOCUS_BTN}
          >
            <Pin className="w-3.5 h-3.5" strokeWidth={2} />
          </button>
        </Tooltip>
        <button
          type="button"
          aria-label="Close focus tab"
          onClick={() => usePaneStore.getState().closeTab(FOCUS_TAB_ID)}
          className={cn(FOCUS_BTN, 'opacity-60 hover:opacity-100')}
        >
          <X strokeWidth={2.5} className="w-3.5 h-3.5" />
        </button>
      </div>
    )
  }

  const activeTarget: PaneTarget | null = activeFocus ? (focus?.target ?? null) : (activeTab?.target ?? null)
  const activeEntityId = activeTarget?.kind === 'entity' ? activeTarget.entityId : null
  const activeEntity = activeEntityId ? entities.find((e) => e.id === activeEntityId) : undefined
  const isNote = activeEntity?.type === 'note'
  const isReadMode = activeEntityId ? !!readModeStates[activeEntityId] : false

  const menuRow = (key: string, Icon: LucideIcon, label: string, onClick: () => void, opts?: { danger?: boolean; disabled?: boolean }) => (
    <button
      key={key}
      type="button"
      disabled={opts?.disabled}
      onClick={(e) => {
        e.stopPropagation()
        setMenu(null)
        onClick()
      }}
      className={cn(
        'flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bone-6)] disabled:opacity-40',
        opts?.danger ? 'text-red-400' : 'text-[var(--bone-80)]',
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  )

  const menuEl =
    menu && typeof document !== 'undefined'
      ? createPortal(
          <div
            data-pane-menu
            className="fixed z-[9999] rounded-[10px] border border-[var(--bone-12)] bg-[var(--color-panel)] p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.35)] [-webkit-app-region:no-drag]"
            style={{ left: menu.x, top: menu.y, width: menu.width, maxHeight: 'min(360px, 70vh)', overflowY: 'auto' }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {menu.kind === 'overflow' ? (
              <>
                {ordered.map((tab) => {
                  const Icon = iconFor(tab.target)
                  const title = tabTitle(tab)
                  const color = colorFor(tab.target)
                  const active = tab.id === activeId
                  return (
                    <div
                      key={tab.id}
                      className={cn(
                        'flex items-center gap-1 rounded-[6px] px-1.5 py-1 text-[12.5px]',
                        active ? 'bg-[var(--bone-6)] text-[var(--bone-100)]' : 'text-[var(--bone-70)] hover:bg-[var(--bone-6)]',
                      )}
                    >
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        onClick={() => {
                          usePaneStore.getState().activate(tab.id)
                          setMenu(null)
                        }}
                      >
                        <Icon
                          className={cn('h-3.5 w-3.5 shrink-0', color ? undefined : 'text-[var(--bone-35)]')}
                          strokeWidth={2}
                          style={color ? { color } : undefined}
                        />
                        <span className="truncate">{title}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Close ${title}`}
                        onClick={() => usePaneStore.getState().closeTab(tab.id)}
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-35)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-90)]"
                      >
                        <X className="h-3 w-3" strokeWidth={2.5} />
                      </button>
                    </div>
                  )
                })}
                {focus && focusHidden ? (
                  <div className="mt-0.5 border-t border-[var(--bone-6)] pt-0.5">
                    {menuRow('focus', iconFor(focus.target), `Focus · ${labelFor(focus.target)}`, () => usePaneStore.getState().activate(FOCUS_TAB_ID))}
                  </div>
                ) : null}
              </>
            ) : (
              <>
                {activeEntityId && !NO_ENTITY_CONTROLS.has(activeEntityId) ? (
                  <>
                    {menuRow('options', MoreHorizontal, 'Options…', () => openEntityOptions(activeEntityId, menu.x, menu.y))}
                    {isNote
                      ? menuRow(
                          'readmode',
                          isReadMode ? BookOpen : Pencil,
                          isReadMode ? 'Switch to edit mode' : 'Switch to read mode',
                          () => useStore.getState().setReadMode(activeEntityId, !isReadMode),
                        )
                      : null}
                    <div className="my-1 h-px bg-[var(--bone-6)]" />
                  </>
                ) : null}
                {activeEntityId ? (
                  menuRow('main', Maximize2, 'Open in main column', () => {
                    const st = useStore.getState()
                    if (st.splitViewActive) st.toggleSplitView()
                    st.setActiveEntityId(activeEntityId)
                  })
                ) : null}
                {onOpenColumnPicker ? menuRow('pick', FileText, 'Open in pane…', () => onOpenColumnPicker(menu.x, menu.y)) : null}
                {activeEntityId || onOpenColumnPicker ? <div className="my-1 h-px bg-[var(--bone-6)]" /> : null}
                {menuRow('lock', Lock, locked ? 'Unlock column' : 'Lock column', toggleRightLock)}
                {menuRow('reset', RotateCcw, 'Reset ratio', () => useStore.getState().setSplitViewPosition(50))}
                {menuRow('swap', ArrowLeftRight, 'Swap columns', () => useStore.getState().swapColumns())}
                {activeFocus && focus ? (
                  <>
                    <div className="my-1 h-px bg-[var(--bone-6)]" />
                    {menuRow('keep', Pin, 'Keep as tab', () => usePaneStore.getState().pinFocus())}
                  </>
                ) : null}
                {activeTarget ? (
                  <>
                    <div className="my-1 h-px bg-[var(--bone-6)]" />
                    {menuRow('close', X, 'Close this tab', () => usePaneStore.getState().closeTab(activeFocus ? FOCUS_TAB_ID : (activeId ?? '')), { danger: true })}
                  </>
                ) : null}
              </>
            )}
          </div>,
          document.body,
        )
      : null

  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-1 [-webkit-app-region:no-drag]',
        variant === 'header' ? 'h-full flex-1 overflow-hidden' : 'h-10 shrink-0 border-b border-[var(--bone-6)] px-2',
      )}
    >
      <div ref={clipRef} className="flex h-full min-w-0 flex-1 items-center gap-1 overflow-hidden">
        {visibleTabs.map(renderTab)}
        {focus && (!focusAsInactive || showFocusInactive) ? renderFocus() : null}
      </div>

      <Tooltip content="More tabs" delay={400} position="bottom">
        <button
          type="button"
          aria-label="More tabs"
          onClick={(e) => {
            if (hiddenCount <= 0) return
            openMenu('overflow', e)
          }}
          className={cn(
            BAR_BTN,
            hiddenCount <= 0
              ? 'opacity-30'
              : menu?.kind === 'overflow'
                ? 'bg-[var(--bone-10)] opacity-100'
                : 'opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]',
          )}
        >
          <ChevronDown className="w-4 h-4" strokeWidth={2} />
        </button>
      </Tooltip>

      <Tooltip content="Pane options" delay={400} position="bottom">
        <button
          type="button"
          aria-label="Pane options"
          aria-expanded={menu?.kind === 'more'}
          onClick={(e) => openMenu('more', e)}
          className={cn(
            BAR_BTN,
            menu?.kind === 'more' ? 'bg-[var(--bone-10)] opacity-100' : 'opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]',
          )}
        >
          <MoreVertical className="w-4 h-4" strokeWidth={2} />
        </button>
      </Tooltip>

      {menuEl}
    </div>
  )
}
