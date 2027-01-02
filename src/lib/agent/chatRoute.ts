import { designSystemsIndex } from '@/lib/design/store'
import { normalizeWidgetDisplay } from '@/lib/widgets/surface'
import { recoverPastedWidgets, recoverPastedPageEdit } from '@/lib/widgets/recover'
import { profilesIndex } from '@/lib/profiles/store'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { randomUUID } from 'node:crypto'
import { createModelClient } from './models'
import { isEffortLevel, type ChatMessage, type EffortLevel, type ModelClient, type ModelClientConfig, type ModelEnv, type ModelProviderId } from './models/types'
import { createBuiltinEngine, type BuiltinEngineDeps } from './loop'
import { ToolRegistry } from './registry'
import { collectSystemPrompt } from './prompt'
import { listEnabledSkills } from '@/lib/vault/service'
import { vaultPromptIndex } from '@/lib/vault/registry'
import { effectivePresetConfig, normalizePreset } from './presets'
import { GUARDRAIL_CONFIGS } from './guards'
import { getApprovalBridge, type ApprovalBridge } from './approvalBridge'
import type { ApprovalDecision, ApprovalRequest } from './engine'
import { registerBuiltinTools } from './tools'
import { estimateTokens } from './context'
import {
  buildChatHistory,
  buildChatHistoryFromTurns,
  buildContinueHistory,
  buildCompressPrompt,
  compressibleTurns,
  formatToolLog,
  formatTurnMeta,
  TOOL_DETAIL_MAX_CHARS,
  parseChatTurns,
  variantFromTurn,
  type ReplyVariant,
  type TranscriptTurn,
} from './transcripts'
import { appendTurnEvent, discardTurnJournal, type JournalEventInput } from './turnJournal'
import { cleanupOrphanProcesses } from './processRegistry'
import type { PlanState } from './plan'
import {
  getTurnSessionRegistry,
  SessionBusyError,
  type AcquiredSlot,
  type TurnKind,
  type TurnSession,
  type TurnSessionRegistry,
} from './sessions'
import { classifyAgentError, toErrorEnvelope, type AgentErrorInfo } from './errors'
import { localModelState } from './localModelState'
import { getModelContextWindow } from './modelInfo'
import { lmStudioPromptProgress } from './localProgress'
import { readEnv as readVaultEnv } from '@/lib/vault/env'
import { getVault as getVaultService, type VaultService } from '@/lib/vault/service'
import type { FlowrConfig } from '@/lib/vault/schemas';
import { selectMemories, buildDynamicTail, composeUserPrompt } from '@/lib/memory/context';
import { scheduleMemoryReview } from './memoryReview';
import { appendUsage } from './usageStore';
import { FINALIZING_STATUS, finalStatusFor, hostToolStatusForCount, narratePrompt } from './statusNarrator';
import { capabilityOverrideFor, getModelCapabilities } from './modelCapabilities';
import { validateAttachments } from '@/lib/attachments/rules';
import type { AttachmentMeta } from '@/lib/attachments/types';
import { readAttachmentBytes, readAttachmentText, resolveAttachmentsForSend } from '@/lib/vault/attachments';
import { attachmentManifestBlock, attachmentTwinBlock } from '@/lib/attachments/manifest';
import { renderPdfPageImages } from '@/lib/attachments/pdfPages';
import { ensureImageTwins } from './imageTwin';
import { describeViewRow, type ViewContext } from './viewContext'
import { setChatViewContext } from './workspaceState'
import { sessionModeFromChat } from './modes'
import { getWorkspaceBlockCached, seedWorkspaceBlockCache } from './workspaceContext'
import * as os from 'node:os'

/**
 * Chat route core (task 5.8): POST /api/ai/chat (SSE) and
 * POST /api/ai/chat/compress. Factories take injectable deps so tests can
 * swap the model/vault; the Next route files are one-liners around them.
 */

const DEFAULT_CONTEXT_WINDOW = 8192
const SSE_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
}
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' }

export class CompressError extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = 'CompressError'
    this.status = status
  }
}

export interface ChatRouteDeps {
  getVault?: () => Promise<VaultService | null>
  createModel?: (cfg: ModelClientConfig, env: ModelEnv) => ModelClient
  readEnv?: (vaultDir: string) => Record<string, string>
  now?: () => Date
  /** Pending approval registry (tests inject their own; production shares one on globalThis). */
  approvalBridge?: ApprovalBridge
  /** Background memory review (tests inject a no-op or scripted variant; vitest disables the default). */
  memoryReview?: typeof scheduleMemoryReview | null;
  /** Model capability lookup (tests inject deterministic caps). */
  getCapabilities?: typeof getModelCapabilities
  /** Background image-twin generation after vision turns (tests default false to avoid extra model calls). */
  imageTwin?: boolean
  /** Per-chat turn session registry (tests inject their own; production shares one on globalThis). */
  sessions?: TurnSessionRegistry
  /** Engine knobs (tests / future presets). */
  engineOptions?: Partial<
    Pick<
      BuiltinEngineDeps,
      'maxHops' | 'contextWindow' | 'pruneAt' | 'autoCompressAt' | 'retryDelaysMs' | 'resultCapChars' | 'toolTimeoutMs' | 'parallelWorkers'
    >
  >
}

function sseFrame(obj: unknown): string {
  return `data: ${JSON.stringify(obj)}\n\n`
}

function sseError(message: string, model?: string): Response {
  const body = sseFrame({ error: message, ...(model ? { model } : {}) }) + 'data: [DONE]\n\n'
  return new Response(body, { status: 200, headers: SSE_HEADERS })
}

function jsonResponse(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: JSON_HEADERS })
}

function jsonError(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status)
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function modelConfigFrom(cfg: FlowrConfig): ModelClientConfig {
  return {
    provider: cfg.model.provider as ModelProviderId,
    model: cfg.model.model,
    temperature: cfg.model.temperature,
    ollamaUrl: cfg.local.ollama_url,
    lmstudioUrl: cfg.local.lmstudio_url,
  }
}

function webToolsConfig(vaultDir: string, cfg: FlowrConfig) {
  return {
    vaultDir,
    // `backend: ddgs` is only the schema default / free fallback — when a keyed
    // provider (Tavily, Brave, Exa…) has a key it should be tried first. Only an
    // explicit `search_backend` forces a specific provider.
    searchBackend:
      cfg.web.search_backend ??
      (cfg.web.backend && !['ddgs', 'duckduckgo'].includes(cfg.web.backend.trim().toLowerCase()) ? cfg.web.backend : undefined),
    extractBackend: cfg.web.extract_backend,
    charLimit: cfg.web.extract_char_limit,
    cacheEnabled: cfg.web.cache_enabled,
    cacheTtlMinutes: cfg.web.cache_ttl_minutes,
    searxngUrl: cfg.web.searxng_url,
    allowPrivateUrls: cfg.security.allow_private_urls,
  }
}

function toAgentHistory(history: ChatMessage[]): import('./engine').AgentHistoryItem[] {
  // Preserve rehydrated multimodal parts on history messages — stripping them here made the model
  // blind to earlier images/PDFs and pushed it to search the vault instead.
  return history.map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: m.content,
    ...(m.attachments?.length ? { attachments: m.attachments } : {}),
  }))
}

function titleFromPrompt(prompt: string): string {
  const line = prompt.split('\n').map((l) => l.trim()).find(Boolean) ?? 'New chat'
  return line.length > 60 ? `${line.slice(0, 57)}…` : line
}

function normalizeHistory(input: unknown, limit: number): ChatMessage[] {
  if (!Array.isArray(input)) return []
  const out: ChatMessage[] = []
  for (const item of input) {
    if (!item || typeof item !== 'object') continue
    const role = (item as { role?: unknown }).role
    const content = (item as { content?: unknown }).content
    if ((role === 'user' || role === 'assistant') && typeof content === 'string' && content.trim()) {
      out.push({ role, content })
    }
  }
  const lim = Math.max(0, Math.trunc(limit))
  return lim > 0 && out.length > lim ? out.slice(out.length - lim) : out
}

async function readJsonObject(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const json = (await req.json()) as unknown
    if (!json || typeof json !== 'object' || Array.isArray(json)) return null
    return json as Record<string, unknown>
  } catch {
    return null
  }
}

// ── compression core (shared by /compress and auto-compress persistence) ────

export interface SummariseResult {
  summary: string
  covered: number
  tokensBefore: number
  tokensAfter: number
}

export interface SummariseInput {
  turns: TranscriptTurn[]
  existingSummary?: string | null
  existingCovers?: number
  limitTokens: number
}

/** Summarise all but the last 2 rounds; throws CompressError when nothing/useful changed. */
export async function summariseTurns(model: ModelClient, input: SummariseInput): Promise<SummariseResult> {
  const existingSummary = input.existingSummary?.trim() || null
  const existingCovers = existingSummary
    ? Math.max(0, Math.min(input.turns.length, Math.trunc(input.existingCovers ?? 0)))
    : 0
  const { covered } = compressibleTurns(input.turns)
  if (!covered.length) throw new CompressError('Nothing to compress yet — the conversation is still short.')
  const fresh = covered.slice(existingCovers)
  if (!fresh.length) throw new CompressError('Nothing new to compress yet.')

  const replaced: ChatMessage[] = [
    ...(existingSummary ? [{ role: 'user' as const, content: existingSummary }] : []),
    ...fresh.map((t) => ({ role: t.role, content: t.content }) as ChatMessage),
  ]
  const tokensBefore = estimateTokens(replaced)
  const res = await model.chat({
    messages: buildCompressPrompt({ existingSummary, existingCovers, covered, limitTokens: input.limitTokens }),
  })
  const summary = (res.text ?? '').trim()
  if (!summary) throw new CompressError('The model returned an empty summary — nothing was changed.')
  const tokensAfter = estimateTokens([{ role: 'assistant', content: summary }])
  if (tokensAfter >= tokensBefore) {
    throw new CompressError('The model returned a summary that is not shorter than what it replaces — nothing was changed.')
  }
  return { summary, covered: covered.length, tokensBefore, tokensAfter }
}

/**
 * PDF pages for vision models without native PDF input: render pages to JPEG and include extracted
 * text when available. Returns a text block for the manifest/context (or '' when nothing worked).
 */
