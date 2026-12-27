'use client'

import type { ViewContext } from '@/lib/agent/viewContext'

/**
 * "Ask AI about this board" (S8.3): the pill switches the app to the chat entity, which makes
 * `currentViewContext()` report `chat` — the canvas the user asked about would be lost. While
 * that context is set, a view that is chat/missing is replaced by the canvas so the agent
 * knows "this board" without the user explaining it.
 */

export interface AskCanvasContext {
  id: string
  title: string
  path?: string
}

let askCanvas: AskCanvasContext | null = null

export function setAskCanvasContext(ctx: AskCanvasContext | null): void {
  askCanvas = ctx
}

export function getAskCanvasContext(): AskCanvasContext | null {
  return askCanvas
}

export function clearAskCanvasContext(): void {
  askCanvas = null
}

/** Resolve the send-time view: a real non-chat view wins; otherwise fall back to the asked canvas. */
export function applyAskCanvasView(view: ViewContext | null | undefined): ViewContext | null {
  if (view && view.kind && view.kind !== 'chat') return view ?? null
  if (!askCanvas) return view ?? null
  return {
    kind: 'canvas',
    id: askCanvas.id,
    title: askCanvas.title,
    ...(askCanvas.path ? { path: askCanvas.path } : {}),
    mode: view?.mode ?? 'single',
  } as ViewContext
}
