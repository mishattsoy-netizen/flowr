import * as fs from 'node:fs'
import * as path from 'node:path'
import { readEnv } from '@/lib/vault/env'
import { storeAttachment } from '@/lib/vault/attachments'
import { listCloudModels, probeLocalProvider } from '@/lib/local/providers'
import { getModelCapabilities } from '@/lib/agent/modelCapabilities'
import { listConnectors, listRoutines, patchConnector, patchRoutine, routineDue, type ConnectorRecord, type RoutineRecord } from './store'

/**
 * Flowr connector runtime — the in-process mini-gateway (no separate daemon):
 * - outbound: runConnector (http-json fetch with cache/limits, telegram sendMessage)
 * - inbound channel: Telegram long-polling loop (allowlist, chat mapping, reply)
 * - routines: interval/daily triggers running an agent prompt or a connector action
 * The sandboxed pages/agent never call the network directly; they go through this module.
 */

const MAX_REPLY_CHARS = 3800
const MAX_CONNECTOR_BYTES = 300_000
const TELEGRAM_API_BASE = 'https://api.telegram.org'
const GLOBAL_KEY = '__flowrConnectorRuntime__'

export interface AgentPromptResult {
  ok: boolean
  chatId?: string
  text?: string
  error?: string
}

export interface ConnectorDeps {
  fetchImpl?: typeof fetch
  /** Test hook: run an agent prompt without hitting the chat route. */
  runAgent?: (vaultDir: string, input: {
    prompt: string
    chatId?: string
    approvalMode?: string
    isTemp?: boolean
    surface?: string
    attachments?: Array<{ id: string }>
    provider?: string
    model?: string
  }) => Promise<AgentPromptResult>
  /** Telegram API base override (tests). */
  telegramApiBase?: string
  /** Skip starting background loops (tests). */
  manualOnly?: boolean
  now?: () => Date
  /** Test hook: model list for /model. */
  listModels?: (vaultDir: string) => Promise<ModelChoice[]>
}

export interface ModelChoice {
  provider: string
  model: string
  label: string
  favorite?: boolean
}

export interface InlineKeyboardButton {
  text: string
  callback_data: string
}

/** A Telegram reply: plain text, optionally with an inline keyboard (or an edit of an existing message). */
export interface TelegramReply {
  text: string
  keyboard?: InlineKeyboardButton[][]
  editMessageId?: number
}

interface ModelGroup {
  provider: string
  models: ModelChoice[]
}

interface TelegramState {
  connectorId: string
  running: boolean
  username?: string
  error?: string
  abort?: AbortController
}

interface RuntimeState {
  vaultDir: string
  telegram: TelegramState | null
  routineTimer: ReturnType<typeof setInterval> | null
  ticking: boolean
  lastTickAt?: string
  deps: ConnectorDeps
}

type GlobalWithRuntime = typeof globalThis & { [GLOBAL_KEY]?: Map<string, RuntimeState> }
function runtimes(): Map<string, RuntimeState> {
  const g = globalThis as GlobalWithRuntime
  if (!g[GLOBAL_KEY]) g[GLOBAL_KEY] = new Map()
  return g[GLOBAL_KEY]
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/** Run one agent prompt through Flowr's own chat endpoint (same server instance). */
export function selfBaseUrl(): string {
  return process.env.FLOWR_SELF_URL?.trim() || `http://127.0.0.1:${process.env.PORT || 3000}`
}

export async function runAgentPrompt(
  vaultDir: string,
  input: {
    prompt: string
    chatId?: string
    approvalMode?: string
    source?: string
    isTemp?: boolean
    surface?: 'telegram'
    attachments?: Array<{ id: string }>
    provider?: string
    model?: string
  },
  deps: ConnectorDeps = {},
): Promise<AgentPromptResult> {
  if (deps.runAgent) {
    return deps.runAgent(vaultDir, {
      prompt: input.prompt,
      chatId: input.chatId,
      approvalMode: input.approvalMode,
      ...(input.isTemp ? { isTemp: true } : {}),
      ...(input.surface ? { surface: input.surface } : {}),
      ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.model ? { model: input.model } : {}),
    })
  }
  const base = selfBaseUrl()
  try {
    const res = await fetch(`${base}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: input.prompt,
        ...(input.isTemp ? { isTempChat: true } : input.chatId ? { chatId: input.chatId } : {}),
        approvalMode: input.approvalMode ?? 'auto',
        ...(input.surface === 'telegram' ? { surface: 'telegram' } : {}),
        ...(input.attachments?.length ? { attachments: input.attachments } : {}),
        ...(input.provider ? { provider: input.provider } : {}),
        ...(input.model ? { model: input.model } : {}),
      }),
    })
    if (!res.ok || !res.body) {
      const t = await res.text().catch(() => '')
      return { ok: false, error: `chat request failed (${res.status}) ${t.slice(0, 200)}` }
    }
    const raw = await res.text()
    let text = ''
    let chatId = input.chatId
    let error: string | undefined
    let done = false
    for (const line of raw.split(/\r?\n/)) {
      const s = line.trim()
      if (!s.startsWith('data:')) continue
      let fr: Record<string, unknown>
      try {
        fr = JSON.parse(s.slice(5).trim()) as Record<string, unknown>
      } catch {
        continue
      }
      if (typeof fr.chatId === 'string' && fr.chatId) chatId = fr.chatId
      if (fr.type === 'done') {
        done = true
        const fin = typeof fr.final === 'string' && fr.final ? fr.final : typeof fr.content === 'string' ? fr.content : ''
        if (fin) text = fin
      } else if (fr.type === 'error' || (fr.error && !done)) {
        const e = fr.error as { message?: string } | string | undefined
        error = typeof e === 'string' ? e : e?.message || 'agent error'
      }
    }
    if (error && !done) return { ok: false, chatId, error }
    return { ok: true, chatId, text: text.trim() || '(no reply text)' }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

// ── Telegram ────────────────────────────────────────────────────────────────

function telegramToken(vaultDir: string): string {
  return (readEnv(vaultDir).TELEGRAM_BOT_TOKEN ?? '').trim()
}

async function tgFetch(
  deps: ConnectorDeps,
  token: string,
  method: string,
  body?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<{ ok: boolean; result?: unknown; description?: string }> {
  const base = deps.telegramApiBase ?? TELEGRAM_API_BASE
  const doFetch = deps.fetchImpl ?? fetch
  try {
    const timeout = AbortSignal.timeout(35_000)
    const sig = signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : timeout
    const res = await doFetch(`${base}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
      signal: sig,
    })
    const j = (await res.json().catch(() => null)) as { ok?: boolean; result?: unknown; description?: string } | null
    if (!j) return { ok: false, description: `HTTP ${res.status}` }
    return { ok: j.ok === true, result: j.result, description: j.description }
  } catch (e) {
    return { ok: false, description: e instanceof Error ? e.message : String(e) }
  }
}

