import * as fs from 'node:fs'
import * as path from 'node:path'
import { readEnv } from '@/lib/vault/env'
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
  runAgent?: (vaultDir: string, input: { prompt: string; chatId?: string; approvalMode?: string; isTemp?: boolean; surface?: string }) => Promise<AgentPromptResult>
  /** Telegram API base override (tests). */
  telegramApiBase?: string
  /** Skip starting background loops (tests). */
  manualOnly?: boolean
  now?: () => Date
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
  input: { prompt: string; chatId?: string; approvalMode?: string; source?: string; isTemp?: boolean; surface?: 'telegram' },
  deps: ConnectorDeps = {},
): Promise<AgentPromptResult> {
  if (deps.runAgent) {
    return deps.runAgent(vaultDir, {
      prompt: input.prompt,
      chatId: input.chatId,
      approvalMode: input.approvalMode,
      ...(input.isTemp ? { isTemp: true } : {}),
      ...(input.surface ? { surface: input.surface } : {}),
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

export async function telegramSend(vaultDir: string, chatId: string, text: string, deps: ConnectorDeps = {}): Promise<{ ok: boolean; error?: string }> {
  const token = telegramToken(vaultDir)
  if (!token) return { ok: false, error: 'TELEGRAM_BOT_TOKEN is not set' }
  const chunks: string[] = []
  const clean = text.trim() || '(empty reply)'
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

export interface TelegramMessage {
  chatId: string
  text: string
  fromName?: string
}

/** Chats where the next Telegram message should run as a temporary chat (not saved). */
const pendingTemp = new Set<string>()

const TG_HELP = [
  '🤖 Flowr on Telegram',
  '',
  '/new — start a new chat',
  '/temp — next message as a temporary chat (not saved)',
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
export async function handleTelegramMessage(
  vaultDir: string,
  conn: ConnectorRecord,
  msg: TelegramMessage,
  deps: ConnectorDeps = {},
): Promise<string | null> {
  const text = msg.text.trim()
  if (!text) return null
  // Always use the freshest connector config (chat map / allowlist change while the loop runs).
  const fresh = listConnectors(vaultDir).find((c) => c.id === conn.id) ?? conn
  const allow = (fresh.config.allow ?? []).map((x) => String(x).trim()).filter(Boolean)
  if (!allow.includes(msg.chatId)) {
    return `This Flowr vault is not connected to this Telegram chat yet.\nAllowlist this chat id in Flowr → Plugins → Connectors: ${msg.chatId}`
  }
  const chatMap = fresh.config.chatMap ?? {}
  const tempKey = `${fresh.id}:${msg.chatId}`

  // Slash-command menu: /new, /temp, /context, /compress, /help
  const cmdMatch = /^\/([a-zA-Z_]+)(?:@\w+)?(?:\s|$)/.exec(text)
  const cmd = cmdMatch?.[1]?.toLowerCase()
  if (cmd) {
    switch (cmd) {
      case 'start':
      case 'help':
        return TG_HELP
      case 'new': {
        const next = { ...chatMap }
        delete next[msg.chatId]
        pendingTemp.delete(tempKey)
        patchConnector(vaultDir, fresh.id, { config: { ...fresh.config, chatMap: next } })
        return '🆕 New chat started — your next message opens a fresh Flowr chat.'
      }
      case 'temp':
        pendingTemp.add(tempKey)
        return '🕶️ Next message will run as a temporary chat (not saved in Flowr). Send /new to return to a normal saved chat.'
      case 'context':
        return telegramContext(vaultDir, chatMap[msg.chatId])
      case 'compress':
        return telegramCompress(chatMap[msg.chatId])
      default:
        return `Unknown command /${cmd}. Send /help to see the menu.`
    }
  }

  const isTemp = pendingTemp.has(tempKey)
  if (isTemp) pendingTemp.delete(tempKey)
  const res = await runAgentPrompt(
    vaultDir,
    {
      prompt: text,
      chatId: isTemp ? undefined : chatMap[msg.chatId],
      approvalMode: fresh.config.approvalMode ?? 'auto',
      source: 'telegram',
      surface: 'telegram',
      ...(isTemp ? { isTemp: true } : {}),
    },
    deps,
  )
  if (!isTemp && res.ok && res.chatId && res.chatId !== chatMap[msg.chatId]) {
    patchConnector(vaultDir, fresh.id, { config: { ...fresh.config, chatMap: { ...chatMap, [msg.chatId]: res.chatId } } })
  }
  if (!res.ok) return `Flowr error: ${res.error || 'unknown error'}`
  return res.text || '(no reply text)'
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
      { command: 'context', description: 'Show context usage' },
      { command: 'compress', description: 'Compress older turns' },
      { command: 'help', description: 'Show commands' },
    ],
  }).catch(() => undefined)
  void (async () => {
    let offset = 0
    while (!abort.signal.aborted && state.telegram?.connectorId === conn.id) {
      const r = await tgFetch(
        deps,
        token,
        'getUpdates',
        { offset, timeout: 20, allowed_updates: ['message'] },
        abort.signal,
      )
      if (abort.signal.aborted) break
      if (!r.ok) {
        tg.error = r.description || 'getUpdates failed'
        await sleep(5000)
        continue
      }
      tg.error = undefined
      const updates = Array.isArray(r.result) ? (r.result as Array<{ update_id: number; message?: { chat?: { id?: number | string }; text?: string; from?: { first_name?: string; username?: string } } }>) : []
      for (const u of updates) {
        if (typeof u.update_id === 'number') offset = Math.max(offset, u.update_id + 1)
        const m = u.message
        if (!m?.chat?.id || !m.text) continue
        const chatId = String(m.chat.id)
        try {
          const reply = await handleTelegramMessage(
            vaultDir,
            conn,
            { chatId, text: m.text, fromName: m.from?.username || m.from?.first_name },
            deps,
          )
          if (reply) await telegramSend(vaultDir, chatId, reply, deps)
        } catch (e) {
          await telegramSend(vaultDir, chatId, `Flowr error: ${e instanceof Error ? e.message : String(e)}`, deps).catch(() => undefined)
        }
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
