'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, File as FileIcon, FileText, Globe, Maximize2, Pin, Wand2, X } from 'lucide-react'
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
import { EntityPageRenderer } from '@/components/EntityPageRenderer'
import { BrowserPane } from '@/components/browser/BrowserPane'
import { OverlayScrollbar } from '@/components/tracker/OverlayScrollbar'
import { SkillViewer } from './SkillViewer'
import { FileViewer } from './FileViewer'
import { Tooltip } from '@/components/layout/Tooltip'

function targetIcon(target: PaneTarget) {
  switch (target.kind) {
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

function labelFor(target: PaneTarget): string {
  return targetTitle(target, target.kind === 'entity' ? paneEntityTitle(target.entityId) : null)
}

function desktopPathForFile(file: File): string {
  try {
    const d = (window as unknown as { flowrDesktop?: { pathForFile?: (f: File) => string } }).flowrDesktop
    const p = d?.pathForFile?.(file)
    if (p) return p
  } catch {
    /* fall through */
  }
  return (file as File & { path?: string }).path ?? ''
}

/**
 * Right-column work surface (Slice 5m.7a): tab strip (Preview singleton + normal tabs + one Focus
 * tab for pills/agent/drops) over a viewer registry — entities, browser preview, skill view, file
 * viewer. Split off/on and fullscreen never change the tab state; opening anything while split is
 * off turns split on.
 */
export function RightPane() {
  const splitActive = useStore((s) => s.splitViewActive)
  const rightId = useStore((s) => s.splitViewRightId)
  const tabs = usePaneStore((s) => s.tabs)
  const activeId = usePaneStore((s) => s.activeId)
  const focus = usePaneStore((s) => s.focus)
  const entities = useStore((s) => s.entities) as unknown as Array<{ id: string; title?: string }>

  const justOpenedRef = useRef(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [dropError, setDropError] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // Hydrate persisted tabs once, and keep the legacy splitViewRightId in sync with the pane.
  useEffect(() => {
    usePaneStore.getState().hydrate()
  }, [])

  useEffect(() => {
    if (!splitActive) {
      justOpenedRef.current = false
      return
    }
    const pane = usePaneStore.getState()
    const main = useStore.getState()
    if (!justOpenedRef.current) {
      justOpenedRef.current = true
      if (pane.hasContent()) {
        // Toggle split on: restore the pane's own active tab (ignore the toggle's default right id).
        const desired = pane.desiredEntityId()
        if (main.splitViewRightId !== desired) useStore.setState({ splitViewRightId: desired })
      } else if (main.splitViewRightId) {
        // First split: adopt the chat-first default right column as a normal tab.
        if (main.splitViewRightId === main.splitViewLeftId) {
          useStore.setState({ splitViewRightId: null })
        } else {
          pane.openEntity(main.splitViewRightId, { keep: true })
        }
      }
      return
    }
    // External changes to splitViewRightId (context menu, column picker, sidebar drops) → open a tab.
    const desired = pane.desiredEntityId()
    if (rightId && rightId !== desired) {
      if (rightId === main.splitViewLeftId) {
        // Cross-pane rule: the entity already lives in the left column — never two editors of one note.
        useStore.setState({ splitViewRightId: desired })
        return
      }
      pane.openEntity(rightId, { keep: true })
    }
  }, [splitActive, rightId])

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [menuOpen])

  const stripTabs = useMemo(() => orderedStripTabs(tabs), [tabs])
  const { visible, hidden } = useMemo(
    () => visibleStripTabs(stripTabs, activeId === FOCUS_TAB_ID ? null : activeId, 4),
    [stripTabs, activeId],
  )

  const activeTab: PaneTab | null =
    activeId === FOCUS_TAB_ID ? null : (tabs.find((t) => t.id === activeId) ?? null)
  const activeTarget: PaneTarget | null = activeId === FOCUS_TAB_ID ? (focus?.target ?? null) : (activeTab?.target ?? null)

  const closeTab = (id: string) => {
    usePaneStore.getState().closeTab(id)
    setMenuOpen(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer?.files?.length) return
    e.preventDefault()
    setDragging(false)
    setDropError(null)
    const paths = Array.from(e.dataTransfer.files)
      .map(desktopPathForFile)
      .filter((p) => !!p)
    if (!paths.length) {
      setDropError('Could not read the dropped file path.')
      return
    }
    for (const p of paths) usePaneStore.getState().openTarget({ kind: 'file', path: p }, { keep: false })
  }

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return
        e.preventDefault()
        if (!dragging) setDragging(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
        setDragging(false)
      }}
      onDrop={handleDrop}
    >
      {/* ── Tab strip ── */}
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-[var(--bone-6)] px-2">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
          {visible.map((tab) => {
            const Icon = targetIcon(tab.target)
            const active = tab.id === activeId
            const title = tab.target.kind === 'entity'
              ? (entities.find((e) => e.id === (tab.target as { entityId: string }).entityId)?.title || paneEntityTitle((tab.target as { entityId: string }).entityId))
              : labelFor(tab.target)
            return (
              <div
                key={tab.id}
                className={cn(
                  'group flex h-7 min-w-0 max-w-[170px] shrink items-center rounded-[7px] pl-2 pr-1 text-[12px] transition-colors',
                  active ? 'bg-[var(--bone-10)] text-[var(--bone-100)]' : 'text-[var(--bone-60)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-90)]',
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
                  onClick={() => closeTab(tab.id)}
                  className="ml-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-35)] opacity-0 transition-opacity hover:bg-[var(--bone-10)] hover:text-[var(--bone-90)] group-hover:opacity-100"
                >
                  <X className="h-3 w-3" strokeWidth={2} />
                </button>
              </div>
            )
          })}

          {hidden.length > 0 ? (
            <div className="relative shrink-0" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="flex h-7 items-center gap-0.5 rounded-[7px] px-1.5 text-[12px] text-[var(--bone-60)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]"
                title="More tabs"
              >
                »{hidden.length}
                <ChevronDown className="h-3 w-3" strokeWidth={2} />
              </button>
              {menuOpen ? (
                <div className="absolute left-0 top-full z-50 mt-1 w-[240px] max-w-[70vw] rounded-[10px] border border-[var(--bone-12)] bg-[var(--color-panel)] p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
                  {stripTabs.map((tab) => {
                    const Icon = targetIcon(tab.target)
                    const title = tab.target.kind === 'entity' ? paneEntityTitle(tab.target.entityId) : labelFor(tab.target)
                    return (
                      <div
                        key={tab.id}
                        className={cn(
                          'flex items-center gap-1 rounded-[6px] px-1.5 py-1 text-[12.5px]',
                          tab.id === activeId ? 'bg-[var(--bone-6)] text-[var(--bone-100)]' : 'text-[var(--bone-70)] hover:bg-[var(--bone-6)]',
                        )}
                      >
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          onClick={() => {
                            usePaneStore.getState().activate(tab.id)
                            setMenuOpen(false)
                          }}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
                          <span className="truncate">{title}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Close ${title}`}
                          onClick={() => closeTab(tab.id)}
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-35)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-90)]"
                        >
                          <X className="h-3 w-3" strokeWidth={2} />
                        </button>
                      </div>
                    )
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Focus tab (agent/pills/drops) — own history, Keep promotes it to a normal tab */}
          {focus ? (
            <div
              className={cn(
                'flex h-7 min-w-0 max-w-[200px] shrink items-center gap-0.5 rounded-[7px] pl-1.5 pr-1 text-[12px] transition-colors',
                activeId === FOCUS_TAB_ID
                  ? 'bg-[var(--bone-10)] text-[var(--bone-100)]'
                  : 'text-[var(--bone-60)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-90)]',
              )}
            >
              {activeId === FOCUS_TAB_ID && (focus.history.length > 1) ? (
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
                title={labelFor(focus.target)}
              >
                {(() => {
                  const Icon = targetIcon(focus.target)
                  return <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
                })()}
                <span className="truncate">{labelFor(focus.target)}</span>
              </button>
              {activeId === FOCUS_TAB_ID && focus.history.length > 1 ? (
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
              <Tooltip content="Keep as a tab" delay={400}>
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
                onClick={() => closeTab(FOCUS_TAB_ID)}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--bone-35)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-90)]"
              >
                <X className="h-3 w-3" strokeWidth={2} />
              </button>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          title="Show the pane in the main area"
          onClick={() => {
            const st = useStore.getState()
            const target = activeTarget
            if (st.splitViewLeftId) st.toggleSplitView()
            if (target?.kind === 'entity') st.setActiveEntityId(target.entityId)
          }}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--bone-35)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-90)]"
        >
          <Maximize2 className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>

      {/* ── Content ── */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {!activeTarget ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 text-center">
            <p className="text-[13.5px] text-[var(--bone-60)]">Nothing open here yet</p>
            <p className="max-w-[300px] text-[12.5px] leading-relaxed text-[var(--bone-35)]">
              Click a note, skill or file pill in chat, open something from the sidebar, or drop a file here.
            </p>
          </div>
        ) : activeTarget.kind === 'entity' ? (
          activeTarget.entityId === 'chat' || activeTarget.entityId === 'browser' ? (
            <div className="flex min-h-0 flex-1">
              <EntityPageRenderer entityId={activeTarget.entityId} />
            </div>
          ) : (
            <OverlayScrollbar className="min-h-0 flex-1" thumbOffsetRight={0} thumbRightClass="right-0">
              <EntityPageRenderer entityId={activeTarget.entityId} />
            </OverlayScrollbar>
          )
        ) : activeTarget.kind === 'preview' ? (
          <BrowserPane url={activeTarget.url} key={`preview:${activeTarget.url ?? ''}`} />
        ) : activeTarget.kind === 'skill' ? (
          <SkillViewer key={`skill:${activeTarget.name}`} name={activeTarget.name} />
        ) : (
          <FileViewer key={`file:${activeTarget.path}`} path={activeTarget.path} />
        )}

        {dragging ? (
          <div className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-[12px] border border-dashed border-[var(--bone-15)] bg-[var(--bone-3)]">
            <span className="rounded-full bg-[var(--color-panel)] px-3 py-1.5 text-[12.5px] text-[var(--bone-70)]">
              Drop to open here
            </span>
          </div>
        ) : null}
        {dropError ? (
          <div className="absolute inset-x-3 bottom-3 z-40 rounded-[8px] border border-[var(--bone-10)] bg-[var(--color-panel)] px-3 py-2 text-[12.5px] text-[var(--bone-70)]">
            {dropError}
          </div>
        ) : null}
      </div>
    </div>
  )
}