/** Telegram shows Flowr pill links / markdown markers as raw text — clean replies for the phone. */
export function formatForTelegram(input: string): string {
  return input
    // ([[Title]](flowr:file/…)) and ([Title](flowr:…)) → plain Title
    .replace(/\(\[\[?([^\]\n]+?)\]?\]\(flowr:[^)\s]+\)\)/g, '$1')
    // [Title](flowr:note/…) → plain Title
    .replace(/\[\[?([^\]\n]+?)\]?\]\(flowr:[^)\s]+\)/g, '$1')
    .replace(/`?(flowr:(?:note|file|task|canvas|chat|page)\/[^\s`)]+)`?/g, '$1')
    // markdown emphasis renders as raw asterisks/backticks in plain Telegram text
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
}

export interface TelegramOutboundFile {
  bytes: Uint8Array
  filename: string
  mime?: string
  caption?: string
}

/** Send a file or photo to a Telegram chat (photos ≤10 MB use sendPhoto, everything else sendDocument). */
export async function telegramSendFile(
  vaultDir: string,
  chatId: string,
  file: TelegramOutboundFile,
  deps: ConnectorDeps = {},
): Promise<{ ok: boolean; error?: string; method?: string }> {
  const token = telegramToken(vaultDir)
  if (!token) return { ok: false, error: 'TELEGRAM_BOT_TOKEN is not set' }
  const mime = (file.mime ?? '').toLowerCase()
  const isPhoto = (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') && file.bytes.byteLength <= 10 * 1024 * 1024
  const method = isPhoto ? 'sendPhoto' : 'sendDocument'
  const field = isPhoto ? 'photo' : 'document'
  const form = new FormData()
  form.set('chat_id', chatId)
  const cap = file.caption ? formatForTelegram(file.caption).slice(0, 1024) : ''
  if (cap) form.set('caption', cap)
  const blob = new Blob([file.bytes as unknown as BlobPart], { type: mime || 'application/octet-stream' })
  form.set(field, blob, file.filename)
  const base = deps.telegramApiBase ?? TELEGRAM_API_BASE
  const doFetch = deps.fetchImpl ?? fetch
  try {
    const res = await doFetch(`${base}/bot${token}/${method}`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(60_000),
    })
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string }
    if (!res.ok || j.ok === false) return { ok: false, error: j.description || `${method} failed (${res.status})` }
    return { ok: true, method }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export async function telegramSend(vaultDir: string, chatId: string, text: string, deps: ConnectorDeps = {}): Promise<{ ok: boolean; error?: string }> {
  const token = telegramToken(vaultDir)
  if (!token) return { ok: false, error: 'TELEGRAM_BOT_TOKEN is not set' }
  const chunks: string[] = []
  const clean = formatForTelegram(text.trim() || '(empty reply)')
  for (let i = 0; i < clean.length; i += MAX_REPLY_CHARS) chunks.push(clean.slice(i, i + MAX_REPLY_CHARS))
  for (const chunk of chunks) {
    const r = await tgFetch(deps, token, 'sendMessage', { chat_id: chatId, text: chunk, disable_web_page_preview: true })
    if (!r.ok) return { ok: false, error: r.description || 'sendMessage failed' }
  }
  return { ok: true }
}

export async function telegramMe(vaultDir: string, deps: ConnectorDeps = {}): Promise<{ ok: boolean; username?: string; error?: string }> {
  const token = telegramToken(vaultDir)
  if (!token) return { ok: false, error: 'Bot token is not set' }
  const r = await tgFetch(deps, token, 'getMe')
  if (!r.ok) return { ok: false, error: r.description || 'getMe failed' }
  const u = r.result as { username?: string } | undefined
  return { ok: true, username: u?.username }
}

export interface TelegramMedia {
  fileId: string
  fileName?: string
  mime?: string
}

export interface TelegramMessage {
  chatId: string
  text: string
  fromName?: string
  /** Attachments (photo/document/audio/voice/video) downloaded and passed to the agent. */
  media?: TelegramMedia[]
}

interface TelegramCallbackQuery {
  id?: string
  data?: string
  from?: { first_name?: string; username?: string }
  message?: { message_id?: number; chat?: { id?: number | string } }
}

interface TelegramUpdateMessage {
  message_id?: number
  chat?: { id?: number | string }
  from?: { first_name?: string; username?: string }
  text?: string
  caption?: string
  photo?: Array<{ file_id?: string }>
  document?: { file_id?: string; file_name?: string; mime_type?: string }
  audio?: { file_id?: string; file_name?: string }
  voice?: { file_id?: string }
  video?: { file_id?: string; file_name?: string }
  video_note?: { file_id?: string }
  animation?: { file_id?: string; file_name?: string }
}

/** Chats where the next Telegram message should run as a temporary chat (not saved). */
const pendingTemp = new Set<string>()
/** Model picked with /model for the next chat of a Telegram chat (until a Flowr chat exists). */
const pendingModel = new Map<string, ModelChoice>()
/** Cached /model provider groups per Telegram chat (callbacks reference provider/model indexes). */
const modelGroupsCache = new Map<string, ModelGroup[]>()
/** Chats where /stop was requested while a turn was running (suppresses the partial reply). */
const stoppedChats = new Set<string>()

/** Available models for Telegram /model: configured default + cloud keys + reachable local servers. */
export async function listTelegramModels(vaultDir: string): Promise<ModelChoice[]> {
  const providerOrder: string[] = []
  const byProvider = new Map<string, string[]>()
  const favKeys = new Set<string>()
  const hiddenKeys = new Set<string>()
  let defaultProvider = ''
  const add = (provider: string, model: string) => {
    const m = model.trim()
    if (!m) return
    if (!byProvider.has(provider)) {
      byProvider.set(provider, [])
      providerOrder.push(provider)
    }
    const list = byProvider.get(provider)!
    if (!list.includes(m)) list.push(m)
  }
  try {
    const r = await fetch(`${selfBaseUrl()}/api/vault`)
    const j = (await r.json()) as {
      config?: {
        model?: { provider?: string; model?: string; favourite_models?: string[]; hidden_models?: string[] }
        local?: { ollama_url?: string; lmstudio_url?: string }
      }
    }
    const cfg = j.config
    defaultProvider = cfg?.model?.provider ?? ''
    for (const k of cfg?.model?.favourite_models ?? []) favKeys.add(String(k).toLowerCase())
    for (const k of cfg?.model?.hidden_models ?? []) hiddenKeys.add(String(k).toLowerCase())
    if (cfg?.model?.provider && cfg?.model?.model) add(cfg.model.provider, cfg.model.model)
    const env = readEnv(vaultDir)
    if (env.OPENROUTER_API_KEY) {
      const ms = await listCloudModels('openrouter', env.OPENROUTER_API_KEY).catch(() => [] as string[])
      ms.forEach((m) => add('openrouter', m))
    }
    if (env.GEMINI_API_KEY) {
      const ms = await listCloudModels('gemini', env.GEMINI_API_KEY).catch(() => [] as string[])
      ms.forEach((m) => add('gemini', m))
    }
    if (cfg?.local?.ollama_url) {
      const p = await probeLocalProvider('ollama', cfg.local.ollama_url).catch(() => null)
      ;((p?.models as string[] | undefined) ?? []).forEach((m) => add('ollama', m))
    }
    if (cfg?.local?.lmstudio_url) {
      const p = await probeLocalProvider('lmstudio', cfg.local.lmstudio_url).catch(() => null)
      ;((p?.models as string[] | undefined) ?? []).forEach((m) => add('lmstudio', m))
    }
  } catch {
    /* return what we have */
  }
  const out: ModelChoice[] = []
  const order = [...new Set([defaultProvider, 'openrouter', 'gemini', 'ollama', 'lmstudio', ...providerOrder])].filter((p) => byProvider.has(p))
  for (const provider of order) {
    const models = (byProvider.get(provider) ?? []).filter((m) => !hiddenKeys.has(`${provider}:${m}`.toLowerCase()))
    // Favourite models first, then the rest in catalog order.
    models.sort(
      (a, b) => Number(favKeys.has(`${provider}:${b}`.toLowerCase())) - Number(favKeys.has(`${provider}:${a}`.toLowerCase())),
    )
    const cap = provider === 'openrouter' ? 30 : provider === 'gemini' ? 20 : 12
    for (const m of models.slice(0, cap)) {
      out.push({ provider, model: m, label: m, favorite: favKeys.has(`${provider}:${m}`.toLowerCase()) })
    }
  }
  return out.slice(0, 60)
}

function groupChoices(choices: ModelChoice[]): ModelGroup[] {
  const map = new Map<string, ModelChoice[]>()
  for (const c of choices) {
    const arr = map.get(c.provider) ?? []
    arr.push(c)
    map.set(c.provider, arr)
  }
  return [...map.entries()].map(([provider, models]) => ({ provider, models }))
}

function flattenGroups(groups: ModelGroup[]): ModelChoice[] {
  return groups.flatMap((g) => g.models)
}

async function modelGroupsFor(vaultDir: string, deps: ConnectorDeps): Promise<ModelGroup[]> {
  const choices = deps.listModels ? await deps.listModels(vaultDir) : await listTelegramModels(vaultDir)
  return groupChoices(choices)
}

function providersKeyboard(groups: ModelGroup[]): InlineKeyboardButton[][] {
  const rows: InlineKeyboardButton[][] = []
  for (let i = 0; i < groups.length; i += 2) {
    rows.push(
      groups.slice(i, i + 2).map((g, j) => ({
        text: `${g.provider} (${g.models.length})`,
        callback_data: `m:p:${i + j}`,
      })),
    )
  }
  rows.push([{ text: '✖ Close', callback_data: 'm:x' }])
  return rows
}

const MODELS_PER_PAGE = 6

function providerKeyboard(groups: ModelGroup[], pi: number, page: number): { text: string; keyboard: InlineKeyboardButton[][] } {
  const g = groups[pi]
  if (!g) return { text: 'That provider is no longer available. Send /model again.', keyboard: providersKeyboard(groups) }
  const pages = Math.max(1, Math.ceil(g.models.length / MODELS_PER_PAGE))
  const p = Math.min(Math.max(0, page), pages - 1)
  const slice = g.models.slice(p * MODELS_PER_PAGE, p * MODELS_PER_PAGE + MODELS_PER_PAGE)
  const rows: InlineKeyboardButton[][] = slice.map((m, i) => [
    { text: `${m.favorite ? '⭐ ' : ''}${m.model}`, callback_data: `m:s:${pi}:${p * MODELS_PER_PAGE + i}` },
  ])
  const nav: InlineKeyboardButton[] = [{ text: '⬅ Back', callback_data: 'm:root' }]
  if (pages > 1) {
    nav.push({ text: '◀ Prev', callback_data: `m:p:${pi}:${p - 1}` })
    nav.push({ text: `Next ▶ (${p + 2}/${pages})`, callback_data: `m:p:${pi}:${p + 1}` })
  }
  rows.push(nav)
  const from = p * MODELS_PER_PAGE + 1
  const to = p * MODELS_PER_PAGE + slice.length
  return {
    text: `🤖 ${g.provider} — choose a model (${from}–${to} of ${g.models.length}):`,
    keyboard: rows,
  }
}

async function applyModelChoice(vaultDir: string, conn: ConnectorRecord, chatId: string, pick: ModelChoice): Promise<string> {
  const key = `${conn.id}:${chatId}`
  const mapped = (conn.config.chatMap ?? {})[chatId]
  let scope: string
  if (mapped) {
    try {
      const r = await fetch(`${selfBaseUrl()}/api/vault/chats/${encodeURIComponent(mapped)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: { provider: pick.provider, model: pick.model, label: pick.model } }),
      })
      if (!r.ok) return `🤖 Could not switch the model (${r.status}).`
      pendingModel.delete(key)
      scope = 'This chat now uses this model — the agent will answer with it from now on.'
    } catch (e) {
      return `🤖 Could not switch the model: ${e instanceof Error ? e.message : String(e)}`
    }
  } else {
    pendingModel.set(key, pick)
    scope = 'The next message will start a chat with this model.'
  }
  let context: number | undefined
  try {
    const caps = await getModelCapabilities(pick.provider, pick.model)
    context = caps?.contextWindow
  } catch {
    /* context unknown */
  }
  return [
    '✅ Model selected',
    '',
    `Model: ${pick.model}`,
    `Provider: ${pick.provider}`,
    `Context window: ${context ? `~${context.toLocaleString()} tokens` : 'unknown'}`,
    '',
    scope,
  ].join('\n')
}

