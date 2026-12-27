"use client";

import { useEffect } from 'react';
import { createHighPrecisionGestureDetector, isNativeScrollPlatform } from '@/lib/smoothScrollGesture';

/**
 * App-wide wheel scrolling (chat, notes, Memory, Plugins, Settings, sidebar — every scrollable
 * ancestor goes through this single handler).
 *
 * Smooth but NOT inertial: wheel ticks accumulate into a target position and the view eases toward
 * it (each frame closes a fixed fraction of the gap). Once the wheel stops the motion settles
 * within a few frames and stops — it never keeps coasting past where the wheel asked it to go.
 *
 *  - STEP: how far one unit of wheel delta moves the target (1 = native-like distance).
 *  - EASE: fraction of the remaining gap closed per 16.7ms frame (higher = snappier, lower = smoother).
 *  - SETTLE_PX: when the gap is below this the animation ends and snaps to the target.
 */
const STEP = 1;
const EASE = 0.32;
const SETTLE_PX = 0.5;

export function SmoothScroll() {
  useEffect(() => {
    // macOS (MacBook trackpads, Magic Mouse): native scrolling already has OS momentum,
    // rubber-banding and 120Hz ProMotion smoothing — hijacking it is what makes a touchpad
    // feel wrong. Don't register the wheel interceptor at all; every scroller stays native.
    if (isNativeScrollPlatform()) return;

    let targetNode: HTMLElement | null = null;
    let currentY = 0;
    let targetY = 0;
    let maxScroll = 0;
    let rafId: number | null = null;
    let lastFrame = 0;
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

    const clamp = (y: number) => Math.max(0, Math.min(maxScroll, y));

    const update = (now: number) => {
      if (!targetNode) {
        rafId = null;
        return;
      }
      // Frame-rate independent easing: 60fps uses EASE as-is, 120fps uses less per frame.
      const dt = lastFrame ? Math.min(48, now - lastFrame) : 16.7;
      lastFrame = now;
      const t = 1 - Math.pow(1 - EASE, dt / 16.7);

      const gap = targetY - currentY;
      if (Math.abs(gap) < SETTLE_PX) {
        currentY = targetY;
        targetNode.scrollTop = currentY;
        rafId = null;
        lastFrame = 0;
        return;
      }
      // Exponential approach toward the target — no velocity memory, so motion stops as soon as
      // the accumulated wheel distance has been covered.
      currentY += gap * t;
      targetNode.scrollTop = currentY;
      rafId = requestAnimationFrame(update);
    };

    // Drop any in-flight glide (used when a trackpad/precision gesture takes over mid-animation —
    // otherwise the easing loop keeps writing scrollTop on top of native momentum → stutter).
    const stopGlide = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      targetNode = null;
      lastFrame = 0;
    };

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;

      // Horizontal-only gestures (deltaX trackpad swipes, tilt wheels) and line/page-mode
      // wheels (Firefox legacy) are always native.
      if (e.deltaY === 0 || e.deltaMode !== 0) {
        stopGlide();
        return;
      }

      // Cheap checks first: trackpad / precision gestures bypass the custom smoothing
      // entirely -- they have native OS momentum. Only chunky mouse wheels
      // (integer deltas >= 50 for a whole gesture) get hijacked below.
      // wheelDeltaY (Chromium) distinguishes a fast trackpad flick (wheelDeltaY ≈ 3 × deltaY)
      // from a mouse notch (≈ 1.2 ×) even when the first delta is a large integer.
      const wheelDeltaY = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
      if (isHighPrecisionGesture(e.deltaY, performance.now(), wheelDeltaY)) {
        stopGlide();
        return; // Let the native OS handle the scroll
      }

      const scrollable = getScrollableParent(e.target as HTMLElement);
      if (!scrollable) return;

      e.preventDefault();

      // A fresh gesture: trust the real DOM position again (external scrolls — thumb drags,
      // anchor jumps, programmatic scrollTo — moved the DOM behind our mirror).
      if (scrollable !== targetNode || !rafId) {
        targetNode = scrollable;
        currentY = targetNode.scrollTop;
        targetY = currentY;
        maxScroll = targetNode.scrollHeight - targetNode.clientHeight;
      }

      const rawDelta = Math.max(-100, Math.min(100, e.deltaY));
      targetY = clamp(targetY + rawDelta * STEP);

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
