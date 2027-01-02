'use client'

import { create } from 'zustand'
import { vaultClient } from '@/data/vaultClient'
import { localClient } from '@/data/localClient'
import type { EffortLevel } from '@/lib/agent/models/types'
import { hydrateFromVault } from '@/data/vaultSync'
import { pumpSse } from '@/lib/chat/sse'
import { parseChatTurns, type ReplyVariant, type TranscriptTurn } from '@/lib/chat/transcript'
import type { ChatEntity, ChatSummary } from '@/lib/vault/repo/types'
import { classifyAgentError, normalizeErrorInfo, type AgentErrorInfo } from '@/lib/agent/errors'
import type { RecoveredTurn } from '@/lib/agent/turnJournal'
import { normalizeWidgetDisplay } from '@/lib/widgets/surface'
import { recoverPastedWidgets } from '@/lib/widgets/recover'
import type { WorkerState } from '@/lib/agent/workers'
import type { ToolCardRecord } from '@/lib/chat/toolCards'
import type { PlanPhase, PlanState, PlanStep } from '@/lib/agent/plan'
import { currentViewContext } from '@/data/viewContext'
import { applyAskCanvasView } from '@/data/askContext'
import { applyUiAction } from '@/data/paneActions'
import { useChatTabsStore } from '@/data/chatTabsStore'
import { useChatSwitchStore } from '@/data/chatSwitchStore'
import { useStore } from '@/data/store'
import { chatHeaderKey } from '@/lib/headerTabs'
import { INTERRUPTED_ERROR_TITLE } from '@/lib/island/items'

const notifyHealthRefresh = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('flowr:health-refresh'))
}

/**
 * Vault-backed chat store (task 5.9). Replaces the legacy Supabase-era chat slice
 * for the chat surface: conversations come from /api/vault/chats, turns come from
 * the chat .md, sending streams POST /api/ai/chat (SSE).
 */

export interface UiToolCall {
  id: string
  name: string
  args: unknown
  state: 'running' | 'ok' | 'error'
  summary?: string
  /** Bounded result text for the expandable step details (5.9b). */
  detail?: string
  /** Vault-relative ref to the complete output (`.flowr/cache/tool-details/…`) when `detail` was clipped. */
  detailRef?: string
  /** Model step (hop) that produced this call — parallel calls from one model step share it. */
  hop?: number
  /** True when this call repeats a tool+args that had already failed earlier in the same reply. */
  retry?: boolean
}

export type ApprovalChoice = 'allow_once' | 'allow_always' | 'deny'

export interface UiApproval {
  id: string
  command: string
  prefix: string
  description?: string
  reason?: string
  /** Card headline override (file writes outside the vault). */
  title?: string
  /** Hint line override shown under the command box. */
  note?: string
  /** False hides "Always allow" (one-off actions). */
  allowAlways?: boolean
  /** Client timestamp when the approval request arrived (drives the auto-deny timeout). */
  createdAt?: number
  /** null while waiting for the user; set once decided. */
  decision?: ApprovalChoice | null
  /** True while the decision POST is in flight. */
  sending?: boolean
}

/** Inline chat widget rendered by render_widget (Visuals v2: surface/width/height drive the layout). */
export interface UiWidget {
  id: string
  title: string
  code: string
  surface?: 'framed' | 'bare' | 'canvas'
  width?: 'compact' | 'wide' | 'full'
  height?: number
}

export interface UiSummary {
  text: string
  covers: number
  tokensBefore?: number
  tokensAfter?: number
}

/** One alternate reply of an assistant turn (Slice 5k.6) — everything a bubble renders. */
export interface UiVariant {
  content: string
  tools: UiToolCall[]
  reasoning?: string
  durationMs?: number
  tokens?: { promptTokens: number; completionTokens: number; cachedPromptTokens?: number } | null
  /** Whole-reply fresh/cached token split. */
  turnTokens?: { fresh: number; cached: number } | null
  model?: string | null
  finalStatus?: string | null
  stopped?: boolean
  error?: string | null
  errorInfo?: AgentErrorInfo | null
  commentary?: string
  at?: number
  /** Task plan recorded by update_plan during this reply variant (Slice 5m.6). */
  plan?: PlanState
  /** Inline widgets rendered during this reply variant (Slice 5g.3). */
  widgets?: UiWidget[]
}

export interface UiMessage {
  id: string
  role: 'user' | 'assistant'
  /** Index of this message's turn in the transcript (variant target; persisted messages only). */
  turnIndex?: number
  /** Alternate replies of an assistant turn; the active one is mirrored on the message itself. */
  variants?: UiVariant[]
  activeVariant?: number
  content: string
  tools: UiToolCall[]
  status?: string | null
  error?: string | null
  model?: string | null
  streaming?: boolean
  tokens?: { promptTokens: number; completionTokens: number; cachedPromptTokens?: number } | null
  /** Fresh vs cached token split accumulated across every model call of this reply. */
  turnTokens?: { fresh: number; cached: number } | null
  /** Persisted summary chip (from /compress) replacing the first `covers` turns. */
  summary?: UiSummary
  /** Synthetic user prompt (card confirmation, questionnaire answers, …): kept in the transcript for
   *  the model but never rendered as a user bubble. */
  hidden?: boolean
  /** In-loop auto-compression notice for this reply. */
  contextCompressed?: { tokensBefore: number; tokensAfter: number }
  /** Streamed reasoning text (5.9b), shown in the collapsible Thinking block. */
  reasoning?: string
  /** Task plan recorded by update_plan during this reply (Slice 5m.6) — shown above the process steps. */
  plan?: PlanState
  /** Mid-turn steer notes the user sent while this reply was running. */
  steerNotes?: string[]
  /** Inline widgets rendered by render_widget during this reply (Slice 5g.3). */
  widgets?: UiWidget[]
  /** Live-only pre-tool narration / activity draft (never persisted in the final answer). */
  narration?: string
  /** Hop that produced the current narration, so consecutive narrations never merge. */
  narrationKey?: number | null
  /** True while the current hop is still writing narration; false once a tool call or answer takes over. */
  narrationLive?: boolean
  /** When the assistant turn started (ms epoch) and how long it took. */
  startedAt?: number
  /** When the current status label began (ms epoch) — keeps the progress fill across remounts/chat switches. */
  statusStartedAt?: number
  durationMs?: number
  /** Epoch ms when the turn happened (persisted in turn meta as `at`; absent on old chats). */
  at?: number
  /** True while the current status is a blocking wait (e.g. "Loading local model"). */
  statusProgress?: boolean
  /** Real progress 0..100 for the current blocking status, when the provider reports it. */
  progressPct?: number | null
  /** Quoted message this message replies to (selection reply / whole-message reply). */
  quote?: { author: 'you' | 'flowr'; text: string }
  /** The user pressed Stop during this reply (partial content kept). */
  stopped?: boolean
  /** Structured error card model for a failed turn (Slice 5d.2). */
  errorInfo?: AgentErrorInfo | null
  /** The user dismissed the full error card; it collapses to a compact history chip. */
  errorDismissed?: boolean
  /** User-turn attachments (metadata only; bytes are served from the vault). */
  attachments?: import('@/lib/attachments/types').AttachmentMeta[]
  /** Assistant pre-tool commentary (kept apart from the final answer bubble). */
  commentary?: string
  /** Persisted final process summary, e.g. "Answered who Elon Musk is". */
  finalStatus?: string | null
  /** Live-only: trivial quick turn — hide the status row (no loader/status/timer). */
  quiet?: boolean
  /** Recovered interrupted turn shown as a synthetic message before its journal is resumed/discarded. */
  recovered?: RecoveredTurn | null
  /** run_command approval requests raised by this reply (5b.3). */
  approvals?: UiApproval[]
  /** Persisted resolved card summaries (questionnaire answers / deletion results) for history. */
  toolCards?: ToolCardRecord[]
  /** Subagent workers for this reply (5d.6 foundation — rendered by TeamPanel when present). */
  workers?: WorkerState[]
  /** Before/after card shown on the summary message after a compression. */
  compression?: {
    beforeTokens?: number
    afterTokens?: number
    beforeMessages: number
    afterMessages: number
  }
}

export interface ChatDisplaySettings {
  showThinking: boolean
  toolDisplay: 'compact' | 'extended'
  processAfter: 'show' | 'collapse' | 'hide'
  /** Context meter style in the composer: linear (default), circle, percentage pill, or off. */
  contextBar: 'off' | 'linear' | 'circle' | 'percent'
  /** Show the context meter only while the process style is Code. */
  contextBarCodeOnly: boolean
  /** Show the model's "Working notes" asides in chat (hidden by default). */
  showWorkingNotes: boolean
  /** Resolved in-chat tool cards in history: keep compact summaries or hide automatically. */
  toolCards: 'keep' | 'hide'
  /** Minutes before pending question/delete/approval cards auto-cancel. 0 = keep waiting indefinitely. */
  toolCardTimeoutMin: number
  /** Process rendering skin (5m.8a): chat = tucked steps, code = technical log. */
  mode: 'chat' | 'code'
}

export interface SendOptions {
  /** Synthetic steps shown under the reply before any server events (e.g. deletion confirmation). */
  preSteps?: UiToolCall[]
  /** Status shown immediately while the request starts (e.g. "Deleting files…"). */
  initialStatus?: string
  /** Backdated start for the reply's timer so it continues from the previous turn's elapsed time. */
  startedAt?: number
  /** Slice 5d: continue/retry an existing saved-chat turn (server reuses the last user message). */
  mode?: 'normal' | 'continue' | 'retry'
  /** Don't add a new user bubble (Continue / Retry). */
  hideUser?: boolean
  /** Slice 5k.6: retry as a variant of the last assistant turn (server stores it in the turn meta). */
  variant?: boolean
  /** Replace the last assistant bubble in place instead of appending a new one. */
  replaceLastAssistant?: boolean
  /** Partial assistant text passed to a continue request after an interrupted restart. */
  partialText?: string
  /** Uploaded attachments for this user turn (Slice 5e). */
  attachments?: import('@/lib/attachments/types').AttachmentMeta[]
}

export interface ReplyTarget {
  messageId: string
  author: 'you' | 'flowr'
  text: string
}

/** Quote line the model sees (and that is persisted in the transcript, parsed back into `quote`). */
export function formatQuotePrompt(reply: { author: 'you' | 'flowr'; text: string }): string {
  const who = reply.author === 'you' ? 'You' : 'Flowr'
  const clean = reply.text.replace(/\s+/g, ' ').trim().slice(0, 600)
  return `> ${who}: "${clean}"`
}

const QUOTE_LINE_RE = /^>\s*(You|Flowr):\s*"(.*)"\s*$/
function splitQuote(content: string): { quote?: { author: 'you' | 'flowr'; text: string }; content: string } {
  const lines = content.split('\n')
  const m = QUOTE_LINE_RE.exec((lines[0] ?? '').trim())
  if (!m) return { content }
  const rest = lines.slice(1)
  if (rest.length && rest[0].trim() === '') rest.shift()
  return { quote: { author: m[1] === 'You' ? 'you' : 'flowr', text: m[2] }, content: rest.join('\n').trim() }
}

export type ChatAgentPreset = 'light' | 'default' | 'max'
/** Shell approval mode (Settings → System `shell.mode`); a per-chat override lives in the composer picker. */
export type ApprovalMode = 'ask' | 'allowlist' | 'auto' | 'off'

