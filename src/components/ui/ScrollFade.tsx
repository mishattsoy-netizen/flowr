'use client';

import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode, type Ref } from 'react';
import { cn } from '@/lib/utils';
import { applyWheelScroll } from '@/lib/scroll';

/**
 * Design system — scroll fade (2026-12-23).
 * A scrollable popup list must never show a hard cut / divider line where rows are clipped:
 * the content fades out at the top and bottom edges (CSS mask, popup background stays intact).
 * The fade only appears on an edge that is actually hiding content (scrolled / more below).
 *
 * Usage: give the element the max-height + overflow-y-auto classes you would use on a div,
 * e.g. <ScrollFade className="flex max-h-[244px] flex-col gap-[1px] overflow-y-auto">…</ScrollFade>.
 */
const FADE_PX = 18;

export function ScrollFade({
  children,
  className,
  fadeSize = FADE_PX,
  onScroll,
  onWheel,
  style,
  innerRef,
  ...rest
}: {
  children?: ReactNode;
  className?: string;
  fadeSize?: number;
  onScroll?: React.UIEventHandler<HTMLDivElement>;
  onWheel?: React.WheelEventHandler<HTMLDivElement>;
  /** Optional ref to the scroll element itself (e.g. for scrollIntoView on the active row). */
  innerRef?: Ref<HTMLDivElement>;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'className' | 'onScroll'>) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [fade, setFade] = useState({ top: false, bottom: false });

  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      ref.current = node;
      if (typeof innerRef === 'function') innerRef(node);
      else if (innerRef) (innerRef as MutableRefObject<HTMLDivElement | null>).current = node;
    },
    [innerRef],
  );

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const top = el.scrollTop > 1;
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setFade((f) => (f.top === top && f.bottom === bottom ? f : { top, bottom }));
  }, []);

  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    const mo = new MutationObserver(update);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [update]);

  const mask = (() => {
    if (!fade.top && !fade.bottom) return undefined;
    const stops: string[] = [];
    if (fade.top) stops.push('transparent 0', `#000 ${fadeSize}px`);
    else stops.push('#000 0');
    if (fade.bottom) stops.push(`#000 calc(100% - ${fadeSize}px)`, 'transparent 100%');
    else stops.push('#000 100%');
    return `linear-gradient(to bottom, ${stops.join(', ')})`;
  })();

  return (
    <div
      ref={setRef}
      data-flowr-scrollfade=""
      {...rest}
      onScroll={(e) => {
        update();
        onScroll?.(e);
      }}
      onWheel={(e) => {
        applyWheelScroll(e);
        onWheel?.(e);
      }}
      className={cn(className)}
      style={{ ...style, ...(mask ? { maskImage: mask, WebkitMaskImage: mask } : null) }}
    >
      {children}
    </div>
  );
}
