import type { ChatMessage } from '@/lib/agent/models/types'
import type { AgentErrorInfo } from '@/lib/agent/errors'
import { CARD_DETAIL_MAX_CHARS, formatToolCardComment, isCardPayloadTool, parseToolCardLine, type ToolCardRecord } from '@/lib/chat/toolCards'
import type { AttachmentMeta } from '@/lib/attachments/types'
import { attachmentManifestBlock } from '@/lib/attachments/manifest'
import { formatPlanForContinue, type PlanState } from '@/lib/agent/plan'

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
 *   <!-- tool: {"name":"create_task","ok":true,"args":{…},"detail":"…"} -->
 */

export const SUMMARY_END_MARKER = '<!-- flowr:summary-end -->'
/** Same marker, exported under the name the vault repo uses. */
export const CHAT_SUMMARY_MARKER = SUMMARY_END_MARKER
/** Rounds kept verbatim when compressing: 2 rounds = 4 turns (user+assistant pairs). */
export const KEEP_RECENT_TURNS = 4

/** Inline chat widget rendered by render_widget (Slice 5g.3) — persisted so reloads re-render it. */
export interface WidgetRecord {
  id: string
  title: string
  code: string
  surface?: 'framed' | 'bare' | 'canvas'
  width?: 'compact' | 'wide' | 'full'
  height?: number
}

export interface TurnMeta {
  /** Epoch ms when the turn happened (user: sent time; assistant: reply finished time). */
  at?: number
  durationMs?: number
  reasoning?: string
  tokens?: { promptTokens: number; completionTokens: number; cachedPromptTokens?: number }
  /** Whole-reply fresh/cached token split (live counter + action bar display). */
  turnTokens?: { fresh: number; cached: number }
  contextWindow?: number
  model?: string
  compressed?: { tokensBefore: number; tokensAfter: number }
  /** The user pressed Stop during this reply (partial text kept). */
  stopped?: boolean
  /** Persisted error card for a failed turn (Slice 5d.2). */
  error?: AgentErrorInfo
  /** The user dismissed the error card; it stays a compact history chip on reload. */
  errorDismissed?: boolean
  /** User-turn attachments (Slice 5e) — metadata only; extracted text lives in the vault cache. */
  attachments?: AttachmentMeta[]
  /** Short pre-tool commentary lines from the assistant (kept separate from the final answer). */
  commentary?: string[]
  /** Mid-turn steer notes the user sent while this reply was running (newest last). */
  steers?: string[]
  /** Synthetic user prompt (card confirmation, questionnaire answers, …): kept in the transcript so the
   *  model still sees it as context, but never rendered as a user bubble in the UI. */
  hidden?: boolean
  /** One-line final process summary shown frozen above the finished reply. */
  finalStatus?: string
  /** Alternate replies of an assistant turn (Slice 5k.6); the active one is mirrored into the turn. */
  variants?: ReplyVariant[]
  /** Index into `variants` of the reply currently shown on the turn. */
  activeVariant?: number
  /** Task plan recorded by update_plan during this reply (Slice 5m.6) — kept for reload and Continue. */
  plan?: PlanState
  /** Inline widgets rendered by render_widget during this reply (Slice 5g.3). */
  widgets?: WidgetRecord[]
}

/** One complete alternate reply of an assistant turn (content + tools + process state). */
export interface ReplyVariant {
  content: string
  toolLog?: string
  reasoning?: string
  durationMs?: number
  tokens?: { promptTokens: number; completionTokens: number; cachedPromptTokens?: number }
  turnTokens?: { fresh: number; cached: number }
  model?: string
  finalStatus?: string
  stopped?: boolean
  error?: AgentErrorInfo
  commentary?: string[]
  /** Mid-turn steer notes the user sent while this reply variant was running. */
  steers?: string[]
  at?: number
  /** Task plan recorded by update_plan during this reply variant (Slice 5m.6). */
  plan?: PlanState
  /** Inline widgets rendered by render_widget during this reply variant (Slice 5g.3). */
  widgets?: WidgetRecord[]
}

export interface TranscriptTurn {
  role: 'user' | 'assistant'
  content: string
  /** Tool log lines like `create_task {"title":"x"} → ok`. */
  tools: string[]
  /** Resolved in-chat cards (questionnaire answers / deletion result) stored as `<!-- card: {...} -->`. */
  cards?: ToolCardRecord[]
  /** Per-turn UI state (reasoning, duration, usage…) stored as `<!-- turn: {...} -->`. */
  meta?: TurnMeta
}

const TOOL_COMMENT_RE = /^<!--\s*tool:\s*(.*?)\s*-->$/
const TURN_META_RE = /^<!--\s*turn:\s*(.*?)\s*-->$/
const COMMENT_RE = /^<!--.*-->$/