async function telegramModelCommand(
  vaultDir: string,
  conn: ConnectorRecord,
  chatId: string,
  arg: string,
  deps: ConnectorDeps,
): Promise<TelegramReply> {
  const key = `${conn.id}:${chatId}`
  const groups = await modelGroupsFor(vaultDir, deps)
  modelGroupsCache.set(key, groups)
  if (!arg) {
    if (!groups.length) return { text: '🤖 No models available — add an API key in Flowr or start a local model server first.' }
    const total = flattenGroups(groups).length
    return { text: `🤖 Choose a provider (${total} models):`, keyboard: providersKeyboard(groups) }
  }
  const flat = flattenGroups(groups)
  let pick: ModelChoice | undefined
  if (/^\d+$/.test(arg)) pick = flat[Number(arg) - 1]
  else {
    const q = arg.toLowerCase()
    pick =
      flat.find((c) => `${c.provider}:${c.model}`.toLowerCase() === q) ||
      flat.find((c) => c.model.toLowerCase().includes(q)) ||
      flat.find((c) => c.provider.toLowerCase() === q)
  }
  if (!pick) return { text: `🤖 Model "${arg}" not found. Send /model to pick from buttons.` }
  return { text: await applyModelChoice(vaultDir, conn, chatId, pick) }
}

