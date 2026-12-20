import type { ChatMessage } from './models/types'

/**
 * Context budget helpers — design: docs/agent-loop.md §4.8 + §7b.
 * Pure functions: estimate tokens, prune old tool output in a fixed order,
 * find the split point for summary compression. Nothing here mutates input.
 */

/** Rough chars-per-token for mixed English/code/markdown text. */
const CHARS_PER_TOKEN = 4
/** Tool results at indexes within this distance from the end are "recent". */
export const RECENT_WINDOW = 6
/** Old assistant tool-call arguments are shortened to this many chars. */
export const OLD_ARGS_MAX = 200
export const HARD_TRIM_HEAD = 1200
export const HARD_TRIM_TAIL = 400
const HARD_TRIM_MARKER = '\n… [trimmed to fit the context window] …\n'

export function messageChars(m: ChatMessage): number {
  let n = (m.role?.length ?? 0) + (m.content?.length ?? 0) + (m.name?.length ?? 0) + 8
  if (m.tool_calls) {
    for (const tc of m.tool_calls) n += tc.id.length + tc.function.name.length + tc.function.arguments.length + 16
  }
  return n
}

export function estimateTokens(messages: ChatMessage[]): number {
  let chars = 0
  for (const m of messages) chars += messageChars(m)
  return Math.ceil(chars / CHARS_PER_TOKEN)
}

/** Token count at which auto-compression kicks in (floor of window × share). */
export function compressThresholdTokens(contextWindow: number, autoCompressAt: number): number {
  return Math.floor(contextWindow * autoCompressAt)
}

export function isOverCompressThreshold(tokens: number, contextWindow: number, autoCompressAt: number): boolean {
  return tokens >= compressThresholdTokens(contextWindow, autoCompressAt)
}

/** Indexes that pruning must never touch: system, the current prompt, the latest round. */
function protectedIndexes(messages: ChatMessage[]): Set<number> {
  const set = new Set<number>()
  for (let i = 0; i < messages.length; i++) if (messages[i].role === 'system') set.add(i)
  let lastUser = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') {
      lastUser = i
      break
    }
  }
  if (lastUser >= 0) set.add(lastUser)
  let roundStart = messages.length
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'assistant' && messages[i].tool_calls?.length) {
      roundStart = i
      break
    }
  }
  for (let i = roundStart; i < messages.length; i++) set.add(i)
  return set
}

export interface PruneResult {
  messages: ChatMessage[]
  pruned: boolean
  tokensBefore: number
  tokensAfter: number
}

function cloneMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) => ({
    ...m,
    ...(m.tool_calls
      ? { tool_calls: m.tool_calls.map((tc) => ({ ...tc, function: { ...tc.function } })) }
      : {}),
  }))
}

function truncateMiddle(text: string): string {
  if (text.length <= HARD_TRIM_HEAD + HARD_TRIM_TAIL + 100) return text
  return `${text.slice(0, HARD_TRIM_HEAD)}${HARD_TRIM_MARKER}${text.slice(-HARD_TRIM_TAIL)}`
}

/** Oldest droppable range: a complete tool round, else a plain old message. */
function findDroppableRange(messages: ChatMessage[]): [number, number] | null {
  const prot = protectedIndexes(messages)
  for (let i = 0; i < messages.length; i++) {
    if (prot.has(i)) continue
    const m = messages[i]
    if (m.role === 'assistant' && m.tool_calls?.length) {
      let j = i + 1
      while (j < messages.length && messages[j].role === 'tool') j++
      let anyProtected = false
      for (let k = i; k < j; k++) if (prot.has(k)) anyProtected = true
      if (!anyProtected && j > i + 1) return [i, j]
    }
  }
  for (let i = 0; i < messages.length; i++) {
    if (prot.has(i)) continue
    const m = messages[i]
    if (m.role === 'user' || m.role === 'assistant') return [i, i + 1]
  }
  return null
}

/**
 * Prune `messages` so `estimateTokens` fits `limitTokens` (or as close as
 * possible). Fixed order (design §4.8):
 *  1. older duplicates of an identical tool result → stub (newest kept);
 *  2. tool results older than the last RECENT_WINDOW messages → one-line stub;
 *  3. old assistant tool-call arguments shortened to OLD_ARGS_MAX;
 *  4. oldest complete tool rounds (then plain old messages) dropped;
 *  5. last resort — tool results / old contents hard-trimmed (head+tail marker);
 *  6. last resort — only system messages + the current prompt remain.
 * Never touched in 1–5: system messages, the current prompt (last user
 * message), the latest round. Input is not mutated.
 */
