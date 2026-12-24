'use client'

import { useCallback, useEffect, useRef } from 'react'
import type React from 'react'
import { flushSync } from 'react-dom'

const FLIP_MS = 160
const FLIP_TRANSITION = `transform ${FLIP_MS}ms cubic-bezier(0.2, 0, 0, 1)`
const DRAG_THRESHOLD_PX = 4

/**
 * Drag-to-reorder for tab strips (shared by pane tabs, chat session tabs and the unified
 * fullscreen header chips). Imperative during the move: transforms are written straight to the
 * DOM nodes so dragging causes ZERO React renders per frame; only the final reorder commits.
 *
 * Motion mirrors the fullscreen document-tab drag in HeaderBar:
 *  - the dragged chip follows the pointer with translateX (transition none, z 40), clamped so it
 *    never leaves the strip;
 *  - siblings between origin and target slide aside by the dragged chip's footprint
 *    (width + gap, measured from the frozen mousedown rects) via a 160ms transform transition;
 *  - on release the reorder commits once (flushSync so the DOM slot is final before paint), the
 *    chip is re-anchored at its pointer position relative to the new slot (INVERT) and then
 *    settles into the slot with a 160ms FLIP. A drag without a reorder settles back the same way.
 *
 * Original inline styles of every touched element are restored on cleanup, so React-owned inline
 * styles (e.g. the max-width transition used for strip resizing) are never destroyed.
 */
