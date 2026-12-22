/** Per-chat "last seen at the bottom" bookkeeping for the "New since you left" divider (5k.5). */

const KEY_PREFIX = 'flowr.chatSeen.'

export interface SeenMessage {
  role: string
  at?: number
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function readChatSeen(chatId: string): number | null {
  const raw = storage()?.getItem(KEY_PREFIX + chatId)
  if (!raw) return null
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : null
}

export function writeChatSeen(chatId: string, at: number = Date.now()): void {
  try {
    storage()?.setItem(KEY_PREFIX + chatId, String(Math.round(at)))
  } catch {
    /* storage unavailable */
  }
}

/**
 * Index of the first message to put the "New since you left" divider above, or -1 for none.
 * Primary: the first message whose persisted timestamp (`at`) is newer than the last time the chat
 * was watched at the bottom. Fallback for chats without timestamps: above the last assistant
 * message when the session was flagged unread while away.
 */
export function findNewSinceIndex(
  messages: SeenMessage[],
  lastSeen: number | null,
  fallbackUnread: boolean = false,
): number {
  if (messages.length === 0) return -1
  if (lastSeen !== null) {
    for (let i = 0; i < messages.length; i++) {
      const at = messages[i].at
      if (typeof at === 'number' && at > lastSeen) return i
    }
  }
  if (fallbackUnread) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return i
    }
  }
  return -1
}