/** Per-chat agent preset override lives in localStorage (never in the vault). */
function chatPresetStorageKey(mode: string, chatId: string | null): string {
  return `flowr.agentPreset.${mode === 'chat' && chatId ? chatId : mode === 'temp' ? 'temp' : 'new'}`
}
function readStoredPreset(key: string): ChatAgentPreset | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const v = localStorage.getItem(key)
    return v === 'light' || v === 'default' || v === 'max' ? v : null
  } catch {
    return null
  }
}
function writeStoredPreset(key: string, value: ChatAgentPreset | null): void {
  try {
    if (typeof localStorage === 'undefined') return
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch {
    /* storage unavailable — keep in-memory only */
  }
}

export interface ModelSelection {
  provider: string
  model: string
  /** null = use the model's/provider's default */
  effort: EffortLevel | null
  /** null = model default; false/true = explicit */
  thinking: boolean | null
}

export const DEFAULT_CHAT_SETTINGS: ChatDisplaySettings = {
  showThinking: true,
  toolDisplay: 'compact',
  processAfter: 'show',
  contextBar: 'linear',
  contextBarCodeOnly: true,
  showWorkingNotes: false,
  toolCards: 'keep',
  toolCardTimeoutMin: 3,
  mode: 'chat',
}

/** Map flowr.yaml `ui.chat` (snake_case, raw) → display settings with safe defaults. */
export function chatSettingsFromConfig(raw: unknown): ChatDisplaySettings {
  const chat = (raw as { chat?: Record<string, unknown> } | undefined | null)?.chat ?? {}
  const rawTimeout = chat.tool_card_timeout_min
  const timeout =
    typeof rawTimeout === 'number' && Number.isFinite(rawTimeout) && rawTimeout >= 0
      ? Math.min(120, Math.round(rawTimeout))
      : DEFAULT_CHAT_SETTINGS.toolCardTimeoutMin
  return {
    showThinking: typeof chat.show_thinking === 'boolean' ? chat.show_thinking : DEFAULT_CHAT_SETTINGS.showThinking,
    toolDisplay: chat.tool_display === 'extended' ? 'extended' : 'compact',
    processAfter: chat.process_after === 'collapse' || chat.process_after === 'hide' ? chat.process_after : 'show',
    contextBar:
      chat.context_bar === 'off'
        ? 'off'
        : chat.context_bar === 'circle'
          ? 'circle'
          : chat.context_bar === 'percent'
            ? 'percent'
            : 'linear',
    contextBarCodeOnly: typeof chat.context_bar_code_only === 'boolean' ? chat.context_bar_code_only : DEFAULT_CHAT_SETTINGS.contextBarCodeOnly,
    showWorkingNotes: typeof chat.show_working_notes === 'boolean' ? chat.show_working_notes : DEFAULT_CHAT_SETTINGS.showWorkingNotes,
    toolCards: chat.tool_cards === 'hide' ? 'hide' : 'keep',
    toolCardTimeoutMin: timeout,
    mode: chat.mode === 'code' ? 'code' : 'chat',
  }
}

export type ChatMode = 'new' | 'temp' | 'chat'
export type ChatSurface = 'chat' | 'code'

export interface ChatNotice {
  kind: 'error' | 'info'
  text: string
}

/** Live per-chat session state (Slice 5d.3): streams keep running when you switch chats. */
export interface ChatSessionState {
  key: string
  chatId: string | null
  mode: ChatMode
  isStreaming: boolean
  isCompressing: boolean
  status: string | null
  waitingApproval: boolean
  unread: boolean
  error: AgentErrorInfo | null
  /** True between optimistic Stop and the server finishing journal cleanup (hides interrupted notices). */
  stopping?: boolean
  /** Messages typed while the reply was running, waiting for the next turn. */
  queued?: number
  /** Model that actually owns this session (per-chat selection). */
  modelSelection?: ModelSelection | null
  /** True when this session is followed via /api/ai/chat/active (no local SSE stream). */
  remote?: boolean
  /** Context window reported for this session's model. */
  contextWindow?: number | null
  lastUsage?: { promptTokens: number; completionTokens: number; cachedPromptTokens?: number } | null
  updatedAt: number
}

export interface ChatFileEvent {
  type: 'file_changed' | 'file_removed';
  path: string;
  id?: string | null;
  kind?: string;
}

function isChatNotFound(error: unknown): boolean {
  if (error && typeof error === 'object' && (error as { status?: unknown }).status === 404) return true
  const message = error instanceof Error ? error.message : String(error ?? '')
  return /chat not found/i.test(message)
}

export interface ChatState {
  conversations: ChatSummary[]
  conversationsLoading: boolean
  activeChatId: string | null
  mode: ChatMode
  /** Top-level surface shown by ChatPage: ordinary vault Chat or the Code workspace. */
  surface: ChatSurface
  /** Draft project assignment for an unsaved Code session (editable until first message, then persisted). */
  draftProjectRoot: string | null
  draftProjectName: string | null
  messages: UiMessage[]
  isStreaming: boolean
  isCompressing: boolean
  notice: ChatNotice | null
  /** Set when the active chat's markdown file vanished from disk while it was open. */
  deletedChat: { id: string; title: string } | null
  modelLabel: string | null
  chatSettings: ChatDisplaySettings
  modelSelection: ModelSelection | null
  /** Model configured in flowr.yaml (null when none is set) — the default for new chats. */
  defaultModelSelection: ModelSelection | null
  /** Per-chat live sessions keyed by chatId (or "new"/"temp" before a chat id exists). */
  sessions: Record<string, ChatSessionState>
  /** Active chat's recovered interrupted turn (from the durable journal), if any. */
  recovery: RecoveredTurn | null
  /** Vault-level agent preset from flowr.yaml (light | default | max). */
  vaultAgentPreset: ChatAgentPreset
  /** Per-chat agent preset override (localStorage); null = use the vault preset. */
  agentPreset: ChatAgentPreset | null
  /** Per-chat shell approval override (5m.8d); null = flowr.yaml `shell.mode`. Resets on chat switch/restart. */
  approvalOverride: ApprovalMode | null
  /** True while a manual Compact click is queued — it runs after the current reply finishes, never interrupting it. */
  compressQueued: boolean
  /** Real context window reported by the server for the current model (null = default). */
  contextWindow: number | null
  /** Message the composer is currently replying to (quote strip above the input). */
  replyTo: ReplyTarget | null
  /** Auto-compress threshold from flowr.yaml `agent.auto_compress_at` (0..1), for the meter popup. */
  autoCompressAt: number
  lastUsage: { promptTokens: number; completionTokens: number; cachedPromptTokens?: number } | null
  tempSummary: UiSummary | null

  loadConversations: () => Promise<void>
  /** Merge the server inbox (detached live turns + pending approvals) into sessions. */
  syncServerInbox: () => Promise<void>
  /** Apply an external vault SSE event for `chats/*.md` (deleted/renamed/edited on disk). */
  applyChatFileEvent: (e: ChatFileEvent) => void
  loadModelLabel: () => Promise<void>
  newChat: (surface?: ChatSurface) => void
  startTempChat: () => void
  openChat: (id: string) => Promise<void>
  /** Switch an empty draft between Chat and Code; saved chats keep their session_mode. */
  setDraftSurface: (surface: ChatSurface) => void
  /** Assign/move the draft or active Code session to a project folder; root:null = Unsorted. */
  setActiveProject: (project: { root: string | null; name?: string | null }) => Promise<void>
  send: (prompt: string, opts?: SendOptions) => Promise<void>
  stop: () => void
  /** Steer the running reply: a mid-turn note the agent sees at its next step. Resolves false when nothing is running. */
  steer: (text: string) => Promise<boolean>
  /** Stop a specific chat's turn even when it is not the open one (sidebar activity island). */
  stopChat: (chatId: string) => void
  /** Continue the last stopped/interrupted reply without creating a duplicate user message. */
  continueReply: () => Promise<void>
  /** Retry the last failed/interrupted user message (reuses it; no duplicate). */
  retryReply: () => Promise<void>
  /** Retry the last completed reply as a new variant of the same bubble (Slice 5k.6). */
  retryVariant: () => Promise<void>
  /** Switch the active reply variant of a persisted assistant turn. */
  switchVariant: (turnIndex: number, index: number) => Promise<void>
  /** Branch the chat from a turn (edit a user message / retry an older reply) and auto-send it (Slice 5k.7). */
  branchFromTurn: (turnIndex: number, replacementText?: string) => Promise<void>
  /** Discard a recovered journal turn and its synthetic message. */
  discardRecovery: () => Promise<void>
  compress: () => Promise<void>
  removeChat: (id: string) => Promise<void>
  renameChat: (id: string, title: string) => Promise<void>
  setFavorite: (id: string, favorite: boolean) => Promise<void>
  clearNotice: () => void
  /** Collapse the active chat's last error card to a compact chip so the user can keep chatting. */
  dismissError: () => void
  setReplyTo: (target: ReplyTarget | null) => void
  setChatSettings: (patch: Partial<ChatDisplaySettings>) => void
  setModelSelection: (patch: Partial<ModelSelection>) => Promise<void>
  setAgentPreset: (preset: ChatAgentPreset | null) => void
  setApprovalOverride: (mode: ApprovalMode | null) => void
  /** Answer a pending run_command approval (POST /api/ai/chat/approval). chatId defaults to the owning chat. */
  resolveApproval: (id: string, decision: ApprovalChoice, chatId?: string) => Promise<void>
  /** Persist + show a resolved in-chat card summary (questionnaire / deletion). */
  recordToolCard: (card: ToolCardRecord) => Promise<void>
}

let seq = 0
const nextId = (prefix: string) => `${prefix}-${++seq}`

// Slice 5d: multiple chats can stream at once — controllers/turn ids are per session key.
const sessionControllers = new Map<string, AbortController>()
const sessionTurnIds = new Map<string, string>()
/** Chat-model metadata PATCHes deferred until the running turn finishes (never interrupt a turn). */
const pendingChatModel = new Map<string, { provider: string; model: string; label: string }>()
/** Chats with a Compact click queued for after the running turn finishes. */
const pendingCompressKeys = new Set<string>()
/** Messages typed while a reply is running — sent one by one as each turn settles (queue control). */
const queuedSends = new Map<string, Array<{ text: string; opts?: SendOptions }>>()
const backgroundMessages = new Map<string, UiMessage[]>()
/** Approvals known only to the server (after a refresh) — merged into pendingApprovalsFor. */
const serverApprovals = new Map<string, UiApproval[]>()
/** Hover-preview cache: a chat tab preview fetches the chat once, then serves from memory. */
export interface ChatPreviewData {
  title: string
  updated?: number
  messages: Array<{ id: string; role: 'user' | 'assistant'; content: string }>
}
const chatPreviewCache = new Map<string, ChatPreviewData>()
export async function fetchChatPreview(id: string): Promise<ChatPreviewData | null> {
  if (id === 'new' || id === 'temp') return null
  const hit = chatPreviewCache.get(id)
  if (hit) return hit
  try {
    const chat = await vaultClient.getChat(id)
    if (!chat) return null
    const msgs = messagesFromChat(chat)
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-4)
      .map((m) => ({ id: m.id, role: m.role, content: m.content }))
    const updated = Date.parse((chat as unknown as { updated?: string }).updated || '') || undefined
    const data: ChatPreviewData = { title: (chat as unknown as { title?: string }).title || '', updated, messages: msgs }
    chatPreviewCache.set(id, data)
    return data
  } catch {
    return null
  }
}

/** Monotonic token for openChat so a slow load can't override a newer navigation. */
let openChatSeq = 0
const activePolls = new Map<string, ReturnType<typeof setTimeout>>()

interface ActiveTurnPayload {
  ok?: boolean
  active?: boolean
  session?: { turnId: string; status: string; kind: string; startedAt: number }
  turn?: RecoveredTurn | null
  live?: { status: string | null; statusAt: number | null; narration: string | null }
  approvals?: Array<{
    id: string
    command: string
    prefix: string
    description?: string
    reason?: string
    decision: null
  }>
}

async function fetchActiveTurn(chatId: string): Promise<ActiveTurnPayload | null> {
  try {
    const res = await fetch(`/api/ai/chat/active?chatId=${encodeURIComponent(chatId)}`)
    if (!res.ok) return null
    return (await res.json()) as ActiveTurnPayload
  } catch {
    return null
  }
}

function remoteTurnMessage(chatId: string, data: ActiveTurnPayload): UiMessage {
  const t = data.turn
  const queued = data.session?.status === 'queued'
  const liveStatus = data.live?.status?.trim() || null
  const narration = data.live?.narration?.trim() || undefined
  const hasText = !!t?.text?.trim()
  const tools: UiToolCall[] = (t?.tools ?? []).map((tool, i) => {
    // The journal fills every tool without a result with "Interrupted before finishing." — correct for
    // crash recovery, but on a LIVE turn that tool is still running / waiting for approval.
    const inFlight = tool.summary === 'Interrupted before finishing.'
    return {
      id: tool.id || `remote-tool-${i}`,
      name: tool.name,
      args: tool.args,
      state: (inFlight || (tool.summary === undefined && !tool.ok) ? 'running' : tool.ok ? 'ok' : 'error') as UiToolCall['state'],
      ...(!inFlight && tool.summary ? { summary: tool.summary } : {}),
      ...(tool.detail ? { detail: tool.detail } : {}),
    }
  })
  const pendingApproval = (data.approvals?.length ?? 0) > 0
  const status = queued
    ? 'Waiting for the active reply to finish…'
    : liveStatus || (t?.status ?? null) || (pendingApproval ? 'Waiting for your approval…' : (narration || hasText || tools.length || t?.reasoning ? null : 'Working…'))
  const startedAt = t?.startedAt || data.session?.startedAt || Date.now()
  return {
    id: `remote-${chatId}`,
    role: 'assistant',
    content: t?.text ?? '',
    tools,
    streaming: true,
    ...(status ? { status } : {}),
    statusProgress: queued || (!!status && !liveStatus && !pendingApproval && !narration && !hasText && !tools.length && !t?.reasoning),
    ...(data.live?.statusAt ? { statusStartedAt: data.live.statusAt } : {}),
    startedAt,
    ...(t?.reasoning ? { reasoning: t.reasoning } : {}),
    ...(narration ? { narration, narrationLive: false, narrationKey: 0 } : {}),
    ...(t?.usage ? { tokens: t.usage } : {}),
    ...(t?.model ? { model: t.model } : {}),
    ...(data.approvals?.length
      ? {
          approvals: data.approvals.map((a) => ({
            id: a.id,
            command: a.command,
            prefix: a.prefix,
            ...(a.description ? { description: a.description } : {}),
            ...(a.reason ? { reason: a.reason } : {}),
            createdAt: Date.now(),
            decision: null as null,
            sending: false,
          })),
        }
      : {}),
  }
}

export function chatSessionKey(state: { mode: ChatMode; activeChatId: string | null }): string {
  return state.mode === 'chat' && state.activeChatId ? state.activeChatId : state.mode === 'temp' ? 'temp' : 'new'
}

function makeTurnId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {
    /* fall through */
  }
  return `turn-${Date.now()}-${++seq}`
}

function recoveredToUi(turn: RecoveredTurn): UiMessage {
  return {
    id: nextId('rec'),
    role: 'assistant',
    content: turn.text,
    tools: turn.tools.map((t, i) => ({
      id: t.id || `rec-tool-${i}`,
      name: t.name,
      args: t.args,
      state: t.ok ? ('ok' as const) : ('error' as const),
      ...(t.summary ? { summary: t.summary } : {}),
      ...(t.detail ? { detail: t.detail } : {}),
    })),
    ...(turn.reasoning ? { reasoning: turn.reasoning } : {}),
    ...(turn.usage ? { tokens: turn.usage } : {}),
    ...(turn.model ? { model: turn.model } : {}),
    streaming: false,
    status: null,
    startedAt: turn.startedAt || undefined,
    stopped: turn.aborted || turn.done,
    recovered: turn,
  }
}

/**
 * An idle session must never keep a streaming/thinking animation alive. Used when a transcript
 * snapshot is restored or before a new turn starts, so orphaned streaming flags always settle.
 */
function settleOrphanStreaming(arr: UiMessage[]): UiMessage[] {
  if (!arr.some((m) => m.streaming)) return arr
  const now = Date.now()
  return arr.map((m) =>
    m.streaming
      ? {
          ...m,
          streaming: false,
          stopped: true,
          narration: undefined,
            narrationLive: false,
          status: null,
          statusProgress: false,
          progressPct: null,
          durationMs: m.startedAt ? now - m.startedAt : m.durationMs,
        }
      : m,
  )
}

function stoppedMessagePatch(m: UiMessage, now = Date.now()): UiMessage {
  if (!m.streaming) return m
  return {
    ...m,
    streaming: false,
    stopped: true,
    narration: undefined,
            narrationLive: false,
    status: null,
    statusProgress: false,
    progressPct: null,
    durationMs: m.startedAt ? now - m.startedAt : m.durationMs,
  }
}

/** Keep a client snapshot only for live or visibly unfinished turns; settled chats reload from disk. */
function stashOnLeave(key: string, messages: UiMessage[], sess: ChatSessionState | undefined): void {
  const keep =
    !!sess?.isStreaming ||
    !!sess?.isCompressing ||
    messages.some((m) => m.stopped || m.errorInfo || (m.approvals?.length ?? 0) > 0)
  if (keep) backgroundMessages.set(key, messages)
  else backgroundMessages.delete(key)
}

const PROVIDER_LABELS: Record<string, string> = {
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  openrouter: 'OpenRouter',
  gemini: 'Gemini',
}

export function modelLabelFor(model: { provider: string; model: string }): string {
  if (!model.model?.trim()) return 'No model selected'
  const p = PROVIDER_LABELS[model.provider] ?? model.provider
  return `${p} · ${model.model.trim()}`
}

/** Reconstruct a chat's own model selection from frontmatter (new fields, then legacy label). */
export function modelSelectionFromChat(chat: {
  model?: string | null
  model_provider?: string | null
  model_id?: string | null
}): ModelSelection | null {
  const provider = typeof chat.model_provider === 'string' && chat.model_provider.trim() ? chat.model_provider.trim() : null
  const model = typeof chat.model_id === 'string' && chat.model_id.trim() ? chat.model_id.trim() : null
  if (provider && model) return { provider, model, effort: null, thinking: null }
  const label = typeof chat.model === 'string' ? chat.model.trim() : ''
  if (!label) return null
  const sep = label.indexOf(' · ')
  if (sep < 0) return null
  const prefix = label.slice(0, sep).trim().toLowerCase()
  const modelId = label.slice(sep + 3).trim()
  const match = Object.entries(PROVIDER_LABELS).find(([, name]) => name.toLowerCase() === prefix)
  if (!match || !modelId) return null
  return { provider: match[0], model: modelId, effort: null, thinking: null }
}