export function useTabReorderDrag(opts: {
  containerRef: React.RefObject<HTMLElement | null>
  selector: string
  attr: string
  reorder: (from: string, to: string) => void
}) {
  const { containerRef, selector, attr, reorder } = opts
  const draggedRef = useRef(false)
  const cleanupRef = useRef<(() => void) | null>(null)

  useEffect(
    () => () => {
      cleanupRef.current?.()
      cleanupRef.current = null
    },
    [],
  )

  const onMouseDown = useCallback(
    (e: React.MouseEvent, key: string) => {
      if (e.button !== 0) return
      if ((e.target as HTMLElement).closest('button[aria-label^="Close"], button[aria-label="Tab options"]')) return
      const container = containerRef.current
      if (!container) return
      // A previous settle may still be cleaning up — finish it before starting a new drag.
      cleanupRef.current?.()
      cleanupRef.current = null

      const els = Array.from(container.querySelectorAll(selector)) as HTMLElement[]
      const keys = els.map((el) => el.getAttribute(attr) || '')
      const orig = keys.indexOf(key)
      if (orig < 0) return

      // Freeze geometry at mousedown — live rects are polluted by the transforms themselves.
      const rects = els.map((el) => el.getBoundingClientRect())
      const strip = container.getBoundingClientRect()
      const draggedEl = els[orig]
      const width = rects[orig].width
      // Uniform gap between chips, measured now (strips use 4px or 6px).
      const gap = rects.length > 1 ? Math.max(0, rects[1].left - rects[0].right) : 0
      const mag = width + gap
      const minDx = strip.left - rects[orig].left
      const maxDx = strip.right - rects[orig].right
      const startX = e.clientX

      // Snapshot React-owned inline styles so cleanup restores them exactly.
      const saved = els.map((el) => ({ transition: el.style.transition, transform: el.style.transform, zIndex: el.style.zIndex }))

      const shifted = new Set<number>()
      const leaveTimers = new Map<number, ReturnType<typeof setTimeout>>()
      let moved = false
      let target = orig
      let dx = 0
      let finished = false
      let rafOuter = 0
      let rafInner = 0
      let releaseTimer: ReturnType<typeof setTimeout> | null = null

      draggedRef.current = false

      const restoreEl = (i: number) => {
        const el = els[i]
        el.style.transition = saved[i].transition
        el.style.transform = saved[i].transform
        el.style.zIndex = saved[i].zIndex
      }

      const cleanup = () => {
        if (finished) return
        finished = true
        if (rafOuter) cancelAnimationFrame(rafOuter)
        if (rafInner) cancelAnimationFrame(rafInner)
        if (releaseTimer) clearTimeout(releaseTimer)
        for (const t of leaveTimers.values()) clearTimeout(t)
        leaveTimers.clear()
        shifted.clear()
        for (let i = 0; i < els.length; i++) restoreEl(i)
        draggedRef.current = false
        if (cleanupRef.current === cleanup) cleanupRef.current = null
      }
      cleanupRef.current = cleanup

      const shiftSibling = (i: number) => {
        if (i === orig || !els[i]) return
        const want = orig < target && i > orig && i <= target ? -mag : orig > target && i >= target && i < orig ? mag : 0
        const el = els[i]
        const pending = leaveTimers.get(i)
        if (pending) {
          clearTimeout(pending)
          leaveTimers.delete(i)
        }
        if (want !== 0) {
          el.style.transition = FLIP_TRANSITION
          el.style.transform = `translateX(${want}px)`
          shifted.add(i)
        } else if (shifted.has(i)) {
          // Slide back to its slot, then restore the React-owned inline style once settled.
          el.style.transition = FLIP_TRANSITION
          el.style.transform = 'translateX(0px)'
          shifted.delete(i)
          leaveTimers.set(
            i,
            setTimeout(() => {
              leaveTimers.delete(i)
              if (finished || target !== orig && i > Math.min(orig, target) && i <= Math.max(orig, target)) return
              if (el.style.transform === 'translateX(0px)') restoreEl(i)
            }, FLIP_MS + 40),
          )
        }
      }

      const applyShift = () => {
        for (let i = 0; i < els.length; i++) {
          if (i === orig) continue
          const want = orig < target && i > orig && i <= target ? -mag : orig > target && i >= target && i < orig ? mag : 0
          if (want !== 0 || shifted.has(i)) shiftSibling(i)
        }
      }

      const clearInlineImmediate = () => {
        for (let i = 0; i < els.length; i++) restoreEl(i)
        shifted.clear()
      }

      const onMove = (ev: MouseEvent) => {
        const rawDx = ev.clientX - startX
        if (!moved) {
          if (Math.abs(rawDx) < DRAG_THRESHOLD_PX) return
          moved = true
          draggedRef.current = true
        }
        // keep the dragged chip inside the strip (never hides behind the header edges)
        dx = Math.max(minDx, Math.min(maxDx, rawDx))
        draggedEl.style.transition = 'none'
        draggedEl.style.transform = `translateX(${dx}px)`
        draggedEl.style.zIndex = '40'

        // Target slot from stable frozen centers. Use the pointer-driven (unclamped) chip center
        // so a clamped chip can still swap with a narrower neighbour at the strip edge —
        // matches HeaderBar's document-tab drag.
        const centerX = rects[orig].left + rawDx + width / 2
        const dc = rects[orig].left + width / 2
        let t = orig
        if (centerX > dc) {
          while (t + 1 < rects.length && centerX > rects[t + 1].left + rects[t + 1].width / 2) t++
        } else if (centerX < dc) {
          while (t - 1 >= 0 && centerX < rects[t - 1].left + rects[t - 1].width / 2) t--
        }
        if (t !== target) {
          target = t
          applyShift()
        }
      }

      const onUp = () => {
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
        if (!moved) {
          clearInlineImmediate()
          cleanup()
          return
        }

        // Commit exactly once on release. flushSync makes the DOM reorder synchronous so the
        // re-anchor below happens in the same task (before paint) — no frame with the chip in
        // its new natural slot under the old drag transform.
        if (target !== orig) {
          const toKey = keys[target]
          if (toKey) {
            try {
              flushSync(() => reorder(key, toKey))
            } catch {
              reorder(key, toKey)
            }
          }
        }

        // Current natural position of the dragged chip (it still carries translateX(dx); restore
        // siblings first so their transforms can't affect the measurement).
        for (let i = 0; i < els.length; i++) {
          if (i === orig) continue
          restoreEl(i)
        }
        shifted.clear()
        const naturalLeft = draggedEl.getBoundingClientRect().left - dx
        const visualLeft = rects[orig].left + dx // where it was under the pointer
        const remain = visualLeft - naturalLeft

        // INVERT: paint exactly at the pointer position relative to its new slot.
        draggedEl.style.transition = 'none'
        draggedEl.style.transform = `translateX(${remain}px)`
        draggedEl.style.zIndex = '40'
        void draggedEl.offsetWidth // force style flush so the transition catches the invert

        // PLAY: next frame, animate into the slot (160ms FLIP).
        rafOuter = requestAnimationFrame(() => {
          rafOuter = 0
          rafInner = requestAnimationFrame(() => {
            rafInner = 0
            if (finished) return
            draggedEl.style.transition = FLIP_TRANSITION
            draggedEl.style.transform = 'translateX(0px)'
          })
        })
        releaseTimer = setTimeout(cleanup, FLIP_MS + 80)
      }

      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [containerRef, selector, attr, reorder],
  )

  /** Kept for callers: transforms are applied imperatively, so nothing is returned per render. */
  const styleFor = (_key: string, _i: number): React.CSSProperties => ({})

  return { onMouseDown, styleFor, wasDragged: () => draggedRef.current }
}
