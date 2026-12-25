'use client'

import { ChevronLeft, Search } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { cn } from '@/lib/utils'

/**
 * Shared floating-popup kit: one motion, one chrome, one behaviour for every menu, picker and
 * anchored popover (dialog-style modals use `./popup.tsx`).
 *
 *  - `usePopupPresence` keeps a popup mounted for the exit animation (CSS `[data-popup-state]`).
 *  - `MenuSearch`, `MenuSection`, `MenuMore`, `MenuBackHeader` are the shared rows every popup uses.
 *  - `useHoverSubmenu` drives hover submenus with an intent delay (open/close) + hover bridge.
 *  - `useEscapeClose` adds the standard Escape-to-close behaviour.
 */

/** Exit animation length for floating popups (must match --popup-dur-out in globals.css). */
export const POPUP_OUT_MS = 120

export interface PopupPresence {
  /** True while the popup should be in the DOM (open, or fading out). */
  mounted: boolean
  /** 'open' → plays the enter animation; 'closing' → plays the exit animation, no pointer events. */
  state: 'open' | 'closing'
}

/**
 * Keeps a floating popup mounted for its exit animation after `open` flips to false.
 * Render pattern: `{p.mounted && <div data-popup-state={p.state}>…</div>}`
 */
export function usePopupPresence(open: boolean, outMs: number = POPUP_OUT_MS): PopupPresence {
  const [mounted, setMounted] = useState(open)
  const [state, setState] = useState<'open' | 'closing'>(open ? 'open' : 'closing')
  useEffect(() => {
    if (open) {
      setMounted(true)
      setState('open')
      return
    }
    if (!mounted) return
    setState('closing')
    const t = window.setTimeout(() => setMounted(false), outMs)
    return () => window.clearTimeout(t)
  }, [open, outMs, mounted])
  return { mounted, state }
}

/**
 * For popups controlled by a nullable value (anchor / coords / target): keeps the last non-null
 * value while the popup is closing so the exit animation still has something to render.
 */
export function usePresenceValue<T>(value: T | null): { mounted: boolean; state: 'open' | 'closing'; value: T | null } {
  // `false` is a closed boolean flag, not an open popup — without this every boolean-controlled
  // popover (Dashboard's New page menu, editor dropdowns) rendered mounted on first paint.
  const open = value != null && (value as unknown) !== false
  const last = useRef<T | null>(value)
  if (open) last.current = value
  const presence = usePopupPresence(open)
  return { ...presence, value: value ?? last.current }
}

// ── One floating popup at a time ─────────────────────────────────────────────
// Every menu / picker / popover claims the single floating layer while open. Claiming closes
// whichever other popup held the layer, so two unrelated popups can never be open together.
type PopupLayerEntry = { close: () => void }
const popupLayers = new Map<symbol, PopupLayerEntry>()

/** Claims the floating layer, closing any other open popup. Returns the layer id. */
export function claimPopupLayer(close: () => void): symbol {
  const others = [...popupLayers.values()]
  popupLayers.clear()
  for (const entry of others) {
    try {
      entry.close()
    } catch {
      /* popup already unmounted */
    }
  }
  const id = Symbol('popup-layer')
  popupLayers.set(id, { close })
  return id
}

export function releasePopupLayer(id: symbol): void {
  popupLayers.delete(id)
}

/**
 * Keeps only one floating popup open: while `open` is true this popup holds the layer, and any
 * popup that opens later closes it. Use in every menu / picker / popover host.
 */
export function usePopupLayer(open: boolean, onClose: () => void): void {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const id = claimPopupLayer(() => closeRef.current())
    return () => releasePopupLayer(id)
  }, [open])
}

/** Escape closes the popup (ignores the key when an inner popup already handled it). */
export function useEscapeClose(open: boolean, onClose: () => void): void {
  const cb = useRef(onClose)
  cb.current = onClose
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      cb.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
}

