/**
 * Pointer-up coordinate resolution for canvas gestures.
 *
 * On macOS trackpads (and when a pointer leaves the window or gets cancelled) the final
 * pointerup/pointercancel event can carry stale or zero clientX/clientY values. Using those
 * makes a dragged shape jump off-canvas (appearing to vanish) or a freshly drawn shape
 * collapse to nothing. The last pointermove position is exactly where the user saw the
 * preview stop, so prefer it whenever a move happened.
 */
export interface PointerTrack {
  x: number
  y: number
  moved: boolean
}

export function resolvePointerUpCoords(
  event: { clientX: number; clientY: number },
  track: PointerTrack,
): { x: number; y: number } {
  if (track.moved && Number.isFinite(track.x) && Number.isFinite(track.y)) {
    return { x: track.x, y: track.y }
  }
  return { x: event.clientX, y: event.clientY }
}

/** Best-effort pointer capture so pointerup still arrives after leaving the window/iframe. */
export function capturePointer(target: EventTarget | null, pointerId: number): void {
  try {
    const el = target as Element | null
    if (el && typeof el.setPointerCapture === 'function') el.setPointerCapture(pointerId)
  } catch {
    /* ignore unsupported / stale pointer ids */
  }
}

export function releasePointer(target: EventTarget | null, pointerId: number): void {
  try {
    const el = target as Element | null
    if (el && typeof el.releasePointerCapture === 'function' && el.hasPointerCapture?.(pointerId)) {
      el.releasePointerCapture(pointerId)
    }
  } catch {
    /* ignore */
  }
}
