"use client";

import { useEffect } from 'react';
import { createHighPrecisionGestureDetector } from '@/lib/smoothScrollGesture';

export function SmoothScroll() {
  useEffect(() => {
    let targetNode: HTMLElement | null = null;
    let currentY = 0;
    let velocity = 0;
    let rafId: number | null = null;
    // High-precision devices (trackpads, smooth mouse wheels) are detected per
    // gesture, not per event -- see smoothScrollGesture.ts for why.
    const isHighPrecisionGesture = createHighPrecisionGestureDetector();

    const getScrollableParent = (node: HTMLElement | null): HTMLElement | null => {
      if (!node || node === document.body || node === document.documentElement) return null;
      const style = window.getComputedStyle(node);
      const overflowY = style.overflowY;
      const isScrollable = overflowY === 'auto' || overflowY === 'scroll';
      
      if (isScrollable && node.scrollHeight > node.clientHeight) {
        return node;
      }
      return getScrollableParent(node.parentElement);
    };

    const update = () => {
      if (!targetNode) {
        rafId = null;
        return;
      }

      // Apply velocity
      currentY += velocity;
      
      // Apply friction/resistance (0.96 = light glide; lower means more resistance)
      velocity *= 0.96;

      const maxScroll = targetNode.scrollHeight - targetNode.clientHeight;

      // Bounce/clamp at edges
      if (currentY < 0) {
        currentY = 0;
        velocity = 0;
      } else if (currentY > maxScroll) {
        currentY = maxScroll;
        velocity = 0;
      }

      targetNode.scrollTop = currentY;

      // Stop loop if velocity is tiny
      if (Math.abs(velocity) < 0.1) {
        velocity = 0;
        rafId = null;
        return;
      }

      rafId = requestAnimationFrame(update);
    };

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;

      // Cheap checks first: trackpad gestures bypass the custom smooth scroll
      // entirely -- they have native OS momentum. Only chunky mouse wheels
      // (integer deltas >= 50 for a whole gesture) get hijacked below.
      if (isHighPrecisionGesture(e.deltaY, performance.now())) {
        return; // Let the native OS handle the scroll
      }

      // Full-page settings-style scrollers (Memory, Plugins, Settings) are long card lists: the
      // per-wheel getComputedStyle walk + JS glide made scrolling janky there. Let the browser's
      // native (composited) scroll handle them — no preventDefault, no rAF loop.
      const origin = e.target as HTMLElement | null;
      if (origin?.closest?.('.flowr-settings-scroll')) return;

      // Runs only for hijacked (mouse-wheel) gestures: walking the DOM with
      // getComputedStyle forces synchronous layout, so it must not run for
      // natively-handled trackpad events (up to 120/sec).
      const scrollable = getScrollableParent(origin);
      if (!scrollable) return;

      e.preventDefault();
      
      // FIX (teleport-back bug): resync the currentY mirror at the start of
      // EVERY gesture, not only when the scroll target changes. External
      // scroll changes (dragging the ScrollArea thumb, its own onWheel,
      // anchor jumps, programmatic scrollTo) moved the DOM directly but left
      // this stale `currentY` behind, so the first wheel tick after such a
      // change forced scrollTop back to the old mirrored position -- the
      // "teleport back to where the drag started" bug. !rafId means no
      // momentum glide is running, i.e. a fresh gesture, so this is the
      // correct moment to trust the real DOM position again.
      if (scrollable !== targetNode || !rafId) {
        targetNode = scrollable;
        currentY = targetNode.scrollTop;
        velocity = 0;
      }

      // Slightly lighter glide than before: a bit more travel per wheel tick and higher cap.
      const rawDelta = Math.max(-100, Math.min(100, e.deltaY));
      
      velocity += rawDelta * 0.034;

      velocity = Math.max(-24, Math.min(24, velocity));

      if (!rafId) {
        rafId = requestAnimationFrame(update);
      }
    };

    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      window.removeEventListener('wheel', handleWheel);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  return null;
}
