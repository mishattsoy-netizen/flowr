'use client'

import { useEffect, useMemo, useRef, useState, type Ref, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Copy, Folder, FolderInput, FolderOpen, Inbox, Terminal, X } from 'lucide-react'
import { useChatStore } from '@/data/chatStore'
import { cn } from '@/lib/utils'
import { useEscapeClose, usePopupLayer, usePopupPresence } from '@/components/ui/menu'
import { useAnchoredPopup } from '@/lib/ui/useAnchoredPopup'

export interface ProjectTarget {
  root: string | null
  name?: string | null
}

interface PickFolderResult {
  canceled: boolean
  path: string | null
}
type PickFolderFn = (opts?: { title?: string; defaultPath?: string }) => Promise<PickFolderResult>

function getPickFolder(): PickFolderFn | undefined {
  if (typeof window === 'undefined') return undefined
  const desk = (window as unknown as { flowrDesktop?: { pickFolder?: PickFolderFn } }).flowrDesktop
  return typeof desk?.pickFolder === 'function' ? desk.pickFolder.bind(desk) : undefined
}

function projectNameFromPath(root: string): string {
  return root.trim().split(/[\\/]/).filter(Boolean).pop() || 'Project'
}

export function projectNameFor(root: string | null | undefined, name?: string | null): string | null {
  if (!root?.trim()) return null
  return name?.trim() || projectNameFromPath(root)
}

/** Distinct project folders across saved Code sessions, most recently used first. */
function useRecentProjects() {
  const conversations = useChatStore((s) => s.conversations)
  return useMemo(() => {
    const seen = new Map<string, { root: string; name: string; updated: string }>()
    for (const c of conversations) {
      if (c.session_mode !== 'code' || !c.project_root) continue
      const existing = seen.get(c.project_root)
      if (!existing || (c.updated || '') > existing.updated) {
        seen.set(c.project_root, {
          root: c.project_root,
          name: projectNameFor(c.project_root, c.project_name) || 'Project',
          updated: c.updated || '',
        })
      }
    }
    return [...seen.values()].sort((a, b) => b.updated.localeCompare(a.updated))
  }, [conversations])
}

/** Composer-under-bar project/location trigger for Code sessions. Same footprint as the model picker,
 * but with a quiet idle fill and a hover fill (never a bright outline). */
export function ProjectPickerButton({
  name,
  open = false,
  onClick,
  buttonRef,
}: {
  name?: string | null
  open?: boolean
  onClick: () => void
  buttonRef?: Ref<HTMLButtonElement>
}) {
  return (
    <button
      type="button"
      ref={buttonRef}
      onClick={onClick}
      aria-label={`Project location: ${name || 'Unsorted'}`}
      aria-haspopup="menu"
      aria-expanded={open}
      data-code-project-picker
      className={cn(
        'inline-flex h-8 max-w-[260px] items-center gap-1.5 rounded-[8px] px-2 text-[14px] font-medium tracking-wide text-[var(--bone-100)] transition-[opacity,background-color] focus-visible:bg-[var(--bone-10)] focus-visible:opacity-100 focus-visible:outline-none',
        open
          ? 'bg-[var(--bone-10)] opacity-100'
          : 'bg-[var(--bone-6)] opacity-80 hover:bg-[var(--bone-10)] hover:opacity-100',
      )}
    >
      <Folder className="h-4 w-4 shrink-0 opacity-60" strokeWidth={2} />
      <span className="truncate">{name || 'Unsorted'}</span>
      <ChevronDown
        className={cn('h-3 w-3 shrink-0 opacity-60 transition-transform', open && 'rotate-180')}
        strokeWidth={2}
      />
    </button>
  )
}

/**
 * Quick location menu under the Code composer: recent project folders in one click, plus the
 * entry points to the full Assign-project dialog (native browse / typed path).
 */