/** Parse the markdown body back into turns (comments other than tool logs are ignored). */
export function parseChatTurns(body: string): TranscriptTurn[] {
  const turns: TranscriptTurn[] = []
  let cur: TranscriptTurn | null = null

  const flush = () => {
    if (!cur) return
    const content = cur.content.trim()
    if (content || cur.tools.length || cur.cards?.length || cur.meta?.stopped || cur.meta?.error || cur.meta?.attachments?.length) turns.push({ ...cur, content })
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
    const metaM = TURN_META_RE.exec(trimmed)
    if (metaM) {
      try {
        const j = JSON.parse(metaM[1]) as TurnMeta
        if (j && typeof j === 'object' && !Array.isArray(j)) cur.meta = j
      } catch {
        /* ignore malformed meta */
      }
      continue
    }
    const card = trimmed.startsWith('<!--') ? parseToolCardLine(trimmed) : null
    if (card) {
      if (!cur.cards) cur.cards = []
      cur.cards.push(card)
      continue
    }
    if (COMMENT_RE.test(trimmed)) continue
    cur.content += `${line}\n`
  }
  flush()
  return turns
}

/** The reply carried by a persisted assistant turn (base variant when the turn has no variants yet). */
export function variantFromTurn(turn: TranscriptTurn): ReplyVariant {
  const m = turn.meta
  return {
    content: turn.content,
    ...(turn.tools.length ? { toolLog: turn.tools.join('\n') } : {}),
    ...(m?.reasoning ? { reasoning: m.reasoning } : {}),
    ...(typeof m?.durationMs === 'number' ? { durationMs: m.durationMs } : {}),
    ...(m?.tokens ? { tokens: m.tokens } : {}),
    ...(m?.turnTokens ? { turnTokens: m.turnTokens } : {}),
    ...(m?.model ? { model: m.model } : {}),
    ...(typeof m?.finalStatus === 'string' && m.finalStatus ? { finalStatus: m.finalStatus } : {}),
    ...(m?.stopped ? { stopped: true } : {}),
    ...(m?.error ? { error: m.error } : {}),
    ...(Array.isArray(m?.commentary) && m.commentary.length ? { commentary: m.commentary } : {}),
    ...(typeof m?.at === 'number' ? { at: m.at } : {}),
    ...(m?.plan ? { plan: m.plan } : {}),
  }
}

/** Serialize turns back to a chat markdown body (inverse of `parseChatTurns`). */
export function formatChatTurns(turns: TranscriptTurn[]): string {
  return turns
    .map((t) => {
      const heading = t.role === 'user' ? '## User' : '## Flowr'
      const parts: string[] = [`${heading}\n\n${t.content.trim()}`]
      if (t.tools.length) parts.push(t.tools.map((l) => `<!-- tool: ${l.replace(/--+>/g, '→')} -->`).join('\n'))
      if (t.cards?.length) parts.push(t.cards.map((c) => formatToolCardComment(c)).join('\n'))
      if (t.meta) parts.push(`<!-- turn: ${formatTurnMeta(t.meta)} -->`)
      return parts.join('\n\n')
    })
    .join('\n\n')
}

export const TOOL_DETAIL_MAX_CHARS = 1500

/**
 * Tool log payload stored in the chat markdown as `<!-- tool: <json> -->`:
 * `{ name, ok, args, detail? }` — keeps enough of the result to rebuild the
 * step list after a reload. Old transcripts used `name {args} → ok` and are
 * still parsed by the reader.
 */
/** Serialize per-turn UI state for `<!-- turn: {...} -->` (escapes `-->` like the tool log). */
export function formatTurnMeta(meta: TurnMeta): string {
  return JSON.stringify(meta).replace(/-->/g, '--\\u003e')
}

/**
 * Tool log payload stored in the chat markdown: `{ name, ok, args, detail?, ref? }`.
 * `detail` is clipped to TOOL_DETAIL_MAX_CHARS for the transcript excerpt; `ref` points at the
 * complete output stored under `.flowr/cache/tool-details/<chatId>/` so a step can still open
 * its full output (GET /api/ai/chat/tool-detail?ref=…).
 */
export function formatToolLog(
  name: string,
  args: unknown,
  ok: boolean,
  detail?: string,
  detailRef?: string,
  hop?: number,
): string {
  const payload: Record<string, unknown> = { name, ok }
  if (args !== undefined && args !== null) payload.args = args
  if (typeof hop === 'number') payload.hop = hop
  if (detail) {
    // Card payloads (questionnaires, delete confirmations, capability requests) must survive
    // intact so their cards can still be rendered after a reload — a clipped JSON cannot be parsed.
    const max = isCardPayloadTool(name) ? CARD_DETAIL_MAX_CHARS : TOOL_DETAIL_MAX_CHARS
    payload.detail = detail.length > max ? `${detail.slice(0, max)}…` : detail
  }
  if (detailRef) payload.ref = detailRef
  return JSON.stringify(payload).replace(/-->/g, '--\\u003e')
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
      content: `You compress conversations for an assistant's long-term memory. Write plain markdown with no preamble and no code fences. Keep: the current plan and which steps are done or still open, files touched (paths and what changed), decisions, open questions, task state, the user's requests and constraints, user preferences. Drop: greetings, filler, repeated tool output. Length: at most about ${chars} characters. Output only the summary.`,
    },
    { role: 'user', content: parts.join('\n\n') },
  ]
}

