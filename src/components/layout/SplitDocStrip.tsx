'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { usePopupLayer } from '@/components/ui/menu'
import { createPortal } from 'react-dom'
import { ChevronDown, File, Globe, LayoutGrid, MoreVertical, Plus, X } from 'lucide-react'
import { cn, stripHtml } from '@/lib/utils'
import { useStore } from '@/data/store'
import { isPaneSurfaceId, usePaneStore } from '@/data/paneStore'
import { useBrowserTabsStore, browserTabLabel } from '@/data/browserTabsStore'
import { useLauncherTabsStore } from '@/data/launcherTabsStore'
import { targetTitle, targetKey, FOCUS_TAB_ID } from '@/lib/pane/tabs'
import { ServerStatusDot } from '@/components/pane/ServerStatusDot'
import { isLocalServerUrl } from '@/data/serverStatus'
import { pageIconColor } from '@/lib/entityColors'
import { resolveEntityTabIcon } from '@/lib/tabIcons'
import { estimateTabWidth, layoutTabs, minTabWidth, type TabLayoutItem } from '@/lib/tabSizing'
import { FadingText } from '@/components/layout/FadingText'
import { Tooltip } from '@/components/layout/Tooltip'
import { useTabReorderDrag } from '@/lib/useTabReorderDrag'
import { docHeaderKey, isMainPageId } from '@/lib/headerTabs'
import { useTabPreview, type TabPreviewTarget } from '@/components/layout/TabPreview'

const BAR_BTN =
  'flex items-center justify-center w-8 h-8 shrink-0 rounded-[8px] text-[var(--bone-100)] transition-[opacity,background-color] [-webkit-app-region:no-drag]'
const CTRL_BTN =
  'flex items-center justify-center w-[22px] h-[22px] shrink-0 rounded-[5px] text-[var(--bone-100)] transition-[opacity,background-color] hover:bg-[var(--hover-bg)] [-webkit-app-region:no-drag]'
const TAB_TEXT_STYLE: React.CSSProperties = {
  fontSize: 15,
  lineHeight: 1,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  position: 'relative',
  top: 0.5,
}
const GAP = 6
const OPTIONS_HIDDEN = new Set(['dashboard', 'chat', 'tracker', 'brain', 'plugins', 'routines'])

/**
 * Document tab strip for a split-mode workspace column. Shows every open document tab (same
 * sizing / chip markup / options / close / overflow logic as the fullscreen document tabs),
 * derived from `openTabIds`. Main pages (incl. the generic "Chat" tab) never appear here.
 */
