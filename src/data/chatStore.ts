'use client'

import { create } from 'zustand'
import { vaultClient } from '@/data/vaultClient'
import { localClient } from '@/data/localClient'
import type { EffortLevel } from '@/lib/agent/models/types'
import { hydrateFromVault } from '@/data/vaultSync'
import { pumpSse } from '@/lib/chat/sse'
import { parseChatTurns, type TranscriptTurn } from '@/lib/chat/transcript'
import type { ChatEntity, ChatSummary } from '@/lib/vault/repo/types'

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
}

export type ApprovalChoice = 'allow_once' | 'allow_always' | 'deny'

export interface UiApproval {
  id: string
  command: string
  prefix: string
  reason?: string
  /** null while waiting for the user; set once decided. */
  decision?: ApprovalChoice | null
  /** True while the decision POST is in flight. */
  sending?: boolean
}

export interface UiSummary {
  text: string
  covers: number
  tokensBefore?: number
  tokensAfter?: number
}

export interface UiMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  tools: UiToolCall[]
  status?: string | null
  error?: string | null
  model?: string | null
  streaming?: boolean
  tokens?: { promptTokens: number; completionTokens: number } | null
  /** Persisted summary chip (from /compress) replacing the first `covers` turns. */
  summary?: UiSummary
  /** In-loop auto-compression notice for this reply. */
  contextCompressed?: { tokensBefore: number; tokensAfter: number }
  /** Streamed reasoning text (5.9b), shown in the collapsible Thinking block. */
  reasoning?: string
  /** When the assistant turn started (ms epoch) and how long it took. */
  startedAt?: number
  durationMs?: number
  /** True while the current status is a blocking wait (e.g. "Loading local model"). */
  statusProgress?: boolean
  /** Real progress 0..100 for the current blocking status, when the provider reports it. */
  progressPct?: number | null
  /** Quoted message this message replies to (selection reply / whole-message reply). */
  quote?: { author: 'you' | 'flowr'; text: string }
  /** run_command approval requests raised by this reply (5b.3). */
  approvals?: UiApproval[]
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
  /** Context meter style in the composer: linear (default), circle, or percentage pill. */
  contextBar: 'linear' | 'circle' | 'percent'
}

export interface SendOptions {
  /** Synthetic steps shown under the reply before any server events (e.g. deletion confirmation). */
  preSteps?: UiToolCall[]
  /** Status shown immediately while the request starts (e.g. "Deleting files…"). */
  initialStatus?: string
  /** Backdated start for the reply's timer so it continues from the previous turn's elapsed time. */
  startedAt?: number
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
}

/** Map flowr.yaml `ui.chat` (snake_case, raw) → display settings with safe defaults. */
export function chatSettingsFromConfig(raw: unknown): ChatDisplaySettings {
  const chat = (raw as { chat?: Record<string, unknown> } | undefined | null)?.chat ?? {}
  return {
    showThinking: typeof chat.show_thinking === 'boolean' ? chat.show_thinking : DEFAULT_CHAT_SETTINGS.showThinking,
    toolDisplay: chat.tool_display === 'extended' ? 'extended' : 'compact',
    processAfter: chat.process_after === 'collapse' || chat.process_after === 'hide' ? chat.process_after : 'show',
    contextBar: chat.context_bar === 'circle' ? 'circle' : chat.context_bar === 'percent' ? 'percent' : 'linear',
  }
}

export type ChatMode = 'new' | 'temp' | 'chat'

export interface ChatNotice {
  kind: 'error' | 'info'
  text: string
}

export interface ChatState {
  conversations: ChatSummary[]
  conversationsLoading: boolean
  activeChatId: string | null
  mode: ChatMode
  messages: UiMessage[]
  isStreaming: boolean
  isCompressing: boolean
  notice: ChatNotice | null
  modelLabel: string | null
  chatSettings: ChatDisplaySettings
  modelSelection: ModelSelection | null
  /** Vault-level agent preset from flowr.yaml (light | default | max). */
  vaultAgentPreset: ChatAgentPreset
  /** Per-chat agent preset override (localStorage); null = use the vault preset. */
  agentPreset: ChatAgentPreset | null
  /** Real context window reported by the server for the current model (null = default). */
  contextWindow: number | null
  /** Message the composer is currently replying to (quote strip above the input). */
  replyTo: ReplyTarget | null
  /** Auto-compress threshold from flowr.yaml `agent.auto_compress_at` (0..1), for the meter popup. */
  autoCompressAt: number
  lastUsage: { promptTokens: number; completionTokens: number } | null
  tempSummary: UiSummary | null

