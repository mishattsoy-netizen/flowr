'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/react'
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

interface NoteOutlineRailProps {
  scroller: HTMLElement | null
  title: string
  editor: Editor | null
  /** Split view (another column beside the note): bar strip sits closer to the edge (30px vs 40px). */
  splitView?: boolean
  /**
   * Pin the rail to the scroller's viewport (split columns scroll the whole editor root, so an
   * absolutely-positioned rail scrolls away with the note). Portaled to body + fixed to the
   * column scroller's rect, like the chat prompt rail.
   */
  pinned?: boolean
}

interface OutlineItem {
  kind: 'title' | 'heading'
  label: string
  node: HTMLElement
}

const TOOLTIP_DELAY_MS = 350
const LINE_HIT_HEIGHT = 7
const RAIL_RIGHT_OFFSET = 40
const RAIL_RIGHT_OFFSET_SPLIT = 30
/** Reading line below the viewport top used for the active title/heading. */
const ACTIVE_LINE = 72

/**
 * Right-side mini-map of the note's title + headings, matching the chat prompt rail:
 * proportional bars (or dots on narrow panes), hover expansion, drag scrubbing and
 * delayed tooltips. Click / drag scrolls the note to that title or heading.
 */
export function NoteOutlineRail({ scroller, title, editor, splitView = false, pinned = false }: NoteOutlineRailProps) {
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null)
  useEffect(() => {
    if (!pinned || !scroller) {
      setBox(null)
      return
    }
    const measure = () => {
      const r = scroller.getBoundingClientRect()
      setBox((prev) =>
        prev && prev.top === r.top && prev.left === r.left && prev.width === r.width && prev.height === r.height
          ? prev
          : { top: r.top, left: r.left, width: r.width, height: r.height },
      )
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(scroller)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [pinned, scroller])

  const [railH, setRailH] = useState(0)
  const [ys, setYs] = useState<number[]>([])
  const [labels, setLabels] = useState<string[]>([])
  const [mode, setMode] = useState<'bars' | 'dots' | 'hidden'>('bars')
  const [active, setActive] = useState(0)
  const [hot, setHot] = useState(false)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const [tipIndex, setTipIndex] = useState<number | null>(null)
  const tipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const dragIdxRef = useRef<number | null>(null)
  const [dragging, setDragging] = useState(false)
  const itemsRef = useRef<OutlineItem[]>([])
  const topsRef = useRef<number[]>([])
  const titleRef = useRef(title)
  titleRef.current = title

  const syncActive = useCallback(
    (el: HTMLElement) => {
      const tops = topsRef.current
      if (tops.length === 0) return
      const gap = el.scrollHeight - el.scrollTop - el.clientHeight
      const idx = gap < 40 ? tops.length - 1 : promptAtScroll(tops, el.scrollTop + ACTIVE_LINE)
      if (idx < 0) return
      setActive((a) => (a === idx ? a : idx))
    },
    [],
  )

  const measure = useCallback(() => {
    const el = scroller
    if (!el) return
    const items: OutlineItem[] = []
    const titleNode = el.querySelector('textarea[aria-label="Note title"]') as HTMLElement | null
    if (titleNode) {
      items.push({ kind: 'title', label: titleRef.current.trim() || 'Untitled', node: titleNode })
    }
    const headingRows = el.querySelectorAll<HTMLElement>('.flowr-heading-row')
    headingRows.forEach((row) => {
      const content = row.querySelector<HTMLElement>('.flowr-heading-content')
      const text = (content?.textContent || '').replace(/\s+/g, ' ').trim()
      if (!text) return
      items.push({ kind: 'heading', label: text, node: row })
    })
    if (items.length === 0) {
      itemsRef.current = []
      topsRef.current = []
      setYs([])
      setLabels([])
      setRailH(0)
      return
    }
    const scRect = el.getBoundingClientRect()
    const tops: number[] = []
    for (const item of items) {
      const r = item.node.getBoundingClientRect()
      tops.push(el.scrollTop + (r.top - scRect.top))
    }
    const maxH = Math.max(48, Math.round(el.clientHeight * 0.72))
    const width = el.clientWidth
    let nextMode: 'bars' | 'dots' | 'hidden' =
      width >= PROMPT_RAIL_BARS_MIN_WIDTH ? 'bars' : width >= PROMPT_RAIL_HIDE_BELOW_WIDTH ? 'dots' : 'hidden'
    const stack =
      nextMode === 'dots'
        ? stackMarks(items.length, maxH, PROMPT_RAIL_DOT_GAP, PROMPT_RAIL_DOT_PAD, PROMPT_RAIL_DOT)
        : stackMarks(items.length, maxH)
    if (stack.gap <= 1 && stack.height > maxH) nextMode = 'hidden'
    itemsRef.current = items
    topsRef.current = tops
    const nextYs = stack.ys
    const nextLabels = items.map((item) => item.label)
    setMode((prev) => (prev === nextMode ? prev : nextMode))
    setRailH(stack.height)
    setYs((prev) =>
      prev.length === nextYs.length && prev.every((v, i) => Math.abs(v - nextYs[i]) < 0.5) ? prev : nextYs,
    )
    setLabels((prev) => (prev.length === nextLabels.length && prev.every((v, i) => v === nextLabels[i]) ? prev : nextLabels))
    syncActive(el)
  }, [scroller, syncActive])

  // Measure on note/title content changes, resize and late layout.
  useEffect(() => {
    const el = scroller
    if (!el) return
    let raf: number | null = null
    const schedule = () => {
      if (raf != null) window.clearTimeout(raf)
      raf = window.setTimeout(() => {
        raf = null
        measure()
      }, 0)
    }
    schedule()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    ro?.observe(el)
    const content = el.firstElementChild
    if (content) ro?.observe(content)
    // Headings/editor content may mount after the first effect pass (Tiptap ready, restored note).
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(schedule) : null
    mo?.observe(el, { childList: true, subtree: true, characterData: true })
    window.addEventListener('resize', schedule)
    editor?.on('update', schedule)
    const late = window.setTimeout(schedule, 350)

    // Active heading follows the scroll position.
    const onScroll = () => {
      syncActive(el)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      if (raf != null) window.clearTimeout(raf)
      ro?.disconnect()
      mo?.disconnect()
      window.removeEventListener('resize', schedule)
      editor?.off('update', schedule)
      el.removeEventListener('scroll', onScroll)
      window.clearTimeout(late)
    }
  }, [measure, scroller, editor, title, splitView, syncActive])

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

  const indexAtClientY = useCallback(
    (clientY: number): number => {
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
    },
    [ys],
  )

  const jumpTo = useCallback(
    (idx: number, instant: boolean) => {
      const el = scroller
      const item = itemsRef.current[idx]
      if (!el || !item) return
      const scRect = el.getBoundingClientRect()
      const r = item.node.getBoundingClientRect()
      const inset = item.kind === 'title' ? 24 : ACTIVE_LINE
      const top = Math.max(0, el.scrollTop + (r.top - scRect.top) - inset)
      el.scrollTo({ top, behavior: instant ? 'auto' : 'smooth' })
    },
    [scroller],
  )

  const scrubTo = useCallback(
    (idx: number, instant: boolean) => {
      if (!itemsRef.current[idx]) return
      if (dragIdxRef.current === idx && !instant) return
      dragIdxRef.current = idx
      setHoverIdx(idx)
      setTipIndex(idx)
      clearTipTimer()
      jumpTo(idx, instant)
    },
    [clearTipTimer, jumpTo],
  )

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

  if (labels.length <= 1 || railH === 0 || mode === 'hidden') return null

  const dots = mode === 'dots'
  const barThickness = dots ? PROMPT_RAIL_DOT : 2

  const rightOffset = dots ? PROMPT_RAIL_DOTS_RIGHT_OFFSET : splitView ? RAIL_RIGHT_OFFSET_SPLIT : RAIL_RIGHT_OFFSET
  const rail = (
    <div
      className={
        pinned && box
          ? 'pointer-events-none fixed z-20 flex items-center justify-end'
          : 'pointer-events-none absolute inset-y-0 right-0 z-10 flex items-center'
      }
      style={
        pinned && box
          ? { top: box.top, left: box.left, width: box.width, height: box.height, paddingRight: rightOffset }
          : { marginRight: rightOffset }
      }
    >
      <div
        ref={railRef}
        role="navigation"
        aria-label="Jump to heading"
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
        {ys.map((y, i) => {
          const isActive = i === active
          const w = dots ? railDotSize(i, active, hoverIdx) : railMarkWidth(i, active, hoverIdx)
          const dist = hoverIdx === null ? 99 : Math.abs(i - hoverIdx)
          const opacity = isActive || dist === 0 ? 1 : dist === 1 ? 0.8 : dist === 2 ? 0.68 : hot ? 0.62 : 0.55
          const item = itemsRef.current[i]
          return (
            <button
              key={`${item?.kind ?? 'mark'}-${i}`}
              type="button"
              aria-label={item?.kind === 'title' ? 'Jump to title' : `Jump to heading ${i}`}
              aria-current={isActive ? 'true' : undefined}
              className="absolute right-0 flex w-full items-center justify-end pr-[1px]"
              style={{ top: y, height: LINE_HIT_HEIGHT, transform: 'translateY(-50%)' }}
              onMouseEnter={() => hoverLine(i)}
              onMouseLeave={leaveLine}
              onClick={() => {
                if (dragging) return
                leaveLine()
                jumpTo(i, false)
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
        {tipIndex !== null && ys[tipIndex] !== undefined && labels[tipIndex] ? (
          <div
            role="tooltip"
            className="pointer-events-none absolute right-full mr-2.5 w-max max-w-[260px] -translate-y-1/2 rounded-[10px] border border-[var(--bone-12)] bg-[var(--surface-nested)] px-2.5 py-2 text-[12.5px] leading-[1.45] text-[var(--bone-90)]"
            style={{ top: ys[tipIndex] }}
          >
            <span className="line-clamp-3 break-words">
              {promptTooltipText(labels[tipIndex], PROMPT_TOOLTIP_MAX_CHARS)}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  )
  // Split columns scroll the whole editor root: portal the rail and pin it to the column viewport.
  if (pinned && box && typeof document !== 'undefined') {
    return createPortal(rail, document.body)
  }
  return rail
}
