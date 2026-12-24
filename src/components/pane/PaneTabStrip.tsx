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
import {
  FOCUS_TAB_ID,
  orderedStripTabs,
  targetTitle,
  visibleStripTabs,
  type PaneTab,
  type PaneTarget,
} from '@/lib/pane/tabs'
import { Tooltip } from '@/components/layout/Tooltip'

/** Pseudo entities that have no entity header controls. */
const NO_ENTITY_CONTROLS = new Set(['dashboard', 'chat', 'tracker', 'brain', 'plugins'])

type Tier = 'wide' | 'medium' | 'narrow'
interface MenuState {
  kind: 'overflow' | 'more'
  x: number
  y: number
  width: number
}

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

/**
 * Right-pane tab strip (5m.7a, header-integrated). One component for the desktop header's right
 * half (`variant="header"`) and the in-column strip on web/mobile (`variant="inline"`).
 *
 * Three width tiers (container measured with ResizeObserver):
 *  - wide:   all tabs with titles + inline active-entity controls (⋮ options, ✏ read mode)
 *  - medium: inactive tabs collapse to icon-only chips; active keeps its title; entity controls in ⋯
 *  - narrow: active tab only + «»N overflow + ⋯ menu (everything else one click away)
 * `»N` lists every tab (title + close); `⋯` holds active-tab controls, open-in-pane / main-column,
 * lock, reset ratio, swap columns, close tab. Menus render in a body portal so clipped headers and
 * overflow-hidden columns never cut them.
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
  const rootRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [menu, setMenu] = useState<MenuState | null>(null)

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    setWidth(el.getBoundingClientRect().width)
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0
      setWidth((prev) => (Math.abs(prev - w) > 4 ? w : prev))
    })
    ro.observe(el)
    return () => ro.disconnect()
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

  const tier: Tier = width >= 360 ? 'wide' : width >= 220 ? 'medium' : 'narrow'

  const ordered = useMemo(() => orderedStripTabs(tabs), [tabs])
  const activeTab = activeId === FOCUS_TAB_ID ? null : (tabs.find((t) => t.id === activeId) ?? null)
  const { visible, hidden } = useMemo(() => {
    if (tier === 'narrow') {
      const vis = activeTab ? [activeTab] : []
      return { visible: vis, hidden: ordered.filter((t) => !vis.some((v) => v.id === t.id)) }
    }
    return visibleStripTabs(ordered, activeId === FOCUS_TAB_ID ? null : activeId, tier === 'wide' ? 4 : 3)
  }, [ordered, activeTab, activeId, tier])

  const activeFocus = activeId === FOCUS_TAB_ID
  const focusHidden = !!focus && tier === 'narrow' && !activeFocus
  const overflowCount = hidden.length + (focusHidden ? 1 : 0)

  const activeTarget: PaneTarget | null = activeFocus ? (focus?.target ?? null) : (activeTab?.target ?? null)
  const activeEntityId = activeTarget?.kind === 'entity' ? activeTarget.entityId : null
  const activeEntity = activeEntityId ? entities.find((e) => e.id === activeEntityId) : undefined
  const isNote = activeEntity?.type === 'note'
  const isReadMode = activeEntityId ? !!readModeStates[activeEntityId] : false
  const showEntityControls = tier === 'wide' && !!activeEntityId && !NO_ENTITY_CONTROLS.has(activeEntityId!)

  const tabTitle = (tab: PaneTab): string =>
    tab.target.kind === 'entity'
      ? entities.find((e) => e.id === (tab.target as { entityId: string }).entityId)?.title || paneEntityTitle((tab.target as { entityId: string }).entityId)
      : labelFor(tab.target)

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

  const renderTab = (tab: PaneTab, compact: boolean) => {
    const active = tab.id === activeId
    const Icon = iconFor(tab.target)
    const title = tabTitle(tab)
    if (compact && !active) {
      return (
        <Tooltip key={tab.id} content={title} delay={400} position="bottom">
          <button
            type="button"
            aria-label={title}
            onClick={() => usePaneStore.getState().activate(tab.id)}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault()
                usePaneStore.getState().closeTab(tab.id)
              }
            }}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-6)] hover:text-[var(--bone-90)] [-webkit-app-region:no-drag]"
          >
            <Icon className="h-3.5 w-3.5 text-[var(--bone-35)]" strokeWidth={2} />
          </button>
        </Tooltip>
      )
    }
    return (
      <div
        key={tab.id}
        className={cn(
          'group flex h-7 min-w-0 items-center rounded-[7px] pl-2 pr-1 text-[12px] transition-colors [-webkit-app-region:no-drag]',
          active
            ? 'max-w-[170px] bg-[var(--bone-10)] text-[var(--bone-100)]'
            : 'max-w-[150px] text-[var(--bone-60)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-90)]',
        )}
      >
        <button
          type="button"
          onClick={() => usePaneStore.getState().activate(tab.id)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          title={title}
        >
          <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
          <span className="truncate">{title}</span>
        </button>
        <button
          type="button"
          aria-label={`Close ${title}`}
          onClick={() => usePaneStore.getState().closeTab(tab.id)}
          className={cn(
            'ml-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-35)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-90)]',
            active ? 'opacity-70 hover:opacity-100' : 'opacity-0 group-hover:opacity-100',
          )}
        >
          <X className="h-3 w-3" strokeWidth={2} />
        </button>
      </div>
    )
  }

  const renderFocus = () => {
    if (!focus) return null
    const active = activeFocus
    const Icon = iconFor(focus.target)
    const title = labelFor(focus.target)
    const hasHistory = active && focus.history.length > 1
    return (
      <div
        key="focus"
        className={cn(
          'flex h-7 min-w-0 items-center gap-0.5 rounded-[7px] pl-1.5 pr-1 text-[12px] transition-colors [-webkit-app-region:no-drag]',
          active
            ? 'max-w-[220px] bg-[var(--bone-10)] text-[var(--bone-100)]'
            : 'max-w-[160px] text-[var(--bone-60)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-90)]',
        )}
      >
        {hasHistory ? (
          <button
            type="button"
            aria-label="Back"
            disabled={focus.index <= 0}
            onClick={() => usePaneStore.getState().focusBack()}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-60)] hover:bg-[var(--bone-10)] disabled:opacity-30"
          >
            <ArrowLeft className="h-3 w-3" strokeWidth={2} />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => usePaneStore.getState().activate(FOCUS_TAB_ID)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          title={title}
        >
          <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
          <span className="truncate">{title}</span>
        </button>
        {hasHistory ? (
          <button
            type="button"
            aria-label="Forward"
            disabled={focus.index >= focus.history.length - 1}
            onClick={() => usePaneStore.getState().focusForward()}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-60)] hover:bg-[var(--bone-10)] disabled:opacity-30"
          >
            <ArrowRight className="h-3 w-3" strokeWidth={2} />
          </button>
        ) : null}
        <Tooltip content="Keep as a tab" delay={400} position="bottom">
          <button
            type="button"
            aria-label="Keep as a tab"
            onClick={() => usePaneStore.getState().pinFocus()}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-35)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-90)]"
          >
            <Pin className="h-3 w-3" strokeWidth={2} />
          </button>
        </Tooltip>
        <button
          type="button"
          aria-label="Close focus tab"
          onClick={() => usePaneStore.getState().closeTab(FOCUS_TAB_ID)}
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-35)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-90)]"
        >
          <X className="h-3 w-3" strokeWidth={2} />
        </button>
      </div>
    )
  }

  const btnCls =
    'flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)] [-webkit-app-region:no-drag]'

  const menuRow = (key: string, Icon: LucideIcon, label: string, onClick: () => void, opts?: { closeOnClick?: boolean; danger?: boolean; disabled?: boolean }) => (
    <button
      key={key}
      type="button"
      disabled={opts?.disabled}
      onClick={(e) => {
        e.stopPropagation()
        if (opts?.closeOnClick !== false) setMenu(null)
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
                        <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
                        <span className="truncate">{title}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Close ${title}`}
                        onClick={() => usePaneStore.getState().closeTab(tab.id)}
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-35)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-90)]"
                      >
                        <X className="h-3 w-3" strokeWidth={2} />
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
                    {menuRow('options', MoreVertical, 'Options…', () => openEntityOptions(activeEntityId, menu.x, menu.y))}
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
                {onOpenColumnPicker
                  ? menuRow('pick', FileText, 'Open in pane…', () => onOpenColumnPicker(menu.x, menu.y))
                  : null}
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
      ref={rootRef}
      className={cn(
        'flex min-w-0 items-center gap-1 [-webkit-app-region:no-drag]',
        variant === 'header' ? 'h-full flex-1' : 'h-9 shrink-0 border-b border-[var(--bone-6)] px-2',
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        {visible.map((tab) => renderTab(tab, tier === 'medium'))}
        {overflowCount > 0 ? (
          <button
            type="button"
            aria-label="More tabs"
            onClick={(e) => openMenu('overflow', e)}
            className="flex h-7 shrink-0 items-center gap-0.5 rounded-[7px] px-1.5 text-[12px] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)] [-webkit-app-region:no-drag]"
            title="More tabs"
          >
            »{overflowCount}
            <ChevronDown className="h-3 w-3" strokeWidth={2} />
          </button>
        ) : null}
        {focus && (tier !== 'narrow' || activeFocus) ? renderFocus() : null}
      </div>

      {showEntityControls && activeEntityId ? (
        <>
          <Tooltip content="Options" delay={400} position="bottom">
            <button
              type="button"
              aria-label="Tab options"
              onClick={(e) => {
                e.stopPropagation()
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                openEntityOptions(activeEntityId, r.left, r.bottom)
              }}
              className={btnCls}
            >
              <MoreVertical className="h-4 w-4" strokeWidth={2} />
            </button>
          </Tooltip>
          {isNote ? (
            <Tooltip content={isReadMode ? 'Switch to Edit mode' : 'Switch to Read mode'} delay={400} position="bottom">
              <button
                type="button"
                aria-label={isReadMode ? 'Switch to edit mode' : 'Switch to read mode'}
                onClick={() => useStore.getState().setReadMode(activeEntityId, !isReadMode)}
                className={btnCls}
              >
                {isReadMode ? <BookOpen className="h-4 w-4" strokeWidth={2} /> : <Pencil className="h-4 w-4" strokeWidth={2} />}
              </button>
            </Tooltip>
          ) : null}
        </>
      ) : null}

      <Tooltip content="Pane options" delay={400} position="bottom">
        <button type="button" aria-label="Pane options" aria-expanded={menu?.kind === 'more'} onClick={(e) => openMenu('more', e)} className={btnCls}>
          <MoreVertical className="h-4 w-4" strokeWidth={2} />
        </button>
      </Tooltip>

      {menuEl}
    </div>
  )
}