export function SplitDocStrip({
  activeId,
  onActivate,
  onNewTab,
  newTabOpen = false,
  barH = 44,
  reserveControls = 40,
  showBrowserTabs = false,
}: {
  activeId: string | null
  onActivate: (id: string | null) => void
  onNewTab?: (x: number, y: number) => void
  /** True while this column's new-tab popup (ColumnPickerPopup) is open — keeps the '+' highlighted. */
  newTabOpen?: boolean
  barH?: number
  reserveControls?: number
  /** Split-only: include right-pane browser (preview) tabs in the workspace header strip. */
  showBrowserTabs?: boolean
}) {
  const openTabIds = useStore((s) => s.openTabIds)
  const entities = useStore((s) => s.entities)
  const deletedPages = useStore((s) => s.deletedPages)
  const openContextMenu = useStore((s) => s.openContextMenu)
  const contextMenu = useStore((s) => s.contextMenu)
  const removeTab = useStore((s) => s.removeTab)
  const paneTabs = usePaneStore((s) => s.tabs)
  const paneActiveId = usePaneStore((s) => s.activeId)
  const paneFocus = usePaneStore((s) => s.focus)
  const browserTabs = useBrowserTabsStore((s) => s.tabs)
  const browserActiveId = useBrowserTabsStore((s) => s.activeId)
  const launcherTabs = useLauncherTabsStore((s) => s.tabs)
  const launcherActiveId = useLauncherTabsStore((s) => s.activeId)

  useEffect(() => {
    const s = useBrowserTabsStore.getState()
    s.hydrate()
    if (activeId === 'browser' && useBrowserTabsStore.getState().tabs.length === 0) s.openTab()
  }, [activeId])
  useEffect(() => {
    const s = useLauncherTabsStore.getState()
    s.hydrate()
    if (activeId === 'launcher' && useLauncherTabsStore.getState().tabs.length === 0) s.openTab()
  }, [activeId])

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
  usePopupLayer(menu !== null, () => setMenu(null))
  // Hover preview for unfocused tabs (note / canvas / browser / file / preview).
  const tabPreview = useTabPreview()

  useEffect(() => {
    const el = clipRef.current
    if (!el) return
    const measure = (w: number) =>
      setClipW((prev) => {
        if (Math.abs(prev - w) > 1) {
          markResizing()
          return w
        }
        return prev
      })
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
      if (t && t.closest('[data-doc-strip-menu]')) return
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

  // Open document tabs only — main pages (Home, generic Chat, Tasks, …) stay in the sidebar.
  const docIds = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const id of openTabIds) {
      if (!id || isMainPageId(id) || seen.has(id)) continue
      seen.add(id)
      out.push(id)
    }
    return out
  }, [openTabIds])

  const readModeStates = useStore(s => s.readModeStates)
  const metaFor = (id: string) => {
    const entity = entities.find((e) => e.id === id)
    let title = entity?.title
    const deleted = deletedPages[id]
    if (!entity && deleted) title = deleted.title
    const Icon = entity
      ? resolveEntityTabIcon(id, entity, !!readModeStates[id])
      : deleted
        ? resolveEntityTabIcon(id, { type: deleted.type })
        : resolveEntityTabIcon(id)
    return { title, Icon, entity }
  }

  type StripEntry = {
    key: string
    kind: 'doc' | 'browser' | 'launcher' | 'preview'
    id: string
    title: string
    Icon: React.ComponentType<{ strokeWidth?: number; className?: string; style?: React.CSSProperties }> | null
    color?: string
    entity?: (typeof entities)[number]
    active: boolean
    /** Local-server URL of a browser / preview tab (drives the server status dot). */
    url?: string
    paneTarget?: (typeof paneTabs)[number]['target']
  }
  const docEntries: StripEntry[] = docIds.map((id) => {
    const { title, Icon, entity } = metaFor(id)
    return {
      key: id,
      kind: 'doc',
      id,
      title: title || '',
      Icon,
      color: pageIconColor(entity),
      entity,
      active: activeId === id,
    }
  })
  // Browser tabs: split-mode workspace column only (never in fullscreen header). Each tab shows
  // its page title, falling back to the URL when the page has no title.
  const browserEntries: StripEntry[] = browserTabs.map((t) => ({
    key: `btab:${t.id}`,
    kind: 'browser' as const,
    id: t.id,
    title: browserTabLabel(t),
    Icon: Globe,
    active: activeId === 'browser' && browserActiveId === t.id,
    url: t.url,
  }))
  // Launcher tabs: split-only workspace column launcher placeholder; each pick in the + popup
  // opens a new launcher tab.
  const launcherEntries: StripEntry[] = launcherTabs.map((t) => ({
    key: `ltab:${t.id}`,
    kind: 'launcher' as const,
    id: t.id,
    title: 'Launcher',
    Icon: LayoutGrid,
    active: activeId === 'launcher' && launcherActiveId === t.id,
  }))
  // Right-pane preview tabs: browser previews + file previews, each with its own tab in the
  // workspace header (split mode only). File tabs use a file icon + filename.
  const previewEntries: StripEntry[] = showBrowserTabs
    ? [
        ...paneTabs
          .filter((t) => t.target.kind === 'preview' || t.target.kind === 'file')
          .map((t) => ({
            key: `pane:${t.id}`,
            kind: 'preview' as const,
            id: t.id,
            title: targetTitle(t.target, null),
            Icon: t.target.kind === 'file' ? File : Globe,
            active: activeId == null && paneActiveId === t.id,
            url: t.target.kind === 'preview' ? t.target.url : undefined,
            paneTarget: t.target,
          })),
        // Any transient Focus file/preview target also gets a visible tab chip.
        ...(paneFocus &&
        (paneFocus.target.kind === 'file' || paneFocus.target.kind === 'preview') &&
        !paneTabs.some((t) => targetKey(t.target) === targetKey(paneFocus.target))
          ? [
              {
                key: 'pane:focus',
                kind: 'preview' as const,
                id: FOCUS_TAB_ID,
                title: targetTitle(paneFocus.target, null),
                Icon: paneFocus.target.kind === 'file' ? File : Globe,
                active: activeId == null && paneActiveId === FOCUS_TAB_ID,
                url: paneFocus.target.kind === 'preview' ? paneFocus.target.url : undefined,
                paneTarget: paneFocus.target,
              },
            ]
          : []),
      ]
    : []
  const entries: StripEntry[] = [...docEntries, ...browserEntries, ...launcherEntries, ...previewEntries]
  const entriesByKey = new Map(entries.map((e) => [e.key, e]))
  const showClose = entries.length > 0

  const items: TabLayoutItem[] = entries.map((entry) => {
    const hasStatus = !!entry.url && isLocalServerUrl(entry.url)
    const controls = (entry.kind === 'doc' && entry.active && entry.entity ? 1 : 0) + (hasStatus ? 1 : 0)
    return {
      key: entry.key,
      active: entry.active,
      // Workspace strip is a narrow column: the active tab is capped tighter and inactive tabs can
      // shrink to an icon-only minimum, so several tabs stay visible before the "More tabs" menu.
      natural: estimateTabWidth(stripHtml(entry.title || '').length, {
        controls,
        close: showClose,
        max: entry.active ? 160 : 200,
      }),
      min: minTabWidth({ controls, close: showClose, chars: 0 }),
    }
  })
  // The + button is a sibling outside the measured clip, so only the overflow button is reserved.
  const layout = layoutTabs(Math.max(0, clipW - reserveControls), items, GAP)
  const shown = layout.visible
  const hiddenIds = layout.hidden

  const { onMouseDown: onTabMouseDown, wasDragged } = useTabReorderDrag({
    containerRef: clipRef,
    selector: '[data-doc-tab]',
    attr: 'data-doc-tab',
    reorder: (from, to) => {
      const fromBrowser = from.startsWith('btab:')
      const toBrowser = to.startsWith('btab:')
      const fromLauncher = from.startsWith('ltab:')
      const toLauncher = to.startsWith('ltab:')
      const fromPane = from.startsWith('pane:')
      const toPane = to.startsWith('pane:')
      if (fromBrowser && toBrowser) {
        useBrowserTabsStore.getState().reorderTab(from.slice(5), to.slice(5))
      } else if (fromLauncher && toLauncher) {
        useLauncherTabsStore.getState().reorderTab(from.slice(5), to.slice(5))
      } else if (fromPane && toPane) {
        usePaneStore.getState().reorderTab(from.slice(5), to.slice(5))
      } else if (!fromBrowser && !toBrowser && !fromLauncher && !toLauncher && !fromPane && !toPane) {
        useStore.getState().reorderHeaderTab(docHeaderKey(from), docHeaderKey(to))
      }
    },
  })

  const closeLauncherTab = (id: string) => {
    useLauncherTabsStore.getState().closeTab(id)
  }

  const closeBrowserTab = (id: string) => {
    const s = useBrowserTabsStore.getState()
    s.closeTab(id)
    if (useBrowserTabsStore.getState().tabs.length === 0) {
      const st = useStore.getState()
      if (st.splitViewLeftId === 'browser') st.setColumnEntity('left', null)
      if (st.splitViewRightId === 'browser') st.setColumnEntity('right', null)
    }
  }

  const previewTargetFor = (entry: StripEntry): TabPreviewTarget | null => {
    if (entry.active) return null
    const title = stripHtml(entry.title || '')
    if (entry.kind === 'doc') return { kind: 'entity', id: entry.id, title }
    if (entry.kind === 'browser') return { kind: 'browser', title, url: entry.url }
    if (entry.kind === 'preview' && entry.paneTarget) {
      const t = entry.paneTarget
      if (t.kind === 'preview') return { kind: 'browser', title, url: t.url }
      if (t.kind === 'file') return { kind: 'file', title, path: t.path }
      if (t.kind === 'diff') return { kind: 'file', title, path: t.path, preview: true }
      if (t.kind === 'skill') return { kind: 'file', title, path: t.name, preview: true }
    }
    return null
  }

  const renderOptions = (id: string, active: boolean) => {
    if (!active || OPTIONS_HIDDEN.has(id)) return null
    if (!entities.find((e) => e.id === id)) return null
    const isOpen = contextMenu?.entityId === id && contextMenu?.source === 'tab'
    return (
      <Tooltip content="Options" delay={400} position="bottom">
        <button
          type="button"
          aria-label="Tab options"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            const r = e.currentTarget.getBoundingClientRect()
            openContextMenu(id, r.left, r.bottom + 6, 'tab')
          }}
          className={cn(CTRL_BTN, isOpen ? 'opacity-100 bg-[var(--bone-10)]' : 'opacity-60 hover:opacity-100')}
        >
          <MoreVertical className="block w-[17px] h-[17px]" strokeWidth={2} />
        </button>
      </Tooltip>
    )
  }

  const menuEl =
    menu && typeof document !== 'undefined' && hiddenIds.length > 0
      ? createPortal(
          <div
            data-doc-strip-menu
            role="menu"
            data-popup-state="open"
            data-popup-motion="down-left"
            className="flowr-menu fixed z-[9999] w-[240px] [-webkit-app-region:no-drag]"
            style={{ left: menu.x, top: menu.y, maxHeight: 'min(360px, 70vh)', overflowY: 'auto' }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {hiddenIds.map((key) => {
              const entry = entriesByKey.get(key)
              if (!entry) return null
              const { title, Icon, active, kind, id } = entry
              const color = pageIconColor(entry.entity)
              return (
                <div
                  key={key}
                  role="menuitem"
                  tabIndex={0}
                  aria-selected={active}
                  className="flowr-menu-item group"
                  onClick={() => {
                    if (kind === 'preview') {
                      usePaneStore.getState().activate(id)
                      if (activeId && (activeId === 'launcher' || isPaneSurfaceId(activeId))) onActivate(null)
                    } else if (kind === 'browser') {
                      useBrowserTabsStore.getState().activate(id)
                      onActivate('browser')
                    } else if (kind === 'launcher') {
                      useLauncherTabsStore.getState().activate(id)
                      onActivate('launcher')
                    } else onActivate(id)
                    setMenu(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click() }
                  }}
                >
                  {Icon && <Icon strokeWidth={2} style={color ? { color, opacity: 1 } : undefined} />}
                  <span className="min-w-0 flex-1 truncate">{stripHtml(title || '')}</span>
                  <button
                    type="button"
                    aria-label={`Close ${stripHtml(title || '')}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (kind === 'preview') usePaneStore.getState().closeTab(id)
                      else if (kind === 'browser') closeBrowserTab(id)
                      else if (kind === 'launcher') closeLauncherTab(id)
                      else removeTab(id)
                    }}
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

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1 h-full [-webkit-app-region:no-drag]">
      <div ref={clipRef} className="flex min-w-0 flex-1 items-center h-full overflow-hidden" style={{ gap: GAP }}>
        {shown.map((key) => {
          const entry = entriesByKey.get(key)
          if (!entry) return null
          const { id, title, Icon, color, entity, active, kind } = entry
          if (kind === 'doc' && !title) return null
          const width = layout.widths[key] ?? 0
          const hasOptions = kind === 'doc' && active && !OPTIONS_HIDDEN.has(id) && !!entity
          const showStatus = !!entry.url && isLocalServerUrl(entry.url)
          const previewTarget = previewTargetFor(entry)
          const tabEl = (
              <div
                key={key}
                data-doc-tab={key}
                data-browser-tab={kind === 'browser' ? id : undefined}
                onMouseEnter={previewTarget ? (e) => tabPreview.open(previewTarget, e.currentTarget) : undefined}
                onMouseLeave={previewTarget ? tabPreview.close : undefined}
                onMouseDown={(e) => { tabPreview.close(); onTabMouseDown(e, key) }}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('[data-close], button[aria-label="Tab options"]')) return
                  if (wasDragged()) return
                  if (kind === 'preview') {
                    usePaneStore.getState().activate(id)
                    if (activeId && (activeId === 'launcher' || isPaneSurfaceId(activeId))) onActivate(null)
                  } else if (kind === 'browser') {
                    useBrowserTabsStore.getState().activate(id)
                    onActivate('browser')
                  } else if (kind === 'launcher') {
                    useLauncherTabsStore.getState().activate(id)
                    onActivate('launcher')
                  } else onActivate(id)
                }}
                className="relative flex min-w-0 [-webkit-app-region:no-drag] cursor-pointer select-none group"
                style={{
                  height: barH,
                  zIndex: active ? 20 : 10,
                  flex: '0 0 auto',
                  maxWidth: width,
                  transition: resizing ? 'none' : 'max-width 200ms cubic-bezier(0.2, 0, 0, 1)',
                }}
              >
                <div
                  className={cn(
                    'absolute inset-x-0 top-[6px] bottom-[6px] rounded-[8px] border border-transparent transition-colors pointer-events-none',
                    active ? 'border-[var(--bone-10)] bg-sidebar' : 'group-hover:bg-[var(--hover-bg)]',
                  )}
                />
                <div
                  className="relative z-10 w-full h-full flex items-center gap-[6px]"
                  style={{ paddingLeft: 10, paddingRight: 5 }}
                >
                  {Icon && (
                    <Icon
                      strokeWidth={2}
                      style={{ width: 18, height: 18, flexShrink: 0, ...(color ? { color } : {}) }}
                      className={cn(
                        'block',
                        color
                          ? undefined
                          : active
                            ? 'text-[var(--bone-100)] opacity-90'
                            : 'text-[var(--bone-60)] group-hover:text-[var(--bone-90)]',
                      )}
                    />
                  )}
                  <FadingText
                    text={stripHtml(title || '')}
                    className={cn(
                      'flex-1 min-w-0 font-normal',
                      active ? 'text-[var(--bone-100)]' : 'text-[var(--bone-60)] group-hover:text-[var(--bone-90)]',
                    )}
                    style={showStatus ? { ...TAB_TEXT_STYLE, top: 1.5 } : TAB_TEXT_STYLE}
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <div
                      className="flex items-center justify-center overflow-hidden shrink-0 transition-[width,opacity] duration-200 ease-out"
                      style={{ width: hasOptions ? 22 : 0, opacity: hasOptions ? 1 : 0 }}
                    >
                      {hasOptions ? renderOptions(id, active) : null}
                    </div>
                    {showStatus && entry.url ? <ServerStatusDot url={entry.url} /> : null}
                    {showClose && (
                      <button
                        type="button"
                        data-close="true"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation()
                          if (kind === 'preview') usePaneStore.getState().closeTab(id)
                          else if (kind === 'browser') closeBrowserTab(id)
                          else if (kind === 'launcher') closeLauncherTab(id)
                          else removeTab(id)
                        }}
                        aria-label={`Close ${stripHtml(title || '')}`}
                        className={cn(
                          'flex items-center justify-center w-[22px] h-[22px] shrink-0 rounded-[5px] text-[var(--bone-100)] transition-[opacity,background-color] hover:bg-[var(--hover-bg)]',
                          active ? 'opacity-60 hover:opacity-100' : 'opacity-0 group-hover:opacity-70 hover:!opacity-100',
                        )}
                      >
                        <X strokeWidth={2.5} className="block w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
          )
          return previewTarget ? (
            tabEl
          ) : (
            <Tooltip key={key} content={stripHtml(title || '')} position="bottom">
              {tabEl}
            </Tooltip>
          )
        })}

        {hiddenIds.length > 0 ? (
          <Tooltip content="More tabs" delay={400} position="bottom">
            <button
              type="button"
              aria-label="More tabs"
              onClick={(e) => {
                e.stopPropagation()
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                const w = 260
                setMenu((m) =>
                  m
                    ? null
                    : {
                        x: Math.max(8, Math.min(r.left, window.innerWidth - w - 12)),
                        y: r.bottom + 6,
                      },
                )
              }}
              className={cn(
                BAR_BTN,
                menu ? 'bg-[var(--bone-10)] opacity-100' : 'opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]',
              )}
            >
              <ChevronDown className="block w-[18px] h-[18px]" strokeWidth={2} />
            </button>
          </Tooltip>
        ) : null}

        {onNewTab ? (
          <Tooltip content="New tab" delay={400} position="bottom">
            <button
              type="button"
              aria-label="New tab in pane"
              onClick={(e) => {
                e.stopPropagation()
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                onNewTab(r.left, r.bottom + 8)
              }}
              className={cn(
                BAR_BTN,
                newTabOpen ? 'bg-[var(--bone-10)] opacity-100' : 'opacity-70 hover:opacity-100 hover:bg-[var(--hover-bg)]',
              )}
            >
              <Plus className="block w-[18px] h-[18px]" strokeWidth={2} />
            </button>
          </Tooltip>
        ) : null}
      </div>
      {menuEl}
      {tabPreview.node}
    </div>
  )
}