  loadConversations: () => Promise<void>
  loadModelLabel: () => Promise<void>
  newChat: () => void
  startTempChat: () => void
  openChat: (id: string) => Promise<void>
  send: (prompt: string, opts?: SendOptions) => Promise<void>
  stop: () => void
  compress: () => Promise<void>
  removeChat: (id: string) => Promise<void>
  renameChat: (id: string, title: string) => Promise<void>
  setFavorite: (id: string, favorite: boolean) => Promise<void>
  clearNotice: () => void
  setReplyTo: (target: ReplyTarget | null) => void
  setChatSettings: (patch: Partial<ChatDisplaySettings>) => void
  setModelSelection: (patch: Partial<ModelSelection>) => Promise<void>
  setAgentPreset: (preset: ChatAgentPreset | null) => void
  /** Answer a pending run_command approval (POST /api/ai/chat/approval). */
  resolveApproval: (id: string, decision: ApprovalChoice) => Promise<void>
}

let controller: AbortController | null = null
let seq = 0
const nextId = (prefix: string) => `${prefix}-${++seq}`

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

const TOOL_LINE_RE = /^(\S+)\s+(.*?)\s+→\s+(ok|error)$/

function toolFromLogLine(line: string, idx: number): UiToolCall {
  const trimmed = line.trim()
  if (trimmed.startsWith('{')) {
    try {
      const j = JSON.parse(trimmed) as { name?: unknown; ok?: unknown; args?: unknown; detail?: unknown }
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

function turnToUi(turn: TranscriptTurn, idx: number): UiMessage {
  const id = turn.role === 'user' ? 'u' : 'a'
  const meta = turn.meta
  const parsed = turn.role === 'user' ? splitQuote(turn.content) : { content: turn.content }
  return {
    id: `md-${id}-${idx}`,
    role: turn.role,
    content: parsed.content,
    tools: turn.tools.map(toolFromLogLine),
    ...('quote' in parsed && parsed.quote ? { quote: parsed.quote } : {}),
    ...(meta?.reasoning ? { reasoning: meta.reasoning } : {}),
    ...(typeof meta?.durationMs === 'number' ? { durationMs: meta.durationMs } : {}),
    ...(meta?.tokens ? { tokens: meta.tokens } : {}),
    ...(meta?.model ? { model: meta.model } : {}),
  }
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
  const patchMessage = (id: string, patch: (m: UiMessage) => UiMessage) =>
    set((st) => ({ messages: st.messages.map((m) => (m.id === id ? patch(m) : m)) }))

  const abortStream = () => {
    controller?.abort()
    controller = null
  }

  return {
    conversations: [],
    conversationsLoading: false,
    activeChatId: null,
    mode: 'new',
    messages: [],
    isStreaming: false,
    isCompressing: false,
    notice: null,
    modelLabel: null,
    chatSettings: DEFAULT_CHAT_SETTINGS,
    modelSelection: null,
    vaultAgentPreset: 'default',
    agentPreset: null,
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

    loadModelLabel: async () => {
      try {
        const cfg = await localClient.getConfig()
        set({
          modelLabel: modelLabelFor(cfg.model),
          modelSelection: {
            provider: cfg.model.provider,
            model: cfg.model.model,
            effort: cfg.model.effort ?? null,
            thinking: typeof cfg.model.thinking === 'boolean' ? cfg.model.thinking : null,
          },
          chatSettings: chatSettingsFromConfig((cfg as unknown as { ui?: unknown }).ui),
          autoCompressAt:
            typeof cfg.agent?.auto_compress_at === 'number' ? cfg.agent.auto_compress_at : get().autoCompressAt,
          vaultAgentPreset: cfg.agent?.preset === 'light' || cfg.agent?.preset === 'max' ? cfg.agent.preset : 'default',
        })
      } catch {
        if (!get().modelLabel) set({ modelLabel: 'No model selected' })
      }
    },

    newChat: () => {
      abortStream()
      set({
        mode: 'new',
        activeChatId: null,
        messages: [],
        isStreaming: false,
        notice: null,
        lastUsage: null,
        tempSummary: null,
        agentPreset: readStoredPreset(chatPresetStorageKey('new', null)),
      })
    },

    startTempChat: () => {
      abortStream()
      set({
        mode: 'temp',
        activeChatId: null,
        messages: [],
        isStreaming: false,
        notice: null,
        lastUsage: null,
        tempSummary: null,
        agentPreset: readStoredPreset(chatPresetStorageKey('temp', null)),
      })
    },

    openChat: async (id) => {
      abortStream()
      set({
        mode: 'chat',
        activeChatId: id,
        messages: [],
        isStreaming: false,
        notice: null,
        lastUsage: null,
        tempSummary: null,
        agentPreset: readStoredPreset(chatPresetStorageKey('chat', id)),
      })
      try {
        const chat = await vaultClient.getChat(id)
        if (get().activeChatId !== id) return
        const meter = offlineMeterFromChat(chat)
        set({
          messages: messagesFromChat(chat),
          modelLabel: chat.model ?? get().modelLabel,
          lastUsage: meter.lastUsage,
          contextWindow: meter.contextWindow,
        })
      } catch (e) {
        set({ notice: { kind: 'error', text: e instanceof Error ? e.message : String(e) } })
      }
    },

    send: async (raw, opts) => {
      const text = raw.trim()
      const s = get()
      if (!text || s.isStreaming || s.isCompressing) return
      if (text === '/compress' || text === '/compact') {
        await get().compress()
        return
      }
      set({ notice: null })

      const prev = s.messages
      const reply = s.replyTo
      const promptForModel = reply ? `${formatQuotePrompt(reply)}\n\n${text}` : text
      const history = s.mode === 'temp' ? tempTurns(prev) : undefined
      const userMsg: UiMessage = {
        id: nextId('u'),
        role: 'user',
        content: text,
        tools: [],
        ...(reply ? { quote: { author: reply.author, text: reply.text } } : {}),
      }
      const aId = nextId('a')
      const assistant: UiMessage = {
        id: aId,
        role: 'assistant',
        content: '',
        tools: opts?.preSteps ?? [],
        streaming: true,
        status: opts?.initialStatus ?? 'thinking',
        statusProgress: !!opts?.initialStatus,
        startedAt: opts?.startedAt ?? Date.now(),
      }
      set({ messages: [...prev, userMsg, assistant], isStreaming: true, replyTo: null })

      const ctrl = new AbortController()
      controller = ctrl
      let currentChatId = s.mode === 'chat' ? s.activeChatId : null
      let streamErrored = false
      let doneSeen = false
      let statusLocked = !!opts?.initialStatus

      try {
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            prompt: promptForModel,
            ...(s.modelSelection?.effort ? { effort: s.modelSelection.effort } : {}),
            ...(typeof s.modelSelection?.thinking === 'boolean' ? { thinking: s.modelSelection.thinking } : {}),
            ...(s.agentPreset ? { agentPreset: s.agentPreset } : {}),
            ...(currentChatId ? { chatId: currentChatId } : {}),
            ...(s.mode === 'temp' ? { isTempChat: true, history } : {}),
          }),
        })
        if (!res.ok) {
          const j = (await res.json().catch(() => null)) as { error?: string } | null
          throw new Error(j?.error || `Request failed (${res.status})`)
        }
        await pumpSse(res, (frame) => {
          if (typeof frame.error === 'string') {
            streamErrored = true
            patchMessage(aId, (m) => ({
              ...m,
              streaming: false, durationMs: m.startedAt ? Date.now() - m.startedAt : undefined,
              status: null,
              error: frame.error as string,
              statusProgress: false,
              progressPct: null,
              approvals: (m.approvals ?? []).map((a) => (a.decision == null ? { ...a, decision: 'deny' as const, sending: false } : a)),
              model: typeof frame.model === 'string' ? frame.model : m.model,
            }))
            return
          }
          if (typeof frame.contextWindow === 'number' && frame.contextWindow > 0) {
            set({ contextWindow: Math.round(frame.contextWindow) })
          }
          if (typeof frame.status === 'string') {
            if (!statusLocked) {
              patchMessage(aId, (m) => ({
                ...m,
                status: frame.status as string,
                statusProgress: frame.progress === true,
                progressPct: null,
              }))
            }
            return
          }
          if (frame.type === 'progress' && typeof frame.pct === 'number') {
            if (!statusLocked) {
              const pct = Math.max(0, Math.min(100, frame.pct as number))
              patchMessage(aId, (m) => ({ ...m, progressPct: pct }))
            }
            return
          }
          if (typeof frame.content === 'string' && frame.content.length > 0) {
            statusLocked = false
            const delta = frame.content
            patchMessage(aId, (m) => ({
              ...m,
              content: m.content + delta,
              status: null,
              statusProgress: false,
              progressPct: null,
            }))
            return
          }
          switch (frame.type) {
            case 'thinking':
              statusLocked = false
              patchMessage(aId, (m) => ({
                ...m,
                reasoning: (m.reasoning ?? '') + String(frame.delta ?? ''),
                status: null,
                statusProgress: false,
                progressPct: null,
              }))
              break
            case 'tool_call':
              statusLocked = false
              patchMessage(aId, (m) => ({
                ...m,
                status: null,
                statusProgress: false,
                progressPct: null,
                tools: [
                  ...m.tools,
                  { id: String(frame.id), name: String(frame.name), args: frame.args, state: 'running' as const },
                ],
              }))
              break
            case 'tool_result':
              patchMessage(aId, (m) => ({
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
              }))
              break
            case 'approval_request': {
              const id = String(frame.id ?? '')
              if (!id) break
              patchMessage(aId, (m) => ({
                ...m,
                status: null,
                statusProgress: false,
                progressPct: null,
                approvals: [
                  ...(m.approvals ?? []).filter((a) => a.id !== id),
                  {
                    id,
                    command: String(frame.command ?? ''),
                    prefix: String(frame.prefix ?? ''),
                    ...(typeof frame.reason === 'string' && frame.reason ? { reason: frame.reason } : {}),
                    decision: null,
                  },
                ],
              }))
              break
            }
            case 'approval_resolved': {
              const id = String(frame.id ?? '')
              const dec = frame.decision
              const choice: ApprovalChoice | null = dec === 'allow_once' || dec === 'allow_always' || dec === 'deny' ? dec : null
              if (!id || !choice) break
              patchMessage(aId, (m) => ({
                ...m,
                approvals: (m.approvals ?? []).map((a) => (a.id === id ? { ...a, decision: choice, sending: false } : a)),
              }))
              break
            }
            case 'usage': {
              const usage = {
                promptTokens: Number(frame.promptTokens) || 0,
                completionTokens: Number(frame.completionTokens) || 0,
              }
              patchMessage(aId, (m) => ({ ...m, tokens: usage }))
              set({ lastUsage: usage })
              break
            }
            case 'compressed': {
              const cc = {
                tokensBefore: Number(frame.tokensBefore) || 0,
                tokensAfter: Number(frame.tokensAfter) || 0,
              }
              patchMessage(aId, (m) => ({ ...m, contextCompressed: cc }))
              break
            }
            case 'done': {
              doneSeen = true
              const chatId = typeof frame.chatId === 'string' && frame.chatId ? frame.chatId : null
              if (s.mode !== 'temp' && chatId) {
                currentChatId = chatId
                set({ activeChatId: chatId, mode: 'chat' })
              }
              // Tools may have created/edited vault items — refresh the app's entity list so sidebar + pill links see them.
              if (typeof window !== 'undefined') void hydrateFromVault().catch(() => {})
              const final = typeof frame.final === 'string' ? frame.final : ''
              patchMessage(aId, (m) => ({
                ...m,
                streaming: false, durationMs: m.startedAt ? Date.now() - m.startedAt : undefined,
                status: null,
                content: m.content || final,
                approvals: (m.approvals ?? []).map((a) => (a.decision == null ? { ...a, decision: 'deny' as const, sending: false } : a)),
                model: typeof frame.model === 'string' ? frame.model : m.model,
              }))
              if (typeof frame.model === 'string' && frame.model) set({ modelLabel: frame.model })
              break
            }
          }
        })
        if (!streamErrored && !doneSeen) {
          patchMessage(aId, (m) =>
            m.streaming
              ? {
                  ...m,
                  streaming: false,
                  durationMs: m.startedAt ? Date.now() - m.startedAt : undefined,
                  status: null,
                  approvals: (m.approvals ?? []).map((a) => (a.decision == null ? { ...a, decision: 'deny' as const, sending: false } : a)),
                }
              : m,
          )
        }
      } catch (e) {
        const name = (e as { name?: string } | null)?.name
        const denyPending = (m: UiMessage) => ({
          ...m,
          streaming: false,
          durationMs: m.startedAt ? Date.now() - m.startedAt : undefined,
          status: null,
          approvals: (m.approvals ?? []).map((a) => (a.decision == null ? { ...a, decision: 'deny' as const, sending: false } : a)),
        })
        if (name === 'AbortError') {
          patchMessage(aId, denyPending)
        } else {
          const message = e instanceof Error ? e.message : String(e)
          patchMessage(aId, (m) => ({ ...denyPending(m), error: message }))
        }
      } finally {
        if (controller === ctrl) controller = null
        set({ isStreaming: false })
        if (get().mode !== 'temp') await get().loadConversations()
      }
    },

    stop: () => {
      abortStream()
    },

    compress: async () => {
      const st = get()
      if (st.isStreaming || st.isCompressing) return
      const isTemp = st.mode === 'temp'
      if (!isTemp && !st.activeChatId) {
        set({ notice: { kind: 'error', text: 'Send a message first — then /compress can summarise the chat.' } })
        return
      }
      set({ isCompressing: true, notice: null })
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
      try {
        await vaultClient.deleteChat(id)
        set((st) => ({ conversations: st.conversations.filter((c) => c.id !== id) }))
        if (get().activeChatId === id) get().newChat()
      } catch (e) {
        set({ notice: { kind: 'error', text: e instanceof Error ? e.message : String(e) } })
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
    setReplyTo: (target) => set({ replyTo: target }),
    setChatSettings: (patch) => set({ chatSettings: { ...get().chatSettings, ...patch } }),

    setModelSelection: async (patch) => {
      const cur: ModelSelection = get().modelSelection ?? { provider: 'ollama', model: '', effort: null, thinking: null }
      const next: ModelSelection = { ...cur, ...patch }
      set({
        modelSelection: next,
        modelLabel: modelLabelFor({ provider: next.provider as never, model: next.model }),
      })
      try {
        await localClient.patchConfig({
          model: {
            provider: next.provider as never,
            model: next.model,
            ...(next.effort ? { effort: next.effort } : {}),
            ...(typeof next.thinking === 'boolean' ? { thinking: next.thinking } : {}),
          } as never,
        })
      } catch {
        /* optimistic: keep the choice in memory even if the save failed */
      }
    },

    setAgentPreset: (preset) => {
      const s = get()
      const key = chatPresetStorageKey(s.mode, s.activeChatId)
      writeStoredPreset(key, preset)
      set({ agentPreset: preset })
    },

    resolveApproval: async (id, decision) => {
      const setDecision = (patch: Partial<UiApproval>) => {
        set((s) => ({
          messages: s.messages.map((m) =>
            (m.approvals ?? []).some((a) => a.id === id)
              ? { ...m, approvals: (m.approvals ?? []).map((a) => (a.id === id ? { ...a, ...patch } : a)) }
              : m,
          ),
        }))
      }
      // Optimistic: mark the card decided immediately, then persist over the approval route.
      setDecision({ decision, sending: true })
      try {
        const res = await fetch('/api/ai/chat/approval', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, decision }),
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
