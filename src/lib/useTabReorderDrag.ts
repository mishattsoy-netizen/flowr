'use client'

import { useCallback, useEffect, useRef } from 'react'
import type React from 'react'

/**
 * Drag-to-reorder for tab strips (shared by pane tabs, chat session tabs and the unified
 * fullscreen chat chips). Imperative during the move: transforms are written straight to the
 * DOM nodes so dragging causes ZERO React renders per frame; only the final reorder commits.
 * Motion mirrors the fullscreen document-tab drag: pointer-follow translateX on the dragged
 * chip, siblings slide via pushShift, FLIP settle on release.
 */
export function useTabReorderDrag(opts: {
  containerRef: React.RefObject<HTMLElement | null>
  selector: string
  attr: string
  reorder: (from: string, to: string) => void
}) {
  const { containerRef, selector, attr, reorder } = opts
  const draggedRef = useRef(false)
  const releaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (releaseTimer.current) clearTimeout(releaseTimer.current)
  }, [])

  const onMouseDown = useCallback((e: React.MouseEvent, key: string) => {
    if (e.button !== 0) return
    if ((e.target as HTMLElement).closest('button[aria-label^="Close"], button[aria-label="Tab options"]')) return
    const container = containerRef.current
    if (!container) return

    const els = Array.from(container.querySelectorAll(selector)) as HTMLElement[]
    const keys = els.map((el) => el.getAttribute(attr) || '')
    const orig = keys.indexOf(key)
    if (orig < 0) return
    // Freeze geometry at mousedown — live rects are polluted by the transforms themselves.
    const rects = els.map((el) => el.getBoundingClientRect())
    const strip = container.getBoundingClientRect()
    const draggedEl = els[orig]
    const width = rects[orig].width
    const minDx = strip.left - rects[orig].left
    const maxDx = strip.right - rects[orig].right
    const startX = e.clientX
    const shifted = new Set<number>()
    let moved = false
    let target = orig
    let dx = 0
    draggedRef.current = false
    if (releaseTimer.current) clearTimeout(releaseTimer.current)

    const setShift = (i: number, value: number | null) => {
      if (i === orig || !els[i]) return
      const el = els[i]
      if (value == null) {
        el.style.transition = ''
        el.style.transform = ''
        shifted.delete(i)
      } else {
        el.style.transition = 'transform 160ms cubic-bezier(0.2, 0, 0, 1)'
        el.style.transform = `translateX(${value}px)`
        shifted.add(i)
      }
    }

    const applyShift = (next: number) => {
      for (const i of Array.from(shifted)) {
        const keep = (orig < next && i > orig && i <= next) || (orig > next && i >= next && i < orig)
        if (!keep) setShift(i, null)
      }
      if (orig < next) for (let i = orig + 1; i <= next; i++) setShift(i, -width)
      else for (let i = next; i < orig; i++) setShift(i, width)
    }

    const clearAllInline = () => {
      for (const i of Array.from(shifted)) setShift(i, null)
      draggedEl.style.transition = ''
      draggedEl.style.transform = ''
      draggedEl.style.zIndex = ''
    }

    const onMove = (ev: MouseEvent) => {
      const rawDx = ev.clientX - startX
      if (!moved && Math.abs(rawDx) < 4) return
      moved = true
      draggedRef.current = true
      // keep the dragged chip inside the strip (never hides behind the header edges)
      dx = Math.max(minDx, Math.min(maxDx, rawDx))
      draggedEl.style.transition = 'none'
      draggedEl.style.transform = `translateX(${dx}px)`
      draggedEl.style.zIndex = '40'
      const px = startX + dx
      let t = orig
      for (let i = 0; i < rects.length; i++) {
        if (i === orig) continue
        const c = rects[i].left + rects[i].width / 2
        if (i < orig && px < c) t = Math.min(t, i)
        if (i > orig && px > c) t = Math.max(t, i)
      }
      if (t !== target) {
        target = t
        applyShift(target)
      }
    }

    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      if (!moved || target === orig) {
        clearAllInline()
        draggedRef.current = false
        return
      }
      let shift = 0
      if (target > orig) for (let i = orig + 1; i <= target; i++) shift += rects[i].width
      else for (let i = target; i < orig; i++) shift -= rects[i].width
      const remain = dx - shift
      const toKey = keys[target]
      // release: siblings drop their inline styles instantly (their new DOM slot equals the shifted one)
      for (const i of Array.from(shifted)) setShift(i, null)
      draggedEl.style.transition = 'none'
      draggedEl.style.transform = `translateX(${remain}px)`
      draggedEl.style.zIndex = '40'
      reorder(key, toKey)
      // FLIP settle after React has re-ordered the DOM
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          draggedEl.style.transition = 'transform 160ms cubic-bezier(0.2, 0, 0, 1)'
          draggedEl.style.transform = 'translateX(0px)'
        })
      })
      releaseTimer.current = setTimeout(() => {
        clearAllInline()
        draggedRef.current = false
      }, 220)
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [containerRef, selector, attr, reorder])

  /** Kept for callers: transforms are applied imperatively, so nothing is returned per render. */
  const styleFor = (_key: string, _i: number): React.CSSProperties => ({})

  return { onMouseDown, styleFor, wasDragged: () => draggedRef.current }
}