/** Most recently updated saved chat that recorded its model — the "last used" model for new chats. */
export function lastUsedChatModel(
  chats: ChatSummary[],
): { selection: ModelSelection; label: string } | null {
  const sorted = [...chats].sort(
    (a, b) => (Date.parse(b.updated || b.created || '') || 0) - (Date.parse(a.updated || a.created || '') || 0),
  )
  for (const c of sorted) {
    const selection = modelSelectionFromChat(c)
    if (selection) return { selection, label: modelLabelFor(selection) }
  }
  return null
}

/** Model shown for a brand-new chat: configured default first, else the last used chat model, else none. */
export function newChatModel(st: {
  defaultModelSelection: ModelSelection | null
  conversations: ChatSummary[]
}): { modelSelection: ModelSelection | null; modelLabel: string } {
  const def = st.defaultModelSelection && st.defaultModelSelection.model?.trim() ? st.defaultModelSelection : null
  if (def) return { modelSelection: def, modelLabel: modelLabelFor(def) }
  const last = lastUsedChatModel(st.conversations)
  if (last) return { modelSelection: last.selection, modelLabel: last.label }
  return { modelSelection: null, modelLabel: 'No model selected' }
}

/** Model shown when reopening a saved chat: its own last used model, else the new-chat fallback. */
export function chatModelForOpen(
  chat: { model?: string | null; model_provider?: string | null; model_id?: string | null },
  lastTurnModel: string | null | undefined,
  fallback: { modelSelection: ModelSelection | null; modelLabel: string },
): { modelSelection: ModelSelection | null; modelLabel: string } {
  const ownLabel =
    (lastTurnModel && lastTurnModel.trim()) ||
    (typeof chat.model === 'string' && chat.model.trim() ? chat.model.trim() : null)
  const ownSel = modelSelectionFromChat(chat) ?? (ownLabel ? modelSelectionFromChat({ model: ownLabel }) : null)
  if (ownSel) return { modelSelection: ownSel, modelLabel: modelLabelFor(ownSel) }
  if (ownLabel) return { modelSelection: null, modelLabel: ownLabel }
  return fallback
}

const TOOL_LINE_RE = /^(\S+)\s+(.*?)\s+→\s+(ok|error)$/

function toolFromLogLine(line: string, idx: number): UiToolCall {
  const trimmed = line.trim()
  if (trimmed.startsWith('{')) {
    try {
      const j = JSON.parse(trimmed) as { name?: unknown; ok?: unknown; args?: unknown; detail?: unknown; ref?: unknown; hop?: unknown }
      if (typeof j.name === 'string') {
        const detail = typeof j.detail === 'string' ? j.detail : undefined
        const summary = detail ? (detail.replace(/\s+/g, ' ').trim().slice(0, 200) || undefined) : undefined
        return {
          id: `md-${idx}`,
          name: j.name,
          args: j.args ?? {},
          state: j.ok === false ? 'error' : 'ok',
          ...(summary ? { summary } : {}),
          ...(detail ? { detail } : {}),
          ...(typeof j.ref === 'string' && j.ref ? { detailRef: j.ref } : {}),
          ...(typeof j.hop === 'number' ? { hop: j.hop } : {}),
        }
      }
    } catch {
      /* fall through to the legacy format */
    }
  }
  const m = TOOL_LINE_RE.exec(trimmed)
  if (!m) return { id: `md-${idx}`, name: trimmed.split(' ')[0] || 'tool', args: '', state: 'ok' }
  let args: unknown = m[2]
  try {
    if (m[2].trim().startsWith('{') && !m[2].includes('…')) args = JSON.parse(m[2])
  } catch {
    args = m[2]
  }
  return { id: `md-${idx}`, name: m[1], args, state: m[3] === 'error' ? 'error' : 'ok', summary: undefined }
}

function variantTools(toolLog: string | undefined): UiToolCall[] {
  return markToolRetries(
    (toolLog ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l, i) => toolFromLogLine(l, i)),
  )
}

/** Mark a step as a retry when it repeats a tool+args that had already failed earlier in the reply. */
function markToolRetries(tools: UiToolCall[]): UiToolCall[] {
  const failedKeys = new Set<string>()
  return tools.map((t) => {
    const key = `${t.name} ${typeof t.args === 'string' ? t.args : JSON.stringify(t.args ?? {})}`
    if (t.state === 'error') {
      failedKeys.add(key)
      return t
    }
    if (failedKeys.has(key)) return { ...t, retry: true }
    return t
  })
}

/** Server reply variants (turn meta) → client-renderable variants. */
function uiVariantsFromMeta(variants: ReplyVariant[]): UiVariant[] {
  return variants.map((v, vi) => {
    const rec = recoverPastedWidgets(v.content)
    const recovered: UiWidget[] = rec.widgets.map((w, i) => ({
      id: `w_rec_${vi}_${i}`,
      title: w.title,
      code: w.code,
      surface: w.surface,
      width: w.width,
      ...(w.height ? { height: w.height } : {}),
    }))
    return {
    content: rec.text,
    tools: variantTools(v.toolLog),
    ...(v.reasoning ? { reasoning: v.reasoning } : {}),
    ...(typeof v.durationMs === 'number' ? { durationMs: v.durationMs } : {}),
    ...(v.tokens ? { tokens: v.tokens } : {}),
    ...(v.turnTokens ? { turnTokens: v.turnTokens } : {}),
    ...(v.model ? { model: v.model } : {}),
    ...(typeof v.finalStatus === 'string' && v.finalStatus ? { finalStatus: v.finalStatus } : {}),
    ...(v.stopped ? { stopped: true } : {}),
    ...(v.error ? { error: v.error.message, errorInfo: v.error } : {}),
    ...(Array.isArray(v.commentary) && v.commentary.length ? { commentary: v.commentary.join('\n\n') } : {}),
    ...(typeof v.at === 'number' ? { at: v.at } : {}),
    ...(v.plan ? { plan: v.plan } : {}),
    ...(v.widgets?.length || recovered.length ? { widgets: [...(v.widgets ?? []), ...recovered] } : {}),
    }
  })
}

/** The current bubble as a variant (base variant of a reply that has no alternates yet). */
function variantFromMessage(m: UiMessage): UiVariant {
  return {
    content: m.content,
    tools: m.tools,
    ...(m.reasoning ? { reasoning: m.reasoning } : {}),
    ...(typeof m.durationMs === 'number' ? { durationMs: m.durationMs } : {}),
    ...(m.tokens ? { tokens: m.tokens } : {}),
    ...(m.turnTokens ? { turnTokens: m.turnTokens } : {}),
    ...(m.model ? { model: m.model } : {}),
    ...(typeof m.finalStatus === 'string' && m.finalStatus ? { finalStatus: m.finalStatus } : {}),
    ...(m.stopped ? { stopped: true } : {}),
    ...(m.error ? { error: m.error } : {}),
    ...(m.errorInfo ? { errorInfo: m.errorInfo } : {}),
    ...(m.commentary ? { commentary: m.commentary } : {}),
    ...(typeof m.at === 'number' ? { at: m.at } : {}),
    ...(m.plan ? { plan: m.plan } : {}),
    ...(m.widgets?.length ? { widgets: m.widgets } : {}),
  }
}

/** Project variant `idx` of `m` onto the message (content, tools, process state). */
function applyVariantToMessage(m: UiMessage, idx: number): UiMessage {
  const v = m.variants?.[idx]
  if (!v) return m
  return {
    ...m,
    content: v.content,
    tools: v.tools,
    activeVariant: idx,
    reasoning: v.reasoning,
    durationMs: v.durationMs,
    tokens: v.tokens ?? null,
    turnTokens: v.turnTokens ?? null,
    model: v.model ?? null,
    finalStatus: v.finalStatus ?? null,
    stopped: v.stopped,
    error: v.error ?? null,
    errorInfo: v.errorInfo ?? null,
    commentary: v.commentary,
    at: v.at,
    plan: v.plan,
    widgets: v.widgets,
  }
}

function turnToUi(turn: TranscriptTurn, idx: number): UiMessage {
  const id = turn.role === 'user' ? 'u' : 'a'
  const meta = turn.meta
  const parsed = turn.role === 'user' ? splitQuote(turn.content) : { content: turn.content }
  const metaVariants = Array.isArray(meta?.variants) && meta.variants.length ? meta.variants : null
  const uiVariants = metaVariants ? uiVariantsFromMeta(metaVariants) : null
  const activeIdx = uiVariants ? Math.max(0, Math.min(uiVariants.length - 1, typeof meta?.activeVariant === 'number' ? meta.activeVariant : uiVariants.length - 1)) : 0
  const baseRec = turn.role === 'assistant' && !uiVariants ? recoverPastedWidgets(parsed.content) : null
  const baseWidgets: UiWidget[] = [
    ...((meta?.widgets as UiWidget[] | undefined) ?? []),
    ...((baseRec?.widgets ?? []).map((w, i) => ({
      id: `w_rec_${idx}_${i}`,
      title: w.title,
      code: w.code,
      surface: w.surface,
      width: w.width,
      ...(w.height ? { height: w.height } : {}),
    })) as UiWidget[]),
  ]
  const built: UiMessage = {
    id: `md-${id}-${idx}`,
    role: turn.role,
    turnIndex: idx,
    ...(uiVariants ? { variants: uiVariants, activeVariant: activeIdx } : {}),
    content: baseRec ? baseRec.text : parsed.content,
    tools: markToolRetries(turn.tools.map(toolFromLogLine)),
    ...('quote' in parsed && parsed.quote ? { quote: parsed.quote } : {}),
    ...(meta?.reasoning ? { reasoning: meta.reasoning } : {}),
    ...(meta?.plan ? { plan: meta.plan } : {}),
    ...(baseWidgets.length ? { widgets: baseWidgets } : {}),
    ...(typeof meta?.durationMs === 'number' ? { durationMs: meta.durationMs } : {}),
    ...(typeof meta?.at === 'number' ? { at: meta.at } : {}),
    ...(meta?.tokens ? { tokens: meta.tokens } : {}),
    ...(meta?.turnTokens ? { turnTokens: meta.turnTokens } : {}),
    ...(meta?.model ? { model: meta.model } : {}),
    ...(meta?.stopped ? { stopped: true } : {}),
    ...(meta?.error ? { error: meta.error.message, errorInfo: meta.error } : {}),
    ...(meta?.errorDismissed ? { errorDismissed: true } : {}),
    ...(meta?.attachments?.length ? { attachments: meta.attachments } : {}),
    ...(meta?.hidden ? { hidden: true } : {}),
    ...(Array.isArray(meta?.commentary) && meta.commentary.length ? { commentary: meta.commentary.join('\n\n') } : {}),

    ...(Array.isArray(meta?.steers) && meta.steers.length ? { steerNotes: meta.steers } : {}),
    ...(typeof meta?.finalStatus === 'string' && meta.finalStatus ? { finalStatus: meta.finalStatus } : {}),
    ...(turn.cards?.length ? { toolCards: turn.cards } : {}),
  }
  // Variants are the source of truth for what the bubble shows — never trust the mirrored turn body alone.
  return uiVariants ? applyVariantToMessage(built, activeIdx) : built
}

function summaryMessage(summary: UiSummary, counts?: { before: number; after: number }): UiMessage {
  const compression =
    summary.tokensBefore !== undefined || summary.tokensAfter !== undefined || counts
      ? {
          ...(summary.tokensBefore !== undefined ? { beforeTokens: summary.tokensBefore } : {}),
          ...(summary.tokensAfter !== undefined ? { afterTokens: summary.tokensAfter } : {}),
          beforeMessages: counts?.before ?? summary.covers,
          afterMessages: counts?.after ?? Math.max(1, summary.covers),
        }
      : undefined
  return { id: nextId('sum'), role: 'assistant', content: '', tools: [], summary, ...(compression ? { compression } : {}) }
}

/** Turns from the markdown body → UI messages; a persisted summary collapses the covered prefix. */
export function messagesFromTranscript(input: {
  body: string
  summary?: string | null
  summary_covers?: number | null
  tokensBefore?: number
  tokensAfter?: number
}): UiMessage[] {
  const turns = parseChatTurns(input.body)
  const summary = input.summary?.trim() ?? ''
  const covers = summary ? Math.max(0, Math.min(turns.length, Math.trunc(input.summary_covers ?? 0))) : 0
  const rest = turns.slice(covers).map((t, i) => turnToUi(t, i + covers))
  if (summary) {
    return [
      summaryMessage(
        { text: summary, covers, ...(input.tokensBefore !== undefined ? { tokensBefore: input.tokensBefore } : {}), ...(input.tokensAfter !== undefined ? { tokensAfter: input.tokensAfter } : {}) },
        { before: turns.length, after: 1 + (turns.length - covers) },
      ),
      ...rest,
    ]
  }
  return rest
}

function messagesFromChat(chat: ChatEntity): UiMessage[] {
  return messagesFromTranscript({
    body: chat.body,
    summary: chat.summary,
    summary_covers: chat.summary_covers,
    tokensBefore: chat.tokensBefore,
    tokensAfter: chat.tokensAfter,
  })
}

/** Restore the context meter (last usage + window) from persisted turn meta. */
function offlineMeterFromChat(chat: ChatEntity): {
  lastUsage: { promptTokens: number; completionTokens: number } | null
  contextWindow: number | null
} {
  const turns = parseChatTurns(chat.body)
  let lastUsage: { promptTokens: number; completionTokens: number } | null = null
  let contextWindow: number | null = null
  for (const t of turns) {
    if (t.meta?.tokens) lastUsage = t.meta.tokens
    if (typeof t.meta?.contextWindow === 'number') contextWindow = t.meta.contextWindow
  }
  return { lastUsage, contextWindow }
}

function tempTurns(messages: UiMessage[]): { role: 'user' | 'assistant'; content: string }[] {
  return messages
    .filter((m) => !m.summary && (m.content.trim() || m.tools.length))
    .map((m) => ({
      role: m.role,
      content: [m.quote ? formatQuotePrompt(m.quote) : '', m.content.trim() || (m.tools.length ? '[tool calls only]' : '')]
        .filter(Boolean)
        .join('\n\n'),
    }))
    .filter((m) => m.content.length > 0)
}

/** Rough live token estimate for the context meter before the first usage frame. */
export function estimateHistoryTokens(messages: UiMessage[]): number {
  let chars = 0
  for (const m of messages) {
    chars += m.content.length
    if (m.summary) chars += m.summary.text.length
    for (const t of m.tools) chars += t.name.length + JSON.stringify(t.args ?? '').length + (t.summary?.length ?? 0)
  }
  return Math.ceil(chars / 4)
}