/** Inline-keyboard callbacks for the /model picker (m:root, m:p:<provider>:<page>, m:s:<provider>:<model>, m:x). */
export async function handleTelegramCallback(
  vaultDir: string,
  conn: ConnectorRecord,
  cb: { chatId: string; messageId: number; data: string },
  deps: ConnectorDeps = {},
): Promise<TelegramReply> {
  const fresh = listConnectors(vaultDir).find((c) => c.id === conn.id) ?? conn
  const allow = (fresh.config.allow ?? []).map((x) => String(x).trim()).filter(Boolean)
  if (!allow.includes(cb.chatId)) return { text: 'Not allowed.' }
  const key = `${fresh.id}:${cb.chatId}`
  let groups = modelGroupsCache.get(key)
  if (!groups) {
    groups = await modelGroupsFor(vaultDir, deps)
    modelGroupsCache.set(key, groups)
  }
  const parts = cb.data.split(':')
  if (parts[0] !== 'm') return { text: 'Unknown action.', editMessageId: cb.messageId }
  if (parts[1] === 'x') return { text: 'Model selection closed.', editMessageId: cb.messageId }
  if (parts[1] === 'root') {
    const total = flattenGroups(groups).length
    return { text: `🤖 Choose a provider (${total} models):`, keyboard: providersKeyboard(groups), editMessageId: cb.messageId }
  }
  if (parts[1] === 'p') {
    const pi = Number(parts[2])
    const page = Number(parts[3] ?? '0')
    const v = providerKeyboard(groups, pi, page)
    return { text: v.text, keyboard: v.keyboard, editMessageId: cb.messageId }
  }
  if (parts[1] === 's') {
    const pi = Number(parts[2])
    const mi = Number(parts[3])
    const pick = groups[pi]?.models[mi]
    if (!pick) return { text: 'That model is no longer available. Send /model again.', editMessageId: cb.messageId }
    return { text: await applyModelChoice(vaultDir, fresh, cb.chatId, pick), editMessageId: cb.messageId }
  }
  return { text: 'Unknown action.', editMessageId: cb.messageId }
}

