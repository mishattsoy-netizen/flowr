/** Pure "new content below while scrolled up" bookkeeping for the chat new-message notice. */

export interface UnreadMessage {
  id: string
  role: string
  content: string
  reasoning?: string
  error?: string | null
  streaming?: boolean
}

export interface SeenSnapshot {
  /** Last message id when the bottom was last watched. */
  id: string | null
  /** Its index in the list at that time (fallback when ids change, e.g. reload from disk). */
  index: number
  /** Signature of its visible payload at that time. */
  sig: string
}

export interface UnreadResult {
  /** Finished assistant replies that appeared while the user was scrolled up. */
  count: number
  /** True while an unseen reply is still streaming/working. */
  streaming: boolean
}

export function msgSig(m: UnreadMessage): string {
  return `${m.id}|${m.content.length}|${(m.reasoning ?? '').length}|${m.error ? 'e' : ''}|${m.streaming ? 's' : ''}`
}

export function seenSnapshot(messages: UnreadMessage[]): SeenSnapshot {
  const last = messages[messages.length - 1]
  return { id: last?.id ?? null, index: messages.length - 1, sig: last ? msgSig(last) : '' }
}

export function computeUnread(messages: UnreadMessage[], seen: SeenSnapshot | null): UnreadResult {
  const none: UnreadResult = { count: 0, streaming: false }
  if (!seen || seen.id === null || messages.length === 0) return none

  let seenIdx = messages.findIndex((m) => m.id === seen.id)
  let sameMessage = seenIdx >= 0
  if (seenIdx < 0) {
    // The list was replaced (e.g. optimistic ids swapped for the persisted ones): fall back to position.
    seenIdx = Math.min(seen.index, messages.length - 1)
    sameMessage = false
  }

  let count = 0
  let streaming = false
  for (const m of messages.slice(seenIdx + 1)) {
    if (m.role !== 'assistant') continue
    if (m.streaming) streaming = true
    else if (m.content.trim() || m.error) count += 1
  }

  // The message the user was watching may be the one that grew / finished / errored.
  const tail = messages[seenIdx]
  if (sameMessage && tail && tail.role === 'assistant') {
    const sig = msgSig(tail)
    if (sig !== seen.sig) {
      if (tail.streaming) streaming = true
      else if (tail.content.trim() || tail.error) count += 1
    }
  }
  return { count, streaming }
}