/** History messages for the next turn from already-parsed turns (used by retry/continue). */
export function buildChatHistoryFromTurns(
  turns: TranscriptTurn[],
  limit = 30,
  summary?: string | null,
  summaryCovers?: number | null,
): ChatMessage[] {
  const cleanSummary = summary?.trim()
  const covers = cleanSummary ? Math.max(0, Math.min(turns.length, Math.trunc(summaryCovers ?? 0))) : 0
  const tail = turns.slice(covers).map((t) => {
    const msg = { role: t.role, content: t.content } as ChatMessage
    // Preserve attachment metadata so the server can rehydrate real files/text on later turns.
    if (t.role === 'user' && t.meta?.attachments?.length) msg.historyAttachments = t.meta.attachments
    return msg
  })
  const lim = Math.max(0, Math.trunc(limit))
  const trimmed = lim > 0 && tail.length > lim
  const kept = trimmed ? tail.slice(tail.length - lim) : tail
  const out: ChatMessage[] = []
  // Keep attachment manifests when history is compacted or trimmed: summarised turns keep their
  // manifest in the summary message; limit-dropped turns prepend theirs to the first kept message.
  const coveredMetas = turns.slice(0, covers).flatMap((t) => (t.role === 'user' ? t.meta?.attachments ?? [] : []))
  const droppedMetas = trimmed ? tail.slice(0, tail.length - lim).flatMap((m) => m.historyAttachments ?? []) : []
  if (cleanSummary) {
    const block = coveredMetas.length ? `\n\n${attachmentManifestBlock(coveredMetas)}` : ''
    out.push({ role: 'user', content: `[Summary of the earlier conversation]\n\n${cleanSummary}${block}` })
  }
  if (droppedMetas.length && kept.length) {
    const block = attachmentManifestBlock(droppedMetas)
    kept[0] = { ...kept[0], content: `${block}\n\n${kept[0].content}` }
  }
  return [...out, ...kept]
}

function continueToolSummary(line: string): string {
  const trimmed = line.trim()
  try {
    if (trimmed.startsWith('{')) {
      const j = JSON.parse(trimmed) as { name?: unknown; ok?: unknown; args?: unknown }
      if (typeof j.name === 'string') {
        const args = j.args && typeof j.args === 'object' ? JSON.stringify(j.args) : ''
        const shortArgs = args.length > 260 ? `${args.slice(0, 257)}…` : args
        const status = j.ok === false ? 'failed' : 'succeeded'
        return `${j.name}${shortArgs && shortArgs !== '{}' ? `(${shortArgs})` : ''} ${status}`
      }
    }
  } catch {
    /* fall through to the legacy tool line */
  }
  return trimmed
}

/**
 * History for a Continue request. A stopped attempt that already executed tools is annotated with
 * what already ran, so the model doesn't blindly repeat side-effecting calls (duplicate tasks etc.).
 */
export function buildContinueHistory(
  turns: TranscriptTurn[],
  limit = 30,
  summary?: string | null,
  summaryCovers?: number | null,
): ChatMessage[] {
  // The most recent plan in the conversation rides along so Continue resumes with it.
  let planIdx = -1
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].role === 'assistant' && turns[i].meta?.plan?.steps?.length) {
      planIdx = i
      break
    }
  }
  const annotated = turns.map((t, i) => {
    const plan = i === planIdx ? t.meta?.plan : null
    const stoppedWithTools = t.role === 'assistant' && t.meta?.stopped && !!t.tools.length
    if (!plan && !stoppedWithTools) return t
    let content = t.content.trim()
    if (stoppedWithTools) {
      const done = t.tools.map(continueToolSummary).join('; ')
      content = content
        ? `${content}\n\n[Reply stopped before it finished. Tool calls already executed in this attempt — do not repeat successful side effects: ${done}]`
        : `[Reply stopped before any answer text. Tool calls already executed in this attempt — do not repeat successful side effects: ${done}]`
    }
    if (plan) content = content ? `${content}\n\n${formatPlanForContinue(plan)}` : formatPlanForContinue(plan)
    return { ...t, content }
  })
  return buildChatHistoryFromTurns(annotated, limit, summary, summaryCovers)
}

/** History messages for the next turn: [summary-as-context?] + turns after the covered prefix. */
export function buildChatHistory(
  chat: { body: string; summary?: string | null; summary_covers?: number | null },
  limit = 30,
): ChatMessage[] {
  return buildChatHistoryFromTurns(parseChatTurns(chat.body), limit, chat.summary, chat.summary_covers)
}
