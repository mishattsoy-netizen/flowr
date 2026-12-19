// Gesture-based trackpad detection for SmoothScroll.
//
// macOS trackpads emit small/fractional deltaY values on gentle scrolls but
// large, integral deltas (60–300+) during fast flicks and momentum. A
// per-event size check therefore misclassifies flick momentum as a chunky
// mouse wheel and hijacks it — mixing native and custom scrolling mid-gesture
// (stutter) and letting the glide loop stomp native scrollTop (stuck-fast).
//
// Instead, classify per *gesture*: a gesture is a run of wheel events with
// gaps < GESTURE_GAP_MS. If ANY event in the gesture looks high-precision
// (fractional or small delta), the whole gesture is treated as a trackpad and
// never hijacked. Real mouse wheels never emit fractional or sub-50 deltas,
// so this produces no false positives in the other direction.

export const GESTURE_GAP_MS = 200;
export const LOW_PRECISION_MIN_DELTA = 50;

export type GestureDetector = (deltaY: number, now: number) => boolean;

export function createHighPrecisionGestureDetector(): GestureDetector {
  let gestureIsHighPrecision = false;
  let lastEventAt = -Infinity;

  return (deltaY, now) => {
    if (now - lastEventAt > GESTURE_GAP_MS) {
      gestureIsHighPrecision = false; // new gesture, undecided
    }
    lastEventAt = now;
    if (
      !gestureIsHighPrecision &&
      (Math.abs(deltaY) < LOW_PRECISION_MIN_DELTA || !Number.isInteger(deltaY))
    ) {
      gestureIsHighPrecision = true;
    }
    return gestureIsHighPrecision;
  };
}
