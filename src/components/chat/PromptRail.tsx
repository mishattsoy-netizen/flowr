'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import {
  promptAtScroll,
  promptTooltipText,
  railDotSize,
  railMarkWidth,
  stackMarks,
  PROMPT_RAIL_BARS_MIN_WIDTH,
  PROMPT_RAIL_DOT,
  PROMPT_RAIL_DOT_GAP,
  PROMPT_RAIL_DOT_PAD,
  PROMPT_RAIL_DOTS_RIGHT_OFFSET,
  PROMPT_RAIL_HIDE_BELOW_WIDTH,
  PROMPT_TOOLTIP_MAX_CHARS,
} from '@/lib/chat/promptMarks'

interface PromptRailProps {
  scrollerRef: React.RefObject<HTMLDivElement | null>
  prompts: { id: string; text: string }[]
  /** `instant` skips smooth scrolling (used while dragging across the rail). */
  onJump: (id: string, opts?: { instant?: boolean }) => void
  /** Split view (another column beside chat): bar strip sits closer to the edge (30px vs 40px). */
  splitView?: boolean
  /**
   * Active prompt index + whether that prompt's bubble is scrolled completely out of view above
   * the viewport (then the sticky "You asked" strip should show).
   */
  onActiveChange?: (index: number, promptAboveViewport: boolean) => void
}

const TOOLTIP_DELAY_MS = 350
/** Hit target = the 2px line plus its 5px gap (7px). */
const LINE_HIT_HEIGHT = 7
/** Bar strip inset from the thread's right edge: fullscreen 40px, split view 30px. */
const RAIL_RIGHT_OFFSET = 40
const RAIL_RIGHT_OFFSET_SPLIT = 30
/** Pixels below the viewport top counted as "at the top" for the active prompt. */
const ACTIVE_LINE = 16
const ABOVE_MARGIN = 8

/**
 * Compact proportional mini-map of the user's prompts on the right edge of the chat thread.
 * Rest: dim short lines in an 18px strip. Hover: the strip grows and the lines widen.
 * Click: scrolls to that prompt. Hover 350ms: tooltip with the prompt text (140 chars, 3 lines).
 */
