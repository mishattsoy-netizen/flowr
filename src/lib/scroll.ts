import type React from 'react'

/**
 * Wheel handler for popup scroll lists.
 *
 * Chromium can anchor wheel scrolling to a stale offset after the user drags the scrollbar
 * thumb and then starts using the wheel (the list jumps back to where the thumb was grabbed).
 * Applying the delta ourselves from the live `scrollTop` (and cancelling the native scroll
 * animation) keeps wheel scrolling continuous after any thumb drag.
 */
export function applyWheelScroll(e: React.WheelEvent<HTMLElement>): void {
  const el = e.currentTarget
  if (e.ctrlKey) return // pinch-zoom gesture
  if (el.scrollHeight <= el.clientHeight + 1) return
  let delta = e.deltaY
  if (e.deltaMode === 1) delta *= 16 // lines
  else if (e.deltaMode === 2) delta *= el.clientHeight // pages
  if (!delta) return
  e.preventDefault()
  const max = el.scrollHeight - el.clientHeight
  const next = Math.max(0, Math.min(max, el.scrollTop + delta))
  el.scrollTop = next
}