const TG_HELP = [
  '🤖 Flowr on Telegram',
  '',
  '/new — start a new chat',
  '/temp — next message as a temporary chat (not saved)',
  '/model — choose the model for this chat',
  '/stop — stop the reply that is currently running',
  '/context — show context usage',
  '/compress — compress older turns into a summary',
  '/help — show this list',
  '',
  'Or just send a message to talk to your vault agent.',
].join('\n')

async function telegramContext(vaultDir: string, chatId: string | undefined): Promise<string> {
  if (!chatId) return '📊 No saved chat yet — send a message first.'
  try {
    const r = await fetch(`${selfBaseUrl()}/api/vault/chats/${encodeURIComponent(chatId)}`)
    if (!r.ok) return '📊 No saved chat yet — send a message first.'
    const chat = (await r.json()) as { body?: string; model?: string; model_id?: string; title?: string }
    const metas = [...String(chat.body ?? '').matchAll(/<!--\s*turn:\s*(\{.*?\})\s*-->/g)]
    for (let i = metas.length - 1; i >= 0; i--) {
      try {
        const m = JSON.parse(metas[i][1].replace(/--\\u003e/g, '-->')) as { tokens?: { promptTokens?: number }; contextWindow?: number; model?: string }
        if (m.tokens?.promptTokens) {
          const pct = m.contextWindow ? ` (${Math.round((m.tokens.promptTokens / m.contextWindow) * 100)}%)` : ''
          return `📊 Context: ~${m.tokens.promptTokens.toLocaleString()} tokens used${m.contextWindow ? ` of ${m.contextWindow.toLocaleString()}${pct}` : ''} · ${m.model || chat.model || 'model'}`
        }
      } catch {
        /* try older turn */
      }
    }
    return `📊 Chat “${chat.title || 'Chat'}” · model ${chat.model || 'default'} · no usage recorded yet.`
  } catch (e) {
    return `📊 Could not read context: ${e instanceof Error ? e.message : String(e)}`
  }
}