export const useChatStore = create<ChatState>()((set, get) => {
  /** Patch a message in whichever session owns it (active transcript or a live background buffer). */
  const patchMessageFor = (key: string, id: string, patch: (m: UiMessage) => UiMessage) => {
    if (key === chatSessionKey(get())) {
      set((st) => ({ messages: st.messages.map((m) => (m.id === id ? patch(m) : m)) }))
    } else {
      const arr = backgroundMessages.get(key) ?? []
      backgroundMessages.set(
        key,
        arr.map((m) => (m.id === id ? patch(m) : m)),
      )
    }
  }

  const clearInterruptedError = (s: ChatSessionState): ChatSessionState =>
    s.error?.title === INTERRUPTED_ERROR_TITLE ? { ...s, error: null } : s
  const updateSession = (key: string, patch: Partial<ChatSessionState>) => {
    set((st) => {
      const cur = st.sessions[key]
      const base: ChatSessionState =
        cur ??
        {
          key,
          chatId: key === 'new' || key === 'temp' ? null : key,
          mode: key === 'temp' ? 'temp' : key === 'new' ? 'new' : 'chat',
          isStreaming: false,
          isCompressing: false,
          status: null,
          waitingApproval: false,
          unread: false,
          error: null,
          updatedAt: Date.now(),
        }
      // A caller that knows when the thing actually happened (e.g. a recovered turn
      // journal's timestamp) can pin updatedAt; otherwise it tracks "now".
      return { sessions: { ...st.sessions, [key]: { ...base, ...patch, updatedAt: patch.updatedAt ?? Date.now() } } }
    })
  }

  const syncActiveStreaming = () => {
    const st = get()
    const key = chatSessionKey(st)
    set({ isStreaming: !!st.sessions[key]?.isStreaming })
  }

  /** Load a dirty turn journal for the active saved chat and append its synthetic recovered message. */
  const loadRecoveryFor = async (chatId: string): Promise<void> => {
    try {
      const res = await fetch(`/api/ai/chat/journal?chatId=${encodeURIComponent(chatId)}`)
      if (!res.ok) return
      const json = (await res.json()) as { turn?: RecoveredTurn | null }
      if (!json.turn || get().activeChatId !== chatId || get().mode !== 'chat') return
      const rec = json.turn
      // A live session for this chat already owns the UI messages.
      if (get().sessions[chatId]?.isStreaming) return
      set((st) => ({
        recovery: rec,
        messages: [...st.messages, recoveredToUi(rec)],
      }))
      notifyHealthRefresh()
    } catch {
      /* recovery is best-effort; the chat still loads from disk */
    }
  }

  const stopActivePoll = (chatId: string) => {
    const timer = activePolls.get(chatId)
    if (timer) clearTimeout(timer)
    activePolls.delete(chatId)
  }

  const reloadAfterRemoteTurn = async (chatId: string): Promise<void> => {
    stopActivePoll(chatId)
    try {
      const chat = await vaultClient.getChat(chatId)
      const persisted = messagesFromChat(chat)
      if (get().activeChatId === chatId && get().mode === 'chat') {
        const meter = offlineMeterFromChat(chat)
        const sel = modelSelectionFromChat(chat)
        set({
          messages: persisted,
          isStreaming: false,
          recovery: null,
          lastUsage: meter.lastUsage,
          contextWindow: meter.contextWindow ?? get().contextWindow,
          ...(sel ? { modelSelection: sel, modelLabel: modelLabelFor(sel) } : {}),
        })
        updateSession(chatId, { isStreaming: false, remote: false, stopping: false, status: null, waitingApproval: false })
      } else if (backgroundMessages.has(chatId)) {
        backgroundMessages.set(chatId, persisted)
        updateSession(chatId, { isStreaming: false, remote: false, stopping: false, status: null, waitingApproval: false })
      } else {
        updateSession(chatId, { isStreaming: false, remote: false, stopping: false, status: null, waitingApproval: false })
      }
    } catch {
      updateSession(chatId, { isStreaming: false, remote: false, stopping: false, status: null, waitingApproval: false })
      if (get().activeChatId === chatId) set({ isStreaming: false })
    }
    if (chatSessionKey(get()) === chatId) set({ isStreaming: false })
    notifyHealthRefresh()
    void get().loadConversations().catch(() => {})
  }

  const scheduleActivePoll = (chatId: string) => {
    stopActivePoll(chatId)
    const timer = setTimeout(() => void pollActiveTurn(chatId), 650)
    activePolls.set(chatId, timer)
  }

  const pollActiveTurn = async (chatId: string): Promise<void> => {
    activePolls.delete(chatId)
    const data = await fetchActiveTurn(chatId)
    if (get().sessions[chatId]?.stopping) return
    if (!data) {
      // Transient network error: retry while the session is still marked remote.
      if (get().sessions[chatId]?.remote) scheduleActivePoll(chatId)
      return
    }
    if (!data.active) {
      await reloadAfterRemoteTurn(chatId)
      return
    }
    const msg = remoteTurnMessage(chatId, data)
    const activeNow = get().activeChatId === chatId && get().mode === 'chat'
    if (activeNow) {
      set((st) => ({
        messages: st.messages.some((m) => m.id === msg.id)
          ? st.messages.map((m) => (m.id === msg.id ? msg : m))
          : [...st.messages, msg],
        isStreaming: true,
      }))
    } else {
      const cur = backgroundMessages.get(chatId) ?? []
      backgroundMessages.set(
        chatId,
        cur.some((m) => m.id === msg.id) ? cur.map((m) => (m.id === msg.id ? msg : m)) : [...cur, msg],
      )
    }
    updateSession(chatId, {
      chatId,
      mode: 'chat',
      isStreaming: true,
      remote: true,
      status: msg.status ?? null,
      waitingApproval: (msg.approvals?.length ?? 0) > 0,
    })
    scheduleActivePoll(chatId)
  }

  /** Attach the renderer to a turn that is still running on the server (e.g. after page refresh). */
  const attachActiveTurn = async (chatId: string): Promise<boolean> => {
    const data = await fetchActiveTurn(chatId)
    if (!data?.active) return false
    if (get().activeChatId !== chatId || get().mode !== 'chat') return false
    const msg = remoteTurnMessage(chatId, data)
    set((st) => ({
      messages: st.messages.some((m) => m.id === msg.id)
        ? st.messages.map((m) => (m.id === msg.id ? msg : m))
        : [...st.messages, msg],
      isStreaming: true,
      recovery: null,
    }))
    updateSession(chatId, {
      chatId,
      mode: 'chat',
      isStreaming: true,
      remote: true,
      stopping: false,
      waitingApproval: (msg.approvals?.length ?? 0) > 0,
      status: msg.status ?? 'Working…',
      modelSelection: get().modelSelection,
    })
    scheduleActivePoll(chatId)
    return true
  }

  const denyMessageApprovals = (m: UiMessage): UiMessage => ({
    ...m,
    approvals: (m.approvals ?? []).map((a) => (a.decision == null ? { ...a, decision: 'deny' as const, sending: false } : a)),
  })

  return {
    conversations: [],
    conversationsLoading: false,
    activeChatId: null,
    mode: 'new',
    surface: 'chat',
    draftProjectRoot: null,
    draftProjectName: null,
    messages: [],
    isStreaming: false,
    isCompressing: false,
    compressQueued: false,
    notice: null,
    deletedChat: null,
    modelLabel: null,
    chatSettings: DEFAULT_CHAT_SETTINGS,
    modelSelection: null,
    defaultModelSelection: null,
    sessions: {},
    recovery: null,
    vaultAgentPreset: 'default',
    agentPreset: null,
    approvalOverride: null,
    contextWindow: null,
    replyTo: null,
    autoCompressAt: 0.9,
    lastUsage: null,
    tempSummary: null,

    loadConversations: async () => {
      if (get().conversations.length === 0) set({ conversationsLoading: true })
      try {
        const { chats } = await vaultClient.listChats()
        const sorted = [...chats].sort((a, b) => (b.updated || '').localeCompare(a.updated || ''))
        set({ conversations: sorted, conversationsLoading: false })
      } catch {
        set({ conversationsLoading: false })
      }
    },

    applyChatFileEvent: (e) => {
      if (e.type === 'file_changed') {
        void get().loadConversations()
        return
      }
      if (e.type !== 'file_removed') return
      const id = typeof e.id === 'string' && e.id ? e.id : null
      const path = e.path
      const st = get()
      const matches = (c: ChatSummary) => (!!id && c.id === id) || c.path === path
      const removedIds = new Set(st.conversations.filter(matches).map((c) => c.id))
      if (id) removedIds.add(id)
      const activeConv = st.conversations.find((c) => c.id === st.activeChatId)
      const activeGone =
        st.mode === 'chat' &&
        !!st.activeChatId &&
        (removedIds.has(st.activeChatId) || (activeConv ? activeConv.path === path : false))
      const goneTitle = activeConv?.title || 'Chat'
      const activeGoneId = st.activeChatId
      const sessions = { ...st.sessions }
      for (const goneId of removedIds) {
        delete sessions[goneId]
        backgroundMessages.delete(goneId)
        sessionControllers.get(goneId)?.abort()
        sessionControllers.delete(goneId)
      }
      const conversations = st.conversations.filter((c) => !matches(c) && !removedIds.has(c.id))
      if (activeGone) {
        set({
          conversations,
          sessions,
          mode: 'new',
          activeChatId: null,
          messages: [],
          isStreaming: false,
          notice: null,
          deletedChat: activeGoneId ? { id: activeGoneId, title: goneTitle } : null,
          lastUsage: null,
          tempSummary: null,
          recovery: null,
          agentPreset: readStoredPreset(chatPresetStorageKey('new', null)),
        })
      } else {
        set({ conversations, sessions })
      }
      void get().loadConversations()
    },

    loadModelLabel: async () => {
      try {
        const cfg = await localClient.getConfig()
        const hasModel = !!cfg.model.model?.trim()
        const sel: ModelSelection = {
          provider: cfg.model.provider,
          model: cfg.model.model,
          effort: cfg.model.effort ?? null,
          thinking: typeof cfg.model.thinking === 'boolean' ? cfg.model.thinking : null,
        }
        const cur = get()
        const onSavedChat = cur.mode === 'chat' && !!cur.activeChatId
        set({
          defaultModelSelection: hasModel ? sel : null,
          // A saved chat keeps its own model; only new/temp chats follow the config default.
          ...(onSavedChat ? {} : (hasModel ? { modelSelection: sel, modelLabel: modelLabelFor(sel) } : { modelSelection: null, modelLabel: 'No model selected' })),
          chatSettings: chatSettingsFromConfig((cfg as unknown as { ui?: unknown }).ui),
          autoCompressAt:
            typeof cfg.agent?.auto_compress_at === 'number' ? cfg.agent.auto_compress_at : get().autoCompressAt,
          vaultAgentPreset: cfg.agent?.preset === 'light' || cfg.agent?.preset === 'max' ? cfg.agent.preset : 'default',
        })
      } catch {
        if (!get().modelLabel) set({ modelLabel: 'No model selected' })
      }
    },

    newChat: (surface) => {
      openChatSeq += 1
      useChatSwitchStore.getState().setPendingActiveId(null)
      const st = get()
      const nextSurface = surface ?? st.surface
      const oldKey = chatSessionKey(st)
      const oldSess = st.sessions[oldKey]
      // Keep a streaming background chat alive when you start/view another chat.
      stashOnLeave(oldKey, st.messages, oldSess)
      set({
        mode: 'new',
        activeChatId: null,
        surface: nextSurface,
        draftProjectRoot: null,
        draftProjectName: null,
        messages: [],
        isStreaming: false,
        notice: null,
        deletedChat: null,
        lastUsage: null,
        tempSummary: null,
        recovery: null,
        ...newChatModel(st),
        agentPreset: readStoredPreset(chatPresetStorageKey('new', null)),
        approvalOverride: null,
      })
    },

    setDraftSurface: (surface) => {
      const st = get()
      if (st.mode !== 'new' || st.surface === surface) return
      set({
        surface,
        ...(surface === 'chat' ? { draftProjectRoot: null, draftProjectName: null } : {}),
      })
    },

    setActiveProject: async (project) => {
      const st = get()
      const root = project.root?.trim() || null
      const name = root ? (project.name?.trim() || root.split(/[\\/]/).filter(Boolean).pop() || 'Project') : null
      if (st.mode !== 'chat' || !st.activeChatId) {
        set({ draftProjectRoot: root, draftProjectName: name })
        return
      }
      const id = st.activeChatId
      const withProject = (c: ChatSummary): ChatSummary => {
        const { project_root: _oldRoot, project_name: _oldName, ...rest } = c
        return root ? { ...rest, project_root: root, project_name: name ?? 'Project' } : rest
      }
      const before = st.conversations
      set({ conversations: before.map((c) => (c.id === id ? withProject(c) : c)) })
      try {
        const updated = await vaultClient.setChatProject(id, { root, name })
        set((cur) => ({ conversations: cur.conversations.map((c) => (c.id === id ? updated : c)) }))
      } catch (e) {
        set({ conversations: before, notice: { kind: 'error', text: e instanceof Error ? e.message : String(e) } })
      }
    },

    startTempChat: () => {
      openChatSeq += 1
      useChatSwitchStore.getState().setPendingActiveId(null)
      const st = get()
      const oldKey = chatSessionKey(st)
      const oldSess = st.sessions[oldKey]
      if (oldKey === 'temp' && (oldSess?.isStreaming || oldSess?.isCompressing)) {
        sessionControllers.get('temp')?.abort()
        sessionControllers.delete('temp')
        backgroundMessages.delete('temp')
      } else {
        stashOnLeave(oldKey, st.messages, oldSess)
      }
      const sessions = { ...st.sessions }
      delete sessions.temp
      set({
        mode: 'temp',
        activeChatId: null,
        surface: 'chat',
        draftProjectRoot: null,
        draftProjectName: null,
        messages: [],
        isStreaming: false,
        notice: null,
        deletedChat: null,
        lastUsage: null,
        tempSummary: null,
        recovery: null,
        sessions,
        ...newChatModel(st),
        agentPreset: readStoredPreset(chatPresetStorageKey('temp', null)),
        approvalOverride: null,
      })
    },

    openChat: async (id) => {
      const st = get()
      // Clicking through chats replaces the focused chat tab instead of adding a new tab per
      // click. Explicit "Open in new tab" pre-adds the id, so it still creates a separate tab.
      try {
        const cts = useChatTabsStore.getState()
        cts.hydrate()
        const liveIds = useChatTabsStore.getState().openIds
        if (id && !liveIds.includes(id)) {
          const prevActive = st.activeChatId
          if (prevActive && prevActive !== id && liveIds.includes(prevActive)) {
            useChatTabsStore.getState().replaceTab(prevActive, id)
            // Keep the replaced tab in the same header slot (same behavior as note tab switching).
            try {
              const oldKey = chatHeaderKey(prevActive)
              const newKey = chatHeaderKey(id)
              const order = useStore.getState().headerTabOrder
              const i = order.indexOf(oldKey)
              if (i >= 0) {
                const next = [...order]
                const j = next.indexOf(newKey)
                if (j >= 0 && j !== i) next.splice(i, 1)
                else next[i] = newKey
                useStore.setState({ headerTabOrder: Array.from(new Set(next)) })
              }
            } catch {
              /* header order unavailable */
            }
          } else {
            useChatTabsStore.getState().add(id)
          }
        }
      } catch {
        /* tab store unavailable — keep chat opening */
      }
      const oldKey = chatSessionKey(st)
      const oldSess = st.sessions[oldKey]
      try {
        // Highlight the target tab immediately while the transcript loads (note-tab-like switch).
        if (id !== st.activeChatId || st.mode !== 'chat') useChatSwitchStore.getState().setPendingActiveId(id)
      } catch {
        /* other store unavailable */
      }
      if (oldKey !== id) stashOnLeave(oldKey, st.messages, oldSess)
      const liveSess = st.sessions[id]
      const liveBuf = backgroundMessages.get(id)
      const sessions = { ...st.sessions }
      if (sessions[id]) sessions[id] = { ...clearInterruptedError(sessions[id]), unread: false }
      if (oldKey === id && oldSess?.isStreaming) {
        set({ sessions })
        useChatSwitchStore.getState().setPendingActiveId(null)
        return
      }
      if (liveSess && liveBuf) {
        // Switching back to a chat that kept streaming in the background: show its live transcript.
        // Once opened, the active state owns the messages; drop the background copy so it can't go stale.
        const restored = liveSess.isStreaming || liveSess.isCompressing ? liveBuf : settleOrphanStreaming(liveBuf)
        backgroundMessages.delete(id)
        if (liveSess.remote && liveSess.isStreaming && !activePolls.has(id)) scheduleActivePoll(id)
        const conv = st.conversations.find((c) => c.id === id)
        const liveFallback = newChatModel(st)
        const liveSel = liveSess.modelSelection ?? (conv ? modelSelectionFromChat(conv) : null) ?? liveFallback.modelSelection
        set({
          mode: 'chat',
          activeChatId: id,
          surface: conv?.session_mode === 'code' ? 'code' : 'chat',
          draftProjectRoot: null,
          draftProjectName: null,
          messages: restored,
          isStreaming: liveSess.isStreaming,
          notice: null,
          deletedChat: null,
          modelSelection: liveSel,
          modelLabel: liveSel ? modelLabelFor(liveSel) : conv?.model ?? liveFallback.modelLabel,
          lastUsage: liveSess.lastUsage ?? null,
          contextWindow: liveSess.contextWindow ?? null,
          tempSummary: null,
          recovery: null,
          sessions,
          agentPreset: readStoredPreset(chatPresetStorageKey('chat', id)),
          approvalOverride: null,
        })
        useChatSwitchStore.getState().setPendingActiveId(null)
        return
      }
      // No live buffer: disk is the source of truth. Fetch first so the previous chat stays on screen
      // (clearing messages first flashed the empty landing screen), then swap the whole state at once.
      backgroundMessages.delete(id)
      const seq = ++openChatSeq
      try {
        const chat = await vaultClient.getChat(id)
        if (seq !== openChatSeq) return
        const cur = get()
        // Pick up anything the previous chat's live stream wrote while this one was loading.
        if (oldKey !== id && backgroundMessages.has(oldKey)) backgroundMessages.set(oldKey, cur.messages)
        const meter = offlineMeterFromChat(chat)
        const loadedMsgs = messagesFromChat(chat)
        const lastTurnModel = [...loadedMsgs].reverse().find((m) => typeof m.model === 'string' && m.model.trim())?.model
        const chatModel = chatModelForOpen(chat, lastTurnModel, newChatModel(cur))
        const nextSessions = { ...cur.sessions }
        if (nextSessions[id]) nextSessions[id] = { ...clearInterruptedError(nextSessions[id]), unread: false }
        set({
          mode: 'chat',
          activeChatId: id,
          surface: chat.session_mode === 'code' ? 'code' : 'chat',
          draftProjectRoot: null,
          draftProjectName: null,
          messages: loadedMsgs,
          isStreaming: false,
          notice: null,
          deletedChat: null,
          ...chatModel,
          lastUsage: meter.lastUsage,
          contextWindow: meter.contextWindow,
          tempSummary: null,
          recovery: null,
          sessions: nextSessions,
          agentPreset: readStoredPreset(chatPresetStorageKey('chat', id)),
          approvalOverride: null,
        })
        useChatSwitchStore.getState().setPendingActiveId(null)
        const attached = await attachActiveTurn(id)
        if (!attached && get().activeChatId === id) await loadRecoveryFor(id)
      } catch (e) {
        if (useChatSwitchStore.getState().pendingActiveId === id) {
          useChatSwitchStore.getState().setPendingActiveId(null)
        }
        if (isChatNotFound(e)) {
          // Deleted on disk (or already gone): drop the stale row and show the deleted-chat notice.
          const title = get().conversations.find((c) => c.id === id)?.title ?? 'Chat'
          const sessions = { ...get().sessions }
          delete sessions[id]
          backgroundMessages.delete(id)
          sessionControllers.get(id)?.abort()
          sessionControllers.delete(id)
          set((st) => ({
            conversations: st.conversations.filter((c) => c.id !== id),
            sessions,
            ...(st.activeChatId === id
              ? {
                  mode: 'new' as const,
                  activeChatId: null,
                  messages: [],
                  isStreaming: false,
                  notice: null,
                  deletedChat: { id, title },
                  lastUsage: null,
                  tempSummary: null,
                  recovery: null,
                  ...newChatModel(st),
                  agentPreset: readStoredPreset(chatPresetStorageKey('new', null)),
                }
              : {}),
          }))
          void get().loadConversations()
          return
        }
        if (get().activeChatId === id) set({ notice: { kind: 'error', text: e instanceof Error ? e.message : String(e) } })
      }
    },

    send: async (raw, opts) => {
      const text = raw.trim()
      const s = get()
      const mode = opts?.mode ?? 'normal'
      const startKey = chatSessionKey(s)
      const existing = s.sessions[startKey]
      const busy = s.isStreaming || s.isCompressing || !!existing?.isStreaming || !!existing?.isCompressing
      if (busy) {
        // Queue control: a message typed while a reply is running waits for the next turn instead
        // of being dropped. Steer (send into the live turn) is a separate explicit action.
        if (mode === 'normal' && opts?.hideUser !== true && (text.length > 0 || (opts?.attachments?.length ?? 0) > 0)) {
          const list = queuedSends.get(startKey) ?? []
          if (list.length < 5) {
            list.push({ text, ...(opts?.attachments?.length ? { opts } : {}) })
            queuedSends.set(startKey, list)
            updateSession(startKey, { queued: list.length })
          }
        }
        return
      }
      const hideUser = opts?.hideUser === true
      if (!text && mode === 'normal' && !hideUser && !(opts?.attachments?.length)) return
      if (mode === 'normal' && !hideUser && (text === '/continue' || text === '/retry')) {
        if (text === '/continue') await get().continueReply()
        else await get().retryReply()
        return
      }
      if (mode === 'normal' && !hideUser && (text === '/compress' || text === '/compact')) {
        await get().compress()
        return
      }
      set({ notice: null })

      const prev = settleOrphanStreaming(s.messages)
      const clearRecovery = mode === 'normal' && !hideUser
      const reply = mode === 'normal' && !hideUser ? s.replyTo : null
      const promptForModel = reply ? `${formatQuotePrompt(reply)}\n\n${text}` : text
      const history = s.mode === 'temp' ? tempTurns(prev) : undefined
      const userMsg: UiMessage = {
        id: nextId('u'),
        role: 'user',
        content: text,
        tools: [],
        at: Date.now(),
        ...(reply ? { quote: { author: reply.author, text: reply.text } } : {}),
        ...(opts?.attachments?.length ? { attachments: opts.attachments } : {}),
      }
      const aId = nextId('a')
      const startedAt = opts?.startedAt ?? Date.now()
      const assistant: UiMessage = {
        id: aId,
        role: 'assistant',
        content: '',
        tools: opts?.preSteps ?? [],
        streaming: true,
        status: opts?.initialStatus ?? null,
        statusProgress: !!opts?.initialStatus,
        startedAt,
        statusStartedAt: startedAt,
      }
      const turnId = makeTurnId()
      const ctrl = new AbortController()
      let sessionKey = startKey
      sessionControllers.set(sessionKey, ctrl)
      sessionTurnIds.set(sessionKey, turnId)
      updateSession(sessionKey, {
        chatId: s.mode === 'chat' ? s.activeChatId : null,
        mode: s.mode,
        isStreaming: true,
        isCompressing: false,
        status: opts?.initialStatus ?? null,
        waitingApproval: false,
        unread: false,
        error: null,
        stopping: false,
        remote: false,
        modelSelection: s.modelSelection,
      })
      const replaceLast = opts?.replaceLastAssistant === true && prev.length > 0 && prev[prev.length - 1].role === 'assistant'
      set({
        messages: replaceLast ? [...prev.slice(0, -1), assistant] : hideUser ? [...prev, assistant] : [...prev, userMsg, assistant],
        isStreaming: true,
        replyTo: null,
        ...(clearRecovery ? { recovery: null } : {}),
      })

      const patchA = (patch: (m: UiMessage) => UiMessage) => patchMessageFor(sessionKey, aId, patch)
      let currentChatId = s.mode === 'chat' ? s.activeChatId : null
      let streamErrored = false
      let doneSeen = false
      let variantChatId: string | null = null
      let statusLocked = !!opts?.initialStatus
      let nonOkInfo: AgentErrorInfo | null = null
      const fallbackProvider = s.modelSelection?.provider
      const fallbackModel = s.modelSelection?.model

      try {
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            prompt: promptForModel,
            ...(applyAskCanvasView(currentViewContext()) ? { view: applyAskCanvasView(currentViewContext()) } : {}),
            ...(s.modelSelection?.provider ? { provider: s.modelSelection.provider } : {}),
            ...(s.modelSelection?.model ? { model: s.modelSelection.model } : {}),
            ...(mode !== 'normal' ? { mode } : {}),
            ...(hideUser && promptForModel.trim() ? { hiddenPrompt: true } : {}),
            ...(opts?.partialText ? { partialText: opts.partialText } : {}),
            ...(opts?.variant ? { variant: true } : {}),
            ...(s.modelSelection?.effort ? { effort: s.modelSelection.effort } : {}),
            ...(typeof s.modelSelection?.thinking === 'boolean' ? { thinking: s.modelSelection.thinking } : {}),
            ...(s.agentPreset ? { agentPreset: s.agentPreset } : {}),
            ...(s.approvalOverride ? { approvalMode: s.approvalOverride } : {}),
            ...(opts?.attachments?.length ? { attachments: opts.attachments.map((a) => ({ id: a.id })) } : {}),
            ...(currentChatId ? { chatId: currentChatId } : {}),
            ...(s.mode === 'new' && s.surface === 'code'
              ? {
                  sessionMode: 'code',
                  ...(s.draftProjectRoot
                    ? { projectRoot: s.draftProjectRoot, ...(s.draftProjectName ? { projectName: s.draftProjectName } : {}) }
                    : {}),
                }
              : {}),
            ...(s.mode === 'temp' ? { isTempChat: true, history } : {}),
          }),
        })
        if (!res.ok) {
          const j = (await res.json().catch(() => null)) as { error?: string } | null
          nonOkInfo = normalizeErrorInfo(j, {
            message: j?.error || `Request failed (${res.status})`,
            provider: fallbackProvider,
            model: fallbackModel,
          })
          throw new Error(nonOkInfo.message)
        }
        await pumpSse(res, (frame) => {
          if (typeof frame.error === 'string') {
            streamErrored = true
            const info = normalizeErrorInfo(frame as { error: string }, {
              message: frame.error,
              provider: fallbackProvider,
              model: fallbackModel,
            })
            patchA((m) => ({
              ...denyMessageApprovals(m),
              streaming: false,
              narration: undefined,
            narrationLive: false,
              durationMs: m.startedAt ? Date.now() - m.startedAt : undefined,
              at: Date.now(),
              status: null,
              finalStatus: null,
              error: frame.error as string,
              errorInfo: info,
              statusProgress: false,
              progressPct: null,
              model: typeof frame.model === 'string' ? frame.model : m.model,
            }))
            updateSession(sessionKey, { isStreaming: false, status: null, waitingApproval: false, error: info })
            if (chatSessionKey(get()) === sessionKey) set({ isStreaming: false })
            else syncActiveStreaming()
            return
          }
          if (streamErrored) return
          if (frame.type === 'session') {
            const cid = typeof frame.chatId === 'string' && frame.chatId ? frame.chatId : null
            if (typeof frame.turnId === 'string' && frame.turnId) sessionTurnIds.set(sessionKey, frame.turnId)
            if (cid && s.mode !== 'temp') {
              updateSession(sessionKey, { chatId: cid })
              if (sessionKey !== cid) {
                // The server created/saved the chat on its first message — promote the client session key
                // immediately (not only on `done`) so leaving/returning keeps the live stream, status and sidebar row.
                const oldKey = sessionKey
                const now = get()
                const activeKeyNow = chatSessionKey(now)
                const isBackground = backgroundMessages.has(oldKey) || activeKeyNow !== oldKey
                const newSessions = { ...now.sessions }
                const oldS = newSessions[oldKey]
                delete newSessions[oldKey]
                if (oldS) newSessions[cid] = { ...oldS, key: cid, chatId: cid, mode: 'chat' }
                const existingCtrl = sessionControllers.get(oldKey)
                if (existingCtrl) {
                  sessionControllers.delete(oldKey)
                  sessionControllers.set(cid, existingCtrl)
                }
                const existingTurn = sessionTurnIds.get(oldKey)
                if (existingTurn) {
                  sessionTurnIds.delete(oldKey)
                  sessionTurnIds.set(cid, existingTurn)
                }
                if (isBackground) {
                  const buf = backgroundMessages.get(oldKey)
                  if (buf) {
                    backgroundMessages.delete(oldKey)
                    backgroundMessages.set(cid, buf)
                  }
                  sessionKey = cid
                  set({ sessions: newSessions })
                } else {
                  backgroundMessages.delete(oldKey)
                  sessionKey = cid
                  set({ sessions: newSessions, activeChatId: cid, mode: 'chat' })
                }
                void get().loadConversations()
              }
            }
            // Now that this renderer knows the live chat id, a health refresh can't flash the
            // current turn's journal as an "interrupted reply".
            notifyHealthRefresh()
            return
          }
          if (typeof frame.contextWindow === 'number' && frame.contextWindow > 0) {
            const cw = Math.round(frame.contextWindow)
            updateSession(sessionKey, { contextWindow: cw })
            if (sessionKey === chatSessionKey(get())) set({ contextWindow: cw })
          }
          if (typeof frame.status === 'string') {
            if (!statusLocked) {
              patchA((m) => ({
                ...m,
                status: frame.status as string,
                quiet: false,
                statusProgress: frame.progress === true,
                progressPct: null,
                statusStartedAt:
                  frame.status !== m.status
                    ? m.status === null || m.status === 'thinking'
                      ? (m.startedAt ?? Date.now())
                      : Date.now()
                    : (m.statusStartedAt ?? m.startedAt ?? Date.now()),
              }))
              updateSession(sessionKey, { status: frame.status as string })
            }
            return
          }
          if (frame.type === 'progress' && typeof frame.pct === 'number') {
            if (!statusLocked) {
              const pct = Math.max(0, Math.min(100, frame.pct as number))
              patchA((m) => ({ ...m, progressPct: pct }))
            }
            return
          }
          if (typeof frame.content === 'string' && frame.content.length > 0) {
            statusLocked = false
            const delta = frame.content
            patchA((m) => ({
              ...m,
              content: m.content + delta,
              narration: undefined,
              narrationLive: false,
              narrationKey: null,
              statusProgress: false,
              progressPct: null,
            }))
            return
          }
          switch (frame.type) {
            case 'content_reset':
              statusLocked = false
              patchA((m) => ({ ...m, content: '', error: undefined, errorInfo: null }))
              break
            case 'quiet':
              patchA((m) => ({ ...m, quiet: true, status: null, statusProgress: false, progressPct: null }))
              updateSession(sessionKey, { status: null })
              break
            case 'narration': {
              const hop = typeof frame.hop === 'number' ? frame.hop : null
              if (typeof frame.delta === 'string' && frame.delta.length > 0) {
                statusLocked = false
                const delta = frame.delta
                patchA((m) => {
                  const sameHop = hop !== null && m.narrationKey === hop
                  return {
                    ...m,
                    narration: sameHop ? (m.narration ?? '') + delta : delta,
                    narrationKey: hop ?? m.narrationKey ?? null,
                    narrationLive: true,
                    statusProgress: false,
                    progressPct: null,
                  }
                })
              } else if (typeof frame.text === 'string' && frame.text.length > 0) {
                statusLocked = false
                patchA((m) => ({
                  ...m,
                  narration: frame.text as string,
                  narrationKey: hop ?? m.narrationKey ?? null,
                  narrationLive: frame.live === true,
                  statusProgress: false,
                  progressPct: null,
                }))
              }
              break
            }
            case 'commentary_end':
              // Move the streamed tool-hop draft out of the answer bubble into commentary (kept,
              // not retracted to status): no flash/back-to-status, and the final answer streams fresh.
              patchA((m) => {
                const piece = m.content.trim()
                if (!piece) return { ...m, content: '' }
                return {
                  ...m,
                  commentary: m.commentary ? `${m.commentary}\n\n${piece}` : piece,
                  content: '',
                }
              })
              break
            case 'text_reset':
              // Legacy frame from older streams: clears only the answer draft.
              patchA((m) => ({ ...m, content: '' }))
              break
            case 'thinking':
              patchA((m) => ({
                ...m,
                reasoning: (m.reasoning ?? '') + String(frame.delta ?? ''),
              }))
              break
            case 'tool_call':
              patchA((m) => {
                const next: UiToolCall = {
                  id: String(frame.id),
                  name: String(frame.name),
                  args: frame.args,
                  state: 'running' as const,
                  ...(typeof frame.hop === 'number' ? { hop: frame.hop } : {}),
                }
                // Retry badge: the model called the same tool with the same args again after it failed.
                const argsKey = JSON.stringify(frame.args ?? {})
                const retry = m.tools.some(
                  (t) => t.state === 'error' && t.name === next.name && JSON.stringify(t.args ?? {}) === argsKey,
                )
                return {
                  ...m,
                  narrationLive: false,
                  statusProgress: false,
                  progressPct: null,
                  tools: [...m.tools, ...(retry ? [{ ...next, retry: true }] : [next])],
                }
              })
              break
            case 'widget': {
              const w = frame.widget as UiWidget | undefined
              if (w && typeof w.id === 'string' && typeof w.code === 'string') {
                patchA((m) => ({
                  ...m,
                  widgets: [...(m.widgets ?? []).filter((x) => x.id !== w.id), { ...w, title: w.title || 'visual', surface: w.surface, width: w.width, ...(w.height ? { height: w.height } : {}) }],
                }))
              }
              break
            }
            case 'tool_result':
              patchA((m) => ({
                ...m,
                tools: m.tools.map((t) =>
                  t.id === frame.id
                    ? {
                        ...t,
                        state: frame.ok === false ? ('error' as const) : ('ok' as const),
                        summary: typeof frame.summary === 'string' ? frame.summary : undefined,
                        detail: typeof frame.detail === 'string' ? frame.detail : undefined,
                      }
                    : t,
                ),
                ...(() => {
                  // render_widget succeeded → show the visual in the chat right away (Visuals v2).
                  if (frame.name !== 'render_widget' || frame.ok === false) return {}
                  const tool = m.tools.find((t) => t.id === frame.id)
                  const wArgs = (tool?.args ?? {}) as { title?: unknown; widget_code?: unknown; surface?: unknown; width?: unknown; height?: unknown }
                  if (typeof wArgs.widget_code !== 'string' || !wArgs.widget_code.trim()) return {}
                  if ((m.widgets ?? []).some((w) => w.id === String(frame.id))) return {}
                  const disp = normalizeWidgetDisplay({ surface: wArgs.surface, width: wArgs.width, height: wArgs.height, code: wArgs.widget_code })
                  const widget: UiWidget = {
                    id: String(frame.id),
                    title: typeof wArgs.title === 'string' && wArgs.title.trim() ? wArgs.title.trim() : 'widget',
                    code: wArgs.widget_code,
                    surface: disp.surface,
                    width: disp.width,
                    ...(disp.height ? { height: disp.height } : {}),
                  }
                  return { widgets: [...(m.widgets ?? []), widget] }
                })(),
              }))
              break
            case 'approval_request': {
              const id = String(frame.id ?? '')
              if (!id) break
              patchA((m) => ({
                ...m,
                statusProgress: false,
                progressPct: null,
                approvals: [
                  ...(m.approvals ?? []).filter((a) => a.id !== id),
                  {
                    id,
                    command: String(frame.command ?? ''),
                    prefix: String(frame.prefix ?? ''),
                    ...(typeof frame.description === 'string' && frame.description ? { description: frame.description } : {}),
                    ...(typeof frame.reason === 'string' && frame.reason ? { reason: frame.reason } : {}),
                    ...(typeof frame.title === 'string' && frame.title ? { title: frame.title } : {}),
                    ...(typeof frame.note === 'string' && frame.note ? { note: frame.note } : {}),
                    ...(frame.allowAlways === false ? { allowAlways: false } : {}),
                    createdAt: Date.now(),
                    decision: null,
                  },
                ],
              }))
              updateSession(sessionKey, { waitingApproval: true })
              break
            }
            case 'approval_resolved': {
              const id = String(frame.id ?? '')
              const dec = frame.decision
              const choice: ApprovalChoice | null = dec === 'allow_once' || dec === 'allow_always' || dec === 'deny' ? dec : null
              if (!id || !choice) break
              patchA((m) => ({
                ...m,
                approvals: (m.approvals ?? []).map((a) => (a.id === id ? { ...a, decision: choice, sending: false } : a)),
              }))
              updateSession(sessionKey, { waitingApproval: countPendingApprovals(sessionKey) > 0 })
              break
            }
            case 'plan': {
              const steps = Array.isArray(frame.steps) ? (frame.steps as PlanStep[]) : null
              const phases = Array.isArray(frame.phases) ? (frame.phases as PlanPhase[]) : null
              if (!steps?.length && !phases?.length) break
              const plan: PlanState = {
                ...(phases?.length ? { phases } : { steps: steps ?? [] }),
                ...(typeof frame.explanation === 'string' && frame.explanation ? { explanation: frame.explanation } : {}),
                ...(typeof frame.change === 'string' && frame.change ? { change: frame.change } : {}),
              }
              patchA((m) => ({ ...m, plan }))
              break
            }
            case 'steer': {
              // The user steered the running reply: the engine added their note to the conversation.
              const note = typeof frame.text === 'string' ? frame.text.trim() : ''
              if (note) patchA((m) => ({ ...m, steerNotes: [...(m.steerNotes ?? []), note] }))
              break
            }
            case 'chat_title': {
              const tid = typeof frame.chatId === 'string' && frame.chatId ? frame.chatId : null
              const title = typeof frame.title === 'string' ? frame.title.trim() : ''
              if (tid && title) {
                const has = get().conversations.some((c) => c.id === tid)
                if (has) {
                  set((st) => ({
                    conversations: st.conversations.map((c) => (c.id === tid ? { ...c, title } : c)),
                  }))
                } else {
                  // Brand-new chat: the sidebar summary was created on disk before the first hop, so
                  // re-read the list to pick up the new session with its agent-chosen title.
                  void get().loadConversations()
                }
              }
              break
            }
            case 'ui_action': {
              // Agent surface actions (open_in_split / close_in_split / set_split, 5m.7c).
              void applyUiAction(frame.action)
              break
            }
            case 'usage': {
              const promptTokens = Number(frame.promptTokens) || 0
              const completionTokens = Number(frame.completionTokens) || 0
              const cached = Math.max(0, Math.min(promptTokens, Number(frame.cachedPromptTokens) || 0))
              const usage = {
                promptTokens,
                completionTokens,
                ...(cached > 0 ? { cachedPromptTokens: cached } : {}),
              }
              const fresh = promptTokens - cached + completionTokens
              patchA((m) => ({
                ...m,
                tokens: usage,
                turnTokens: {
                  fresh: (m.turnTokens?.fresh ?? 0) + fresh,
                  cached: (m.turnTokens?.cached ?? 0) + cached,
                },
              }))
              updateSession(sessionKey, { lastUsage: usage })
              if (sessionKey === chatSessionKey(get())) set({ lastUsage: usage })
              break
            }
            case 'compressed': {
              const cc = {
                tokensBefore: Number(frame.tokensBefore) || 0,
                tokensAfter: Number(frame.tokensAfter) || 0,
              }
              patchA((m) => ({ ...m, contextCompressed: cc }))
              break
            }
            case 'done': {
              doneSeen = true
              const chatId = typeof frame.chatId === 'string' && frame.chatId ? frame.chatId : null
              if (opts?.variant && chatId) variantChatId = chatId
              if (s.mode !== 'temp' && chatId) {
                currentChatId = chatId
                const oldKey = sessionKey
                if (oldKey !== chatId) {
                  const now = get()
                  const activeKeyNow = chatSessionKey(now)
                  const isBackground = backgroundMessages.has(oldKey) || activeKeyNow !== oldKey
                  const newSessions = { ...now.sessions }
                  const oldS = newSessions[oldKey]
                  delete newSessions[oldKey]
                  if (oldS) newSessions[chatId] = { ...oldS, key: chatId, chatId, mode: 'chat' }
                  const existingCtrl = sessionControllers.get(oldKey)
                  if (existingCtrl) {
                    sessionControllers.delete(oldKey)
                    sessionControllers.set(chatId, existingCtrl)
                  }
                  const existingTurn = sessionTurnIds.get(oldKey)
                  if (existingTurn) {
                    sessionTurnIds.delete(oldKey)
                    sessionTurnIds.set(chatId, existingTurn)
                  }
                  // Messages queued during the first turn of a brand-new chat follow the chat id.
                  const queuedForOld = queuedSends.get(oldKey)
                  if (queuedForOld) {
                    queuedSends.delete(oldKey)
                    queuedSends.set(chatId, [...queuedForOld, ...(queuedSends.get(chatId) ?? [])])
                  }
                  if (!isBackground) {
                    backgroundMessages.delete(oldKey)
                    sessionKey = chatId
                    set({ sessions: newSessions, activeChatId: chatId, mode: 'chat' })
                  } else {
                    const buf = backgroundMessages.get(oldKey)
                    if (buf) {
                      backgroundMessages.delete(oldKey)
                      backgroundMessages.set(chatId, buf)
                    }
                    sessionKey = chatId
                    set({ sessions: newSessions })
                  }
                }
              }
              // Tools may have created/edited vault items — refresh the app's entity list so sidebar + pill links see them.
              if (typeof window !== 'undefined') {
                void hydrateFromVault().catch(() => {})
                window.dispatchEvent(new Event('flowr:memory-updated'))
              }
              const final = typeof frame.final === 'string' ? frame.final : ''
              const stopped = frame.aborted === true || frame.stopped === true
              const finalStatus = typeof frame.finalStatus === 'string' && frame.finalStatus ? frame.finalStatus : null
              const doneUsageRaw = frame.usage as
                | { promptTokens?: unknown; completionTokens?: unknown; cachedPromptTokens?: unknown }
                | undefined
              const doneUsage = doneUsageRaw
                ? {
                    promptTokens: Number(doneUsageRaw.promptTokens) || 0,
                    completionTokens: Number(doneUsageRaw.completionTokens) || 0,
                    ...(Number(doneUsageRaw.cachedPromptTokens) > 0
                      ? { cachedPromptTokens: Number(doneUsageRaw.cachedPromptTokens) }
                      : {}),
                  }
                : null
              const doneTurnRaw = frame.turnTokens as { fresh?: unknown; cached?: unknown } | undefined
              const doneTurnTokens = doneTurnRaw
                ? { fresh: Number(doneTurnRaw.fresh) || 0, cached: Number(doneTurnRaw.cached) || 0 }
                : null
              patchA((m) => ({
                ...denyMessageApprovals(m),
                ...(doneUsage ? { tokens: doneUsage } : {}),
                ...(doneTurnTokens ? { turnTokens: doneTurnTokens } : {}),
                streaming: false,
                narration: undefined,
                narrationLive: false,
                durationMs: m.startedAt ? Date.now() - m.startedAt : undefined,
                at: Date.now(),
                status: null,
                statusProgress: false,
                progressPct: null,
                content: final || ((m.widgets?.length ?? 0) > 0 ? '' : m.content),
                finalStatus: stopped ? null : finalStatus,
                model: typeof frame.model === 'string' ? frame.model : m.model,
                ...(stopped ? { stopped: true } : {}),
              }))
              if (typeof frame.model === 'string' && frame.model && sessionKey === chatSessionKey(get())) {
                set({ modelLabel: frame.model })
              }
              updateSession(sessionKey, { isStreaming: false, status: null, waitingApproval: false, error: null })
              break
            }
          }
        })
        if (variantChatId) {
          // Variant retries persist the alternates in the turn meta — re-read so the bubble carries
          // its variant list + active index (also covers a persisted error variant).
          await reloadAfterRemoteTurn(variantChatId)
        }
        if (!streamErrored && !doneSeen) {
          patchA((m) =>
            m.streaming
              ? {
                  ...denyMessageApprovals(m),
                  streaming: false,
                  narration: undefined,
            narrationLive: false,
                  durationMs: m.startedAt ? Date.now() - m.startedAt : undefined,
                  at: Date.now(),
                  status: null,
                  statusProgress: false,
                  progressPct: null,
                  finalStatus: null,
                }
              : m,
          )
        }
      } catch (e) {
        const name = (e as { name?: string } | null)?.name
        if (name === 'AbortError') {
          patchA((m) => ({
            ...denyMessageApprovals(m),
            streaming: false,
            narration: undefined,
            narrationLive: false,
            durationMs: m.startedAt ? Date.now() - m.startedAt : undefined,
            at: Date.now(),
            status: null,
            statusProgress: false,
            progressPct: null,
            finalStatus: null,
            stopped: true,
          }))
          updateSession(sessionKey, { isStreaming: false, status: null, waitingApproval: false })
        } else {
          const message = e instanceof Error ? e.message : String(e)
          const info =
            nonOkInfo ?? classifyAgentError({ message, provider: fallbackProvider, model: fallbackModel })
          patchA((m) => ({
            ...denyMessageApprovals(m),
            streaming: false,
            narration: undefined,
            narrationLive: false,
            durationMs: m.startedAt ? Date.now() - m.startedAt : undefined,
            at: Date.now(),
            status: null,
            statusProgress: false,
            progressPct: null,
            error: info.message,
            errorInfo: info,
          }))
          updateSession(sessionKey, { isStreaming: false, status: null, waitingApproval: false, error: info })
        }
      } finally {
        // A stopped turn may already have been replaced by the next turn on the same chat —
        // only the owner of the current controller/turn id may clear its session state.
        const ownsController = sessionControllers.get(sessionKey) === ctrl
        if (ownsController) {
          sessionControllers.delete(sessionKey)
          sessionTurnIds.delete(sessionKey)
          const activeKeyNow = chatSessionKey(get())
          updateSession(sessionKey, {
            isStreaming: false,
            status: null,
            waitingApproval: false,
            ...(activeKeyNow !== sessionKey ? { unread: true } : {}),
          })
          if (activeKeyNow === sessionKey) set({ isStreaming: false })
          else syncActiveStreaming()
        }
        // Apply settings queued during the turn now that it has finished (never mid-turn).
        void flushPendingChatModels()
        const after = get()
        const activeKeyAfter = chatSessionKey(after)
        if (pendingCompressKeys.has(sessionKey)) {
          pendingCompressKeys.delete(sessionKey)
          if (activeKeyAfter === sessionKey && !after.isCompressing) {
            set({ compressQueued: false })
            setTimeout(() => {
              void get().compress()
            }, 0)
          } else if (activeKeyAfter === sessionKey) {
            set({ compressQueued: false })
          }
        }
        // Queue control: messages typed while the turn was running go now, one per settled turn.
        const queued = queuedSends.get(sessionKey)
        if (queued?.length) {
          const next = queued.shift()!
          if (queued.length) queuedSends.set(sessionKey, queued)
          else queuedSends.delete(sessionKey)
          updateSession(sessionKey, { queued: queued.length })
          setTimeout(() => {
            const st2 = get()
            if (chatSessionKey(st2) === sessionKey) {
              void st2.send(next.text, next.opts)
            } else {
              // The user moved to another chat — keep the note queued for this session's next turn.
              const back = queuedSends.get(sessionKey) ?? []
              back.unshift(next)
              queuedSends.set(sessionKey, back)
              updateSession(sessionKey, { queued: back.length })
            }
          }, 0)
        }
        if (get().mode !== 'temp') await get().loadConversations()
        // A finished/stopped/errored turn may have removed its journal — re-check interrupted notices.
        notifyHealthRefresh()
      }
    },

    steer: async (text) => {
      const st = get()
      const key = chatSessionKey(st)
      if (!st.isStreaming && !st.sessions[key]?.isStreaming) return false
      const turnId = sessionTurnIds.get(key)
      const chatId = st.mode === 'chat' ? st.activeChatId : null
      try {
        const res = await fetch('/api/ai/chat/steer', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...(chatId ? { chatId } : {}), ...(turnId ? { turnId } : {}), text }),
        })
        const j = (await res.json().catch(() => null)) as { steered?: boolean } | null
        return j?.steered === true
      } catch {
        return false
      }
    },

    stop: () => {
      const st = get()
      const key = chatSessionKey(st)
      const ctrl = sessionControllers.get(key)
      const turnId = sessionTurnIds.get(key)
      const chatId = st.mode === 'chat' ? st.activeChatId : null
      const now = Date.now()
      const patchStopped = (arr: UiMessage[]) => arr.map((m) => stoppedMessagePatch(m, now))
      // Mark the session as stopping BEFORE aborting so health checks keep ignoring its journal
      // while the server aborts, saves the stopped turn and discards the journal (no false
      // "interrupted reply" notice after a normal Stop).
      updateSession(key, { isStreaming: false, status: null, waitingApproval: false, stopping: true, queued: 0 })
      // Stop cancels anything still queued for this chat too — the user chose to interrupt.
      queuedSends.delete(key)
      set((s) => ({
        isStreaming: false,
        messages: patchStopped(s.messages),
      }))
      if (backgroundMessages.has(key)) backgroundMessages.set(key, patchStopped(backgroundMessages.get(key)!))
      const remoteSession = !!st.sessions[key]?.remote
      if (remoteSession) stopActivePoll(key)
      const stopReq =
        chatId || turnId
          ? fetch('/api/ai/chat/stop', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              keepalive: true,
              body: JSON.stringify({ ...(chatId ? { chatId } : {}), ...(turnId ? { turnId } : {}) }),
            }).catch(() => null)
          : Promise.resolve(null)
      ctrl?.abort()
      void Promise.race([stopReq, new Promise((r) => setTimeout(r, 2600))]).then(() => {
        if (remoteSession && chatId) {
          void reloadAfterRemoteTurn(chatId)
        } else {
          updateSession(key, { stopping: false })
          notifyHealthRefresh()
          setTimeout(() => notifyHealthRefresh(), 350)
        }
      })
    },

    stopChat: (chatId) => {
      const st = get()
      if (st.mode === 'chat' && st.activeChatId === chatId) {
        get().stop()
        return
      }
      const key = chatId
      const ctrl = sessionControllers.get(key)
      const turnId = sessionTurnIds.get(key)
      const now = Date.now()
      const patchStopped = (arr: UiMessage[]) => arr.map((m) => stoppedMessagePatch(m, now))
      updateSession(key, { isStreaming: false, status: null, waitingApproval: false, stopping: true, queued: 0 })
      queuedSends.delete(key)
      if (backgroundMessages.has(key)) backgroundMessages.set(key, patchStopped(backgroundMessages.get(key)!))
      const remoteSession = !!st.sessions[key]?.remote
      if (remoteSession) stopActivePoll(key)
      if (ctrl) {
        sessionControllers.delete(key)
        ctrl.abort()
      }
      void fetch('/api/ai/chat/stop', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ ...(chatId ? { chatId } : {}), ...(turnId ? { turnId } : {}) }),
      })
        .catch(() => null)
        .then(() => {
          if (remoteSession && chatId) void reloadAfterRemoteTurn(chatId)
          updateSession(key, { stopping: false })
          notifyHealthRefresh()
          setTimeout(() => notifyHealthRefresh(), 350)
        })
    },

    continueReply: async () => {
      const st = get()
      if (st.mode === 'temp') {
        const partial = [...st.messages].reverse().find((m) => m.role === 'assistant' && m.content.trim())
        const prompt = partial
          ? 'Continue the previous reply from where it stopped. Do not repeat the text that was already written — pick up from the last sentence and finish the answer.'
          : 'The previous reply was stopped before any text was written. Answer the user’s last message now. Do not ask them to repeat it.'
        await get().send(prompt, { hideUser: true })
        return
      }
      if (!st.activeChatId) return
      const recovery = st.recovery
      const lastStopped = [...st.messages].reverse().find((m) => m.role === 'assistant' && m.stopped && !m.summary)
      const partialText = recovery?.text || lastStopped?.content || ''
      if (recovery) {
        set((s) => ({
          recovery: null,
          messages: s.messages.map((m) => (m.recovered ? { ...m, recovered: null, stopped: true } : m)),
        }))
      }
      await get().send('', { mode: 'continue', hideUser: true, partialText })
    },

    retryReply: async () => {
      const st = get()
      if (st.mode === 'temp') {
        let lastUser = -1
        for (let i = st.messages.length - 1; i >= 0; i--) {
          if (st.messages[i].role === 'user') {
            lastUser = i
            break
          }
        }
        if (lastUser < 0) return
        const userText = st.messages[lastUser].content
        set({ messages: st.messages.slice(0, lastUser + 1), recovery: null })
        await get().send(userText, { hideUser: true })
        return
      }
      if (!st.activeChatId) return
      let lastUser = -1
      for (let i = st.messages.length - 1; i >= 0; i--) {
        if (st.messages[i].role === 'user') {
          lastUser = i
          break
        }
      }
      if (lastUser >= 0) set({ messages: st.messages.slice(0, lastUser + 1), recovery: null })
      else set({ recovery: null })
      await get().send('', { mode: 'retry', hideUser: true })
    },

    retryVariant: async () => {
      const st = get()
      if (st.isStreaming || st.isCompressing) return
      if (st.mode === 'temp') {
        // Temp chats write nothing to disk — fall back to a plain retry.
        await get().retryReply()
        return
      }
      if (st.mode !== 'chat' || !st.activeChatId) return
      const msgs = st.messages
      const li = msgs.length - 1
      const target = msgs[li]
      if (!target || target.role !== 'assistant' || target.streaming || target.summary) return
      // Keep the current reply as variant 0 (existing variants are preserved).
      const base = target.variants?.length ? target.variants : [variantFromMessage(target)]
      const activeIdx = target.variants?.length ? (target.activeVariant ?? 0) : 0
      set({
        recovery: null,
        messages: msgs.map((m, i) => (i === li ? { ...m, variants: base, activeVariant: activeIdx } : m)),
      })
      await get().send('', { mode: 'retry', hideUser: true, variant: true, replaceLastAssistant: true })
    },

    switchVariant: async (turnIndex, index) => {
      const st = get()
      if (st.mode !== 'chat' || !st.activeChatId) return
      const msg = st.messages.find((m) => m.role === 'assistant' && m.turnIndex === turnIndex)
      if (!msg || !msg.variants || index < 0 || index >= msg.variants.length) return
      const prevActive = msg.activeVariant ?? 0
      if (prevActive === index) return
      set((s) => ({
        messages: s.messages.map((m) => (m.role === 'assistant' && m.turnIndex === turnIndex ? applyVariantToMessage(m, index) : m)),
      }))
      try {
        const res = await fetch('/api/ai/chat/variant', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chatId: st.activeChatId, turnIndex, activeVariant: index }),
        })
        if (!res.ok) throw new Error('variant switch failed')
      } catch {
        set((s) => ({
          messages: s.messages.map((m) =>
            m.role === 'assistant' && m.turnIndex === turnIndex
              ? applyVariantToMessage({ ...m, activeVariant: prevActive }, prevActive)
              : m,
          ),
          notice: { kind: 'error', text: 'Could not switch the reply variant.' },
        }))
      }
    },

    branchFromTurn: async (turnIndex, replacementText) => {
      const st = get()
      if (st.mode !== 'chat' || !st.activeChatId) return
      if (st.isStreaming || st.isCompressing || turnIndex < 0) return
      try {
        const res = await vaultClient.createBranch({
          chatId: st.activeChatId,
          turnIndex,
          ...(replacementText !== undefined ? { replacementText } : {}),
        })
        await get().loadConversations()
        await get().openChat(res.chatId)
        // The branch chat already ends with the (edited) user turn; ask the server to answer it.
        await get().send('', { mode: 'retry', hideUser: true })
      } catch (e) {
        set({ notice: { kind: 'error', text: e instanceof Error ? e.message : 'Could not create the branch.' } })
      }
    },

    discardRecovery: async () => {
      const st = get()
      const chatId = st.activeChatId
      if (st.mode === 'chat' && chatId) {
        try {
          const res = await fetch(`/api/ai/chat/journal?chatId=${encodeURIComponent(chatId)}`, { method: 'DELETE' })
          if (!res.ok) {
            const j = (await res.json().catch(() => null)) as { error?: string } | null
            set({ notice: { kind: 'error', text: j?.error || 'The reply is still running — stop it before discarding.' } })
            void get().openChat(chatId)
            return
          }
        } catch {
          /* journal discard is best-effort */
        }
      }
      set((s) => ({ recovery: null, messages: s.messages.filter((m) => !m.recovered) }))
      notifyHealthRefresh()
    },

    syncServerInbox: async () => {
      try {
        const res = await fetch('/api/ai/chat/inbox')
        if (!res.ok) return
        const data = (await res.json()) as {
          sessions?: Array<{ chatId?: unknown; status?: unknown }>
          approvals?: Array<{ id?: unknown; chatId?: unknown; command?: unknown; prefix?: unknown; description?: unknown; reason?: unknown; title?: unknown; note?: unknown; allowAlways?: unknown }>
          interrupted?: Array<{ chatId?: unknown; prompt?: unknown; updatedAt?: unknown }>
        }
        serverApprovals.clear()
        for (const a of data.approvals ?? []) {
          if (typeof a.id !== 'string' || typeof a.chatId !== 'string' || typeof a.command !== 'string') continue
          const list = serverApprovals.get(a.chatId) ?? []
          list.push({
            id: a.id,
            command: a.command,
            prefix: typeof a.prefix === 'string' ? a.prefix : '',
            ...(typeof a.description === 'string' && a.description ? { description: a.description } : {}),
            ...(typeof a.reason === 'string' && a.reason ? { reason: a.reason } : {}),
            ...(typeof a.title === 'string' && a.title ? { title: a.title } : {}),
            ...(typeof a.note === 'string' && a.note ? { note: a.note } : {}),
            ...(a.allowAlways === false ? { allowAlways: false } : {}),
            decision: null,
          })
          serverApprovals.set(a.chatId, list)
        }
        const st = get()
        const activeKey = st.mode === 'chat' ? st.activeChatId : null
        const live = new Set<string>()
        for (const s of data.sessions ?? []) {
          if (typeof s.chatId !== 'string' || !s.chatId) continue
          live.add(s.chatId)
          if (s.chatId === activeKey) continue // the open chat follows its own stream / active poll
          const cur = st.sessions[s.chatId]
          if (cur && cur.isStreaming && !cur.remote) continue // a local stream owns this row
          const waiting = s.status === 'waiting_approval'
          const status = waiting ? 'Waiting for your approval' : (cur?.status ?? 'Working…')
          if (cur && cur.isStreaming && cur.remote && cur.waitingApproval === waiting && cur.status === status) continue
          updateSession(s.chatId, {
            chatId: s.chatId,
            mode: 'chat',
            isStreaming: true,
            remote: true,
            waitingApproval: waiting,
            status,
          })
        }
        // A detached turn that left the server finished while this window was away.
        for (const [key, sess] of Object.entries(st.sessions)) {
          if (key === activeKey || !sess.remote || !sess.isStreaming || live.has(key)) continue
          updateSession(key, {
            isStreaming: false,
            remote: false,
            waitingApproval: false,
            status: null,
            unread: true,
          })
        }
        // Unfinished turn journals (app quit/crashed mid-turn): show an Interrupted row until opened or resolved.
        const interruptedIds = new Set<string>()
        for (const it of data.interrupted ?? []) {
          if (typeof it.chatId !== 'string' || !it.chatId) continue
          interruptedIds.add(it.chatId)
          if (it.chatId === activeKey || live.has(it.chatId)) continue
          const cur = st.sessions[it.chatId]
          if (cur && (cur.isStreaming || cur.isCompressing)) continue
          if (cur && cur.error?.title === INTERRUPTED_ERROR_TITLE) continue
          // Keep the journal's own timestamp so the island can age out stale interrupted rows
          // (a fresh Date.now() here would make a week-old crashed turn look brand new).
          const journalAt = typeof it.updatedAt === 'number' && Number.isFinite(it.updatedAt) && it.updatedAt > 0 ? it.updatedAt : Date.now()
          updateSession(it.chatId, {
            chatId: it.chatId,
            mode: 'chat',
            isStreaming: false,
            remote: false,
            waitingApproval: false,
            status: null,
            updatedAt: journalAt,
            error: {
              code: 'unknown',
              title: INTERRUPTED_ERROR_TITLE,
              message: 'Interrupted — open the chat to continue or discard it.',
              actions: [],
            },
          })
        }
        for (const [key, sess] of Object.entries(get().sessions)) {
          if (sess.error?.title !== INTERRUPTED_ERROR_TITLE) continue
          if (interruptedIds.has(key) || key === activeKey) continue
          updateSession(key, { error: null })
        }
      } catch {
        /* inbox is best-effort */
      }
    },

    compress: async () => {
      const st = get()
      if (st.isCompressing) return
      // Manual Compact must never interrupt the running reply: queue it for when the turn finishes.
      if (st.isStreaming) {
        pendingCompressKeys.add(chatSessionKey(st))
        set({ compressQueued: true, notice: null })
        return
      }
      const isTemp = st.mode === 'temp'
      if (!isTemp && !st.activeChatId) {
        set({ notice: { kind: 'error', text: 'Send a message first — then /compress can summarise the chat.' } })
        return
      }
      pendingCompressKeys.delete(chatSessionKey(st))
      set({ isCompressing: true, notice: null, compressQueued: false })
      try {
        const payload: Record<string, unknown> = isTemp
          ? {
              isTempChat: true,
              messages: tempTurns(st.messages),
              ...(st.tempSummary ? { summary: st.tempSummary.text, summary_covers: st.tempSummary.covers } : {}),
            }
          : { chatId: st.activeChatId }
        const res = await fetch('/api/ai/chat/compress', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const json = (await res.json().catch(() => null)) as {
          error?: string
          summary?: string
          covered?: number
          tokensBefore?: number
          tokensAfter?: number
        } | null
        if (!res.ok || !json || typeof json.summary !== 'string') {
          throw new Error(json?.error || `Compress failed (${res.status})`)
        }
        const summary: UiSummary = {
          text: json.summary,
          covers: json.covered ?? 0,
          tokensBefore: json.tokensBefore,
          tokensAfter: json.tokensAfter,
        }
        if (isTemp) {
          const turns = tempTurns(st.messages)
          const rest: UiMessage[] = turns.slice(summary.covers).map((t) => ({
            id: nextId('t'),
            role: t.role,
            content: t.content,
            tools: [],
          }))
          set({
            tempSummary: summary,
            messages: [
              summaryMessage(summary, { before: turns.length, after: 1 + rest.length }),
              ...rest,
            ],
          })
        } else {
          const chat = await vaultClient.getChat(st.activeChatId!)
          const turns = parseChatTurns(chat.body)
          const rest = turns.slice(summary.covers).map((t, i) => turnToUi(t, i + summary.covers))
          set({
            messages: [
              summaryMessage(summary, { before: turns.length, after: 1 + rest.length }),
              ...rest,
            ],
          })
        }
      } catch (e) {
        set({ notice: { kind: 'error', text: e instanceof Error ? e.message : String(e) } })
      } finally {
        set({ isCompressing: false })
      }
    },

    removeChat: async (id) => {
      const before = get().conversations
      const forgetLocal = () => {
        const sessions = { ...get().sessions }
        delete sessions[id]
        backgroundMessages.delete(id)
        sessionControllers.get(id)?.abort()
        sessionControllers.delete(id)
        set((st) => ({
          conversations: st.conversations.filter((c) => c.id !== id),
          sessions,
        }))
        if (get().activeChatId === id) get().newChat()
      }
      // Optimistic: the row disappears and the chat closes immediately; the disk delete follows.
      forgetLocal()
      try {
        await vaultClient.deleteChat(id)
      } catch (e) {
        if (isChatNotFound(e)) return
        set({ conversations: before, notice: { kind: 'error', text: e instanceof Error ? e.message : String(e) } })
      }
    },

    renameChat: async (id, title) => {
      const clean = title.trim()
      if (!clean) return
      const before = get().conversations
      set((st) => ({ conversations: st.conversations.map((c) => (c.id === id ? { ...c, title: clean } : c)) }))
      try {
        await vaultClient.renameChat(id, clean)
      } catch (e) {
        set({ conversations: before, notice: { kind: 'error', text: e instanceof Error ? e.message : String(e) } })
      }
    },

    setFavorite: async (id, favorite) => {
      const before = get().conversations
      set((st) => ({ conversations: st.conversations.map((c) => (c.id === id ? { ...c, favorite } : c)) }))
      try {
        await vaultClient.setChatFavorite(id, favorite)
      } catch (e) {
        set({ conversations: before, notice: { kind: 'error', text: e instanceof Error ? e.message : String(e) } })
      }
    },

    clearNotice: () => set({ notice: null }),

    dismissError: () => {
      const st = get()
      let idx = -1
      for (let i = st.messages.length - 1; i >= 0; i--) {
        const m = st.messages[i]
        if (m.role === 'assistant' && m.errorInfo) {
          idx = i
          break
        }
      }
      if (idx < 0) return
      const key = chatSessionKey(st)
      const chatId = st.mode === 'chat' ? st.activeChatId : null
      set((s) => ({
        messages: s.messages.map((m, i) => (i === idx ? { ...m, errorDismissed: true } : m)),
        conversations: chatId
          ? s.conversations.map((c) => (c.id === chatId ? { ...c, error_pending: false } : c))
          : s.conversations,
      }))
      if (st.sessions[key]?.error) updateSession(key, { error: null })
      if (chatId) {
        void fetch('/api/ai/chat/dismiss-error', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chatId }),
        })
          .then(() => notifyHealthRefresh())
          .catch(() => {})
      }
    },
    setReplyTo: (target) => set({ replyTo: target }),
    setChatSettings: (patch) => set({ chatSettings: { ...get().chatSettings, ...patch } }),

    recordToolCard: async (card) => {
      const s = get()
      const key = chatSessionKey(s)
      const patchCards = (arr: UiMessage[]): UiMessage[] => {
        let idx = -1
        for (let i = arr.length - 1; i >= 0; i--) {
          if (arr[i].role === 'assistant') {
            idx = i
            break
          }
        }
        if (idx < 0) return arr
        return arr.map((m, i) =>
          i === idx
            ? { ...m, toolCards: [...(m.toolCards ?? []).filter((c) => c.id !== card.id), card] }
            : m,
        )
      }
      if (key === chatSessionKey(get())) {
        set((st) => ({ messages: patchCards(st.messages) }))
      } else {
        const arr = backgroundMessages.get(key)
        if (arr) backgroundMessages.set(key, patchCards(arr))
      }
      const chatId = s.mode === 'chat' ? s.activeChatId : null
      if (!chatId || s.mode === 'temp') return
      try {
        await fetch('/api/ai/chat/card', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chatId, card }),
        })
      } catch {
        /* the card stays visible locally; persistence is best-effort */
      }
      // Refresh summaries so the sidebar "needs input" dot clears/appears without reopening the chat.
      void get().loadConversations().catch(() => {})
    },

    setModelSelection: async (patch) => {
      const st = get()
      const cur: ModelSelection = st.modelSelection ?? { provider: 'ollama', model: '', effort: null, thinking: null }
      const next: ModelSelection = { ...cur, ...patch }
      const label = modelLabelFor({ provider: next.provider, model: next.model })
      set({ modelSelection: next, modelLabel: label })
      const key = chatSessionKey(st)
      updateSession(key, { modelSelection: next })
      if (st.mode === 'chat' && st.activeChatId) {
        // Per-chat model: save it on this chat only; other chats keep their own model.
        const chatId = st.activeChatId
        set((s) => ({
          conversations: s.conversations.map((c) =>
            c.id === chatId ? { ...c, model: label, model_provider: next.provider, model_id: next.model } : c,
          ),
        }))
        const payload = { provider: next.provider, model: next.model, label }
        // Switching model/effort mid-turn only applies to the NEXT turn — defer the chat metadata
        // PATCH until the running turn has finished so nothing touches the streaming chat.
        const turnRunning = st.isStreaming || !!st.sessions[key]?.isStreaming || !!st.sessions[chatId]?.isStreaming
        if (turnRunning) {
          pendingChatModel.set(chatId, payload)
        } else {
          try {
            await vaultClient.setChatModel(chatId, payload)
          } catch {
            /* optimistic: the next turn body still sends this model and the server re-syncs the chat */
          }
        }
      }
    },

    setAgentPreset: (preset) => {
      const s = get()
      const key = chatPresetStorageKey(s.mode, s.activeChatId)
      writeStoredPreset(key, preset)
      set({ agentPreset: preset })
    },

    setApprovalOverride: (mode) => {
      set({ approvalOverride: mode })
    },

    resolveApproval: async (id, decision, chatId) => {
      // 5o.5: approvals are bound to the chat that raised them — find the owner when not passed.
      const ownerChatId = (() => {
        if (chatId) return chatId
        const st = useChatStore.getState()
        if (st.activeChatId && st.messages.some((m) => (m.approvals ?? []).some((a) => a.id === id))) return st.activeChatId
        for (const [cid, arr] of backgroundMessages) {
          if (arr.some((m) => (m.approvals ?? []).some((a) => a.id === id))) return cid
        }
        return st.activeChatId ?? ''
      })()
      const setDecision = (patch: Partial<UiApproval>) => {
        const patchMsgs = (arr: UiMessage[]): UiMessage[] =>
          arr.map((m) =>
            (m.approvals ?? []).some((a) => a.id === id)
              ? { ...m, approvals: (m.approvals ?? []).map((a) => (a.id === id ? { ...a, ...patch } : a)) }
              : m,
          )
        set((s) => ({ messages: patchMsgs(s.messages) }))
        for (const [k, arr] of backgroundMessages) backgroundMessages.set(k, patchMsgs(arr))
      }
      // Optimistic: mark the card decided immediately, then persist over the approval route.
      setDecision({ decision, sending: true })
      try {
        const res = await fetch('/api/ai/chat/approval', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, chatId: ownerChatId, decision }),
        })
        if (!res.ok) {
          // 404 means the turn already ended / was cancelled — the denial is still the right final state.
          setDecision({ decision: res.status === 404 ? 'deny' : null, sending: false })
          return
        }
        setDecision({ decision, sending: false })
      } catch {
        setDecision({ decision: null, sending: false })
      }
    },
  }
})

