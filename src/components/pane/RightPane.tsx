'use client'

import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/data/store'
import { isPaneSurfaceId, usePaneStore } from '@/data/paneStore'
import { FOCUS_TAB_ID, activeTarget as paneActiveTarget, type PaneTab, type PaneTarget } from '@/lib/pane/tabs'
import { isDesktop } from '@/lib/env'
import { EntityPageRenderer } from '@/components/EntityPageRenderer'
import { BrowserPane } from '@/components/browser/BrowserPane'
import { OverlayScrollbar } from '@/components/tracker/OverlayScrollbar'
import { SkillViewer } from './SkillViewer'
import { FileViewer } from './FileViewer'
import { DiffViewer } from './DiffViewer'
import { PaneTabStrip } from './PaneTabStrip'
import { RightDock } from './RightDock'
import { useChatStore } from '@/data/chatStore'
import { ColumnPlaceholder } from '@/components/layout/ColumnPlaceholder'
import { SurfaceProvider } from '@/components/layout/SurfaceContext'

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
 * Right-column work surface content (Slice 5m.7a): the viewer registry for the active pane tab.
 * On desktop the tab strip lives in the header's right half (`PaneTabStrip variant="header"`); on
 * web/mobile it renders inline above the content. Split off/on and fullscreen never change the tab
 * state; opening anything while split is off turns split on.
 */
export function RightPane() {
  const splitActive = useStore((s) => s.splitViewActive)
  const rightId = useStore((s) => s.splitViewRightId)
  const openTabIds = useStore((s) => s.openTabIds)
  const entities = useStore((s) => s.entities)
  const tabs = usePaneStore((s) => s.tabs)
  const activeId = usePaneStore((s) => s.activeId)
  const focus = usePaneStore((s) => s.focus)
  const desktop = isDesktop()
  // Dock lives in the right column of Code mode only (5m.8b); Chat mode gives the pane full height.
  const codeMode = useChatStore((s) => s.chatSettings.mode === 'code')

  const justOpenedRef = useRef(false)
  const [dragging, setDragging] = useState(false)
  const [dropError, setDropError] = useState<string | null>(null)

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
      // Chat-first split default: the toggle sets right = 'chat' when the left column isn't chat.
      // Keep that chat column even if the right pane still has persisted tabs (opening split from
      // Home shows a workspace column + a chat column, not two workspace columns).
      if (main.splitViewRightId === 'chat' || main.splitViewRightId === 'launcher') return;
      if (pane.hasContent()) {
        // Toggle split on: restore the pane's own active tab (ignore the toggle's default right id).
        // Cross-pane rule: if the restored active entity is what the left column shows, pick another tab.
        const target = paneActiveTarget(pane.tabs, pane.activeId, pane.focus)
        if (target && target.kind === 'entity' && target.entityId === main.splitViewLeftId) {
          const alt = pane.tabs.find(
            (t) => t.id !== pane.activeId && !(t.target.kind === 'entity' && t.target.entityId === main.splitViewLeftId),
          )
          if (alt) pane.activate(alt.id)
          else if (pane.focus) pane.activate(FOCUS_TAB_ID)
        }
        const desired = pane.desiredEntityId()
        if (useStore.getState().splitViewRightId !== desired) useStore.setState({ splitViewRightId: desired })
      } else if (main.splitViewRightId) {
        // First split: a main surface (chat/browser/tasks…) stays the column content, not a tab.
        if (isPaneSurfaceId(main.splitViewRightId)) {
          // keep splitViewRightId as the surface id
        } else if (main.splitViewRightId === main.splitViewLeftId) {
          useStore.setState({ splitViewRightId: null })
        } else {
          pane.openEntity(main.splitViewRightId, { keep: true })
        }
      }
      return
    }
    // External changes to splitViewRightId (context menu, column picker, sidebar drops) → open a tab.
    // Read the latest value from the store (not the render closure) so effect re-runs never act on stale state.
    const currentRight = useStore.getState().splitViewRightId
    // Launcher column: keep it showing the launcher placeholder, don't turn it into a pane target.
    if (currentRight === 'launcher') return
    const desired = pane.desiredEntityId()
    if (currentRight && currentRight !== desired) {
      if (isPaneSurfaceId(currentRight)) {
        // Every split surface (chat, browser, tasks, dashboard, plugins, memory) is a
        // first-class column view — keep it even while the pane holds other tabs.
        return
      }
      if (currentRight === useStore.getState().splitViewLeftId) {
        // Cross-pane rule: the entity already lives in the left column — never two editors of one note.
        useStore.setState({ splitViewRightId: desired })
        return
      }
      // Sidebar browsing shows a page in place without adding it to the header tabs; render it
      // directly (below) instead of silently creating a pane tab.
      if (!useStore.getState().openTabIds.includes(currentRight)) return
      pane.openEntity(currentRight, { keep: true })
    }
  }, [splitActive, rightId])

  const activeTab: PaneTab | null = activeId === FOCUS_TAB_ID ? null : (tabs.find((t) => t.id === activeId) ?? null)
  const activeTarget: PaneTarget | null = activeId === FOCUS_TAB_ID ? (focus?.target ?? null) : (activeTab?.target ?? null)
  const isLauncherColumn = rightId === 'launcher'
  const ephemeralRightEntity =
    rightId &&
    !isPaneSurfaceId(rightId) &&
    rightId !== 'launcher' &&
    !openTabIds.includes(rightId) &&
    entities.some((e) => e.id === rightId && (e.type === 'note' || e.type === 'canvas'))
      ? rightId
      : null
  const surfaceId = rightId && isPaneSurfaceId(rightId) ? rightId : null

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
    for (const p of paths) usePaneStore.getState().openTarget({ kind: 'file', path: p }, { keep: true })
  }

  return (
    <SurfaceProvider id="right">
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
      {!desktop && !surfaceId ? <PaneTabStrip variant="inline" /> : null}

      {/* ── Content ── */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {isLauncherColumn ? (
          <ColumnPlaceholder
            column="right"
            onOpenEntity={(id) => {
              if (isPaneSurfaceId(id)) useStore.setState({ splitViewRightId: id })
              else usePaneStore.getState().openEntity(id, { keep: true })
            }}
          />
        ) : surfaceId ? (
          <div className="flex min-h-0 flex-1">
            <EntityPageRenderer entityId={surfaceId} />
          </div>
        ) : ephemeralRightEntity ? (
          <OverlayScrollbar className="min-h-0 flex-1" thumbOffsetRight={0} thumbRightClass="right-0">
            <EntityPageRenderer entityId={ephemeralRightEntity} />
          </OverlayScrollbar>
        ) : !activeTarget ? (
          <ColumnPlaceholder
            column="right"
            onOpenEntity={(id) => {
              if (isPaneSurfaceId(id)) useStore.setState({ splitViewRightId: id })
              else usePaneStore.getState().openEntity(id, { keep: true })
            }}
          />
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
        ) : activeTarget.kind === 'diff' ? (
          <DiffViewer key={`diff:${activeTarget.path}`} path={activeTarget.path} />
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
      {codeMode ? <RightDock /> : null}
    </div>
    </SurfaceProvider>
  )
}