export function ProjectPickerMenu({
  open,
  anchorRef,
  currentRoot,
  onClose,
  onApply,
  onOpenAssign,
}: {
  open: boolean
  anchorRef: RefObject<HTMLElement | null>
  currentRoot?: string | null
  onClose: () => void
  onApply: (project: ProjectTarget) => void
  onOpenAssign: () => void
}) {
  const presence = usePopupPresence(open)
  const rootRef = useRef<HTMLDivElement>(null)
  const [hasPicker, setHasPicker] = useState(false)
  const [copied, setCopied] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const recentProjects = useRecentProjects()

  usePopupLayer(open, onClose)
  useEscapeClose(open, onClose)

  const popup = useAnchoredPopup({
    open: presence.mounted,
    anchor: anchorRef,
    width: 332,
    height: 320,
    prefer: 'above',
    align: 'start',
    gap: 6,
  })

  useEffect(() => {
    if (open) {
      setHasPicker(Boolean(getPickFolder()))
      setActionError(null)
    } else {
      setCopied(false)
      setActionError(null)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null
      if (target && typeof target.closest === 'function' && target.closest('[data-code-project-picker]')) return
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [open, onClose])

  if (!presence.mounted) return null

  const browse = async () => {
    const pick = getPickFolder()
    if (!pick) return
    try {
      const res = await pick({ title: 'Choose project folder', defaultPath: currentRoot || undefined })
      if (!res.canceled && res.path) {
        onApply({ root: res.path, name: projectNameFromPath(res.path) })
        onClose()
      }
    } catch {
      /* picker unavailable — the Assign project dialog keeps the path field editable */
    }
  }

  const copyPath = async () => {
    if (!currentRoot) return
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentRoot)
      } else {
        const ta = document.createElement('textarea')
        ta.value = currentRoot
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        ta.remove()
      }
      setActionError(null)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setActionError('Could not copy the path.')
    }
  }

  const runProjectAction = async (action: 'open-folder' | 'open-terminal') => {
    if (!currentRoot) return
    setActionError(null)
    try {
      const res = await fetch('/api/workspace/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ root: currentRoot, action }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        setActionError(data.error || 'Could not open that folder.')
        return
      }
      onClose()
    } catch {
      setActionError('Could not open that folder.')
    }
  }

  return createPortal(
    <div
      ref={(node) => {
        rootRef.current = node
        popup.ref.current = node
      }}
      role="menu"
      aria-label="Project location"
      data-flowr-popup="project-location"
      data-popup-state={presence.state}
      data-popup-motion={popup.side === 'above' ? 'up-left' : 'down-left'}
      className="flowr-menu pointer-events-auto fixed z-[300] w-[332px] overflow-hidden [-webkit-app-region:no-drag]"
      style={{ ...popup.style, '--popup-origin': popup.side === 'above' ? 'bottom left' : 'top left' } as React.CSSProperties}
    >
      <div className="flowr-menu-label">Location</div>
      <div className="flowr-menu-divider" />

      <div className="flowr-menu-scroll max-h-[min(48vh,320px)] overflow-y-auto py-1">
        <button
          type="button"
          role="menuitemradio"
          aria-checked={!currentRoot}
          onClick={() => {
            onApply({ root: null })
            onClose()
          }}
          className="flowr-menu-item"
        >
          <Inbox strokeWidth={2} />
          <span className="min-w-0 flex-1 truncate">Unsorted</span>
          <span className="menu-muted text-[11px]">No project</span>
          {!currentRoot ? <Check className="flowr-menu-check" strokeWidth={2.4} /> : null}
        </button>

        {recentProjects.length > 0 ? (
          <>
            <div className="flowr-menu-label mt-2">Recent projects</div>
            {recentProjects.map((p) => {
              const active = currentRoot === p.root
              return (
                <button
                  key={p.root}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  title={p.root}
                  onClick={() => {
                    onApply({ root: p.root, name: p.name })
                    onClose()
                  }}
                  className="flowr-menu-item"
                  style={{ minHeight: 0, paddingTop: 7, paddingBottom: 7, whiteSpace: 'normal' }}
                >
                  <FolderOpen strokeWidth={2} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-medium text-[var(--bone-90)]">{p.name}</span>
                    <span className="mt-0.5 block truncate font-mono text-[10.5px] text-[var(--bone-45)]">{p.root}</span>
                  </span>
                  {active ? <Check className="flowr-menu-check" strokeWidth={2.4} /> : null}
                </button>
              )
            })}
          </>
        ) : (
          <p className="px-3 pb-1.5 pt-1 text-[12px] leading-snug text-[var(--bone-45)]">
            Pick a folder to start grouping Code sessions.
          </p>
        )}
      </div>

      {currentRoot ? (
        <>
          <div className="flowr-menu-divider" />
          <div className="grid grid-cols-3 gap-1 px-2 py-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => void runProjectAction('open-folder')}
              className="flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-medium text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] focus-visible:bg-[var(--bone-10)] focus-visible:outline-none"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0 opacity-65" strokeWidth={2} />
              <span className="truncate">Open folder</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => void runProjectAction('open-terminal')}
              className="flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-medium text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] focus-visible:bg-[var(--bone-10)] focus-visible:outline-none"
            >
              <Terminal className="h-3.5 w-3.5 shrink-0 opacity-65" strokeWidth={2} />
              <span className="truncate">Terminal</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => void copyPath()}
              className="flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-medium text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] focus-visible:bg-[var(--bone-10)] focus-visible:outline-none"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-[var(--tone-green)]" strokeWidth={2.4} />
              ) : (
                <Copy className="h-3.5 w-3.5 shrink-0 opacity-65" strokeWidth={2} />
              )}
              <span className="truncate">{copied ? 'Copied' : 'Copy path'}</span>
            </button>
          </div>
          {actionError ? (
            <p className="px-3 pb-1.5 text-[11px] leading-snug text-[var(--tone-red)]">{actionError}</p>
          ) : null}
        </>
      ) : null}

      <div className="flowr-menu-divider" />
      <div className="py-1">
        {hasPicker ? (
          <button type="button" role="menuitem" className="flowr-menu-item" onClick={() => void browse()}>
            <Folder strokeWidth={2} />
            <span className="min-w-0 flex-1 truncate">Browse folder…</span>
          </button>
        ) : null}
        <button
          type="button"
          role="menuitem"
          className="flowr-menu-item"
          onClick={() => {
            onClose()
            onOpenAssign()
          }}
        >
          <FolderInput strokeWidth={2} />
          <span className="min-w-0 flex-1 truncate">Enter or paste a path…</span>
        </button>
      </div>
    </div>,
    document.body,
  )
}