/**
 * Pending (undecided) approvals for a chat — used by the sidebar activity island
 * to show inline Allow/Deny for a background chat without opening it.
 */
export function pendingApprovalsFor(chatId: string | null): UiApproval[] {
  const st = useChatStore.getState()
  const lists: UiMessage[][] = []
  if (chatId && st.mode === 'chat' && st.activeChatId === chatId) lists.push(st.messages)
  const bg = chatId ? backgroundMessages.get(chatId) : undefined
  if (bg) lists.push(bg)
  const seen = new Set<string>()
  const out: UiApproval[] = []
  for (const list of lists) {
    for (const m of list) {
      for (const a of m.approvals ?? []) {
        if (a.decision == null && !seen.has(a.id)) {
          seen.add(a.id)
          out.push(a)
        }
      }
    }
  }
  if (chatId) {
    for (const a of serverApprovals.get(chatId) ?? []) {
      if (a.decision == null && !seen.has(a.id)) {
        seen.add(a.id)
        out.push(a)
      }
    }
  }
  return out
}

/** Undecided approvals still waiting in a session (active or background) — deduped by id. */
function countPendingApprovals(sessionKey: string): number {
  const st = useChatStore.getState()
  const lists: UiMessage[][] = []
  if (chatSessionKey(st) === sessionKey) lists.push(st.messages)
  const bg = backgroundMessages.get(sessionKey)
  if (bg) lists.push(bg)
  const seen = new Set<string>()
  for (const list of lists) {
    for (const m of list) {
      for (const a of m.approvals ?? []) if (a.decision == null) seen.add(a.id)
    }
  }
  return seen.size
}