export function PromptRail({ scrollerRef, prompts, onJump, onActiveChange, splitView = false }: PromptRailProps) {
  const [railH, setRailH] = useState(0)
  const [ys, setYs] = useState<number[]>([])
  /** Wide chat column → bar strip; narrow (split view) → dot strip near the edge; too tight → hidden. */
  const [mode, setMode] = useState<'bars' | 'dots' | 'hidden'>('bars')
  const [active, setActive] = useState(0)
  const [hot, setHot] = useState(false)
  /** Line under the pointer (cards effect: grows immediately) … */
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  /** … and its tooltip opens after a short rest. */
  const [tipIndex, setTipIndex] = useState<number | null>(null)
  const tipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Grab-and-slide scrubbing across the strip (pointer down + move). */
  const railRef = useRef<HTMLDivElement>(null)
  const dragIdxRef = useRef<number | null>(null)
  const [dragging, setDragging] = useState(false)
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
    // Compact even stack: 5px air between every line; shrinks the gap only if the chat has so
    // many prompts that the strip would not fit the viewport.
    const scRect = el.getBoundingClientRect()
    const tops: number[] = []
    const bottoms: number[] = []
    for (const p of list) {
      const node = el.querySelector(`[data-msg-id="${CSS.escape(p.id)}"]`) as HTMLElement | null
      if (!node) {
        tops.push(0)
        bottoms.push(0)
        continue
      }
      const r = node.getBoundingClientRect()
      const top = el.scrollTop + (r.top - scRect.top)
      tops.push(top)
      bottoms.push(top + r.height)
    }
    const maxH = Math.max(48, Math.round(el.clientHeight * 0.72))
    const width = el.clientWidth
    let nextMode: 'bars' | 'dots' | 'hidden' =
      width >= PROMPT_RAIL_BARS_MIN_WIDTH ? 'bars' : width >= PROMPT_RAIL_HIDE_BELOW_WIDTH ? 'dots' : 'hidden'
    const stack =
      nextMode === 'dots'
        ? stackMarks(list.length, maxH, PROMPT_RAIL_DOT_GAP, PROMPT_RAIL_DOT_PAD, PROMPT_RAIL_DOT)
        : stackMarks(list.length, maxH)
    // Even at a 1px gap the marks don't fit the column height → hide the rail.
    if (stack.gap <= 1 && stack.height > maxH) nextMode = 'hidden'
    topsRef.current = tops
    bottomsRef.current = bottoms
    const nextYs = stack.ys
    setMode((prev) => (prev === nextMode ? prev : nextMode))
    setRailH(stack.height)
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
    setHoverIdx(i)
    tipTimerRef.current = setTimeout(() => setTipIndex(i), TOOLTIP_DELAY_MS)
  }
  const leaveLine = () => {
    clearTipTimer()
    setHoverIdx(null)
    setTipIndex(null)
  }
  const leaveRail = () => {
    leaveLine()
    setHot(false)
  }

  /** Index of the line closest to a client Y coordinate inside the rail. */
  const indexAtClientY = useCallback((clientY: number): number => {
    const box = railRef.current?.getBoundingClientRect()
    if (!box || ys.length === 0) return 0
    const y = clientY - box.top
    let best = 0
    let bestDist = Infinity
    for (let i = 0; i < ys.length; i++) {
      const d = Math.abs(ys[i] - y)
      if (d < bestDist) {
        bestDist = d
        best = i
      }
    }
    return best
  }, [ys])

  const scrubTo = useCallback((idx: number, instant: boolean) => {
    const target = promptsRef.current[idx]
    if (!target) return
    if (dragIdxRef.current === idx && !instant) return
    dragIdxRef.current = idx
    setHoverIdx(idx)
    setTipIndex(idx)
    clearTipTimer()
    onJump(target.id, instant ? { instant: true } : undefined)
  }, [clearTipTimer, onJump])

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragIdxRef.current === null) return
    dragIdxRef.current = null
    setDragging(false)
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* capture already released */
    }
    setHoverIdx(null)
    setTipIndex(null)
  }

  if (prompts.length <= 1 || railH === 0 || mode === 'hidden') return null

  const dots = mode === 'dots'
  const barThickness = dots ? PROMPT_RAIL_DOT : 2

  return (
    <div
      className="pointer-events-none absolute inset-y-0 right-0 z-10 flex items-center"
      style={{
        marginRight: dots ? PROMPT_RAIL_DOTS_RIGHT_OFFSET : splitView ? RAIL_RIGHT_OFFSET_SPLIT : RAIL_RIGHT_OFFSET,
      }}
    >
      <div
        ref={railRef}
        role="navigation"
        aria-label="Jump to prompt"
        className="pointer-events-auto relative select-none"
        style={{
          height: railH,
          width: dots ? (hot || dragging ? 14 : 12) : hot || dragging ? 22 : 18,
          transition: 'width 150ms ease',
          touchAction: 'none',
        }}
        onMouseEnter={() => setHot(true)}
        onMouseLeave={() => {
          if (!dragging) leaveRail()
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {
            /* capture unsupported */
          }
          setDragging(true)
          setHot(true)
          dragIdxRef.current = null
          scrubTo(indexAtClientY(e.clientY), true)
        }}
        onPointerMove={(e) => {
          if (dragIdxRef.current === null) return
          const idx = indexAtClientY(e.clientY)
          if (idx !== dragIdxRef.current) scrubTo(idx, true)
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {prompts.map((p, i) => {
          const isActive = i === active
          const w = dots ? railDotSize(i, active, hoverIdx) : railMarkWidth(i, active, hoverIdx)
          const dist = hoverIdx === null ? 99 : Math.abs(i - hoverIdx)
          const opacity = isActive || dist === 0 ? 1 : dist === 1 ? 0.8 : dist === 2 ? 0.68 : hot ? 0.62 : 0.55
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
                if (dragging) return
                leaveLine()
                onJump(p.id)
              }}
            >
              <span
                aria-hidden="true"
                className={cn('block rounded-full', isActive ? 'bg-[var(--bone-100)]' : 'bg-[var(--bone-60)]')}
                style={{ width: w, height: barThickness, opacity, transition: 'width 140ms ease, opacity 140ms ease' }}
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