/** Flowr-styled project assignment dialog for Code sessions (draft or saved). */
export function ProjectPickerModal({
  open,
  currentRoot,
  currentName,
  onClose,
  onApply,
}: {
  open: boolean
  currentRoot?: string | null
  currentName?: string | null
  onClose: () => void
  onApply: (project: ProjectTarget) => void
}) {
  const [pathValue, setPathValue] = useState('')
  const [hasPicker, setHasPicker] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const recentProjects = useRecentProjects()

  useEffect(() => {
    if (!open) return
    setHasPicker(Boolean(getPickFolder()))
    setPathValue(currentRoot || '')
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, currentRoot, onClose])

  if (!open) return null

  const applyPath = () => {
    const root = pathValue.trim()
    if (!root) return
    onApply({ root, name: projectNameFromPath(root) })
    onClose()
  }

  const browse = async () => {
    const pick = getPickFolder()
    if (!pick) return
    try {
      const res = await pick({ title: 'Choose project folder', defaultPath: pathValue || currentRoot || undefined })
      if (!res.canceled && res.path) {
        setPathValue(res.path)
        inputRef.current?.focus()
      }
    } catch {
      /* picker unavailable — keep the path field editable */
    }
  }

  return (
    <div
      className="fixed inset-0 z-[650] flex items-center justify-center bg-black/45 p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Assign project"
        className="w-full max-w-[520px] overflow-hidden rounded-[16px] border border-[var(--bone-12)] bg-[var(--color-panel)] shadow-[0_24px_64px_rgba(0,0,0,0.45)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--bone-10)] px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[15px] font-medium text-[var(--bone-100)]">
              <FolderInput className="h-4 w-4 shrink-0 text-[var(--brand-blue)]" strokeWidth={2} />
              Assign project
            </div>
            <p className="mt-1 text-[12.5px] leading-snug text-[var(--bone-60)]">
              Sessions group under this project folder. You can move them anytime.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        <div className="max-h-[min(58vh,420px)] overflow-y-auto p-3">
          <button
            type="button"
            onClick={() => {
              onApply({ root: null })
              onClose()
            }}
            className={cn(
              'flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-left transition-colors hover:bg-[var(--hover-bg)]',
              !currentRoot && 'bg-[var(--bone-6)]',
            )}
          >
            <Inbox className="h-4 w-4 shrink-0 text-[var(--bone-100)] opacity-60" strokeWidth={2} />
            <span className="flex-1 text-[13px] font-medium text-[var(--bone-90)]">Unsorted</span>
            <span className="text-[11.5px] text-[var(--bone-45)]">No project yet</span>
            {!currentRoot ? <Check className="h-3.5 w-3.5 shrink-0 text-[var(--brand-blue)]" strokeWidth={2.5} /> : null}
          </button>

          {recentProjects.length > 0 ? (
            <div className="mt-2">
              <div className="px-3 pb-1 pt-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[var(--bone-40)]">
                Projects
              </div>
              {recentProjects.map((p) => {
                const active = currentRoot === p.root
                return (
                  <button
                    key={p.root}
                    type="button"
                    onClick={() => {
                      onApply({ root: p.root, name: p.name })
                      onClose()
                    }}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-left transition-colors hover:bg-[var(--hover-bg)]',
                      active && 'bg-[var(--bone-6)]',
                    )}
                  >
                    <FolderOpen className="h-4 w-4 shrink-0 text-[var(--bone-100)] opacity-60" strokeWidth={2} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-[var(--bone-90)]">{p.name}</span>
                      <span className="block truncate font-mono text-[11px] text-[var(--bone-45)]">{p.root}</span>
                    </span>
                    {active ? <Check className="h-3.5 w-3.5 shrink-0 text-[var(--brand-blue)]" strokeWidth={2.5} /> : null}
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>

        <div className="border-t border-[var(--bone-10)] px-5 py-4">
          <div className="flex items-center gap-2">
            <Folder className="h-4 w-4 shrink-0 text-[var(--bone-100)] opacity-50" strokeWidth={2} />
            <input
              ref={inputRef}
              value={pathValue}
              onChange={(e) => setPathValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  applyPath()
                }
              }}
              placeholder="C:\path\to\repo or /Users/you/project"
              aria-label="Project folder path"
              className="min-w-0 flex-1 rounded-[9px] border border-[var(--bone-12)] bg-[var(--bg-input,transparent)] px-3 py-2 font-mono text-[12.5px] text-[var(--bone-90)] outline-none placeholder:text-[var(--bone-35)] focus:border-[var(--brand-blue)]"
            />
            {hasPicker ? (
              <button
                type="button"
                onClick={() => void browse()}
                className="h-9 shrink-0 rounded-[9px] border border-[var(--bone-12)] px-3 text-[12.5px] font-medium text-[var(--bone-80)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
              >
                Browse
              </button>
            ) : null}
            <button
              type="button"
              disabled={!pathValue.trim()}
              onClick={applyPath}
              className="h-9 shrink-0 rounded-[9px] bg-[var(--brand-blue)] px-3.5 text-[12.5px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Use folder
            </button>
          </div>
          {currentRoot ? (
            <div className="mt-2 truncate font-mono text-[11px] text-[var(--bone-40)]">Current: {currentRoot}</div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