/**
 * The user's latest request in a chat (single-line, length-capped) — the activity
 * island labels rows with what was asked, not the chat title.
 */
export function lastUserRequestFor(chatId: string | null, sessionKey?: string | null): string | null {
  const st = useChatStore.getState()
  const key = sessionKey ?? chatId
  if (!key) return null
  const lists: UiMessage[][] = []
  if (chatSessionKey(st) === key) lists.push(st.messages)
  const bg = backgroundMessages.get(key)
  if (bg) lists.push(bg)
  for (const list of lists) {
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i]
      if (m.role !== 'user') continue
      const text = m.content.replace(/\s+/g, ' ').trim()
      if (text) return text.length > 140 ? `${text.slice(0, 139)}…` : text
    }
  }
  return null
}


/** Send chat-model metadata PATCHes that were deferred while their chat's turn was running. */
async function flushPendingChatModels(): Promise<void> {
  if (!pendingChatModel.size) return
  const st = useChatStore.getState()
  for (const [chatId, payload] of [...pendingChatModel]) {
    const running =
      (st.mode === 'chat' && st.activeChatId === chatId && st.isStreaming) ||
      !!st.sessions[chatId]?.isStreaming ||
      !!st.sessions[chatId]?.isCompressing
    if (running) continue
    pendingChatModel.delete(chatId)
    try {
      await vaultClient.setChatModel(chatId, payload)
    } catch {
      /* optimistic: the next turn body still sends this model */
    }
  }
}