async function telegramCompress(chatId: string | undefined): Promise<string> {
  if (!chatId) return '🗜️ No saved chat yet — send a message first.'
  try {
    const r = await fetch(`${selfBaseUrl()}/api/ai/chat/compress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId }),
    })
    const j = (await r.json()) as { error?: string; covers?: number; tokensBefore?: number; tokensAfter?: number }
    if (!r.ok) return `🗜️ Could not compress: ${j.error || 'request failed'}`
    return `🗜️ Compressed ${j.covers ?? 0} turns (${j.tokensBefore ?? '?'} → ${j.tokensAfter ?? '?'} tokens).`
  } catch (e) {
    return `🗜️ Could not compress: ${e instanceof Error ? e.message : String(e)}`
  }
}

/** Handle one incoming Telegram message (exported for tests). Returns the reply text if any. */
export async function processTelegramMessage(
  vaultDir: string,
  conn: ConnectorRecord,
  msg: TelegramMessage,
  deps: ConnectorDeps = {},
): Promise<TelegramReply | null> {
  const text = (msg.text ?? '').trim()
  const media = msg.media ?? []
  if (!text && !media.length) return null
  // Always use the freshest connector config (chat map / allowlist change while the loop runs).
  const fresh = listConnectors(vaultDir).find((c) => c.id === conn.id) ?? conn
  const allow = (fresh.config.allow ?? []).map((x) => String(x).trim()).filter(Boolean)
  if (!allow.includes(msg.chatId)) {
    return {
      text: `This Flowr vault is not connected to this Telegram chat yet.\nAllowlist this chat id in Flowr → Plugins → Connectors: ${msg.chatId}`,
    }
  }
  const chatMap = fresh.config.chatMap ?? {}
  const tempKey = `${fresh.id}:${msg.chatId}`

  // Slash-command menu: /new, /temp, /model, /stop, /context, /compress, /help
  const cmdMatch = /^\/([a-zA-Z_]+)(?:@\w+)?(?:\s|$)/.exec(text)
  const cmd = cmdMatch?.[1]?.toLowerCase()
  if (cmd) {
    switch (cmd) {
      case 'start':
      case 'help':
        return { text: TG_HELP }
      case 'new': {
        const next = { ...chatMap }
        delete next[msg.chatId]
        pendingTemp.delete(tempKey)
        pendingModel.delete(tempKey)
        patchConnector(vaultDir, fresh.id, { config: { ...fresh.config, chatMap: next } })
        return { text: '🆕 New chat started — your next message opens a fresh Flowr chat.' }
      }
      case 'temp':
        pendingTemp.add(tempKey)
        return {
          text: '🕶️ Next message will run as a temporary chat (not saved in Flowr). Send /new to return to a normal saved chat.',
        }
      case 'model': {
        const arg = text.replace(/^\/\w+(?:@\w+)?\s*/, '').trim()
        return telegramModelCommand(vaultDir, fresh, msg.chatId, arg, deps)
      }
      case 'stop': {
        const mapped = chatMap[msg.chatId]
        if (!mapped) return { text: '⏹ Nothing is running.' }
        try {
          const r = await fetch(`${selfBaseUrl()}/api/ai/chat/stop`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chatId: mapped }),
          })
          const j = (await r.json().catch(() => ({}))) as { stopped?: boolean }
          if (j.stopped) {
            stoppedChats.add(mapped)
            return { text: '⏹ Stopped the running reply.' }
          }
          return { text: '⏹ Nothing is running in this chat.' }
        } catch (e) {
          return { text: `⏹ Could not stop: ${e instanceof Error ? e.message : String(e)}` }
        }
      }
      case 'context':
        return { text: await telegramContext(vaultDir, chatMap[msg.chatId]) }
      case 'compress':
        return { text: await telegramCompress(chatMap[msg.chatId]) }
      default:
        return { text: `Unknown command /${cmd}. Send /help to see the menu.` }
    }
  }

  const isTemp = pendingTemp.has(tempKey)
  if (isTemp) pendingTemp.delete(tempKey)

  // Download Telegram attachments (photo/document/audio/voice/video) into the vault attachment store.
  const attachments: Array<{ id: string }> = []
  if (media.length) {
    const token = telegramToken(vaultDir)
    const base = deps.telegramApiBase ?? TELEGRAM_API_BASE
    const doFetch = deps.fetchImpl ?? fetch
    for (const m of media.slice(0, 3)) {
      try {
        const gf = await tgFetch(deps, token, 'getFile', { file_id: m.fileId })
        const fp = (gf.result as { file_path?: string } | undefined)?.file_path
        if (!gf.ok || !fp) continue
        const fr = await doFetch(`${base}/file/bot${token}/${fp}`, { signal: AbortSignal.timeout(30_000) })
        if (!fr.ok) continue
        const buf = Buffer.from(await fr.arrayBuffer())
        const name = m.fileName || fp.split('/').pop() || 'telegram-file'
        const meta = await storeAttachment(vaultDir, { name, bytes: buf }, { temp: isTemp })
        attachments.push({ id: meta.id })
      } catch {
        /* skip a file that failed to download; others may still work */
      }
    }
    if (!text && !attachments.length) {
      return { text: '⚠️ Could not download the Telegram attachment — try sending it again or as a file.' }
    }
  }

  // Model: pending /model choice for a new chat, else the mapped chat's stored model.
  const mappedChatId = isTemp ? undefined : chatMap[msg.chatId]
  let modelArgs: { provider?: string; model?: string } = {}
  if (!isTemp) {
    if (mappedChatId) {
      try {
        const cr = await fetch(`${selfBaseUrl()}/api/vault/chats/${encodeURIComponent(mappedChatId)}`)
        if (cr.ok) {
          const cj = (await cr.json()) as { model_provider?: string; model_id?: string }
          if (cj.model_provider && cj.model_id) modelArgs = { provider: cj.model_provider, model: cj.model_id }
        }
      } catch {
        /* fall back to default model */
      }
    }
    const pending = pendingModel.get(tempKey)
    if (pending) modelArgs = { provider: pending.provider, model: pending.model }
  }

  const res = await runAgentPrompt(
    vaultDir,
    {
      prompt: text || 'The user sent this attachment from Telegram with no text. Look at it and respond helpfully.',
      chatId: mappedChatId,
      approvalMode: fresh.config.approvalMode ?? 'auto',
      source: 'telegram',
      surface: 'telegram',
      ...(isTemp ? { isTemp: true } : {}),
      ...(attachments.length ? { attachments } : {}),
      ...modelArgs,
    },
    deps,
  )
  // A /stop arrived while the turn was running: drop the partial reply.
  if (mappedChatId && stoppedChats.has(mappedChatId)) {
    stoppedChats.delete(mappedChatId)
    return null
  }
  if (!isTemp && res.ok && res.chatId && res.chatId !== chatMap[msg.chatId]) {
    patchConnector(vaultDir, fresh.id, { config: { ...fresh.config, chatMap: { ...chatMap, [msg.chatId]: res.chatId } } })
    pendingModel.delete(tempKey)
  }
  if (!res.ok) return { text: `Flowr error: ${res.error || 'unknown error'}` }
  return { text: res.text || '(no reply text)' }
}

/** Text-only wrapper (tests / simple callers). */
export async function handleTelegramMessage(
  vaultDir: string,
  conn: ConnectorRecord,
  msg: TelegramMessage,
  deps: ConnectorDeps = {},
): Promise<string | null> {
  const r = await processTelegramMessage(vaultDir, conn, msg, deps)
  return r ? r.text : null
}

async function startTelegramLoop(vaultDir: string, conn: ConnectorRecord, state: RuntimeState): Promise<void> {
  const token = telegramToken(vaultDir)
  const abort = new AbortController()
  const tg: TelegramState = { connectorId: conn.id, running: true, abort }
  if (state.telegram) state.telegram.abort?.abort()
  state.telegram = tg
  if (!token) {
    tg.running = false
    tg.error = 'Bot token is not set'
    return
  }
  const me = await telegramMe(vaultDir, state.deps)
  if (!me.ok) {
    tg.running = false
    tg.error = me.error
    return
  }
  tg.username = me.username
  const deps = state.deps
  // Register the bot command menu (Telegram shows it as the Menu button next to the input).
  void tgFetch(deps, token, 'setMyCommands', {
    commands: [
      { command: 'new', description: 'Start a new chat' },
      { command: 'temp', description: 'Next message as a temporary chat' },
      { command: 'model', description: 'Choose the model for this chat' },
      { command: 'stop', description: 'Stop the running reply' },
      { command: 'context', description: 'Show context usage' },
      { command: 'compress', description: 'Compress older turns' },
      { command: 'help', description: 'Show commands' },
    ],
  }).catch(() => undefined)
  const sendReply = async (chatId: string, reply: TelegramReply) => {
    if (reply.keyboard) {
      await tgFetch(deps, token, 'sendMessage', {
        chat_id: chatId,
        text: formatForTelegram(reply.text),
        reply_markup: { inline_keyboard: reply.keyboard },
      })
    } else {
      await telegramSend(vaultDir, chatId, reply.text, deps)
    }
  }
  void (async () => {
    let offset = 0
    while (!abort.signal.aborted && state.telegram?.connectorId === conn.id) {
      const r = await tgFetch(
        deps,
        token,
        'getUpdates',
        { offset, timeout: 20, allowed_updates: ['message', 'callback_query'] },
        abort.signal,
      )
      if (abort.signal.aborted) break
      if (!r.ok) {
        tg.error = r.description || 'getUpdates failed'
        await sleep(5000)
        continue
      }
      tg.error = undefined
      const updates = Array.isArray(r.result)
        ? (r.result as Array<{ update_id: number; message?: TelegramUpdateMessage; callback_query?: TelegramCallbackQuery }>)
        : []
      for (const u of updates) {
        if (typeof u.update_id === 'number') offset = Math.max(offset, u.update_id + 1)

        // Inline keyboard buttons (/model picker).
        const cq = u.callback_query
        if (cq?.id && cq.message?.chat?.id) {
          const chatId = String(cq.message.chat.id)
          const messageId = cq.message.message_id ?? 0
          const data = cq.data ?? ''
          const cbId = cq.id
          // Fire-and-forget so a slow provider fetch never blocks /stop or new messages.
          void (async () => {
            try {
              const reply = await handleTelegramCallback(vaultDir, conn, { chatId, messageId, data }, deps)
              await tgFetch(deps, token, 'answerCallbackQuery', { callback_query_id: cbId }).catch(() => undefined)
              if (reply.editMessageId) {
                const edited = await tgFetch(deps, token, 'editMessageText', {
                  chat_id: chatId,
                  message_id: reply.editMessageId,
                  text: formatForTelegram(reply.text),
                  reply_markup: { inline_keyboard: reply.keyboard ?? [] },
                })
                if (!edited.ok) await sendReply(chatId, { ...reply, editMessageId: undefined })
              } else {
                await sendReply(chatId, reply)
              }
            } catch {
              /* ignore callback errors */
            }
          })()
          continue
        }

        const m = u.message
        if (!m?.chat?.id) continue
        const media: TelegramMedia[] = []
        if (Array.isArray(m.photo) && m.photo.length) {
          const best = m.photo[m.photo.length - 1]
          if (best?.file_id) media.push({ fileId: best.file_id, fileName: `photo-${m.message_id ?? Date.now()}.jpg`, mime: 'image/jpeg' })
        }
        if (m.document?.file_id) {
          media.push({
            fileId: m.document.file_id,
            fileName: m.document.file_name || `document-${m.message_id ?? Date.now()}`,
            ...(m.document.mime_type ? { mime: m.document.mime_type } : {}),
          })
        } else if (m.audio?.file_id) {
          media.push({ fileId: m.audio.file_id, fileName: m.audio.file_name || `audio-${m.message_id ?? Date.now()}.mp3` })
        } else if (m.voice?.file_id) {
          media.push({ fileId: m.voice.file_id, fileName: `voice-${m.message_id ?? Date.now()}.ogg` })
        } else if (m.video?.file_id) {
          media.push({ fileId: m.video.file_id, fileName: m.video.file_name || `video-${m.message_id ?? Date.now()}.mp4` })
        } else if (m.video_note?.file_id) {
          media.push({ fileId: m.video_note.file_id, fileName: `video-note-${m.message_id ?? Date.now()}.mp4` })
        } else if (m.animation?.file_id) {
          media.push({ fileId: m.animation.file_id, fileName: m.animation.file_name || `animation-${m.message_id ?? Date.now()}.mp4` })
        }
        const text = (m.text ?? m.caption ?? '').trim()
        if (!text && !media.length) continue
        const chatId = String(m.chat.id)
        const fromName = m.from?.username || m.from?.first_name
        // Fire-and-forget per update: a running agent turn must not block /stop or other commands.
        void (async () => {
          try {
            const reply = await processTelegramMessage(
              vaultDir,
              conn,
              { chatId, text, fromName, ...(media.length ? { media } : {}) },
              deps,
            )
            if (reply) await sendReply(chatId, reply)
          } catch (e) {
            await telegramSend(vaultDir, chatId, `Flowr error: ${e instanceof Error ? e.message : String(e)}`, deps).catch(
              () => undefined,
            )
          }
        })()
      }
    }
  })()
}

export function stopTelegram(vaultDir: string): void {
  const st = runtimes().get(vaultDir)
  if (!st?.telegram) return
  st.telegram.abort?.abort()
  st.telegram = null
}

// ── Connections/actions ─────────────────────────────────────────────────────

/** Run a connector action (http-json fetch with cache, telegram send). */
export async function runConnector(
  vaultDir: string,
  connectorId: string,
  action: string,
  payload: Record<string, unknown> = {},
  deps: ConnectorDeps = {},
): Promise<{ ok: boolean; data?: unknown; error?: string; cached?: boolean }> {
  const conn = listConnectors(vaultDir).find((c) => c.id === connectorId)
  if (!conn) return { ok: false, error: `connector not found: ${connectorId}` }
  if (conn.kind === 'telegram') {
    if (action !== 'send') return { ok: false, error: `unknown telegram action: ${action}` }
    const chatId = String(payload.chatId ?? conn.config.allow?.[0] ?? '').trim()
    const text = String(payload.text ?? '').trim()
    if (!chatId) return { ok: false, error: 'telegram send needs chatId (or an allowlisted chat)' }
    if (!text) return { ok: false, error: 'telegram send needs text' }
    const r = await telegramSend(vaultDir, chatId, text, deps)
    return r.ok ? { ok: true, data: { sent: true } } : { ok: false, error: r.error }
  }
  // http-json source
  const url = (conn.config.url ?? '').trim()
  if (!url) return { ok: false, error: 'connector has no url' }
  const cacheFile = path.join(vaultDir, '.flowr', 'cache', 'connectors', `${conn.id}.json`)
  const ttlMs = Math.max(0, conn.config.ttlMin ?? 10) * 60_000
  if (action !== 'refresh') {
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as { at?: number; data?: unknown }
      if (cached && typeof cached.at === 'number' && ttlMs > 0 && (deps.now?.() ?? new Date()).getTime() - cached.at < ttlMs) {
        return { ok: true, data: cached.data, cached: true }
      }
    } catch {
      /* no cache */
    }
  }
  const method = conn.config.method === 'POST' ? 'POST' : 'GET'
  const headers: Record<string, string> = { Accept: 'application/json, text/plain, */*', ...(conn.config.headers ?? {}) }
  if (conn.config.authKey) {
    const secret = readEnv(vaultDir)[conn.config.authKey]
    if (secret) headers.Authorization = `Bearer ${secret}`
  }
  const body = method === 'POST' ? JSON.stringify(payload ?? {}) : undefined
  if (body) headers['Content-Type'] = 'application/json'
  const doFetch = deps.fetchImpl ?? fetch
  try {
    const res = await doFetch(url, { method, headers, ...(body ? { body } : {}), signal: AbortSignal.timeout(15_000) })
    const text = await res.text()
    if (text.length > MAX_CONNECTOR_BYTES) return { ok: false, error: `response too large (${text.length} chars; limit ${MAX_CONNECTOR_BYTES})` }
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }
    let data: unknown = text
    try {
      data = JSON.parse(text)
    } catch {
      /* plain text response */
    }
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true })
      fs.writeFileSync(cacheFile, JSON.stringify({ at: (deps.now?.() ?? new Date()).getTime(), data }), 'utf8')
    } catch {
      /* cache write failure shouldn't fail the call */
    }
    return { ok: true, data, cached: false }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

// ── Routines ────────────────────────────────────────────────────────────────

export async function executeRoutine(vaultDir: string, r: RoutineRecord, deps: ConnectorDeps = {}): Promise<{ ok: boolean; error?: string; text?: string }> {
  let ok = false
  let error: string | undefined
  let text: string | undefined
  try {
    if (r.action.type === 'agent_prompt') {
      const res = await runAgentPrompt(vaultDir, { prompt: r.action.prompt, chatId: r.action.chatId, approvalMode: 'auto', source: `routine:${r.name}` }, deps)
      ok = res.ok
      error = res.error
      text = res.text
      if (ok && r.action.notifyTelegramChatId && text) {
        const delivery = await telegramSend(vaultDir, r.action.notifyTelegramChatId, `Routine "${r.name}":\n${text}`, deps)
        if (!delivery.ok) {
          ok = false
          error = `Telegram delivery failed: ${delivery.error || 'unknown error'}`
        }
      }
    } else {
      const res = await runConnector(vaultDir, r.action.connectorId, r.action.action, r.action.payload ?? {}, deps)
      ok = res.ok
      error = res.error
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
  }
  patchRoutine(vaultDir, r.id, {
    lastRunAt: (deps.now?.() ?? new Date()).toISOString(),
    lastStatus: ok ? 'ok' : 'error',
    ...(error ? { lastError: error.slice(0, 300) } : { lastError: undefined }),
  })
  return { ok, ...(error ? { error } : {}), ...(text ? { text } : {}) }
}

async function tickRoutines(state: RuntimeState): Promise<void> {
  if (state.ticking) return
  state.ticking = true
  try {
    const now = state.deps.now?.() ?? new Date()
    for (const r of listRoutines(state.vaultDir)) {
      if (!routineDue(r, now)) continue
      await executeRoutine(state.vaultDir, r, state.deps)
    }
  } finally {
    state.ticking = false
    state.lastTickAt = new Date().toISOString()
  }
}

export function ensureRuntime(vaultDir: string, deps: ConnectorDeps = {}): RuntimeState {
  const map = runtimes()
  let st = map.get(vaultDir)
  if (!st) {
    st = { vaultDir, telegram: null, routineTimer: null, ticking: false, deps }
    map.set(vaultDir, st)
  }
  if (deps.manualOnly) {
    st.deps = deps
    return st
  }
  // Telegram: start/stop to match enabled connectors.
  const tg = listConnectors(vaultDir).find((c) => c.kind === 'telegram' && c.enabled)
  if (tg) {
    const cur = st.telegram
    if (!cur || cur.connectorId !== tg.id || (!cur.running && !cur.error)) {
      void startTelegramLoop(vaultDir, tg, st)
    }
  } else if (st.telegram) {
    st.telegram.abort?.abort()
    st.telegram = null
  }
  if (!st.routineTimer) {
    st.routineTimer = setInterval(() => {
      void tickRoutines(st!)
    }, 20_000)
    try {
      st.routineTimer.unref?.()
    } catch {
      /* not node timer */
    }
    void tickRoutines(st)
  }
  return st
}

export function telegramStatus(vaultDir: string): { running: boolean; username?: string; error?: string; connectorId?: string } {
  const st = runtimes().get(vaultDir)
  if (!st?.telegram) return { running: false }
  return {
    running: st.telegram.running && !st.telegram.error,
    ...(st.telegram.username ? { username: st.telegram.username } : {}),
    ...(st.telegram.error ? { error: st.telegram.error } : {}),
    connectorId: st.telegram.connectorId,
  }
}

export function restartTelegram(vaultDir: string): void {
  stopTelegram(vaultDir)
  ensureRuntime(vaultDir)
}
