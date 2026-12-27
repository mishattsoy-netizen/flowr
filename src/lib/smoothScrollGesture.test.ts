import { describe, it, expect } from 'vitest';
import {
  createHighPrecisionGestureDetector,
  GESTURE_GAP_MS,
} from './smoothScrollGesture';

describe('createHighPrecisionGestureDetector', () => {
  it('classifies chunky mouse-wheel deltas as low precision (hijack allowed)', () => {
    const detect = createHighPrecisionGestureDetector();
    expect(detect(120, 0)).toBe(false);
    expect(detect(100, 16)).toBe(false);
    expect(detect(-120, 32)).toBe(false);
    expect(detect(50, 48)).toBe(false); // exactly at threshold: not high precision
  });

  it('classifies gentle trackpad deltas as high precision (native scroll)', () => {
    const detect = createHighPrecisionGestureDetector();
    expect(detect(4, 0)).toBe(true);
    expect(detect(12, 16)).toBe(true);
  });

  it('classifies fractional deltas as high precision', () => {
    const detect = createHighPrecisionGestureDetector();
    expect(detect(133.333, 0)).toBe(true);
  });

  it('keeps a fast flick native when the gesture started as a trackpad scroll', () => {
    // Regression: macOS flick momentum emits large integral deltas (60–300+)
    // mid-gesture. A per-event check hijacked them, mixing native and custom
    // scrolling — the stutter/stuck-fast bug.
    const detect = createHighPrecisionGestureDetector();
    expect(detect(3.5, 0)).toBe(true); // gentle trackpad start
    expect(detect(120, 30)).toBe(true); // flick accelerates — still native
    expect(detect(280, 60)).toBe(true); // peak momentum — still native
    expect(detect(60, 90)).toBe(true); // decays — still native
  });

  it('starts a fresh classification after a gap (mouse after trackpad still works)', () => {
    const detect = createHighPrecisionGestureDetector();
    expect(detect(4, 0)).toBe(true); // trackpad gesture
    const afterGap = GESTURE_GAP_MS + 50;
    expect(detect(120, afterGap)).toBe(false); // new gesture: chunky mouse
    expect(detect(120, afterGap + 16)).toBe(false);
  });

  it('any small or fractional delta marks the whole gesture high precision', () => {
    // Real mouse-wheel gestures only contain large integral deltas, so this
    // path is defensive: classification is sticky toward high precision.
    const detect = createHighPrecisionGestureDetector();
    expect(detect(120, 0)).toBe(false);
    expect(detect(40, 16)).toBe(true);
    expect(detect(120, 32)).toBe(true);
  });

  it('recognises a fast trackpad flick by wheelDeltaY ratio even when the first delta is a big integer', () => {
    // Chromium trackpads report wheelDeltaY ≈ 3 × deltaY; a mouse notch is ≈ 1.2 ×.
    const detect = createHighPrecisionGestureDetector();
    expect(detect(120, 0, -360)).toBe(true);
    const mouse = createHighPrecisionGestureDetector();
    expect(mouse(120, 0, -144)).toBe(false);
  });

  it('never hijacks when the platform scrolls natively (macOS trackpad)', () => {
    const detect = createHighPrecisionGestureDetector({ nativeScrolling: true });
    expect(detect(120, 0)).toBe(true);
    expect(detect(100, 16)).toBe(true);
  });
});
