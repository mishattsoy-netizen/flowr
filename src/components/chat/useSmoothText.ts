'use client'

import { useEffect, useReducer } from 'react'

type Entry = {
  pos: number
  cut: number
  target: string
  streaming: boolean
  lastAt: number
  /** Pre-roll: hold the first reveal until enough text is queued (or the wait cap elapses). */
  started: boolean
  firstTargetAt: number
  listeners: Set<() => void>
}

const PREROLL_CHARS = 28
const PREROLL_MAX_MS = 450

const entries = new Map<string, Entry>()
let ticker: ReturnType<typeof setInterval> | null = null

function speedFor(backlog: number, targetLen: number, pos: number, streaming: boolean): number {
  void targetLen
  // Smooth acceleration: starts calm (~50 cps) and gains speed continuously with revealed distance,
  // easing toward ~215 cps — no target-size jumps, no abrupt step.
  const base = 50 + 165 * (1 - Math.exp(-pos / 260)) + Math.min(26, backlog * 0.07)
  return streaming ? base : Math.min(520, Math.max(base * 1.35, backlog / 1.8))
}

/** Reveal on a whole-word boundary so newly appearing words can fade in without re-fading old text. */
function cutFor(target: string, pos: number): number {
  const len = target.length
  if (pos >= len) return len
  const n = Math.max(0, Math.floor(pos))
  if (n <= 0) return 0
  let cut = n
  while (cut < len && !/\s/.test(target[cut])) cut++
  // Very long tokens (URLs, code) reveal in small chunks instead of popping all at once.
  if (cut - n > 18) cut = n + 6
  return Math.min(len, cut)
}

function notify(e: Entry) {
  for (const listener of e.listeners) listener()
}

function tickAll() {
  const now = performance.now()
  for (const [id, e] of entries) {
    const dt = Math.min(now - e.lastAt, 30_000) / 1000
    e.lastAt = now
    if (e.pos > e.target.length) e.pos = e.target.length
    const backlog = e.target.length - e.pos
    // Pre-roll buffer: let generation get slightly ahead so the reveal starts smooth (not word-by-word
    // stutter). Bounded by time so slow local models never wait long for a buffer.
    if (!e.started) {
      if (e.target.length === 0) {
        e.lastAt = now
        continue
      }
      if (e.firstTargetAt === 0) e.firstTargetAt = now
      const waited = now - e.firstTargetAt
      if (backlog < PREROLL_CHARS && e.streaming && waited < PREROLL_MAX_MS) {
        continue
      }
      e.started = true
    }
    if (backlog > 0) {
      e.pos = Math.min(e.target.length, e.pos + speedFor(backlog, e.target.length, e.pos, e.streaming) * dt)
    }
    const nextCut = cutFor(e.target, e.pos)
    if (nextCut !== e.cut) {
      e.cut = nextCut
      notify(e)
    }
    if (e.pos >= e.target.length && e.listeners.size === 0) entries.delete(id)
  }
  if (entries.size === 0 && ticker) {
    clearInterval(ticker)
    ticker = null
  }
}

function ensureTicker() {
  if (!ticker) ticker = setInterval(tickAll, 36)
}

function adoptEntry(id: string, target: string): Entry | null {
  const head = target.slice(0, 80)
  if (!head) return null
  for (const [oldId, e] of entries) {
    if (e.listeners.size > 0) continue
    const oldHead = e.target.slice(0, 80)
    if (oldHead && (oldHead === head || oldHead.startsWith(head) || head.startsWith(oldHead))) {
      entries.delete(oldId)
      entries.set(id, e)
      return e
    }
  }
  return null
}

function syncEntry(id: string, target: string, streaming: boolean): Entry | null {
  let e = entries.get(id)
  if (!e) {
    const adopted = target ? adoptEntry(id, target) : null
    if (adopted) {
      e = adopted
    } else if (streaming) {
      // No entry yet for a streaming message: whatever text is already there shows immediately
      // (switching chats or re-attaching must not replay the reveal); only new text is revealed.
      e = {
        pos: target.length,
        cut: target.length,
        target,
        streaming: true,
        lastAt: performance.now(),
        started: true,
        firstTargetAt: target.length > 0 ? performance.now() : 0,
        listeners: new Set(),
      }
      entries.set(id, e)
    } else {
      return null
    }
  }
  // Target/content can reset mid-turn (tool-hop commentary → final answer): keep progress consistent.
  if (target.length < e.pos) {
    e.pos = target.length
    e.cut = target.length
  }
  if (target.length === 0) {
    e.started = false
    e.firstTargetAt = 0
  } else if (!e.started && e.firstTargetAt === 0) {
    e.firstTargetAt = performance.now()
  }
  e.target = target
  e.streaming = streaming
  if (!streaming && e.pos >= target.length) {
    entries.delete(id)
    return null
  }
  ensureTicker()
  return e
}

/**
 * Durable streaming text reveal shared across chat switches and background tabs. Progress is
 * advanced from wall-clock time by a module-level ticker (not per-component rAF), so alt-tabbing
 * or switching chats continues the reveal at the same pace; returning mid-reveal resumes instead
 * of dumping the whole answer. History messages always render fully.
 */
export function useSmoothText(id: string, target: string, streaming: boolean): string {
  const [, bump] = useReducer((c: number) => c + 1, 0)
  const entry = syncEntry(id, target, streaming)

  useEffect(() => {
    const e = entries.get(id)
    if (!e) return
    const listener = () => bump()
    e.listeners.add(listener)
    return () => {
      e.listeners.delete(listener)
    }
  }, [id])

  // Streaming may start after mount (empty assistant placeholder); make sure a listener is attached.
  const hasListener = entry && entry.listeners.size === 0 && streaming
  useEffect(() => {
    if (!hasListener) return
    const e = entries.get(id)
    if (!e) return
    const listener = () => bump()
    e.listeners.add(listener)
    return () => {
      e.listeners.delete(listener)
    }
  }, [hasListener, id])

  if (!entry) return target
  const cut = Math.min(entry.cut, target.length)
  return cut >= target.length ? target : target.slice(0, cut)
}