export function pruneMessages(messages: ChatMessage[], limitTokens: number): PruneResult {
  const tokensBefore = estimateTokens(messages)
  if (tokensBefore <= limitTokens) {
    return { messages, pruned: false, tokensBefore, tokensAfter: tokensBefore }
  }

  let out = cloneMessages(messages)
  let changed = false
  const recentStart = out.length - RECENT_WINDOW

  // 1. duplicate tool results — keep the newest, stub older ones
  {
    const prot = protectedIndexes(out)
    const seen = new Set<string>()
    for (let i = out.length - 1; i >= 0; i--) {
      const m = out[i]
      if (m.role !== 'tool') continue
      const key = `${m.name ?? ''}\u0000${m.content}`
      if (seen.has(key) && !prot.has(i)) {
        out[i] = { ...m, content: `[Duplicate of an earlier ${m.name ?? 'tool'} result — omitted]` }
        changed = true
      } else {
        seen.add(key)
      }
    }
  }

  // 2. old tool results → one-line stub
  {
    const prot = protectedIndexes(out)
    for (let i = 0; i < recentStart && i < out.length; i++) {
      if (prot.has(i)) continue
      const m = out[i]
      if (m.role !== 'tool') continue
      if (m.content.startsWith('[Earlier ') || m.content.startsWith('[Duplicate')) continue
      out[i] = { ...m, content: `[Earlier ${m.name ?? 'tool'} result omitted (${m.content.length} chars) — not saved]` }
      changed = true
    }
  }

  // 3. old assistant tool-call arguments → shortened
  {
    const prot = protectedIndexes(out)
    for (let i = 0; i < recentStart && i < out.length; i++) {
      if (prot.has(i)) continue
      const m = out[i]
      if (m.role !== 'assistant' || !m.tool_calls?.length) continue
      let touched = false
      const toolCalls = m.tool_calls.map((tc) => {
        if (tc.function.arguments.length <= OLD_ARGS_MAX) return tc
        touched = true
        return { ...tc, function: { ...tc.function, arguments: `${tc.function.arguments.slice(0, OLD_ARGS_MAX)}… [shortened]` } }
      })
      if (touched) {
        out[i] = { ...m, tool_calls: toolCalls }
        changed = true
      }
    }
  }

  let tokens = estimateTokens(out)

  // 4. drop the oldest complete tool rounds, then plain old messages
  while (tokens > limitTokens) {
    const range = findDroppableRange(out)
    if (!range) break
    const [start, end] = range
    out = out.slice(0, start).concat(out.slice(end))
    changed = true
    tokens = estimateTokens(out)
  }

  // 5a. hard-trim remaining large tool results (largest first, latest round included)
  if (tokens > limitTokens) {
    const big = out
      .map((m, i) => ({ m, i }))
      .filter((x) => x.m.role === 'tool' && x.m.content.length > HARD_TRIM_HEAD + HARD_TRIM_TAIL + 100)
      .sort((a, b) => b.m.content.length - a.m.content.length)
    for (const { i } of big) {
      if (tokens <= limitTokens) break
      out[i] = { ...out[i], content: truncateMiddle(out[i].content) }
      changed = true
      tokens = estimateTokens(out)
    }
  }

  // 5b. hard-trim other non-protected oversized contents
  if (tokens > limitTokens) {
    const prot = protectedIndexes(out)
    for (let i = 0; i < out.length && tokens > limitTokens; i++) {
      if (prot.has(i)) continue
      const m = out[i]
      if (m.role === 'system') continue
      if (m.content.length <= HARD_TRIM_HEAD + HARD_TRIM_TAIL + 100) continue
      out[i] = { ...m, content: truncateMiddle(m.content) }
      changed = true
      tokens = estimateTokens(out)
    }
  }

  // 6. last resort: system messages + the current prompt only
  if (tokens > limitTokens) {
    let lastUser = -1
    for (let i = out.length - 1; i >= 0; i--) {
      if (out[i].role === 'user') {
        lastUser = i
        break
      }
    }
    const kept = out.filter((m, i) => m.role === 'system' || i === lastUser)
    if (kept.length < out.length) {
      out = kept
      changed = true
      tokens = estimateTokens(out)
    }
  }

  return { messages: out, pruned: changed, tokensBefore, tokensAfter: tokens }
}

/**
 * Split point for summary compression: everything in [1, split) is summarised,
 * `messages.slice(split)` is kept (the last 2 rounds). When the current prompt
 * (last user message) falls inside the covered range, the caller must re-add it
 * to the kept tail — see lastUserMessageIndex(). Returns 1 when there is
 * nothing worth compressing.
 */
export function compressionSplitIndex(messages: ChatMessage[]): number {
  let i = messages.length
  let rounds = 0
  while (i > 1 && rounds < 2) {
    let start = i - 1
    const last = messages[start]
    if (last.role === 'tool') {
      // tool results belong with the assistant tool-calls message before them
      while (start > 1 && messages[start].role === 'tool') start--
      if (start >= 1 && messages[start].role === 'assistant') {
        /* keep assistant + its tool results as one round */
      } else {
        start = i - 1
      }
    }
    i = start
    rounds++
  }
  return Math.max(1, i)
}

/** Index of the latest user message (the current prompt), or -1. */
export function lastUserMessageIndex(messages: ChatMessage[]): number {
  for (let k = messages.length - 1; k >= 0; k--) {
    if (messages[k].role === 'user') return k
  }
  return -1
}
