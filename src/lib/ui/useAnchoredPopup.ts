'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import {
  POPUP_MARGIN,
  placePopup,
  rectOf,
  rootScale,
  viewportSize,
  type Placement,
  type Rect,
} from './popupPosition'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

/** A trigger element, or a point (e.g. a stored context-menu click position). */
export type PopupAnchor = RefObject<HTMLElement | null> | { x: number; y: number } | null

export interface AnchoredPopupOptions {
  /** Popups stay mounted for their exit animation — only re-place while truly open. */
  open: boolean
  anchor: PopupAnchor
  /** Natural popup width in layout px (fixed-width menus). Defaults to the measured width. */
  width?: number
  /** Use the trigger's width instead of `width` (dropdowns that line up with their input). */
  matchAnchorWidth?: boolean
  /** Natural popup height estimate in layout px, used for the very first (pre-measure) frame. */
  height?: number
  prefer?: 'above' | 'below'
  align?: 'start' | 'end'
  gap?: number
  margin?: number
}

export interface AnchoredPopup {
  /** Attach to the portaled popup element so it can be measured. */
  ref: RefObject<HTMLDivElement | null>
  /** Fixed-position style for the portaled popup (clamped, flipped, max-height capped). */
  style: CSSProperties
  /** Which side of the trigger the popup actually sits on. */
  side: 'above' | 'below'
  /** False until the first measurement lands (popup renders invisible at 0,0 for one frame). */
  placed: boolean
}

function anchorRect(anchor: PopupAnchor): Rect | null {
  if (!anchor) return null
  if (typeof (anchor as { x?: unknown }).x === 'number') {
    const p = anchor as { x: number; y: number }
    return { left: p.x, top: p.y, right: p.x, bottom: p.y, width: 0, height: 0 }
  }
  const el = (anchor as RefObject<HTMLElement | null>).current
  return el ? rectOf(el) : null
}

/**
 * Positions a portaled popup against its trigger: `position: fixed` from the trigger's rect,
 * clamped to the viewport (8px margin), flipping above/below when the preferred side has no room,
 * and capped with `maxHeight` so tall popups scroll internally instead of running off-screen.
 *
 * Re-places on window resize, on any scroll (capture — columns/pages scroll independently) and
 * whenever the popup's own content changes size.
 */
export function useAnchoredPopup(options: AnchoredPopupOptions): AnchoredPopup {
  const { open, anchor, width, matchAnchorWidth, height, prefer = 'below', align = 'start', gap = 6, margin = POPUP_MARGIN } = options
  const ref = useRef<HTMLDivElement | null>(null)
  const optsRef = useRef(options)
  optsRef.current = options
  const [placement, setPlacement] = useState<Placement | null>(null)

  const place = useCallback(() => {
    const o = optsRef.current
    const a = anchorRect(o.anchor)
    const el = ref.current
    if (!a) return
    const scale = rootScale()
    const naturalWidth = o.matchAnchorWidth ? a.width : (o.width ?? (el ? el.offsetWidth * scale : 220))
    const naturalHeight = el && el.offsetHeight > 0 ? el.offsetHeight * scale : (o.height ?? 200)
    const next = placePopup({
      anchor: a,
      size: { width: naturalWidth, height: naturalHeight },
      viewport: viewportSize(),
      prefer: o.prefer,
      align: o.align,
      gap: o.gap,
      margin: o.margin,
    })
    setPlacement((prev) =>
      prev &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.side === next.side &&
      prev.maxHeight === next.maxHeight &&
      prev.maxWidth === next.maxWidth
        ? prev
        : next,
    )
  }, [])

  // Measure before paint so the popup never flashes at the wrong spot.
  useIsomorphicLayoutEffect(() => {
    if (!open) {
      setPlacement(null)
      return
    }
    place()
  }, [open, place, anchor, width, height, prefer, align, gap, margin, matchAnchorWidth])

  useEffect(() => {
    if (!open) return
    const onMove = () => place()
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onMove) : null
    if (ro) {
      if (ref.current) ro.observe(ref.current)
      if (anchor && typeof (anchor as { current?: unknown }).current !== 'undefined') {
        const el = (anchor as RefObject<HTMLElement | null>).current
        if (el) ro.observe(el)
      }
    }
    return () => {
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
      ro?.disconnect()
    }
  }, [open, place, anchor])

  const style: CSSProperties = placement
    ? {
        position: 'fixed',
        left: placement.left,
        top: placement.top,
        maxHeight: placement.maxHeight,
        maxWidth: placement.maxWidth,
      }
    : { position: 'fixed', left: 0, top: 0, visibility: 'hidden' }

  return { ref, style, side: placement?.side ?? prefer, placed: placement !== null }
}
