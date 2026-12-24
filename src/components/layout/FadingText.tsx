'use client'

import { useLayoutEffect, useRef } from 'react'

/**
 * Single-line text that fades out on the right when it doesn't fit (tab titles, header pills).
 * Re-checks on text change and box resize; never shows an ellipsis.
 */
export function FadingText({
  text,
  className,
  style,
}: {
  text: string
  className?: string
  style?: React.CSSProperties
}) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const apply = () => {
      if (el.scrollWidth > el.clientWidth + 1) {
        const mask = 'linear-gradient(to right, black calc(100% - 18px), transparent 100%)'
        el.style.maskImage = mask
        el.style.webkitMaskImage = mask
      } else {
        el.style.maskImage = ''
        el.style.webkitMaskImage = ''
      }
    }
    apply()
    const ro = new ResizeObserver(apply)
    ro.observe(el)
    return () => ro.disconnect()
  }, [text])
  return (
    <span ref={ref} className={className} style={style}>
      {text}
    </span>
  )
}
