'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import {
  layoutMarks,
  markWidth,
  promptAtScroll,
  promptTooltipText,
  PROMPT_TOOLTIP_MAX_CHARS,
} from '@/lib/chat/promptMarks'

interface PromptRailProps {
  scrollerRef: React.RefObject<HTMLDivElement | null>
  prompts: { id: string; text: string }[]
  onJump: (id: string) => void
  /**
   * Active prompt index + whether that prompt's bubble is scrolled completely out of view above
   * the viewport (then the sticky "You asked" strip should show).
   */
  onActiveChange?: (index: number, promptAboveViewport: boolean) => void
}

const TOOLTIP_DELAY_MS = 350
const LINE_HIT_HEIGHT = 8
/** Rail sits this far from the thread's right edge (closer to the centre). */
const RAIL_RIGHT_OFFSET = 25
/** Pixels below the viewport top counted as "at the top" for the active prompt. */
const ACTIVE_LINE = 16
const ABOVE_MARGIN = 8

/**
 * Compact proportional mini-map of the user's prompts on the right edge of the chat thread.
 * Rest: dim short lines in an 18px strip. Hover: the strip grows and the lines widen.
 * Click: scrolls to that prompt. Hover 350ms: tooltip with the prompt text (140 chars, 3 lines).
 */
export function PromptRail({ scrollerRef, prompts, onJump, onActiveChange }: PromptRailProps) {
  const [railH, setRailH] = useState(0)
  const [ys, setYs] = useState<number[]>([])
  const [active, setActive] = useState(0)
  const [hot, setHot] = useState(false)
  const [tipIndex, setTipIndex] = useState<number | null>(null)
  const tipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const topsRef = useRef<number[]>([])
  const bottomsRef = useRef<number[]>([])
  const activeRef = useRef(0)

  // Latest prompts without re-running the measure callback on every streamed token.
  const promptsRef = useRef(prompts)
  promptsRef.current = prompts
  const signature = prompts.map((p) => `${p.id}:${p.text.length}`).join('|')

  const report = useCallback(
    (index: number, above: boolean) => {
      activeRef.current = index
      onActiveChange?.(index, above)
    },
    [onActiveChange],
  )

  const syncActive = useCallback(
    (el: HTMLDivElement) => {
      const tops = topsRef.current
      if (tops.length === 0) return
      // Near the end of the conversation the latest prompt is the one being read, even when
      // several prompt bubbles fit in one viewport.
      const spacerEl = el.querySelector('[style*="--chat-spacer"]') as HTMLElement | null
      const pad = spacerEl ? spacerEl.getBoundingClientRect().height : 0
      const gap = el.scrollHeight - el.scrollTop - el.clientHeight - pad
      const idx = gap < 80 ? tops.length - 1 : promptAtScroll(tops, el.scrollTop + ACTIVE_LINE)
      if (idx < 0) return
      const bottom = bottomsRef.current[idx]
      const above = typeof bottom === 'number' && bottom <= el.scrollTop + ABOVE_MARGIN
      setActive((a) => (a === idx ? a : idx))
      report(idx, above)
    },
    [report],
  )

  const measure = useCallback(() => {
    const el = scrollerRef.current
    if (!el) return
    const list = promptsRef.current
    if (list.length === 0) {
      topsRef.current = []
      bottomsRef.current = []
      setYs([])
      return
    }
    // Compact strip: proportional but never taller than ~240px / a third of the viewport.
    const height = Math.max(48, Math.round(Math.min(240, el.clientHeight * 0.36)))
    const scRect = el.getBoundingClientRect()
    const scrollH = Math.max(1, el.scrollHeight)
    const tops: number[] = []
    const bottoms: number[] = []
    const fractions: number[] = []
    for (const p of list) {
      const node = el.querySelector(`[data-msg-id="${CSS.escape(p.id)}"]`) as HTMLElement | null
      if (!node) {
        tops.push(0)
        bottoms.push(0)
        fractions.push(0)
        continue
      }
      const r = node.getBoundingClientRect()
      const top = el.scrollTop + (r.top - scRect.top)
      const bottom = top + r.height
      tops.push(top)
      bottoms.push(bottom)
      fractions.push(Math.max(0, Math.min(1, (top + r.height / 2) / scrollH)))
    }
    topsRef.current = tops
    bottomsRef.current = bottoms
    const nextYs = layoutMarks(fractions, height)
    setRailH(height)
    setYs((prev) => (prev.length === nextYs.length && prev.every((v, i) => Math.abs(v - nextYs[i]) < 0.5) ? prev : nextYs))
    syncActive(el)
  }, [scrollerRef, syncActive])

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
        syncActive(el)
      })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [scrollerRef, syncActive])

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
    <div className="pointer-events-none absolute inset-y-0 right-0 z-10 flex items-center" style={{ marginRight: RAIL_RIGHT_OFFSET }}>
      <div
        role="navigation"
        aria-label="Jump to prompt"
        className="pointer-events-auto relative"
        style={{ height: railH, width: hot ? 22 : 18, transition: 'width 150ms ease' }}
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
              className="absolute right-0 flex w-full items-center justify-end pr-[1px]"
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
            className="pointer-events-none absolute right-full mr-2.5 w-max max-w-[260px] -translate-y-1/2 rounded-[10px] border border-[var(--bone-12)] bg-[var(--surface-nested)] px-2.5 py-2 text-[12.5px] leading-[1.45] text-[var(--bone-90)]"
            style={{ top: ys[tipIndex] }}
          >
            <span className="line-clamp-3 break-words">{promptTooltipText(prompts[tipIndex].text, PROMPT_TOOLTIP_MAX_CHARS)}</span>
          </div>
        ) : null}
      </div>
    </div>
  )
}
