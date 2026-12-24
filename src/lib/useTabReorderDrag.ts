'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type React from 'react'

/**
 * Drag-to-reorder for tab strips (port of the fullscreen main-tab drag).
 * Pointer-follow transform on the dragged chip, siblings slide via pushShift,
 * FLIP settle on release, single store reorder commit.
 */
export function useTabReorderDrag(opts: {
  containerRef: React.RefObject<HTMLElement | null>
  selector: string
  attr: string
  reorder: (from: string, to: string) => void
}) {
  const { containerRef, selector, attr, reorder } = opts
  const [drag, setDrag] = useState<{ key: string; orig: number; target: number; dx: number; width: number } | null>(null)
  const [release, setRelease] = useState<{ key: string; dx: number; play: boolean } | null>(null)
  const releaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const draggedRef = useRef(false)
  const dragRef = useRef<typeof drag>(null)
  dragRef.current = drag

  useEffect(() => () => { if (releaseTimer.current) clearTimeout(releaseTimer.current) }, [])

  const pushShift = (i: number, orig: number, target: number, width: number) => {
    if (orig < target && i > orig && i <= target) return -width
    if (orig > target && i >= target && i < orig) return width
    return 0
  }

  const onMouseDown = useCallback((e: React.MouseEvent, key: string) => {
    if (e.button !== 0) return
    if ((e.target as HTMLElement).closest('button[aria-label^="Close"], button[aria-label="Tab options"]')) return
    const container = containerRef.current
    if (!container) return
    const els = Array.from(container.querySelectorAll(selector)) as HTMLElement[]
    const keys = els.map((el) => el.getAttribute(attr) || '')
    const orig = keys.indexOf(key)
    if (orig < 0) return
    // Capture geometry once — live rects are polluted by the drag transforms themselves.
    const rects = els.map((el) => el.getBoundingClientRect())
    const width = rects[orig].width
    const startX = e.clientX
    let moved = false
    let target = orig
    let dx = 0
    draggedRef.current = false
    setRelease(null)

    const strip = container.getBoundingClientRect()
    const minDx = strip.left - rects[orig].left
    const maxDx = strip.right - rects[orig].right
    let rafId = 0
    const flush = () => {
      rafId = 0
      setDrag({ key, orig, target, dx, width })
    }
    const onMove = (ev: MouseEvent) => {
      const rawDx = ev.clientX - startX
      if (!moved && Math.abs(rawDx) < 4) return
      moved = true
      draggedRef.current = true
      // keep the dragged chip inside the strip (never slides under the header edges)
      dx = Math.max(minDx, Math.min(maxDx, rawDx))
      const px = startX + dx
      let t = orig
      for (let i = 0; i < rects.length; i++) {
        if (i === orig) continue
        const c = rects[i].left + rects[i].width / 2
        if (i < orig && px < c) t = Math.min(t, i)
        if (i > orig && px > c) t = Math.max(t, i)
      }
      target = t
      if (!rafId) rafId = requestAnimationFrame(flush)
    }

    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0 }
      if (!moved || target === orig) {
        setDrag(null)
        draggedRef.current = false
        return
      }
      const widthAt = (i: number) => (rects[i] ? rects[i].width : 0)
      let shift = 0
      if (target > orig) for (let i = orig + 1; i <= target; i++) shift += widthAt(i)
      else for (let i = orig - 1; i >= target; i--) shift -= widthAt(i)
      const remain = dx - shift
      setDrag(null)
      setRelease({ key, dx: remain, play: false })
      reorder(key, keys[target])
      requestAnimationFrame(() => requestAnimationFrame(() => setRelease((r) => (r ? { ...r, play: true } : r))))
      if (releaseTimer.current) clearTimeout(releaseTimer.current)
      releaseTimer.current = setTimeout(() => {
        setRelease(null)
        draggedRef.current = false
      }, 220)
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [containerRef, selector, attr, reorder])

  const styleFor = (key: string, i: number): React.CSSProperties => {
    if (release) {
      if (release.key === key) {
        return {
          transform: `translateX(${release.dx}px)`,
          transition: release.play ? 'transform 160ms cubic-bezier(0.2, 0, 0, 1)' : 'none',
          zIndex: 40,
        }
      }
      return {}
    }
    const d = dragRef.current
    if (!d) return {}
    if (d.key === key) return { transform: `translateX(${d.dx}px)`, transition: 'none', zIndex: 40 }
    const s = pushShift(i, d.orig, d.target, d.width)
    return s ? { transform: `translateX(${s}px)`, transition: 'transform 160ms cubic-bezier(0.2, 0, 0, 1)' } : {}
  }

  return { onMouseDown, styleFor, wasDragged: () => draggedRef.current }
}
