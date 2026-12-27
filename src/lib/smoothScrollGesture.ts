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
// (fractional or small delta, or a trackpad-shaped wheelDeltaY), the whole
// gesture is treated as a trackpad and never hijacked. Real mouse wheels never
// emit fractional or sub-50 deltas, so this produces no false positives in the
// other direction.
//
// macOS / trackpad-first platforms: Chromium on macOS already scrolls natively
// with OS momentum and rubber-banding, and its first flick event can be a
// large integer delta (60–120), which is indistinguishable from a mouse notch
// by deltaY alone. On those platforms SmoothScroll passes `nativeScrolling`
// so every wheel event goes straight to the OS — native touchpad scrolling is
// always the proper behaviour there. (Classic mouse wheels on macOS also get
// Chromium's own smooth scrolling, so nothing feels stepped.)

export const GESTURE_GAP_MS = 200;
export const LOW_PRECISION_MIN_DELTA = 50;
/** Chromium trackpads report wheelDeltaY ≈ 3 × deltaY; mouse wheels ≈ 1.2 × deltaY. */
export const TRACKPAD_WHEEL_DELTA_RATIO_MIN = 2.4;
export const TRACKPAD_WHEEL_DELTA_RATIO_MAX = 3.6;

export type GestureDetector = (deltaY: number, now: number, wheelDeltaY?: number) => boolean;

/** True on macOS (MacBook trackpads, Magic Mouse): let the OS handle wheel scrolling natively. */
export function isNativeScrollPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const uaDataPlatform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform;
  const platform = uaDataPlatform || navigator.platform || '';
  if (/mac/i.test(platform)) return true;
  return /Macintosh|Mac OS X/i.test(navigator.userAgent || '');
}

function looksLikeTrackpadWheel(deltaY: number, wheelDeltaY?: number): boolean {
  if (typeof wheelDeltaY !== 'number' || wheelDeltaY === 0 || deltaY === 0) return false;
  const ratio = Math.abs(wheelDeltaY / deltaY);
  return ratio >= TRACKPAD_WHEEL_DELTA_RATIO_MIN && ratio <= TRACKPAD_WHEEL_DELTA_RATIO_MAX;
}

export function createHighPrecisionGestureDetector(options?: { nativeScrolling?: boolean }): GestureDetector {
  if (options?.nativeScrolling) {
    return () => true;
  }
  let gestureIsHighPrecision = false;
  let lastEventAt = -Infinity;

  return (deltaY, now, wheelDeltaY) => {
    if (now - lastEventAt > GESTURE_GAP_MS) {
      gestureIsHighPrecision = false; // new gesture, undecided
    }
    lastEventAt = now;
    if (
      !gestureIsHighPrecision &&
      (Math.abs(deltaY) < LOW_PRECISION_MIN_DELTA || !Number.isInteger(deltaY) || looksLikeTrackpadWheel(deltaY, wheelDeltaY))
    ) {
      gestureIsHighPrecision = true;
    }
    return gestureIsHighPrecision;
  };
}
