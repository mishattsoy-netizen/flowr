import type { ViewContext } from './viewContext'

/** Latest workspace descriptor per chat (set by the chat route on every app turn). */
const g = globalThis as unknown as { __flowrViewByChat?: Map<string, ViewContext | null> }
function store(): Map<string, ViewContext | null> {
  if (!g.__flowrViewByChat) g.__flowrViewByChat = new Map()
  return g.__flowrViewByChat
}

export function setChatViewContext(chatId: string | null | undefined, ctx: ViewContext | null | undefined): void {
  if (!chatId) return
  if (ctx && ctx.kind) store().set(chatId, ctx)
  else store().delete(chatId)
}

export function getChatViewContext(chatId: string | null | undefined): ViewContext | null {
  if (!chatId) return null
  return store().get(chatId) ?? null
}