async function pdfVisionInput(
  vaultDir: string,
  att: import('@/lib/attachments/types').AttachmentMeta,
  maxPages: number,
): Promise<{ parts: import('./models/types').ModelAttachment[]; block: string }> {
  const parts: import('./models/types').ModelAttachment[] = []
  try {
    const { bytes } = await readAttachmentBytes(vaultDir, att.path)
    const rendered = await renderPdfPageImages(bytes, { maxPages })
    for (const img of rendered.images) {
      parts.push({ kind: 'image', mime: img.mime, data: img.data, name: `${att.name} — page ${img.page}` })
    }
    if (parts.length) {
      const text = att.chars ? await readAttachmentText(vaultDir, att) : ''
      const notes = [rendered.notice, att.notice && !text ? att.notice : null].filter(Boolean).join(' ')
      const suffix = notes ? `; ${notes}` : ''
      const block = text.trim()
        ? `[Attached PDF: ${att.name} — text extracted; ${parts.length} page image${parts.length === 1 ? '' : 's'} attached${suffix}]\n${text}`
        : `[Attached PDF: ${att.name} — ${parts.length} page image${parts.length === 1 ? '' : 's'} attached${suffix}]`
      return { parts, block }
    }
    const fallbackNote = rendered.notice || 'page rendering unavailable'
    if (att.chars) {
      const text = await readAttachmentText(vaultDir, att)
      return { parts: [], block: `[Attached file: ${att.name}]\n${text}` }
    }
    return { parts: [], block: `[Attached PDF: ${att.name} — could not render page images (${fallbackNote}).]` }
  } catch (err) {
    if (att.chars) {
      const text = await readAttachmentText(vaultDir, att)
      return { parts: [], block: `[Attached file: ${att.name}]\n${text}` }
    }
    return { parts: [], block: `[Attached PDF: ${att.name} — could not be read (${err instanceof Error ? err.message : String(err)}).]` }
  }
}

async function attachmentInputFromMetas(
  vaultDir: string,
  metas: import('@/lib/attachments/types').AttachmentMeta[],
  caps: import('@/lib/attachments/types').ModelCapabilities,
): Promise<{ parts: import('./models/types').ModelAttachment[]; blocks: string[] }> {
  const parts: import('./models/types').ModelAttachment[] = []
  const blocks: string[] = []
  let imageBudget = caps.vision ? Math.max(0, caps.maxImageCount) : 0
  for (const att of metas) {
    try {
      if (att.kind === 'image' && caps.vision) {
        const { bytes } = await readAttachmentBytes(vaultDir, att.path)
        parts.push({ kind: 'image', mime: att.mime, data: bytes, name: att.name })
        imageBudget = Math.max(0, imageBudget - 1)
      } else if (att.kind === 'video' && caps.video) {
        const { bytes } = await readAttachmentBytes(vaultDir, att.path)
        parts.push({ kind: 'video', mime: att.mime, data: bytes, name: att.name })
      } else if (att.kind === 'pdf' && caps.pdf) {
        const { bytes } = await readAttachmentBytes(vaultDir, att.path)
        parts.push({ kind: 'pdf', mime: att.mime || 'application/pdf', data: bytes, name: att.name })
      } else if (att.kind === 'pdf' && caps.vision && att.path && imageBudget > 0) {
        const res = await pdfVisionInput(vaultDir, att, Math.min(5, imageBudget))
        parts.push(...res.parts)
        imageBudget = Math.max(0, imageBudget - res.parts.length)
        if (res.block) blocks.push(res.block)
      } else if (att.kind === 'text' || att.kind === 'pdf') {
        const text = await readAttachmentText(vaultDir, att)
        if (text.trim()) blocks.push(`[Attached file: ${att.name}]\n${text}`)
      } else if (att.kind === 'image') {
        if (att.twin) blocks.push(attachmentTwinBlock(att))
        else {
          const cap = att.caption ? ` Caption: "${att.caption}"` : ''
          blocks.push(`[Previously attached image: ${att.name} — this model can’t view images.${cap}]`)
        }
      } else if (att.kind === 'audio' || att.kind === 'video') {
        blocks.push(`[Attached ${att.kind}: ${att.name} — id=${att.id}. This model can’t play media directly; call media_transcribe with attachment_id="${att.id}" if the user asks for a transcript or what was said.]`)
      } else {
        blocks.push(`[Previously attached file: ${att.name} — ${att.notice || att.error || 'contents not available to this model'}]`)
      }
    } catch {
      blocks.push(`[Previously attached file: ${att.name} — the file could not be read from the vault.]`)
    }
  }
  return { parts, blocks }
}

/** Re-attach earlier turns' files so the model can still see/recall them (attachment memory). */
async function hydrateHistoryAttachments(
  history: ChatMessage[],
  vaultDir: string,
  caps: import('@/lib/attachments/types').ModelCapabilities,
): Promise<void> {
  const OLD_TEXT_FIT_CHARS = 4_000
  // Raw pixels/video/PDF parts are re-attached only for the most recent 1–2 user turns with files;
  // older turns keep a manifest line (+ caption/short text) so context does not balloon.
  const attachIdx = history.map((m, i) => (m.historyAttachments?.length ? i : -1)).filter((i) => i >= 0)
  const recent = new Set(attachIdx.slice(-2))
  for (let i = 0; i < history.length; i++) {
    const msg = history[i]
    const metas = msg.historyAttachments
    if (!metas?.length) continue
    delete msg.historyAttachments
    const blocks: string[] = [attachmentManifestBlock(metas)]
    if (recent.has(i)) {
      const { parts, blocks: inputBlocks } = await attachmentInputFromMetas(vaultDir, metas, caps)
      if (parts.length) msg.attachments = [...(msg.attachments ?? []), ...parts]
      // Keep full extracted text for recent text/PDF when the model cannot take the raw file.
      for (const b of inputBlocks) {
        if (b.startsWith('[Attached file:') || parts.length === 0) blocks.push(b)
      }
    } else {
      // Older turns: only short extracted text fits; large files stay fetchable via read_attachment.
      for (const att of metas) {
        if (att.kind === 'image' && att.twin) {
          blocks.push(attachmentTwinBlock(att))
          continue
        }
        if (att.kind !== 'text' && att.kind !== 'pdf') continue
        if (!att.chars || att.chars > OLD_TEXT_FIT_CHARS) continue
        const text = await readAttachmentText(vaultDir, att)
        if (text.trim()) blocks.push(`[Attached file: ${att.name}]\n${text}`)
      }
    }
    msg.content = [msg.content, ...blocks].filter(Boolean).join('\n\n')
  }
}

// ── POST /api/ai/chat ───────────────────────────────────────────────────────

