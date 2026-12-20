import type { ChatMessage } from './models/types'
import type { VaultRepo } from '@/lib/vault/repo'

/**
 * Markdown chat transcripts (docs/agent-loop.md §7 / §7b).
 * A chat file looks like:
 *
 *   ---
 *   id: k_1a2b3c4d
 *   title: Review trading notes
 *   model: LM Studio · qwen/qwen3.5-9b
 *   summary: …            (only after /compress or auto-compress)
 *   summary_covers: 14
 *   ---
 *   <!-- flowr:summary-end -->
 *   ## User
 *
 *   create a task…
 *
 *   ## Flowr
 *
 *   Done — created tasks/review-trading-notes.md.
 *
 *   <!-- tool: create_task {"title":"…"} → ok -->
 */

export const SUMMARY_END_MARKER = '<!-- flowr:summary-end -->'
/** Rounds kept verbatim when compressing: 2 rounds = 4 turns (user+assistant pairs). */
export const KEEP_RECENT_TURNS = 4

export interface TranscriptTurn {
  role: 'user' | 'assistant'
  content: string
  /** Tool log lines like `create_task {"title":"x"} → ok`. */
  tools: string[]
}

const TOOL_COMMENT_RE = /^<!--\s*tool:\s*(.*?)\s*-->$/
const COMMENT_RE = /^<!--.*-->$/

/** Parse the markdown body back into turns (comments other than tool logs are ignored). */
export function parseChatTurns(body: string): TranscriptTurn[] {
  const turns: TranscriptTurn[] = []
  let cur: TranscriptTurn | null = null

  const flush = () => {
    if (!cur) return
    const content = cur.content.trim()
    if (content || cur.tools.length) turns.push({ ...cur, content })
    cur = null
  }

  for (const rawLine of body.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trimEnd()
    const trimmed = line.trim()
    if (trimmed === '## User') {
      flush()
      cur = { role: 'user', content: '', tools: [] }
      continue
    }
    if (trimmed === '## Flowr') {
      flush()
      cur = { role: 'assistant', content: '', tools: [] }
      continue
    }
    if (!cur) continue
    const tool = TOOL_COMMENT_RE.exec(trimmed)
    if (tool) {
      cur.tools.push(tool[1])
      continue
    }
    if (COMMENT_RE.test(trimmed)) continue
    cur.content += `${line}\n`
  }
  flush()
  return turns
}

/** `name {args} → ok|error` (args trimmed when huge). */
export function formatToolLog(name: string, args: unknown, ok: boolean): string {
  let a: string
  try {
    a = JSON.stringify(args ?? {}) ?? '{}'
  } catch {
    a = '{}'
  }
  if (a.length > 160) a = `${a.slice(0, 159)}…`
  return `${name} ${a} → ${ok ? 'ok' : 'error'}`
}

/** Rounds to compress vs keep verbatim when a chat is compressed. */
export function compressibleTurns(turns: TranscriptTurn[]): { covered: TranscriptTurn[]; kept: TranscriptTurn[] } {
  const cut = Math.max(0, turns.length - KEEP_RECENT_TURNS)
  return { covered: turns.slice(0, cut), kept: turns.slice(cut) }
}

function renderTurns(turns: TranscriptTurn[]): string {
  return turns
    .map((t) => {
      const tools = t.tools.length ? `\n\nTools used: ${t.tools.join('; ')}` : ''
      return `### ${t.role === 'user' ? 'User' : 'Flowr'}\n\n${t.content}${tools}`
    })
    .join('\n\n')
}

/** Messages for the summariser: the previous summary (when any) + the newly covered turns. */
export function buildCompressPrompt(input: {
  existingSummary?: string | null
  existingCovers?: number
  covered: TranscriptTurn[]
  limitTokens: number
}): ChatMessage[] {
  const covers = Math.max(0, Math.trunc(input.existingCovers ?? 0))
  const fresh = covers > 0 ? input.covered.slice(covers) : input.covered
  const parts: string[] = []
  if (input.existingSummary?.trim()) {
    parts.push(`Earlier summary (it already covers the first ${covers} messages):\n\n${input.existingSummary.trim()}`)
  }
  parts.push(`New messages to fold into the summary:\n\n${renderTurns(fresh)}`)
  const chars = Math.max(400, input.limitTokens * 4)
  return [
    {
      role: 'system',
      content: `You compress conversations for an assistant's long-term memory. Write plain markdown with no preamble and no code fences. Keep: decisions, open questions, file paths touched, task state, user preferences and constraints. Drop: greetings, filler, repeated tool output. Length: at most about ${chars} characters. Output only the summary.`,
    },
    { role: 'user', content: parts.join('\n\n') },
  ]
}

/** History messages for the next turn: [summary-as-context?] + turns after the covered prefix. */
export function buildChatHistory(
  chat: { body: string; summary?: string | null; summary_covers?: number | null },
  limit = 30,
): ChatMessage[] {
  const turns = parseChatTurns(chat.body)
  const summary = chat.summary?.trim()
  const covers = summary
    ? Math.max(0, Math.min(turns.length, Math.trunc(chat.summary_covers ?? 0)))
    : 0
  const tail = turns.slice(covers).map((t) => ({ role: t.role, content: t.content }) as ChatMessage)
  const lim = Math.max(0, Math.trunc(limit))
  const kept = lim > 0 && tail.length > lim ? tail.slice(tail.length - lim) : tail
  const out: ChatMessage[] = []
  if (summary) out.push({ role: 'user', content: `[Summary of the earlier conversation]\n\n${summary}` })
  return [...out, ...kept]
}

export { CHAT_SUMMARY_MARKER } from '@/lib/vault/repo'
export type { VaultRepo }
