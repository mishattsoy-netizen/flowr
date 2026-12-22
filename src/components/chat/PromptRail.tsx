'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import {
  activeMarkIndex,
  layoutMarks,
  markWidth,
  promptTooltipText,
  PROMPT_TOOLTIP_MAX_CHARS,
} from '@/lib/chat/promptMarks'

interface PromptRailProps {
  scrollerRef: React.RefObject<HTMLDivElement | null>
  prompts: { id: string; text: string }[]
  onJump: (id: string) => void
  onActiveChange?: (index: number) => void
}

const TOOLTIP_DELAY_MS = 350
const LINE_HIT_HEIGHT = 10

/**
 * Proportional mini-map of the user's prompts on the right edge of the chat thread.
 * Rest: dim short lines in a 24px strip. Hover: the strip grows and the lines widen.
 * Click: scrolls to that prompt. Hover 350ms: tooltip with the prompt text (140 chars, 3 lines).
 */
export function PromptRail({ scrollerRef, prompts, onJump, onActiveChange }: PromptRailProps) {
  const [railH, setRailH] = useState(0)
  const [ys, setYs] = useState<number[]>([])
  const [active, setActive] = useState(0)
  const [hot, setHot] = useState(false)
  const [tipIndex, setTipIndex] = useState<number | null>(null)
  const tipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const centersRef = useRef<number[]>([])

  // Latest prompts without re-running the measure callback on every streamed token.
  const promptsRef = useRef(prompts)
  promptsRef.current = prompts
  const signature = prompts.map((p) => `${p.id}:${p.text.length}`).join('|')

  const measure = useCallback(() => {
    const el = scrollerRef.current
    if (!el) return
    const list = promptsRef.current
    if (list.length === 0) {
      centersRef.current = []
      setYs([])
      return
    }
    const height = Math.max(80, Math.round(Math.min(560, el.clientHeight * 0.72)))
    const scRect = el.getBoundingClientRect()
    const scrollH = Math.max(1, el.scrollHeight)
    const centers: number[] = []
    const fractions: number[] = []
    for (const p of list) {
      const node = el.querySelector(`[data-msg-id="${CSS.escape(p.id)}"]`) as HTMLElement | null
      if (!node) {
        centers.push(0)
        fractions.push(0)
        continue
      }
      const r = node.getBoundingClientRect()
      const center = el.scrollTop + (r.top - scRect.top) + r.height / 2
      centers.push(center)
      fractions.push(Math.max(0, Math.min(1, center / scrollH)))
    }
    centersRef.current = centers
    const nextYs = layoutMarks(fractions, height)
    setRailH(height)
    setYs((prev) => (prev.length === nextYs.length && prev.every((v, i) => Math.abs(v - nextYs[i]) < 0.5) ? prev : nextYs))
    setActive(activeMarkIndex(centers, el.scrollTop + el.clientHeight * 0.33))
  }, [scrollerRef])

  // Measure on prompt changes, container/content resize and window resize; late layout too.
  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    let raf = 0
    const schedule = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(measure)
    }
    schedule()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    ro?.observe(el)
    const content = el.firstElementChild
    if (content) ro?.observe(content)
    window.addEventListener('resize', schedule)
    const late = window.setTimeout(schedule, 350)
    return () => {
      cancelAnimationFrame(raf)
      ro?.disconnect()
      window.removeEventListener('resize', schedule)
      window.clearTimeout(late)
    }
  }, [measure, scrollerRef, signature])

  // Active prompt follows the scroll position (throttled to one update per frame).
  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    let raf = 0
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const idx = activeMarkIndex(centersRef.current, el.scrollTop + el.clientHeight * 0.33)
        if (idx < 0) return
        setActive((a) => (a === idx ? a : idx))
      })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [scrollerRef])

  useEffect(() => {
    onActiveChange?.(active)
  }, [active, onActiveChange])

  const clearTipTimer = useCallback(() => {
    if (tipTimerRef.current) {
      clearTimeout(tipTimerRef.current)
      tipTimerRef.current = null
    }
  }, [])
  useEffect(() => clearTipTimer, [clearTipTimer])

  const hoverLine = (i: number) => {
    clearTipTimer()
    tipTimerRef.current = setTimeout(() => setTipIndex(i), TOOLTIP_DELAY_MS)
  }
  const leaveLine = () => {
    clearTipTimer()
    setTipIndex(null)
  }
  const leaveRail = () => {
    leaveLine()
    setHot(false)
  }

  const maxLen = useMemo(() => Math.max(1, ...prompts.map((p) => p.text.length)), [prompts])

  if (prompts.length <= 1 || railH === 0) return null

  return (
    <div className="pointer-events-none absolute inset-y-0 right-0 z-10 flex items-center">
      <div
        role="navigation"
        aria-label="Jump to prompt"
        className="pointer-events-auto relative mr-1.5"
        style={{ height: railH, width: hot ? 28 : 24, transition: 'width 150ms ease' }}
        onMouseEnter={() => setHot(true)}
        onMouseLeave={leaveRail}
      >
        {prompts.map((p, i) => {
          const isActive = i === active
          const w = markWidth(p.text.length, maxLen, hot, isActive)
          return (
            <button
              key={p.id}
              type="button"
              aria-label={`Jump to prompt ${i + 1}`}
              aria-current={isActive ? 'true' : undefined}
              className="absolute right-0 flex w-full items-center justify-end pr-[2px]"
              style={{ top: ys[i] ?? 0, height: LINE_HIT_HEIGHT, transform: 'translateY(-50%)' }}
              onMouseEnter={() => hoverLine(i)}
              onMouseLeave={leaveLine}
              onClick={() => {
                leaveLine()
                onJump(p.id)
              }}
            >
              <span
                aria-hidden="true"
                className={cn('block h-[2px] rounded-full', isActive ? 'bg-[var(--bone-100)]' : 'bg-[var(--bone-60)]')}
                style={{ width: w, opacity: isActive ? 1 : hot ? 0.9 : 0.55, transition: 'width 150ms ease' }}
              />
            </button>
          )
        })}
        {tipIndex !== null && ys[tipIndex] !== undefined && prompts[tipIndex] ? (
          <div
            role="tooltip"
            className="pointer-events-none absolute right-full mr-2.5 w-max max-w-[260px] -translate-y-1/2 rounded-[10px] border border-[var(--bone-12)] bg-[var(--color-panel)] px-2.5 py-2 text-[12.5px] leading-[1.45] text-[var(--bone-90)] shadow-[0_6px_20px_rgba(0,0,0,0.35)]"
            style={{ top: ys[tipIndex] }}
          >
            <span className="line-clamp-3 break-words">{promptTooltipText(prompts[tipIndex].text, PROMPT_TOOLTIP_MAX_CHARS)}</span>
          </div>
        ) : null}
      </div>
    </div>
  )
}
