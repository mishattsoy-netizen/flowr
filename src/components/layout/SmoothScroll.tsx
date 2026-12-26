"use client";

import { useEffect } from 'react';
import { createHighPrecisionGestureDetector } from '@/lib/smoothScrollGesture';

/**
 * One tuning block for the app-wide wheel glide (chat, notes, Memory, Plugins, Settings, sidebar —
 * every scrollable ancestor goes through this single handler).
 *  - WHEEL_GAIN: how much one wheel tick accelerates the glide (bigger = faster scroll).
 *  - FRICTION: per-frame damping (lower = more resistance / stops sooner; higher = longer float).
 *  - MAX_VELOCITY: px per frame cap.
 *  - MIN_VELOCITY: where the glide stops.
 */
const WHEEL_GAIN = 0.034;
const FRICTION = 0.98;
const MAX_VELOCITY = 24;
const MIN_VELOCITY = 0.1;

export function SmoothScroll() {
  useEffect(() => {
    let targetNode: HTMLElement | null = null;
    let currentY = 0;
    let velocity = 0;
    let rafId: number | null = null;
    // High-precision devices (trackpads, smooth mouse wheels) are detected per
    // gesture, not per event -- see smoothScrollGesture.ts for why.
    const isHighPrecisionGesture = createHighPrecisionGestureDetector();

    // getComputedStyle per ancestor on every wheel tick forced a style/layout walk on long pages
    // (Skills grid: 1000+ nodes → janky). Cache only the static CSS fact (overflow is auto/scroll)
    // per element; the cheap scrollHeight check still runs so newly-filled scrollers work.
    const overflowCache = new WeakMap<Element, boolean>();
    const hasScrollOverflow = (node: HTMLElement): boolean => {
      let cached = overflowCache.get(node);
      if (cached === undefined) {
        const overflowY = window.getComputedStyle(node).overflowY;
        cached = overflowY === 'auto' || overflowY === 'scroll';
        overflowCache.set(node, cached);
      }
      return cached;
    };
    const getScrollableParent = (node: HTMLElement | null): HTMLElement | null => {
      let cur: HTMLElement | null = node;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (hasScrollOverflow(cur) && cur.scrollHeight > cur.clientHeight) return cur;
        cur = cur.parentElement;
      }
      return null;
    };

    let maxScroll = 0;
    let frames = 0;

    const update = () => {
      if (!targetNode) {
        rafId = null;
        return;
      }

      // Apply velocity
      currentY += velocity;
      
      // Apply friction/resistance (0.96 = light glide; lower means more resistance)
      velocity *= FRICTION;

      // scrollHeight/clientHeight are re-read every 30 frames (not every frame) so the glide loop
      // does not force a layout read on each tick of a long list.
      if (++frames % 30 === 0) maxScroll = targetNode.scrollHeight - targetNode.clientHeight;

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
      if (Math.abs(velocity) < MIN_VELOCITY) {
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

      // Runs only for hijacked (mouse-wheel) gestures: walking the DOM with
      // getComputedStyle forces synchronous layout, so it must not run for
      // natively-handled trackpad events (up to 120/sec).
      const scrollable = getScrollableParent(e.target as HTMLElement);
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
        maxScroll = targetNode.scrollHeight - targetNode.clientHeight;
        frames = 0;
      }

      // Slightly lighter glide than before: a bit more travel per wheel tick and higher cap.
      const rawDelta = Math.max(-100, Math.min(100, e.deltaY));
      
      velocity += rawDelta * WHEEL_GAIN;

      velocity = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, velocity));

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