/** Standard search block: lucide Search + the shared `.flowr-menu-search` input box. */
export function MenuSearch({
  value,
  onChange,
  placeholder,
  ariaLabel,
  inputRef,
  autoFocus,
  onKeyDown,
  className,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  ariaLabel?: string
  inputRef?: RefObject<HTMLInputElement | null>
  autoFocus?: boolean
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>
  className?: string
}) {
  return (
    <div className={cn('relative mb-1', className)}>
      <Search
        strokeWidth={1.75}
        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--bone-35)]"
      />
      <input
        ref={inputRef}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className="flowr-menu-search"
      />
    </div>
  )
}

/** Section label inside a menu (one style everywhere: 11.5px medium, bone-35). */
export function MenuSection({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flowr-menu-label', className)}>{children}</div>
}

/** "Show more / Show fewer" footer row that expands a list in place. */
export function MenuMore({
  expanded,
  moreLabel = 'Show more',
  fewerLabel = 'Show fewer',
  onToggle,
}: {
  expanded: boolean
  moreLabel?: string
  fewerLabel?: string
  onToggle: () => void
}) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={expanded} className="flowr-menu-item flowr-menu-more">
      <span className="min-w-0 flex-1 truncate">{expanded ? fewerLabel : moreLabel}</span>
    </button>
  )
}

/**
 * Header of a replace-view picker: the whole row is the back button (chevron + view title),
 * hover-highlighted like a menu row. Pair with `data-menu-view="in" | "back"` on the swapped
 * content for the slide transition.
 */
export function MenuBackHeader({
  title,
  onBack,
  backLabel = 'Back',
}: {
  title: ReactNode
  onBack: () => void
  backLabel?: string
}) {
  return (
    <button type="button" onClick={onBack} aria-label={backLabel} className="flowr-menu-item flowr-menu-backrow">
      <ChevronLeft strokeWidth={2} />
      <span className="flowr-menu-title">{title}</span>
    </button>
  )
}

/**
 * Hover submenu state with an intent delay: a short wait before opening (so sweeping across a
 * menu does not flash submenus) and a longer wait before closing (so the pointer can travel
 * from the parent row into the submenu — WCAG 1.4.13 "hoverable"). Moving into the submenu
 * cancels the pending close. Click / keyboard can still toggle explicitly.
 */
export function useHoverSubmenu({
  openDelay = 90,
  closeDelay = 150,
  onOpen,
  onClose,
}: {
  openDelay?: number
  closeDelay?: number
  onOpen?: () => void
  onClose?: () => void
} = {}) {
  const [open, setOpenRaw] = useState(false)
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const openRef = useRef(false)
  openRef.current = open
  const callbacks = useRef({ onOpen, onClose })
  callbacks.current = { onOpen, onClose }

  const clearTimers = useCallback(() => {
    if (openTimer.current) {
      clearTimeout(openTimer.current)
      openTimer.current = null
    }
    if (closeTimer.current) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }, [])

  const setOpen = useCallback((next: boolean) => {
    clearTimers()
    if (openRef.current === next) return
    openRef.current = next
    setOpenRaw(next)
    if (next) callbacks.current.onOpen?.()
    else callbacks.current.onClose?.()
  }, [clearTimers])

  /** Pointer entered the parent row. */
  const parentEnter = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
    if (openRef.current || openTimer.current) return
    openTimer.current = setTimeout(() => {
      openTimer.current = null
      setOpen(true)
    }, openDelay)
  }, [openDelay, setOpen])

  /** Pointer left the parent row (or the submenu) — closes after the grace delay. */
  const parentLeave = useCallback(() => {
    if (openTimer.current) {
      clearTimeout(openTimer.current)
      openTimer.current = null
    }
    if (!openRef.current || closeTimer.current) return
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null
      setOpen(false)
    }, closeDelay)
  }, [closeDelay, setOpen])

  /** Pointer entered the submenu itself — keep it open. */
  const subEnter = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
    if (openTimer.current) {
      clearTimeout(openTimer.current)
      openTimer.current = null
    }
  }, [])

  // Cleanup on unmount.
  useEffect(() => clearTimers, [clearTimers])

  return { open, setOpen, parentEnter, parentLeave, subEnter, subLeave: parentLeave }
}