export function createChatHandler(deps: ChatRouteDeps = {}) {
  const getVault = deps.getVault ?? getVaultService
  const createModel = deps.createModel ?? createModelClient
  const readEnv = deps.readEnv ?? readVaultEnv
  const approvalBridge = deps.approvalBridge ?? getApprovalBridge()
  const sessions = deps.sessions ?? getTurnSessionRegistry()
  const memoryReview =
    deps.memoryReview !== undefined
      ? deps.memoryReview
      : process.env.NODE_ENV === 'test'
        ? null
        : scheduleMemoryReview

  return async function POST(req: Request): Promise<Response> {
    const body = await readJsonObject(req)
    const viewContext = (body && typeof body.view === 'object' && body.view ? (body.view as ViewContext) : null)
    if (!body) return jsonError('Request body must be a JSON object.')
    const mode: 'normal' | 'continue' | 'retry' =
      body.mode === 'continue' ? 'continue' : body.mode === 'retry' ? 'retry' : 'normal'
    let prompt = typeof body.prompt === 'string' ? body.prompt.trim() : ''
    // Synthetic prompts sent via send(..., { hideUser: true }) (card confirmations, answers): stored in the
    // transcript for the model, but marked so the UI never renders them as user bubbles after a reload.
    const hiddenPrompt = body.hiddenPrompt === true
    const typedPrompt = prompt
    const hasRawAttachments = Array.isArray(body.attachments) && body.attachments.length > 0
    if (!prompt && !hasRawAttachments && mode === 'normal') return sseError('prompt is required.')
    const isTemp = body.isTempChat === true
    // Slice 5k.6: retry of the last reply stores the new answer as a variant of the same assistant turn.
    const variantRetry = body.variant === true && mode === 'retry'
    const requestedChatId = typeof body.chatId === 'string' && body.chatId.trim() ? body.chatId.trim() : null
    if (mode !== 'normal' && (!requestedChatId || isTemp)) {
      return sseError(`${mode} requires a saved chatId.`)
    }
    const turnId = typeof body.turnId === 'string' && body.turnId.trim() ? body.turnId.trim() : randomUUID()
    const maxHops = typeof body.maxHops === 'number' && body.maxHops >= 0 ? Math.trunc(body.maxHops) : undefined
    const bodyEffort: EffortLevel | undefined = isEffortLevel(body.effort) ? body.effort : undefined
    const bodyThinking: boolean | undefined = typeof body.thinking === 'boolean' ? body.thinking : undefined
    // Per-chat preset override (localStorage in the renderer); otherwise flowr.yaml agent.preset.
    const chatPreset = body.agentPreset === 'light' || body.agentPreset === 'default' || body.agentPreset === 'max' ? body.agentPreset : null
    // Per-chat shell approval override (5m.8d); otherwise flowr.yaml shell.mode.
    const approvalMode: 'ask' | 'allowlist' | 'auto' | 'off' | null =
      body.approvalMode === 'ask' || body.approvalMode === 'allowlist' || body.approvalMode === 'auto' || body.approvalMode === 'off' ? body.approvalMode : null
    // Where the user is typing from: 'telegram' switches the prompt to compact phone style.
    const surface: 'telegram' | null = body.surface === 'telegram' ? 'telegram' : null

    const encoder = new TextEncoder()
    // Approval requests created by this turn — denied when the stream ends or closes.
    const turnApprovalIds = new Set<string>()
    let activeSession: TurnSession | null = null
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let open = true
        const send = (obj: unknown) => {
          if (!open) return
          try {
            controller.enqueue(encoder.encode(sseFrame(obj)))
          } catch {
            open = false
          }
        }
        const finish = () => {
          if (!open) return
          open = false
          clearThinkingTimer()
          try {
            controller.enqueue(encoder.encode('data: [DONE]\n\n'))
            controller.close()
          } catch {
            /* stream already closed by the client */
          }
        }
        // Slice 5d state shared by early failures, the turn body and finally.
        let errorProvider: string | undefined
        let errorModel: string | undefined
        let journalVaultDir: string | null = null
        let journalChatId: string | null = null
        let session: TurnSession | null = null
        let slot: AcquiredSlot | null = null
        let abortCleanup: (() => void) | null = null
        let pollStop: (() => void) | null = null
        let thinkingTimer: ReturnType<typeof setTimeout> | null = null
        const clearThinkingTimer = () => {
          if (thinkingTimer) clearTimeout(thinkingTimer)
          thinkingTimer = null
        }
        const writeJournal = (ev: JournalEventInput) => {
          if (journalVaultDir && journalChatId) {
            appendTurnEvent(journalVaultDir, journalChatId, { ...ev, at: Date.now() } as Parameters<typeof appendTurnEvent>[2])
          }
        }
        const fail = (info: AgentErrorInfo) => {
          writeJournal({ type: 'error', message: info.message, code: info.code })
          send({
            ...toErrorEnvelope(info),
            ...(errorModel ? { model: errorModel } : {}),
            ...(journalChatId ? { chatId: journalChatId } : {}),
            turnId,
          })
          return finish()
        }
        try {
          const vault = await getVault()
          if (!vault) {
            return fail(classifyAgentError({ message: 'No vault is open — open a vault first.' }))
          }
          const { repo, vaultDir } = vault
          let cfg = await repo.getConfig()
          // Per-chat model selection travels in the request body so one chat can use Gemini while
          // another uses a local model; only fall back to the vault default when absent.
          const reqProvider = typeof body.provider === 'string' && ['openrouter', 'gemini', 'ollama', 'lmstudio'].includes(body.provider)
            ? (body.provider as typeof cfg.model.provider)
            : null
          const reqModel = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : null
          if (reqProvider || reqModel) {
            cfg = {
              ...cfg,
              model: {
                ...cfg.model,
                ...(reqProvider ? { provider: reqProvider } : {}),
                ...(reqModel ? { model: reqModel } : {}),
              },
            }
          }
          // Snapshot the approval mode at turn start: changing it mid-turn (composer or Settings)
          // must only affect the NEXT turn, never the running agent.
          const turnApprovalMode = approvalMode ?? cfg.shell.mode
          const env = readEnv(vaultDir)
          errorProvider = cfg.model.provider
          errorModel = cfg.model.model

          let model: ModelClient
          try {
            model = createModel(modelConfigFrom(cfg), env)
          } catch (e) {
            const info = classifyAgentError({ message: errorMessage(e), provider: cfg.model.provider, model: cfg.model.model })
            errorModel = 'system'
            return fail(info)
          }
          // Fallback chain from Settings → Models: built only when switching on failure is enabled.
          const fallbackClients: ModelClient[] = []
          if (cfg.model.switch_on_fail !== false && Array.isArray(cfg.model.fallbacks)) {
            const primaryKey = `${cfg.model.provider}:${cfg.model.model}`
            for (const fbKey of cfg.model.fallbacks.slice(0, 3)) {
              if (fbKey === primaryKey) continue
              const sep = fbKey.indexOf(':')
              const fbProv = fbKey.slice(0, sep)
              const fbModel = fbKey.slice(sep + 1)
              if (!['ollama', 'lmstudio', 'openrouter', 'gemini'].includes(fbProv) || !fbModel) continue
              try {
                fallbackClients.push(
                  createModel({ ...modelConfigFrom(cfg), provider: fbProv as ModelProviderId, model: fbModel }, env),
                )
              } catch {
                /* skip an unusable fallback entry */
              }
            }
          }

          // Slice 5e — resolve uploaded attachments, gate by model capability, and build model input.
          let attachments: AttachmentMeta[] = []
          const attachmentParts: import('./models/types').ModelAttachment[] = []
          let attachmentText = ''
          let retryAttachments: import('@/lib/attachments/types').AttachmentMeta[] = []
          let capabilities: import('@/lib/attachments/types').ModelCapabilities | null = null
          const imageTwinTargets: import('@/lib/attachments/types').AttachmentMeta[] = []
          try {
            attachments = await resolveAttachmentsForSend(vaultDir, body.attachments, { temp: isTemp })
          } catch (e) {
            return fail(classifyAgentError({ message: errorMessage(e), provider: cfg.model.provider, model: cfg.model.model }))
          }
          if (attachments.length) {
            const getCaps = deps.getCapabilities ?? getModelCapabilities
            const caps = await getCaps(cfg.model.provider, cfg.model.model, cfg)
            capabilities = caps
            const check = validateAttachments(attachments, caps)
            if (!check.ok) {
              return fail(
                classifyAgentError({
                  message: `Attachment not supported — ${check.reason || 'remove it or switch models.'}`,
                  provider: cfg.model.provider,
                  model: cfg.model.model,
                }),
              )
            }
            const blocks: string[] = []
            let imageBudget = capabilities?.vision ? Math.max(0, capabilities.maxImageCount) : 0
            for (const att of attachments) {
              if (att.kind === 'pdf' && capabilities?.pdf) {
                // Native file/PDF input: send the PDF itself instead of extracted text.
                try {
                  const { bytes } = await readAttachmentBytes(vaultDir, att.path)
                  attachmentParts.push({ kind: 'pdf', mime: att.mime || 'application/pdf', data: bytes, name: att.name })
                } catch (e) {
                  return fail(classifyAgentError({ message: `Couldn’t read ${att.name}: ${errorMessage(e)}`, provider: cfg.model.provider, model: cfg.model.model }))
                }
              } else if (att.kind === 'pdf' && capabilities?.vision && att.path && imageBudget > 0) {
                // Vision model without native PDF input: attach rendered page images (+ extracted text when present).
                const res = await pdfVisionInput(vaultDir, att, Math.min(5, imageBudget))
                attachmentParts.push(...res.parts)
                imageBudget = Math.max(0, imageBudget - res.parts.length)
                if (res.block) blocks.push(res.block)
              } else if ((att.kind === 'image' && capabilities?.vision) || (att.kind === 'video' && capabilities?.video)) {
                try {
                  const { bytes } = await readAttachmentBytes(vaultDir, att.path)
                  attachmentParts.push({ kind: att.kind, mime: att.mime, data: bytes, name: att.name })
                  if (att.kind === 'image') imageBudget = Math.max(0, imageBudget - 1)
                  if (att.kind === 'image' && !att.twin) imageTwinTargets.push(att)
                } catch (e) {
                  return fail(classifyAgentError({ message: `Couldn’t read ${att.name}: ${errorMessage(e)}`, provider: cfg.model.provider, model: cfg.model.model }))
                }
              } else if (att.kind === 'image') {
                if (att.twin) blocks.push(attachmentTwinBlock(att))
                else blocks.push(`[Previously attached image: ${att.name} — this model can’t view images.]`)
              } else if (att.kind === 'text' || att.kind === 'pdf') {
                const text = await readAttachmentText(vaultDir, att)
                if (text.trim()) blocks.push(`[Attached file: ${att.name}]\n${text}`)
              } else if (att.kind === 'audio' || att.kind === 'video') {
                blocks.push(`[Attached ${att.kind}: ${att.name} — id=${att.id}. This model can’t play media directly; call media_transcribe with attachment_id="${att.id}" if the user asks for a transcript or what was said.]`)
              }
            }
            if (!prompt) prompt = 'Please see the attached files.'
            attachmentText = blocks.join('\n\n').slice(0, 40_000)
          }

          const prefetchedChat = requestedChatId ? await repo.getChat(requestedChatId) : null
          // Mode lock: an existing chat's stored session_mode wins over the request body.
          const sessionMode = sessionModeFromChat(prefetchedChat, body.sessionMode)
          // Session start: prune dead background-process records left by earlier runs so stale
          // "previous run may still be running" warnings clear themselves.
          if (sessionMode === 'code') {
            try {
              cleanupOrphanProcesses(vaultDir, { kill: false })
            } catch {
              /* best-effort */
            }
          }
          const rawProjectRoot =
            sessionMode === 'code'
              ? ((prefetchedChat?.project_root ??
                  (typeof body.projectRoot === 'string' && body.projectRoot.trim()
                    ? body.projectRoot
                    : cfg.agent.project_root ?? '')) ??
                  ''
                ).trim()
              : ''
          const projectRoot = rawProjectRoot
            ? path.isAbsolute(rawProjectRoot)
              ? path.resolve(rawProjectRoot)
              : path.resolve(rawProjectRoot.startsWith('~') ? rawProjectRoot.replace(/^~(?=$|[\\/])/, os.homedir()) : path.join(vaultDir, rawProjectRoot))
            : null
          const workspaceBlock =
            sessionMode === 'code'
              ? await getWorkspaceBlockCached(prefetchedChat?.id ?? null, {
                  projectRoot,
                  vaultDir,
                  extraRoots: Array.isArray(cfg.files?.roots) ? cfg.files.roots : [],
                })
              : null
          const agentPreset = effectivePresetConfig({
            preset: chatPreset ?? normalizePreset(cfg.agent.preset),
            overrides: cfg.agent.overrides,
            auto_compress_at: chatPreset ? undefined : cfg.agent.auto_compress_at,
          })
          const registry = new ToolRegistry()
          registerBuiltinTools(registry, {
            repo,
            web: { config: webToolsConfig(vaultDir, cfg), env },
            preset: agentPreset,
            sessionMode,
          })
          const systemPromptBase = await collectSystemPrompt({
            vaultDir,
            repo,
            vaultName: cfg.vault.name,
            userName: cfg.profile.name,
            personalization: {
              instructions: cfg.personalization.instructions,
              aboutYou: cfg.personalization.about_you,
            },
            skills: listEnabledSkills(vaultDir),
            designSystems: designSystemsIndex(vaultDir),
            profiles: profilesIndex(vaultDir),
            vaults: vaultPromptIndex(),
            toolNames: registry.visibleNames(),
            allToolNames: registry.names(),
            deferredToolNames: registry.deferredNames(),
            sessionMode,
            ...(workspaceBlock ? { workspaceBlock } : {}),
            ...(surface ? { surface } : {}),
          })
          const viewRow = sessionMode === 'code' ? '' : describeViewRow(viewContext)
          const systemPrompt = viewRow ? `${systemPromptBase}\n\n${viewRow}` : systemPromptBase

          // Chat + history. Normal turns append the user message AFTER history is built;
          // continue/retry reuse the existing last user turn and never duplicate it.
          let chat = prefetchedChat
          if (mode !== 'normal' && !chat) {
            return fail(classifyAgentError({ message: `Chat not found: ${requestedChatId}` }))
          }
          // Backfill the channel on older Telegram chats so history shows the Telegram icon.
          if (surface === 'telegram' && chat && chat.channel !== 'telegram' && typeof repo.setChatChannel === 'function') {
            try {
              chat = await repo.setChatChannel(chat.id, 'telegram')
            } catch {
              /* non-fatal */
            }
          }
          // Workspace awareness: remember what the user is looking at for workspace_state mid-turn.
          if (chat && viewContext && viewContext.kind !== 'chat') setChatViewContext(chat.id, viewContext)
          const historyLimit = cfg.agent.history_messages > 0 ? cfg.agent.history_messages : 30
          let history: ChatMessage[] = []
          let turnPrompt = prompt
          let memoryPrompt = prompt
          // Variant retry target: the last assistant turn of the chat (+ its existing variant list).
          let variantAssistantIndex = -1
          let variantBaseVariants: ReplyVariant[] = []
          if (mode === 'retry' && chat) {
            const turns = parseChatTurns(chat.body)
            let lastUser = -1
            for (let i = turns.length - 1; i >= 0; i--) if (turns[i].role === 'user') { lastUser = i; break }
            if (lastUser < 0) return fail(classifyAgentError({ message: 'Nothing to retry — this chat has no user message.' }))
            retryAttachments = turns[lastUser].meta?.attachments ?? []
            turnPrompt = turns[lastUser].content || prompt
            memoryPrompt = turnPrompt
            if (variantRetry) {
              let ai = -1
              for (let i = turns.length - 1; i >= 0; i--) {
                if (turns[i].role === 'assistant') {
                  ai = i
                  break
                }
              }
              if (ai > lastUser) {
                variantAssistantIndex = ai
                variantBaseVariants = turns[ai].meta?.variants?.length
                  ? turns[ai].meta!.variants!
                  : [variantFromTurn(turns[ai])]
              }
            }
            const prior = turns.slice(0, lastUser)
            const covers = typeof chat.summary_covers === 'number' ? chat.summary_covers : 0
            history = buildChatHistoryFromTurns(
              prior,
              historyLimit,
              chat.summary && covers <= prior.length ? chat.summary : null,
              chat.summary_covers,
            )
          } else if (mode === 'continue' && chat) {
            const turns = parseChatTurns(chat.body)
            let lastUser = -1
            for (let i = turns.length - 1; i >= 0; i--) if (turns[i].role === 'user') { lastUser = i; break }
            if (lastUser < 0) return fail(classifyAgentError({ message: 'Nothing to continue — this chat has no user message.' }))
            memoryPrompt = turns[lastUser].content || prompt
            const covers = typeof chat.summary_covers === 'number' ? chat.summary_covers : 0
            history = buildContinueHistory(
              turns,
              historyLimit,
              chat.summary && covers <= turns.length ? chat.summary : null,
              chat.summary_covers,
            )
            const partial = [...turns].reverse().find((t) => t.role === 'assistant')?.content?.trim() ?? ''
            const bodyPartial = typeof body.partialText === 'string' ? body.partialText.trim() : ''
            if (!partial && bodyPartial) history.push({ role: 'assistant', content: bodyPartial })
            turnPrompt = partial || bodyPartial
              ? 'Continue the previous reply from where it stopped. Do not repeat the text that was already written — pick up from the last sentence and finish the answer. Never repeat tool calls that already succeeded before the stop.'
              : 'The previous reply was stopped before any text was written. Answer the user’s last message now. Do not ask them to repeat it. Never repeat tool calls that already succeeded before the stop.'
          } else {
            history = chat ? buildChatHistory(chat, historyLimit) : normalizeHistory(body.history, historyLimit)
            // A previous interrupted/failed turn can leave a trailing unanswered user message in the
            // transcript. Without closing it, the model treats the next "hey" as a nudge to finish the
            // old task. Tell the model that old turn is history and answer only the new message.
            const lastHist = history[history.length - 1]
            if (mode === 'normal' && lastHist?.role === 'user') {
              history = [
                ...history,
                {
                  role: 'assistant',
                  content:
                    '[The previous reply was interrupted or failed before it finished. Do not continue or answer the previous user message — treat it as history and answer only the new user message below.]',
                },
              ]
            }
            if (mode === 'normal' && attachments.length) {
              const note =
                '[The attached files are already included with this message. Use them directly — do not call vault search/list/read tools to find or verify them.]'
              const manifest = attachmentManifestBlock(attachments)
              turnPrompt = `${prompt}${manifest ? `\n\n${manifest}` : ''}${attachmentText ? `\n\n${attachmentText}` : ''}\n\n${note}`
            }
          }

          // Attachment memory: rehydrate historical files and retry attachments for the effective model.
          const hasHistoryAttachments = history.some((m) => !!m.historyAttachments?.length)
          if (hasHistoryAttachments || (mode === 'retry' && retryAttachments.length)) {
            const getCapsForHistory = deps.getCapabilities ?? getModelCapabilities
            capabilities = capabilities ?? (await getCapsForHistory(cfg.model.provider, cfg.model.model, cfg))
            if (hasHistoryAttachments && capabilities) await hydrateHistoryAttachments(history, vaultDir, capabilities)
            if (mode === 'retry' && retryAttachments.length && capabilities) {
              const retryInput = await attachmentInputFromMetas(vaultDir, retryAttachments, capabilities)
              attachmentParts.push(...retryInput.parts)
              if (retryInput.blocks.length) {
                turnPrompt = `${turnPrompt}\n\n${retryInput.blocks.join('\n\n').slice(0, 40_000)}`
              }
              if (retryInput.parts.length || retryInput.blocks.length) {
                turnPrompt = `${turnPrompt}\n\n[The attached files are already included with this message. Use them directly — do not call vault search/list/read tools to find or verify them.]`
              }
            }
          }

          let chatId: string | null = chat?.id ?? null
          let chatPath: string | null = chat?.path ?? null
          if (!isTemp && !chat) {
            chat = await repo.createChat({
              title: titleFromPrompt(prompt),
              model: model.label,
              provider: cfg.model.provider,
              modelId: cfg.model.model,
              sessionMode,
              ...(sessionMode === 'code' && projectRoot
                ? {
                    projectRoot,
                    ...(typeof body.projectName === 'string' && body.projectName.trim() ? { projectName: body.projectName.trim() } : {}),
                  }
                : {}),
              ...(surface === 'telegram' ? { channel: 'telegram' } : {}),
            })
            if (viewContext && viewContext.kind !== 'chat') setChatViewContext(chat.id, viewContext)
            if (workspaceBlock) {
              seedWorkspaceBlockCache(chat.id, {
                projectRoot,
                vaultDir,
                extraRoots: Array.isArray(cfg.files?.roots) ? cfg.files.roots : [],
              }, workspaceBlock)
            }
            chatId = chat.id
            chatPath = chat.path
          } else if (!isTemp && chat && typeof repo.setChatModel === 'function') {
            // Keep the chat's own model in sync with the model that actually answered this turn.
            if (chat.model !== model.label || chat.model_provider !== cfg.model.provider || chat.model_id !== cfg.model.model) {
              try {
                const updated = await repo.setChatModel(chat.id, {
                  provider: cfg.model.provider,
                  model: cfg.model.model,
                  label: model.label,
                })
                chat = updated
                chatPath = updated.path
              } catch {
                /* metadata sync is best-effort; the turn still uses the requested model */
              }
            }
          }
          const localProvider = cfg.model.provider === 'ollama' || cfg.model.provider === 'lmstudio'
          const kind: TurnKind = localProvider ? 'local' : 'cloud'
          try {
            session = sessions.register({ chatId, turnId, kind, workers: agentPreset.parallelWorkers })
            activeSession = session
          } catch (e) {
            if (e instanceof SessionBusyError) {
              return fail(classifyAgentError({ message: e.message, provider: cfg.model.provider, model: cfg.model.model }))
            }
            throw e
          }
          if (!isTemp && chatId) {
            if (mode === 'normal') {
              const afterUser = await repo.appendTurn(chatId, {
                role: 'user',
                content: typedPrompt,
                meta: formatTurnMeta({
                  at: Date.now(),
                  ...(hiddenPrompt ? { hidden: true } : {}),
                  ...(attachments.length ? { attachments } : {}),
                }),
              })
              chatPath = afterUser.path
            }
            journalVaultDir = vaultDir
            journalChatId = chatId
            discardTurnJournal(vaultDir, chatId)
            appendTurnEvent(vaultDir, chatId, {
              type: 'start',
              at: Date.now(),
              turnId,
              prompt: turnPrompt,
              mode,
              model: model.label,
            })
            if (mode === 'normal') {
              appendTurnEvent(vaultDir, chatId, { type: 'user', at: Date.now(), content: typedPrompt })
            }
          }

          // Oversized tool results spill to .flowr/cache/tool-results/.
          let spillSeq = 0
          const persistResult = async (text: string): Promise<string | null> => {
            try {
              spillSeq += 1
              const rel = `.flowr/cache/tool-results/${Date.now()}-${spillSeq}.txt`
              await fs.mkdir(path.join(vaultDir, '.flowr', 'cache', 'tool-results'), { recursive: true })
              await fs.writeFile(path.join(vaultDir, rel), text, 'utf8')
              return rel
            } catch {
              return null
            }
          }

          // Per-chat choice (body) overrides the vault default from flowr.yaml `model.effort` / `model.thinking`.
          const effort: EffortLevel | null = bodyEffort ?? cfg.model.effort ?? null
          const thinking: boolean | undefined = bodyThinking ?? cfg.model.thinking

          const providerId = cfg.model.provider
          const infoBase =
            providerId === 'ollama' ? cfg.local.ollama_url : providerId === 'lmstudio' ? cfg.local.lmstudio_url : undefined
          const windowOverride = capabilityOverrideFor(cfg, providerId, cfg.model.model)?.context_window
          const detectedWindow =
            deps.engineOptions?.contextWindow !== undefined || windowOverride !== undefined
              ? null
              : await getModelContextWindow(providerId, infoBase, cfg.model.model).catch(() => null)
          const contextWindow = deps.engineOptions?.contextWindow ?? windowOverride ?? detectedWindow ?? DEFAULT_CONTEXT_WINDOW
          // Cache-first dynamic tail: current date + budgeted memories go immediately before the user prompt.
          const nowDate = deps.now?.() ?? new Date();
          let memorySelectionText = '';
          try {
            const allMemories = await repo.listMemories();
            const selection = selectMemories(allMemories, {
              query: turnPrompt,
              memory: cfg.memory,
              contextWindow,
              now: nowDate,
            });
            memorySelectionText = selection.text;
          } catch {
            memorySelectionText = '';
          }
          const dynamicTail = buildDynamicTail({ now: nowDate, memoryText: memorySelectionText });
          const modelPrompt = composeUserPrompt(turnPrompt, dynamicTail);
          const compressLimitTokens = Math.max(128, Math.floor(contextWindow * 0.15))
          let autoCompressed = false
          const compactor: NonNullable<BuiltinEngineDeps['compactor']> = async (messages, _opts) => {
            const transcript = messages
              .map((m) => {
                const who = m.role === 'user' ? 'User' : m.role === 'assistant' ? 'Flowr' : m.role === 'tool' ? 'Tool' : 'System'
                return `${who}: ${m.content}`
              })
              .join('\n\n')
            const res = await model.chat({
              messages: [
                {
                  role: 'system',
                  content: `You compress conversations for an assistant's long-term memory. Write plain markdown, no preamble. Keep: the current plan and which steps are done or still open, files touched (paths and what changed), decisions, open questions, task state, the user's requests and constraints, user preferences. Drop: greetings, filler, repeated tool output. Output only the summary.`,
                },
                { role: 'user', content: transcript },
              ],
            })
            const summary = (res.text ?? '').trim()
            if (!summary) return null
            autoCompressed = true
            return { summary, covered: messages.length }
          }

          const engine = createBuiltinEngine({
            model,
            tools: registry,
            systemPrompt: () => systemPrompt,
            persistResult,
            compactor,
            maxHops: agentPreset.maxHops,
            parallelWorkers: agentPreset.parallelWorkers,
            toolTimeoutMs: agentPreset.toolTimeoutMs,
            resultCapChars: agentPreset.resultCapChars,
            pruneAt: agentPreset.pruneAt,
            autoCompressAt: agentPreset.autoCompressAt,
            maxRetries: cfg.model.retries ?? agentPreset.retries,
            ...(typeof cfg.model.retry_delay_s === 'number'
              ? { retryDelaysMs: Array.from({ length: 5 }, () => Math.max(1, cfg.model.retry_delay_s ?? 2) * 1000) }
              : {}),
            guardConfig: GUARDRAIL_CONFIGS[agentPreset.guardrails],
            contextWindow,
            fallbackModels: fallbackClients,
            ...(deps.engineOptions ?? {}),
          })

          const toolArgs = new Map<string, unknown>()
          const toolResults: Array<{ id: string; name: string; ok: boolean; summary: string }> = []
          const toolLines: string[] = []
          let text = ''
          const intentNarration = narratePrompt(typedPrompt || prompt, attachments.length > 0)
          // Status/loader/timer stay consistent for every turn, including greetings and chit-chat.
          const quietTurn = false
          const commentaryParts: string[] = []
          // Mid-turn steer notes the user sent while this reply was running (persisted in turn meta).
          const steerNotes: string[] = []
          const toolNames: string[] = []
          const hostToolCounts = new Map<string, number>()
          const customStatuses: string[] = []
          let parserHopId: number | null = null
          let hopRaw = ''
          let hopEmitted = 0
          let hopChecked = false
          let hopStatusStripped = false
          let hopStripUntil = 0
          let hopHasCustomStatus = false
          let hopCustomApplied = false
          let usedTools = false
          let phase: 'boot' | 'thinking' | 'working' | 'long' | 'final' | 'done' = 'boot'
          let currentHop: number | null = null
          let reasoningFull = ''
          const turnStartedAt = Date.now()
          let doneText = ''
          let steps = 0
          let aborted = false
          let errored: string | null = null
          let erroredInfo: AgentErrorInfo | null = null
          let usage: { promptTokens: number; completionTokens: number; cachedPromptTokens?: number } | null = null
          let planState: PlanState | null = null
          const widgets: Array<{ id: string; title: string; code: string; surface?: 'framed' | 'bare' | 'canvas'; width?: 'compact' | 'wide' | 'full'; height?: number }> = []
          let usageIn = 0
          let usageOut = 0
          let usageCached = 0
          let usageFreshIn = 0
          let usageRequests = 0
          let usageRecorded = false
          // Durable per-turn token ledger for Settings → Usage. Provider usage events are summed
          // across hops; local providers that omit usage fall back to an estimate + 1 request.
          const recordUsage = (finalText: string, allowEstimate: boolean) => {
            if (usageRecorded) return
            usageRecorded = true
            if (usageRequests === 0 && (!allowEstimate || !finalText.trim())) return
            try {
              const requests = usageRequests > 0 ? usageRequests : 1
              appendUsage(vaultDir, {
                at: (deps.now?.() ?? new Date()).getTime(),
                provider: cfg.model.provider,
                model: cfg.model.model,
                modelLabel: model.label,
                promptTokens: usageRequests > 0 ? usageIn : estimateTokens([{ role: 'user', content: turnPrompt }]),
                completionTokens: usageRequests > 0 ? usageOut : estimateTokens([{ role: 'assistant', content: finalText }]),
                requests,
                durationMs: Date.now() - turnStartedAt,
                chatId: chatId ?? null,
              })
            } catch {
              /* usage ledger is best-effort and must never break a reply */
            }
          }

          // Initial status + real "Loading local model" polling for local providers (task 5.9b).
          let lastStatus: string | null = null
          let pollTimer: ReturnType<typeof setInterval> | null = null
          const stopPoll = () => {
            if (pollTimer) clearInterval(pollTimer)
            pollTimer = null
          }
          pollStop = stopPoll
          send({ contextWindow })
          send({ type: 'session', turnId, chatId: session?.chatId ?? null })
          // Only an explicit Stop (session controller) / shutdown aborts the turn. A page refresh
          // closes the HTTP stream but the turn keeps running on the server so the renderer can
          // re-attach with GET /api/ai/chat/active and show live status instead of a ghost busy state.
          const combined = new AbortController()
          const onSessionAbort = () => combined.abort()
          if (session) session.abortController.signal.addEventListener('abort', onSessionAbort, { once: true })
          if (session?.abortController.signal.aborted) combined.abort()
          abortCleanup = () => {
            session?.abortController.signal.removeEventListener('abort', onSessionAbort)
          }
          const signal = combined.signal
          // Bridge a tool's approval request to the chat UI (SSE) and wait for POST /approval.
          const approved = async (approvalReq: ApprovalRequest): Promise<ApprovalDecision> => {
            turnApprovalIds.add(approvalReq.id)
            session?.approvalIds.add(approvalReq.id)
            if (session) session.status = 'waiting_approval'
            stopPoll()
            send({
              type: 'approval_request',
              id: approvalReq.id,
              command: approvalReq.command,
              prefix: approvalReq.prefix,
              ...(approvalReq.description ? { description: approvalReq.description } : {}),
              ...(approvalReq.reason ? { reason: approvalReq.reason } : {}),
              ...(approvalReq.title ? { title: approvalReq.title } : {}),
              ...(approvalReq.note ? { note: approvalReq.note } : {}),
              ...(approvalReq.allowAlways === false ? { allowAlways: false } : {}),
            })
            writeJournal({
              type: 'approval_request',
              id: approvalReq.id,
              command: approvalReq.command,
              prefix: approvalReq.prefix,
              ...(approvalReq.description ? { description: approvalReq.description } : {}),
              ...(approvalReq.reason ? { reason: approvalReq.reason } : {}),
              ...(approvalReq.title ? { title: approvalReq.title } : {}),
              ...(approvalReq.note ? { note: approvalReq.note } : {}),
              ...(approvalReq.allowAlways === false ? { allowAlways: false } : {}),
            })
            const decision = await approvalBridge.request(approvalReq, signal, chatId ?? undefined)
            session?.approvalIds.delete(approvalReq.id)
            if (session && session.status === 'waiting_approval') session.status = 'running'
            send({ type: 'approval_resolved', id: approvalReq.id, decision })
            writeJournal({ type: 'approval_resolved', id: approvalReq.id, decision })
            return decision
          }
          const sendStatus = (label: string, progress = false) => {
            clearThinkingTimer()
            if (lastStatus === label) return
            lastStatus = label
            send({ status: label, ...(progress ? { progress: true } : {}) })
            writeJournal({ type: 'status', label })
          }

          // Local models are single-GPU: queue concurrent local turns honestly; cloud turns run up to the cap.
          if (session) {
            slot = await sessions.acquire(session, {
              signal,
              onQueued: (label) => {
                lastStatus = label
                send({ status: label, progress: true })
                writeJournal({ type: 'status', label })
              },
            })
            if (!slot.granted) {
              aborted = true
              sessions.finish(session, 'aborted')
            }
          }

          const streamStartedAt = Date.now()
          // Tool-hop text is model commentary, not the final answer: move it out of the answer
          // (keeping it visible instead of retracting), then let the final hop stream into the bubble.
          const flushCommentary = () => {
            const piece = text.trim()
            text = ''
            if (!piece) return
            commentaryParts.push(piece)
            send({ type: 'commentary_end' })
            writeJournal({ type: 'narration', text: piece })
          }

          // Model-written status lines: before tools a reply may start with `Status: <short phrase>`.
          // We strip that line from visible text and use it as the live status label (max 2 distinct),
          // then the last one freezes as the final summary (Claude-style narration).
          const cleanStatusLabel = (raw: string): string | null => {
            let v = raw
              .replace(/[*_`#]+/g, '')
              .replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/g, '')
              .replace(/\s+/g, ' ')
              .trim()
            v = v.replace(/[.!?…:;,]+$/g, '').trim()
            if (!v) return null
            const first = v.charAt(0)
            if (first && first === first.toLowerCase() && /[a-z]/i.test(first)) v = first.toUpperCase() + v.slice(1)
            if (v.length > 64) {
              const cut = v.slice(0, 64)
              const at = cut.lastIndexOf(' ')
              v = (at > 28 ? cut.slice(0, at) : cut).trim()
            }
            return v || null
          }
          const applyCustomStatus = (label: string) => {
            const clean = cleanStatusLabel(label)
            if (!clean) return
            hopHasCustomStatus = true
            const last = customStatuses[customStatuses.length - 1]
            if (last === clean) return
            if (customStatuses.length >= 2) customStatuses[1] = clean
            else customStatuses.push(clean)
            hopCustomApplied = true
            phase = 'working'
            sendStatus(clean)
          }
          const resetHopParser = () => {
            hopRaw = ''
            hopEmitted = 0
            hopChecked = false
            hopStatusStripped = false
            hopStripUntil = 0
            hopHasCustomStatus = false
            hopCustomApplied = false
          }
          const emitVisible = (piece: string) => {
            if (!piece) return
            if (phase !== 'final') {
              phase = 'final'
              if (!hopHasCustomStatus && customStatuses.length === 0 && (!quietTurn || usedTools)) {
                sendStatus(FINALIZING_STATUS)
              }
            }
            text += piece
            send({ content: piece })
            writeJournal({ type: 'text', delta: piece })
          }
          const STATUS_LINE_RE = /^(?:\*\*|__)?\s*status\s*(?:\*\*|__)?\s*([:：\-–—])?\s*/i
          const feedText = (delta: string) => {
            hopRaw += delta
            if (!hopChecked) {
              const s = hopRaw.replace(/^\s+/, '')
              const m = STATUS_LINE_RE.exec(s)
              const letters = s.replace(/^(\*\*|__)?/, '').replace(/[\s*_:：\-–—]+$/g, '').toLowerCase()
              if (m && m[1]) {
                const nl = hopRaw.indexOf('\n')
                if (nl >= 0) {
                  const firstLine = hopRaw.slice(0, nl)
                  const label = firstLine.replace(STATUS_LINE_RE, '')
                  hopChecked = true
                  hopStatusStripped = true
                  hopStripUntil = nl + 1
                  applyCustomStatus(label)
                } else if (hopRaw.length > 160) {
                  hopChecked = true
                  hopStatusStripped = false
                }
              } else if (!m && letters.length > 0 && letters.length <= 6 && 'status'.startsWith(letters)) {
                // could still become "Status:" — hold the tiny prefix
              } else if (m && !m[1] && s.length < 14 && !s.includes('\n')) {
                // "Status" without a separator yet — hold
              } else if (!m && s.trim() === '') {
                // hold leading whitespace briefly
              } else {
                hopChecked = true
                hopStatusStripped = false
              }
            }
            if (hopChecked) {
              const from = Math.max(hopEmitted, hopStatusStripped ? hopStripUntil : 0)
              if (hopRaw.length > from) {
                const piece = hopRaw.slice(from)
                hopEmitted = hopRaw.length
                emitVisible(piece)
              }
            }
          }
          const finishHopParser = () => {
            if (!hopChecked) {
              const s = hopRaw.replace(/^\s+/, '')
              const m = STATUS_LINE_RE.exec(s)
              if (m && m[1]) {
                const nl = hopRaw.indexOf('\n')
                const firstLine = nl >= 0 ? hopRaw.slice(0, nl) : hopRaw
                hopChecked = true
                hopStatusStripped = true
                hopStripUntil = nl >= 0 ? nl + 1 : hopRaw.length
                applyCustomStatus(firstLine.replace(STATUS_LINE_RE, ''))
                if (hopRaw.length > hopStripUntil) {
                  emitVisible(hopRaw.slice(hopStripUntil))
                  hopEmitted = hopRaw.length
                }
              } else {
                hopChecked = true
                hopStatusStripped = false
                if (hopRaw.length > 0) {
                  const piece = hopRaw
                  hopEmitted = hopRaw.length
                  emitVisible(piece)
                }
              }
            } else if (hopStatusStripped && hopRaw.length > Math.max(hopEmitted, hopStripUntil)) {
              const piece = hopRaw.slice(Math.max(hopEmitted, hopStripUntil))
              hopEmitted = hopRaw.length
              emitVisible(piece)
            }
          }
          if (!aborted) {
            if (localProvider) {
              const prov = cfg.model.provider as 'ollama' | 'lmstudio'
              const baseUrl = prov === 'ollama' ? cfg.local.ollama_url : cfg.local.lmstudio_url
              const st = await localModelState(prov, baseUrl, cfg.model.model)
              const wasLoading = !!(st && !st.loaded && st.loading)
              if (wasLoading) sendStatus('Loading local model', true)
              else sendStatus('Processing prompt', true)

              let lastPct: number | null = null
              let lastStateCheck = Date.now()
              pollTimer = setInterval(() => {
                void (async () => {
                  if (!pollTimer) return
                  // Model load state (cheap check every ~1.5s while still loading)
                  if (lastStatus === 'Loading local model' && Date.now() - lastStateCheck > 1400) {
                    lastStateCheck = Date.now()
                    const s2 = await localModelState(prov, baseUrl, cfg.model.model)
                    if (s2?.loaded) sendStatus('Processing prompt', true)
                  }
                  // Real prompt-processing progress (LM Studio server log; llama-server sends its own frames)
                  if (prov === 'lmstudio' && (lastStatus === 'Processing prompt' || lastStatus === 'Loading local model')) {
                    const pct = await lmStudioPromptProgress(cfg.model.model, streamStartedAt)
                    if (pct !== null && pct !== lastPct && pollTimer) {
                      lastPct = pct
                      send({ type: 'progress', phase: 'prompt', pct })
                      // Prompt processing is done → generation/thinking starts; hide the prompt bar.
                      if (pct >= 100 && lastStatus === 'Processing prompt') sendStatus('Thinking')
                    }
                  }
                })()
              }, 400)
            }
            // Cloud providers: wait with the animated loader; if no status arrives within 2s,
            // show "Thinking…" until the first real stage/answer label replaces it.
            if (!aborted && !quietTurn) {
              clearThinkingTimer()
              thinkingTimer = setTimeout(() => {
                if (!aborted && !lastStatus) sendStatus('Thinking')
              }, 2000)
              if (typeof (thinkingTimer as { unref?: () => void }).unref === 'function') {
                ;(thinkingTimer as { unref: () => void }).unref()
              }
            }
          }

          // Capture the registered session once: the loop drains steer notes through this closure.
          const liveSession = session
          if (!aborted) for await (const ev of engine.stream({
            prompt: modelPrompt,
            history: toAgentHistory(history),
            ...(attachmentParts.length ? { attachments: attachmentParts } : {}),
            chatId: chatId ?? undefined,
            signal,
            effort,
            thinking,
            suppressInitialStatus: true,
            slowFirstTokenMs: localProvider ? 0 : 20_000,
            context: {
              vaultDir,
              approved,
              approvalMode: turnApprovalMode,
              ...(liveSession ? { drainSteer: () => sessions.drainSteer(liveSession) } : {}),
              ...(sessionMode === 'code'
                ? { workspaceRoot: projectRoot ?? vaultDir, ...(projectRoot ? { extraRoots: [projectRoot] } : {}) }
                : { vaultOnly: true }),
            },
            ...(maxHops !== undefined ? { maxHops } : {}),
          })) {
            if (ev.type !== 'status') stopPoll()
            switch (ev.type) {
              case 'status': {
                const rawLabel = ev.label
                let label = rawLabel.replace(/(?:…|\.{3})+\s*$/, '').trim()
                if (label === 'Processing') label = 'Processing prompt'
                if (localProvider && (label === 'Loading local model' || label === 'Processing prompt' || label === 'Thinking')) {
                  if (label === 'Thinking' && lastStatus === 'Loading local model' && pollTimer) break
                  // Generation start (Thinking) is not a blocking progress bar: hide the prompt bar.
                  sendStatus(label, label === 'Thinking' ? false : ev.progress === true)
                  if (phase === 'boot' && label === 'Thinking') phase = 'thinking'
                  break
                }
                // Provider retries are important feedback for every model (cloud included): show them
                // instead of leaving the previous tool status frozen until the error card appears.
                if (/^Connection problem\b/i.test(label)) {
                  sendStatus(label, false)
                  break
                }
                // Media transcription emits real stage labels (captions → download → local whisper);
                // show them instead of leaving a generic narration until the tool finishes.
                if (/^(Fetching captions|Downloading audio|Converting audio|Preparing local transcription|Preparing audio|Transcribing audio locally|Switching to fallback model)\b/i.test(label)) {
                  sendStatus(label, ev.progress === true)
                  break
                }
                // All other engine/tool statuses (per-tool labels, Thinking/Answering) are superseded
                // by the steady hierarchical narration; fatal errors still surface after retries.
                break
              }
              case 'progress':
                if (lastStatus === 'Processing prompt' || lastStatus === 'Loading local model') {
                  send({ type: 'progress', phase: ev.phase, pct: ev.pct })
                }
                break
              case 'retry_reset': {
                // A mid-stream provider error is being retried: discard the partial hop text so the
                // retried answer replaces it cleanly instead of duplicating it.
                text = ''
                parserHopId = null
                if ((phase as string) === 'final') phase = 'working'
                resetHopParser()
                send({ type: 'content_reset' })
                break
              }
              case 'text': {
                const hopId = typeof ev.hop === 'number' ? ev.hop : null
                if (hopId !== null && hopId !== parserHopId) {
                  resetHopParser()
                  parserHopId = hopId
                }
                if (hopId !== null) currentHop = hopId
                feedText(ev.delta)
                break
              }
              case 'thinking':
                if (reasoningFull.length < 20_000) reasoningFull += ev.delta.slice(0, 20_000 - reasoningFull.length)
                send({ type: 'thinking', delta: ev.delta })
                writeJournal({ type: 'thinking', delta: ev.delta })
                break
              case 'tool_call': {
                finishHopParser()
                flushCommentary()
                toolNames.push(ev.name)
                usedTools = true
                phase = 'working'
                // Default narration when the model didn't write a Status line. Repeated calls with
                // the same label aggregate ("Reading notes (5)") instead of flashing the same text.
                if (!hopCustomApplied && customStatuses.length === 0) {
                  const base = hostToolStatusForCount(ev.name, 1)
                  const count = (hostToolCounts.get(base) ?? 0) + 1
                  hostToolCounts.set(base, count)
                  sendStatus(hostToolStatusForCount(ev.name, count))
                }
                toolArgs.set(ev.id, ev.args)
                send({ type: 'tool_call', id: ev.id, name: ev.name, args: ev.args, ...(typeof ev.hop === 'number' ? { hop: ev.hop } : {}) })
                writeJournal({ type: 'tool_call', id: ev.id, name: ev.name, args: ev.args })
                parserHopId = null
                resetHopParser()
                break
              }
              case 'tool_result':
                if (ev.name === 'render_widget' && ev.ok) {
                  const wArgs = toolArgs.get(ev.id) as
                    | { title?: unknown; widget_code?: unknown; surface?: unknown; width?: unknown; height?: unknown }
                    | undefined
                  if (wArgs && typeof wArgs.widget_code === 'string' && wArgs.widget_code.trim()) {
                    const disp = normalizeWidgetDisplay({
                      surface: wArgs.surface,
                      width: wArgs.width,
                      height: wArgs.height,
                      code: wArgs.widget_code,
                    })
                    widgets.push({
                      id: ev.id,
                      title: typeof wArgs.title === 'string' && wArgs.title.trim() ? wArgs.title.trim() : 'widget',
                      code: wArgs.widget_code,
                      surface: disp.surface,
                      width: disp.width,
                      ...(disp.height ? { height: disp.height } : {}),
                    })
                  }
                }
                // Let the open Page view / note reload live after the agent edits it (own writes are watcher-suppressed).
                if (ev.ok && (ev.name === 'create_page' || ev.name === 'update_page')) {
                  const detail = typeof ev.detail === 'string' ? ev.detail : ''
                  const a = (toolArgs.get(ev.id) ?? {}) as Record<string, unknown>
                  const pid = /p_[0-9a-f]{8}/.exec(detail)?.[0] ?? (typeof a.id === 'string' ? /p_[0-9a-f]{8}/.exec(a.id)?.[0] : undefined)
                  const ppath = /([^\s"']+\.page\.html)/.exec(detail)?.[1] ?? (typeof a.path === 'string' ? a.path : undefined)
                  if (pid || ppath) {
                    try {
                      vault.emit({ type: 'file_changed', path: ppath ?? '', id: pid ?? null, kind: 'page' })
                    } catch {
                      /* non-fatal */
                    }
                  }
                }
                if (ev.ok && (ev.name === 'update_content' || ev.name === 'create_content')) {
                  const detail = typeof ev.detail === 'string' ? ev.detail : ''
                  const a = (toolArgs.get(ev.id) ?? {}) as Record<string, unknown>
                  const nid = /n_[0-9a-f]{8}/.exec(detail)?.[0] ?? (typeof a.id === 'string' ? /n_[0-9a-f]{8}/.exec(a.id)?.[0] : undefined)
                  const npath = /([^\s"']+\.md)/.exec(detail)?.[1]
                  if (nid) {
                    try {
                      vault.emit({ type: 'file_changed', path: npath ?? '', id: nid, kind: 'note' })
                    } catch {
                      /* non-fatal */
                    }
                  }
                }
                // Complete tool output lives in its own cache file when the transcript excerpt clips it,
                // so an expanded step can still open the full result after a reload.
                let detailRef: string | undefined
                if (chatId && typeof ev.detail === 'string' && ev.detail.length > TOOL_DETAIL_MAX_CHARS) {
                  try {
                    const rel = `.flowr/cache/tool-details/${chatId}/${turnId}-${toolLines.length}.txt`
                    await fs.mkdir(path.join(vaultDir, '.flowr', 'cache', 'tool-details', chatId), { recursive: true })
                    await fs.writeFile(path.join(vaultDir, rel), ev.detail, 'utf8')
                    detailRef = rel
                  } catch {
                    /* non-fatal — the clipped excerpt is still stored */
                  }
                }
                toolLines.push(formatToolLog(ev.name, toolArgs.get(ev.id), ev.ok, ev.detail, detailRef, typeof ev.hop === 'number' ? ev.hop : undefined))
                toolResults.push({ id: ev.id, name: ev.name, ok: ev.ok, summary: ev.summary })
                send({
                  type: 'tool_result',
                  id: ev.id,
                  name: ev.name,
                  ok: ev.ok,
                  summary: ev.summary,
                  ...(ev.detail ? { detail: ev.detail } : {}),
                  ...(typeof ev.hop === 'number' ? { hop: ev.hop } : {}),
                })
                if (ev.ok && ev.name === 'set_chat_title' && chatId) {
                  try {
                    const renamed = await repo.getChat(chatId)
                    if (renamed?.title) {
                      chatPath = renamed.path
                      send({ type: 'chat_title', chatId, title: renamed.title })
                    }
                  } catch {
                    /* title frame is best-effort; the chat file is already renamed */
                  }
                }
                writeJournal({
                  type: 'tool_result',
                  id: ev.id,
                  name: ev.name,
                  ok: ev.ok,
                  summary: ev.summary,
                  ...(ev.detail ? { detail: ev.detail } : {}),
                })
                break
              case 'plan': {
                planState = {
                  ...(ev.steps && ev.steps.length ? { steps: ev.steps } : {}),
                  ...(ev.phases && ev.phases.length ? { phases: ev.phases } : {}),
                  ...(ev.explanation ? { explanation: ev.explanation } : {}),
                  ...(ev.change ? { change: ev.change } : {}),
                }
                // The plan lives outside the text bubble: replay it verbatim when a hop retried after an error.
                send({ type: 'plan', ...planState })
                writeJournal({ type: 'plan', ...planState })
                break
              }
              case 'steer': {
                // The engine added the user's mid-turn note to the conversation; mirror it live and
                // keep it for the persisted turn meta so it survives a reload.
                if (ev.text) {
                  steerNotes.push(ev.text)
                  send({ type: 'steer', text: ev.text })
                }
                break
              }
              case 'ui': {
                send({ type: 'ui_action', action: ev.action })
                break
              }
              case 'usage': {
                const promptTokens = Math.max(0, Number(ev.promptTokens) || 0)
                const completionTokens = Math.max(0, Number(ev.completionTokens) || 0)
                const cachedPromptTokens = Math.max(0, Math.min(promptTokens, Number(ev.cachedPromptTokens) || 0))
                usageIn += promptTokens
                usageOut += completionTokens
                usageCached += cachedPromptTokens
                usageFreshIn += promptTokens - cachedPromptTokens
                usageRequests += 1
                usage = {
                  promptTokens,
                  completionTokens,
                  ...(cachedPromptTokens > 0 ? { cachedPromptTokens } : {}),
                }
                const frame = {
                  type: 'usage' as const,
                  promptTokens,
                  completionTokens,
                  ...(cachedPromptTokens > 0 ? { cachedPromptTokens } : {}),
                }
                send(frame)
                writeJournal(frame)
                break
              }
              case 'compressed':
                send({ type: 'compressed', messagesCovered: ev.messagesCovered, tokensBefore: ev.tokensBefore, tokensAfter: ev.tokensAfter })
                writeJournal({
                  type: 'compressed',
                  messagesCovered: ev.messagesCovered,
                  tokensBefore: ev.tokensBefore,
                  tokensAfter: ev.tokensAfter,
                })
                break
              case 'done':
                doneText = ev.text
                steps = ev.steps
                aborted = ev.aborted === true
                break
              case 'error': {
                errored = ev.message
                erroredInfo = classifyAgentError({
                  message: ev.message,
                  ...(ev.status !== undefined ? { status: ev.status } : {}),
                  provider: ev.provider ?? cfg.model.provider,
                  model: cfg.model.model,
                  ...(ev.retryAfterMs !== undefined ? { retryAfterMs: ev.retryAfterMs } : {}),
                })
                break
              }
            }
          }

          stopPoll()
          let finalSessionStatus: 'done' | 'error' | 'aborted' = aborted ? 'aborted' : 'done'
          if (errored) {
            const info =
              erroredInfo ??
              classifyAgentError({ message: errored, provider: cfg.model.provider, model: cfg.model.model })
            finalSessionStatus = 'error'
            writeJournal({ type: 'error', message: info.message, code: info.code })
            // Persist the error card on the assistant turn so it survives a reload; retry reuses the last user turn.
            if (chatId && !isTemp) {
              try {
                let saved
                if (variantRetry && variantAssistantIndex >= 0) {
                  const errVariant: ReplyVariant = {
                    content: '',
                    ...(reasoningFull ? { reasoning: reasoningFull } : {}),
                    durationMs: Date.now() - turnStartedAt,
                    ...(usage ? { tokens: usage } : {}),
                    model: model.label,
                    error: info,
                    at: Date.now(),
                  }
                  const merged = [...variantBaseVariants, errVariant]
                  saved = await repo.setTurnVariants(chatId, variantAssistantIndex, {
                    variants: merged,
                    activeVariant: merged.length - 1,
                  })
                } else {
                  saved = await repo.appendTurn(chatId, {
                    role: 'assistant',
                    content: '',
                    toolLog: toolLines.length ? toolLines.join('\n') : undefined,
                    meta: formatTurnMeta({
                      at: Date.now(),
                      durationMs: Date.now() - turnStartedAt,
                      ...(reasoningFull ? { reasoning: reasoningFull } : {}),
                      ...(usage ? { tokens: usage } : {}),
                      ...(usageRequests > 0 ? { turnTokens: { fresh: usageFreshIn + usageOut, cached: usageCached } } : {}),
                      contextWindow,
                      model: model.label,
                      error: info,
                      ...(widgets.length ? { widgets } : {}),
                    }),
                  })
                }
                chatPath = saved.path
                // Fan out a synthetic event so the app refreshes its chat list live (Telegram/routine chats included).
                try {
                  vault.emit({ type: 'file_changed', path: saved.path, id: chatId ?? null, kind: 'chat' })
                } catch {
                  /* non-fatal */
                }
                if (journalVaultDir && journalChatId) discardTurnJournal(journalVaultDir, journalChatId)
              } catch {
                // Journal stays dirty so the recovery card can offer Continue/Discard next time.
              }
            }
            if (session) sessions.finish(session, 'error')
            recordUsage('', usageRequests > 0)
            send({
              ...toErrorEnvelope(info),
              model: model.label,
              ...(chatId ? { chatId } : {}),
              ...(chatPath ? { chatPath } : {}),
              turnId,
            })
            return finish()
          }

          finishHopParser()
          phase = 'done'
          const cleanDone = doneText.replace(STATUS_LINE_RE, '').trim()
          let final = text.length ? text : (customStatuses.length > 0 && /^\s*(?:\*\*|__)?\s*status/i.test(doneText) ? cleanDone : doneText)
          // Self-heal: a model sometimes pastes render_widget JSON into the answer instead of calling the tool.
          {
            const rec = recoverPastedWidgets(final)
            if (rec.widgets.length) {
              final = rec.text
              rec.widgets.forEach((w, i) => {
                const widget = {
                  id: `w_rec_${Date.now()}_${i}`,
                  title: w.title,
                  code: w.code,
                  surface: w.surface,
                  width: w.width,
                  ...(w.height ? { height: w.height } : {}),
                }
                widgets.push(widget)
                try {
                  send({ type: 'widget', widget })
                } catch {
                  /* non-fatal */
                }
              })
            }
            // Self-heal: model pasted update_page JSON ({id, edits}) as text instead of calling the tool.
            const pageRec = recoverPastedPageEdit(final)
            if (pageRec.edit) {
              try {
                const applied = await repo.updatePage(pageRec.edit.id, {
                  ...(pageRec.edit.title ? { title: pageRec.edit.title } : {}),
                  ...(pageRec.edit.edits?.length ? { edits: pageRec.edit.edits } : {}),
                  ...(pageRec.edit.code !== undefined ? { code: pageRec.edit.code } : {}),
                  ...(pageRec.edit.base_version ? { baseVersion: pageRec.edit.base_version } : {}),
                })
                final = pageRec.text || `Updated page "${applied.title}" (${applied.id}).`
                try {
                  vault.emit({ type: 'file_changed', path: applied.path, id: applied.id, kind: 'page' })
                } catch {
                  /* non-fatal */
                }
              } catch {
                /* keep original text if the edit could not be applied */
              }
            }
          }
          const stopped = aborted === true
          const durationMs = Date.now() - turnStartedAt
          const finalStatus = finalStatusFor(intentNarration, toolNames, stopped, {
            hasThinking: !!reasoningFull && reasoningFull.trim().length > 0,
            durationMs,
            customStatuses,
          })
          recordUsage(final, true)
          const turnTokens = usageRequests > 0 ? { fresh: usageFreshIn + usageOut, cached: usageCached } : null
          if (chatId && !isTemp) {
            if (final.trim() || stopped || widgets.length) {
              const turnMeta = formatTurnMeta({
                at: Date.now(),
                durationMs,
                ...(reasoningFull ? { reasoning: reasoningFull } : {}),
                ...(usage ? { tokens: usage } : {}),
                ...(turnTokens ? { turnTokens } : {}),
                contextWindow,
                model: model.label,
                ...(commentaryParts.length ? { commentary: commentaryParts } : {}),
                ...(steerNotes.length ? { steers: steerNotes } : {}),
                ...(finalStatus ? { finalStatus } : {}),
                ...(planState ? { plan: planState } : {}),
                ...(widgets.length ? { widgets } : {}),
                ...(stopped ? { stopped: true } : {}),
              })
              let saved
              if (variantRetry && variantAssistantIndex >= 0) {
                const newVariant: ReplyVariant = {
                  content: final,
                  ...(toolLines.length ? { toolLog: toolLines.join('\n') } : {}),
                  ...(reasoningFull ? { reasoning: reasoningFull } : {}),
                  durationMs,
                  ...(usage ? { tokens: usage } : {}),
                  ...(turnTokens ? { turnTokens } : {}),
                  model: model.label,
                  ...(commentaryParts.length ? { commentary: commentaryParts } : {}),
                  ...(steerNotes.length ? { steers: steerNotes } : {}),
                  ...(finalStatus ? { finalStatus } : {}),
                  ...(planState ? { plan: planState } : {}),
                  ...(widgets.length ? { widgets } : {}),
                  ...(stopped ? { stopped: true } : {}),
                  at: Date.now(),
                }
                const merged = [...variantBaseVariants, newVariant]
                saved = await repo.setTurnVariants(chatId, variantAssistantIndex, {
                  variants: merged,
                  activeVariant: merged.length - 1,
                })
              } else {
                saved = await repo.appendTurn(chatId, {
                  role: 'assistant',
                  content: final,
                  toolLog: toolLines.length ? toolLines.join('\n') : undefined,
                  meta: turnMeta,
                })
              }
              chatPath = saved.path
              try {
                vault.emit({ type: 'file_changed', path: saved.path, id: chatId ?? null, kind: 'chat' })
              } catch {
                /* non-fatal */
              }
            }
            writeJournal({
              type: 'done',
              final,
              steps,
              ...(stopped ? { aborted: true } : {}),
              model: model.label,
            })
            if (journalVaultDir && journalChatId) discardTurnJournal(journalVaultDir, journalChatId)
            // Auto-compression during the turn is persisted the same way /compress works.
            if (autoCompressed && final.trim()) {
              try {
                const fresh = await repo.getChat(chatId)
                if (fresh) {
                  const r = await summariseTurns(model, {
                    turns: parseChatTurns(fresh.body),
                    existingSummary: fresh.summary,
                    existingCovers: fresh.summary_covers,
                    limitTokens: compressLimitTokens,
                  })
                  await repo.setChatSummary(chatId, {
                    summary: r.summary,
                    covers: r.covered,
                    tokensBefore: r.tokensBefore,
                    tokensAfter: r.tokensAfter,
                  })
                }
              } catch {
                // best effort: the in-memory summary still served the turn
              }
            }
          }
          // Background memory review (after the reply; durable queue + gate; never blocks chat / tests).
          // Retry/continue repeat the same user turn — don't queue the same fact again.
          if (memoryReview && chatId && !isTemp && final.trim() && !stopped && mode === 'normal') {
            void memoryReview({
              repo,
              vaultDir,
              chatId,
              userText: memoryPrompt,
              assistantText: final,
              cfg,
              createModel,
              readEnv,
              now: deps.now,
            }).catch(() => {});
          }

          send({
            type: 'done',
            content: '',
            final: final.trim() ? final : '',
            model: model.label,
            toolResults,
            chatId,
            chatPath,
            steps,
            turnId,
            ...(usage ? { usage } : {}),
            ...(turnTokens ? { turnTokens } : {}),
            ...(finalStatus ? { finalStatus } : {}),
            ...(aborted ? { aborted: true, stopped: true } : {}),
          })
          if (session) sessions.finish(session, finalSessionStatus)
          finish()
          if (deps.imageTwin !== false && imageTwinTargets.length > 0) {
            // Build/save structured image twins after the answer is delivered (first vision use); the
            // next turns/history can recall description + OCR text without resending pixels.
            void ensureImageTwins(vaultDir, imageTwinTargets, model).catch(() => {})
          }
        } catch (e) {
          pollStop?.()
          const info = classifyAgentError({ message: errorMessage(e), provider: errorProvider, model: errorModel })
          writeJournal({ type: 'error', message: info.message, code: info.code })
          send({
            ...toErrorEnvelope(info),
            ...(errorModel ? { model: errorModel } : {}),
            ...(journalChatId ? { chatId: journalChatId } : {}),
            turnId,
          })
          if (session) sessions.finish(session, 'error')
          finish()
        } finally {
          clearThinkingTimer()
          // Any approval still pending when the turn ends (abort, error, disconnect) resolves as deny.
          approvalBridge.denyAll(turnApprovalIds)
          turnApprovalIds.clear()
          if (session) {
            approvalBridge.denyAll(session.approvalIds)
            session.approvalIds.clear()
            sessions.remove(session)
            if (activeSession === session) activeSession = null
          }
          pollStop?.()
          abortCleanup?.()
          slot?.release()
        }
      },
      cancel() {
        // Client connection closed (refresh / tab closed): let the turn finish in the background.
        // Explicit Stop uses POST /api/ai/chat/stop.
      },
    })
    return new Response(stream, { status: 200, headers: SSE_HEADERS })
  }
}

// ── POST /api/ai/chat/compress ──────────────────────────────────────────────

export function createCompressHandler(deps: ChatRouteDeps = {}) {
  const getVault = deps.getVault ?? getVaultService
  const createModel = deps.createModel ?? createModelClient
  const readEnv = deps.readEnv ?? readVaultEnv
  const limitTokens = Math.max(128, Math.floor((deps.engineOptions?.contextWindow ?? DEFAULT_CONTEXT_WINDOW) * 0.15))

  return async function POST(req: Request): Promise<Response> {
    const body = await readJsonObject(req)
    if (!body) return jsonError('Request body must be a JSON object.')
    try {
      const vault = await getVault()
      if (!vault) return jsonError('No vault is open — open a vault first.')
      const cfg = await vault.repo.getConfig()
      const env = readEnv(vault.vaultDir)
      let model: ModelClient
      try {
        model = createModel(modelConfigFrom(cfg), env)
      } catch (e) {
        return jsonError(errorMessage(e))
      }

      const chatId = typeof body.chatId === 'string' && body.chatId.trim() ? body.chatId.trim() : null
      const isTemp = body.isTempChat === true

      if (chatId && !isTemp) {
        const chat = await vault.repo.getChat(chatId)
        if (!chat) return jsonError(`Chat not found: ${chatId}`, 404)
        const result = await summariseTurns(model, {
          turns: parseChatTurns(chat.body),
          existingSummary: chat.summary,
          existingCovers: chat.summary_covers,
          limitTokens,
        })
        await vault.repo.setChatSummary(chatId, {
          summary: result.summary,
          covers: result.covered,
          tokensBefore: result.tokensBefore,
          tokensAfter: result.tokensAfter,
        })
        return jsonResponse(result)
      }

      // Temp chat: compress the client's in-memory transcript, write nothing.
      const turns: TranscriptTurn[] = normalizeHistory(body.messages, 0).map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
        tools: [],
      }))
      if (!turns.length) return jsonError('Pass chatId (saved chat) or messages (temp chat).')
      const existingSummary = typeof body.summary === 'string' && body.summary.trim() ? body.summary.trim() : null
      const result = await summariseTurns(model, {
        turns,
        existingSummary,
        existingCovers: typeof body.summary_covers === 'number' ? body.summary_covers : 0,
        limitTokens,
      })
      return jsonResponse(result)
    } catch (e) {
      if (e instanceof CompressError) return jsonError(e.message, e.status)
      return jsonError(errorMessage(e), 500)
    }
  }
}
