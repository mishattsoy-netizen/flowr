'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { findMatches } from '@/lib/chat/search'

const FIND_ALL = 'chat-find'
const FIND_CURRENT = 'chat-find-current'

interface HighlightRegistry {
  set: (name: string, highlight: unknown) => void
  delete: (name: string) => void
}
interface HighlightCtor {
  new (...ranges: Range[]): unknown
}

function registry(): { css: HighlightRegistry; make: HighlightCtor } | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { CSS?: { highlights?: HighlightRegistry }; Highlight?: HighlightCtor }
  if (!w.CSS?.highlights || typeof w.Highlight !== 'function') return null
  return { css: w.CSS.highlights, make: w.Highlight }
}

function clearHighlights() {
  const r = registry()
  if (!r) return
  r.css.delete(FIND_ALL)
  r.css.delete(FIND_CURRENT)
}

/** Walk the message DOM's text nodes and build a Range per case-insensitive match. */
function collectRanges(root: HTMLElement, query: string): Range[] {
  if (!query.trim()) return []
  const ranges: Range[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (!parent) return NodeFilter.FILTER_REJECT
      if (parent.closest('button, input, textarea, select, script, style')) return NodeFilter.FILTER_REJECT
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    },
  })
  let node: Node | null
  while ((node = walker.nextNode())) {
    const text = node.nodeValue ?? ''
    for (const m of findMatches(text, query)) {
      const range = document.createRange()
      range.setStart(node, m.start)
      range.setEnd(node, m.end)
      ranges.push(range)
    }
  }
  return ranges
}

interface UseChatSearchOptions {
  active: boolean
  query: string
  /** Re-scan trigger when the conversation content changes. */
  messages: unknown[]
  contentRef: React.RefObject<HTMLElement | null>
  scrollerRef: React.RefObject<HTMLElement | null>
}

export interface ChatSearchState {
  count: number
  /** 0-based index of the current match, -1 when there are none. */
  current: number
  next: () => void
  prev: () => void
}

/**
 * In-chat search using the CSS Custom Highlight API (no DOM mutation, so React re-renders and
 * streaming can't fight with it): every match is highlighted, the current one is stronger and
 * scrolled into the middle of the viewport.
 */
export function useChatSearch({ active, query, messages, contentRef, scrollerRef }: UseChatSearchOptions): ChatSearchState {
  const [count, setCount] = useState(0)
  const [current, setCurrent] = useState(-1)
  const rangesRef = useRef<Range[]>([])
  const currentRef = useRef(-1)

  const scrollToRange = useCallback(
    (range: Range | undefined) => {
      const el = scrollerRef.current
      if (!el || !range) return
      const rect = range.getBoundingClientRect()
      const scRect = el.getBoundingClientRect()
      const target = Math.max(0, el.scrollTop + (rect.top - scRect.top) - el.clientHeight * 0.4)
      el.scrollTo({ top: target, behavior: 'smooth' })
    },
    [scrollerRef],
  )

  const paint = useCallback((idx: number) => {
    const r = registry()
    if (!r) return
    const ranges = rangesRef.current
    if (ranges.length === 0) {
      r.css.delete(FIND_ALL)
      r.css.delete(FIND_CURRENT)
      return
    }
    r.css.set(FIND_ALL, new r.make(...ranges))
    const cur = ranges[idx]
    if (cur) r.css.set(FIND_CURRENT, new r.make(cur))
    else r.css.delete(FIND_CURRENT)
  }, [])

  const commit = useCallback(
    (idx: number, scroll: boolean) => {
      currentRef.current = idx
      setCurrent(idx)
      paint(idx)
      if (scroll) scrollToRange(rangesRef.current[idx])
    },
    [paint, scrollToRange],
  )

  const rescan = useCallback(() => {
    const root = contentRef.current
    if (!active || !query.trim() || !root) {
      rangesRef.current = []
      setCount(0)
      commit(-1, false)
      return
    }
    const ranges = collectRanges(root, query)
    rangesRef.current = ranges
    setCount(ranges.length)
    commit(ranges.length ? 0 : -1, false)
  }, [active, query, contentRef, commit])

  // Debounced re-scan on query / message changes while open.
  useEffect(() => {
    if (!active) return
    const t = window.setTimeout(rescan, 80)
    return () => window.clearTimeout(t)
  }, [active, query, messages, rescan])

  // Clear highlights when search closes or the component unmounts.
  useEffect(() => {
    if (active) return
    rangesRef.current = []
    setCount(0)
    setCurrent(-1)
    currentRef.current = -1
    clearHighlights()
  }, [active])
  useEffect(() => () => clearHighlights(), [])

  const goto = useCallback(
    (idx: number) => {
      const n = rangesRef.current.length
      if (n === 0) return
      const i = ((idx % n) + n) % n
      commit(i, true)
    },
    [commit],
  )
  const next = useCallback(() => goto(currentRef.current + 1), [goto])
  const prev = useCallback(() => goto(currentRef.current - 1), [goto])

  return { count, current, next, prev }
}
