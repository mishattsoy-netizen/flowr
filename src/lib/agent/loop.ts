import type { AgentEngine, AgentEvent, AgentTurn, ToolContext, ToolDef } from './engine'
import type { ChatMessage, ModelClient, ModelResponse, ModelToolCall } from './models/types'
import { ModelError } from './models/types'
import { CARD_DETAIL_MAX_CHARS, isCardPayloadTool, isDeleteRequestTool } from '@/lib/chat/toolCards'
import { toolStatusLabel } from './toolLabels'
import type { ToolRegistry } from './registry'
import { ToolGuard, type GuardrailConfig } from './guards'
import { MarkupStreamFilter, buildStopSummary, stripToolMarkup } from './protocol'
import {
  describeOpenPlanSteps,
  diffPlans,
  formatPlanForPrompt,
  normalizePlanInput,
  planIsComplete,
  type PlanState,
} from './plan'
import {
  compressionSplitIndex,
  estimateTokens,
  isOverCompressThreshold,
  lastUserMessageIndex,
  pruneMessages,
} from './context'

/**
 * The built-in agent loop (design: docs/agent-loop.md §3–§4).
 * Model call → tool calls → results → repeat until the model answers.
 */

/** True when a delete_vault_items tool result is a pending confirmation payload for the user. */
export function isDeleteConfirmationResult(text: string): boolean {
  try {
    const j = JSON.parse(text) as { confirmation?: unknown; items?: unknown }
    return j?.confirmation === 'delete' && Array.isArray(j.items) && j.items.length > 0
  } catch {
    return false
  }
}

/** True when an ask_user tool result is a questionnaire waiting for the user's answers. */
export function isAskUserResult(text: string): boolean {
  try {
    const j = JSON.parse(text) as { kind?: unknown; questions?: unknown }
    return j?.kind === 'ask_user' && Array.isArray(j.questions) && j.questions.length > 0
  } catch {
    return false
  }
}

export interface BuiltinEngineDeps {
  model: ModelClient
  tools: ToolRegistry
  systemPrompt: (turn: AgentTurn) => string | Promise<string>
  /** Model calls per turn; 0 = unlimited. Default 50. */
  maxHops?: number
  /** Model context window in tokens. Default 8192. */
  contextWindow?: number
  /** Start pruning at this share of the window. Default 0.7. */
  pruneAt?: number
  /** Compress (summary) at this share of the window. Default 0.9. */
  autoCompressAt?: number
  /** Concurrent read-only tools. Default 4. */
  parallelWorkers?: number
  /** Default per-tool timeout. Default 30s. */
  toolTimeoutMs?: number
  /** In-line tool result cap (chars). Default 20 000. */
  resultCapChars?: number
  guardConfig?: Partial<GuardrailConfig>
  maxRetries?: number
  retryDelaysMs?: number[]
  /** Extra model clients tried in order when the active model fails after its retries. */
  fallbackModels?: ModelClient[]
  /** Persist an oversized result to disk; returns the path shown to the model (or null). */
  persistResult?: (text: string) => Promise<string | null>
  /** Summarise older messages when the context crosses autoCompressAt. */
  compactor?: (
    messages: ChatMessage[],
    opts: { limitTokens: number },
  ) => Promise<{ summary: string; covered?: number } | null>
}

const DEFAULTS = {
  maxHops: 50,
  contextWindow: 8192,
  pruneAt: 0.7,
  autoCompressAt: 0.9,
  parallelWorkers: 4,
  toolTimeoutMs: 30_000,
  resultCapChars: 20_000,
  maxRetries: 2,
  retryDelaysMs: [1000, 3000] as number[],
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return typeof err === 'string' ? err : 'unknown error'
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const t = setTimeout(done, ms)
    if (typeof (t as { unref?: () => void }).unref === 'function') (t as { unref: () => void }).unref()
    if (signal) {
      if (signal.aborted) done()
      else signal.addEventListener('abort', done, { once: true })
    }
  })
}

/** Simple async event queue so callbacks (onDelta) can emit while a promise runs. */
function createEventQueue<E>() {
  const q: E[] = []
  let wake: (() => void) | null = null
  let closed = false
  const notify = () => {
    const w = wake
    wake = null
    w?.()
  }
  return {
    push(e: E) {
      if (closed) return
      q.push(e)
      notify()
    },
    close() {
      if (closed) return
      closed = true
      notify()
    },
    async *iterate(): AsyncGenerator<E> {
      for (;;) {
        const next = q.shift()
        if (next !== undefined) {
          yield next
          continue
        }
        if (closed) return
        await new Promise<void>((r) => {
          wake = r
        })
      }
    },
  }
}

function summarizeForEvent(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > 200 ? `${one.slice(0, 200)}…` : one
}

/** Result text kept for the expandable step details (structure/newlines preserved). Matches the
 *  default model result cap (20k) so a step opens to the same output the model saw; larger outputs
 *  arrive as the "full output saved to: …" preview from capResult. Card payloads (delete
 *  confirmations, questionnaires, capability requests) keep a much higher ceiling so the JSON
 *  stays parseable for the in-chat card. */
const DETAIL_MAX_CHARS = 20_000
function detailForEvent(text: string, name: string): string {
  const max = isCardPayloadTool(name) ? CARD_DETAIL_MAX_CHARS : DETAIL_MAX_CHARS
  const trimmed = text.trim()
  return trimmed.length > max ? `${trimmed.slice(0, max)}\n… [truncated]` : trimmed
}

function eventArgs(call: ModelToolCall): unknown {
  try {
    return JSON.parse(call.arguments || '{}') as unknown
  } catch {
    return call.arguments
  }
}

/** Tool failure detection (design §4.6): error strings, cancelled markers, `{error: …}` JSON. */
export function isToolResultFailure(text: string): boolean {
  const t = text.trim()
  if (/^(Unknown tool|Invalid tool arguments|Error executing tool)\b/.test(t)) return true
  if (/^\[Tool execution cancelled/.test(t)) return true
  if (/is missing required argument\(s\):/.test(t)) return true
  if (t.startsWith('{')) {
    try {
      const j = JSON.parse(t) as unknown
      if (j && typeof j === 'object' && !Array.isArray(j)) {
        const err = (j as Record<string, unknown>).error
        if (typeof err === 'string' ? err.trim().length > 0 : err !== undefined && err !== null && err !== false) return true
      }
    } catch {
      /* not JSON */
    }
  }
  return false
}

interface ParsedItem {
  call: ModelToolCall
  exec?: { def: ToolDef; args: Record<string, unknown> }
  preResult?: string
  preOk?: boolean
}

export function createBuiltinEngine(deps: BuiltinEngineDeps): AgentEngine {
  const maxHopsDefault = deps.maxHops ?? DEFAULTS.maxHops
  const contextWindow = Math.max(256, deps.contextWindow ?? DEFAULTS.contextWindow)
  const pruneAt = deps.pruneAt ?? DEFAULTS.pruneAt
  const autoCompressAt = deps.autoCompressAt ?? DEFAULTS.autoCompressAt
  const parallelWorkers = Math.max(1, deps.parallelWorkers ?? DEFAULTS.parallelWorkers)
  const toolTimeoutMs = deps.toolTimeoutMs ?? DEFAULTS.toolTimeoutMs
  const resultCapChars = deps.resultCapChars ?? DEFAULTS.resultCapChars
  const maxRetries = Math.max(0, deps.maxRetries ?? DEFAULTS.maxRetries)
  const retryDelays = deps.retryDelaysMs ?? DEFAULTS.retryDelaysMs
  const fallbackModels = deps.fallbackModels ?? []
  // Gemini transient overloads (high demand / 5xx / 429 / unknown stream error) deserve a longer
  // backoff budget so spikes recover instead of surfacing an error after ~4s.
  const GEMINI_MAX_RETRIES = 4
  const GEMINI_RETRY_DELAYS = [1500, 3500, 7000, 12000]

  async function runTurn(turn: AgentTurn, emit: (e: AgentEvent) => void): Promise<void> {
    const maxHops = turn.maxHops ?? maxHopsDefault
    const signal = turn.signal
    const guard = new ToolGuard(deps.guardConfig)
    let activeModel = deps.model
    let fallbackIndex = 0
    const baseCtx: ToolContext = {
      vaultDir: turn.context?.vaultDir,
      signal,
      chatId: turn.chatId,
      requestApproval: turn.context?.approved,
      approvalModeOverride: turn.context?.approvalMode,
      ...(turn.context?.workspaceRoot ? { workspaceRoot: turn.context.workspaceRoot } : {}),
      ...(turn.context?.extraRoots?.length ? { extraRoots: turn.context.extraRoots } : {}),
      ...(turn.context?.vaultOnly ? { vaultOnly: true } : {}),
      emit,
    }

    const baseSystem = await deps.systemPrompt(turn)
    let summaryText: string | null = null
    let nudgeText: string | null = null
    let plan: PlanState | null = null
    const composeSystem = (): string => {
      let s = baseSystem
      if (summaryText) s += `\n\n<conversation_summary>\n${summaryText}\n</conversation_summary>`
      if (plan) s += `\n\n${formatPlanForPrompt(plan)}`
      if (nudgeText) s += `\n\n${nudgeText}`
      return s
    }
    /** Keep messages[0] (the system message) in sync with the dynamic tail (summary / plan / nudge). */
    const syncSystemMessage = (): void => {
      if (messages[0]?.role !== 'system') return
      const next = composeSystem()
      if (messages[0].content !== next) messages[0] = { role: 'system', content: next }
    }

    let toolDefs = deps.tools.list()
    let toolSchemas = toolDefs.length ? toolDefs : undefined
    /** Re-read visible schemas each hop so tool_describe can expose deferred tools mid-turn. */
    const refreshToolSchemas = (): typeof toolSchemas => {
      const next = deps.tools.list()
      if (next.length !== toolDefs.length) {
        toolDefs = next
        toolSchemas = next.length ? next : undefined
      }
      return toolSchemas
    }

    let messages: ChatMessage[] = [{ role: 'system', content: composeSystem() }]
    for (const h of turn.history ?? []) {
      messages.push({ role: h.role, content: h.content, ...(h.attachments?.length ? { attachments: h.attachments } : {}) })
    }
    const turnParts = turn.attachments?.length
      ? turn.attachments
      : (turn.images ?? []).map((im) => ({ kind: 'image' as const, mime: im.mime, data: im.data }))
    messages.push({ role: 'user', content: turn.prompt, ...(turnParts.length ? { attachments: turnParts } : {}) })

    let hop = 0
    // Providers that synthesise tool-call ids per response (Gemini, Ollama fallbacks) restart at
    // call_0_* on every hop — keep ids unique across the whole turn so steps never collide.
    const seenCallIds = new Set<string>()
    let callIdSeq = 0
    let steps = 0
    let lastText = ''
    let nudged = false
    let planNudged = false
    let markupNudged = false
    let halted: string | null = null
    let aborted = false
    // Notes appended once to the next tool result (budget warnings + plan reminder).
    let pendingNotes: string[] = []
    let notesDelivered = false
    const budgetWarned = new Set<number>()
    let planStaleToolCount = 0
    /** Unfinished visible plan text for a clean stop summary. */
    const openPlanSummary = (): string | null => (plan && !planIsComplete(plan) ? describeOpenPlanSteps(plan) : null)
    const stopSummary = (reason: 'budget' | 'markup' | 'empty'): string =>
      buildStopSummary({ steps, maxHops, openPlan: openPlanSummary(), reason })
    // Once delete_vault_items / ask_user returns a payload for the user, the turn MUST stop and wait.
    let pendingCard: 'delete' | 'ask' | null = null

    if (!turn.suppressInitialStatus) emit({ type: 'status', label: 'Thinking…' })

    async function callModel(
      tools: typeof toolSchemas,
    ): Promise<{ res: ModelResponse | null; aborted: boolean; hopText: string; leakedMarkup?: boolean }> {
      let attempt = 0
      for (;;) {
        if (signal?.aborted) return { res: null, aborted: true, hopText: '' }
        let hopText = ''
        let deltaEmitted = false
        const streamFilter = new MarkupStreamFilter()
        let answered = false
        let thinkingSeen = false
        let warned = false
        let slowTimer: ReturnType<typeof setTimeout> | null = null
        const clearSlow = () => {
          if (slowTimer) {
            clearTimeout(slowTimer)
            slowTimer = null
          }
        }
        const armSlow = (ms: number) => {
          clearSlow()
          if (ms <= 0) return
          slowTimer = setTimeout(() => {
            warned = true
            emit({ type: 'status', label: 'Taking longer than usual…' })
          }, ms)
        }
        // Cloud models: warn if the first token takes >20s. Local models skip this (loading/prompt eval is slow).
        armSlow(turn.slowFirstTokenMs ?? 20_000)
        try {
          const res = await activeModel.chat({
            messages,
            tools,
            signal,
            effort: turn.effort,
            thinking: turn.thinking,
            onDelta: (t) => {
              if (!answered || warned) {
                answered = true
                warned = false
                emit({ type: 'status', label: 'Answering…' })
              }
              armSlow(20_000)
              hopText += t
              const safeDelta = streamFilter.feed(t)
              if (safeDelta) {
                deltaEmitted = true
                emit({ type: 'text', delta: safeDelta, hop })
              }
            },
            onProgress: (fraction, phase) => {
              emit({ type: 'progress', phase: phase ?? 'prompt', pct: Math.round(Math.min(1, Math.max(0, fraction)) * 100) })
            },
            onReasoning: (t) => {
              if (!thinkingSeen || warned) {
                thinkingSeen = true
                warned = false
                emit({ type: 'status', label: 'Thinking…' })
              }
              armSlow(20_000)
              emit({ type: 'thinking', delta: t })
            },
            onToolCall: (name) => {
              // The model started writing a tool call (arguments still streaming) — show what it is doing
              // instead of staying on "Thinking…" for the whole argument stream.
              warned = false
              armSlow(20_000)
              emit({ type: 'status', label: toolStatusLabel(name, {}) })
            },
          })
          clearSlow()
          const flushed = streamFilter.flush()
          if (flushed) {
            deltaEmitted = true
            emit({ type: 'text', delta: flushed, hop })
          }
          if (!deltaEmitted && res.text) {
            hopText = res.text
            const cleanRes = stripToolMarkup(res.text)
            if (cleanRes.clean) emit({ type: 'text', delta: cleanRes.clean, hop })
          }
          const fullRaw = res.text || hopText
          const checked = stripToolMarkup(fullRaw)
          const leakedMarkup = streamFilter.leaked || checked.leaked
          return { res: { ...res, text: checked.clean }, aborted: false, hopText: checked.clean, leakedMarkup }
        } catch (err) {
          clearSlow()
          if (signal?.aborted) return { res: null, aborted: true, hopText: stripToolMarkup(hopText).clean }
          const me =
            err instanceof ModelError
              ? err
              : new ModelError('model', errorMessage(err), { retryable: false })
          if (me.message === 'Request cancelled') return { res: null, aborted: true, hopText }
          const transientGemini = me.provider === 'gemini' && (me.status === undefined || me.status === 429 || me.status >= 500)
          const retryBudget = transientGemini ? Math.max(maxRetries, GEMINI_MAX_RETRIES) : maxRetries
          if (!me.retryable || attempt >= retryBudget) {
            const authFailure =
              me.status === 401 || me.status === 403 || /api key|unauthorized|invalid.*key|authentication/i.test(me.message)
            if (!authFailure && fallbackIndex < fallbackModels.length) {
              activeModel = fallbackModels[fallbackIndex]
              fallbackIndex += 1
              attempt = 0
              if (deltaEmitted) emit({ type: 'retry_reset' })
              emit({ type: 'status', label: `Switching to fallback model (${fallbackIndex}/${fallbackModels.length})…` })
              continue
            }
            emit({
              type: 'error',
              message: me.message,
              ...(me.provider ? { provider: me.provider } : {}),
              ...(me.status !== undefined ? { status: me.status } : {}),
              retryable: me.retryable,
            })
            return { res: null, aborted: false, hopText }
          }
          attempt++
          if (deltaEmitted) emit({ type: 'retry_reset' })
          emit({ type: 'status', label: `Connection problem — retrying (${attempt}/${retryBudget})…` })
          const delays = transientGemini && retryDelays === DEFAULTS.retryDelaysMs ? GEMINI_RETRY_DELAYS : retryDelays
          const delay = delays[Math.min(attempt - 1, delays.length - 1)] ?? 3000
          await sleep(delay, signal)
        }
      }
    }

    async function prepareContext(): Promise<void> {
      let tokens = estimateTokens(messages)
      // Compression first: it keeps a summary of older rounds, whereas pruning
      // below would stub them away. Runs when ≥ autoCompressAt and there is
      // summarisable history (anything older than the last 2 rounds). The
      // current prompt is never summarised: if it sits inside the covered range
      // it is re-added to the kept tail.
      if (deps.compactor && isOverCompressThreshold(tokens, contextWindow, autoCompressAt)) {
        const split = compressionSplitIndex(messages)
        if (split > 1) {
          const before = tokens
          const promptIdx = lastUserMessageIndex(messages)
          const promptInCovered = promptIdx >= 1 && promptIdx < split
          const covered = promptInCovered
            ? [...messages.slice(1, promptIdx), ...messages.slice(promptIdx + 1, split)]
            : messages.slice(1, split)
          if (covered.length > 0) {
            emit({ type: 'status', label: 'compressing…' })
            let out: { summary: string; covered?: number } | null = null
            try {
              out = await deps.compactor(covered, {
                limitTokens: Math.max(128, Math.floor(contextWindow * 0.15)),
              })
            } catch {
              out = null
            }
            const summary = out?.summary?.trim()
            if (summary) {
              summaryText = summaryText ? `${summaryText}\n\n${summary}` : summary
              const tail = messages.slice(split)
              messages = [
                { role: 'system', content: composeSystem() },
                ...(promptInCovered ? [messages[promptIdx]] : []),
                ...tail,
              ]
              tokens = estimateTokens(messages)
              emit({
                type: 'compressed',
                messagesCovered: out?.covered ?? covered.length,
                tokensBefore: before,
                tokensAfter: tokens,
              })
            }
          }
        }
      }
      const pruneLimit = Math.floor(contextWindow * pruneAt)
      if (tokens > pruneLimit) {
        const p = pruneMessages(messages, pruneLimit)
        if (p.pruned) {
          messages = p.messages
          emit({ type: 'status', label: 'Trimmed old tool results…' })
          tokens = estimateTokens(messages)
        }
      }
      const hardLimit = Math.floor(contextWindow * 0.95)
      if (tokens > hardLimit) {
        const p = pruneMessages(messages, hardLimit)
        if (p.pruned) messages = p.messages
      }
    }

    async function capResult(text: string, cap: number = resultCapChars): Promise<string> {
      if (text.length <= cap) return text
      if (deps.persistResult) {
        try {
          const path = await deps.persistResult(text)
          if (path) {
            return `Tool result too large (${text.length} chars) — full output saved to: ${path}. Preview: ${text.slice(0, 2000)}`
          }
        } catch {
          /* fall through to head/tail truncation */
        }
      }
      const tailLen = Math.min(4000, Math.floor(cap * 0.2))
      const headLen = Math.max(0, cap - tailLen - 80)
      const cut = Math.max(0, text.length - headLen - tailLen)
      return `${text.slice(0, headLen)}\n… [truncated ${cut} chars] …\n${text.slice(-tailLen)}`
    }

    async function runTool(def: ToolDef, args: Record<string, unknown>): Promise<{ text: string }> {
      const timeoutMs = def.timeoutMs ?? toolTimeoutMs
      const ctrl = new AbortController()
      const onAbort = () => ctrl.abort()
      if (signal) {
        if (signal.aborted) ctrl.abort()
        else signal.addEventListener('abort', onAbort, { once: true })
      }
      let timer: ReturnType<typeof setTimeout> | undefined
      let onCtrlAbort: (() => void) | undefined
      try {
        const settled = Promise.resolve()
          .then(() => def.execute(args, { ...baseCtx, signal: ctrl.signal }))
          .then(
            (value) => ({ kind: 'value' as const, value }),
            (err: unknown) => ({ kind: 'threw' as const, err }),
          )
        const timeoutPromise = new Promise<{ kind: 'timeout' }>((resolve) => {
          // Approval-gated tools (run_command) may wait on the user indefinitely;
          // they enforce their own command timeout after approval.
          if (def.approvalGated) return
          timer = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs)
          if (typeof (timer as { unref?: () => void }).unref === 'function') (timer as { unref: () => void }).unref()
        })
        const abortPromise = new Promise<{ kind: 'aborted' }>((resolve) => {
          if (ctrl.signal.aborted) {
            resolve({ kind: 'aborted' })
          } else {
            onCtrlAbort = () => resolve({ kind: 'aborted' })
            ctrl.signal.addEventListener('abort', onCtrlAbort, { once: true })
          }
        })
        const outcome = await Promise.race([settled, timeoutPromise, abortPromise])
        if (outcome.kind === 'aborted') {
          ctrl.abort()
          return { text: `[Tool execution cancelled — ${def.name} was aborted.]` }
        }
        if (outcome.kind === 'timeout') {
          ctrl.abort()
          return { text: `Error executing tool "${def.name}": timed out after ${Math.round(timeoutMs / 1000)}s` }
        }
        if (outcome.kind === 'threw') {
          return { text: `Error executing tool "${def.name}": ${errorMessage(outcome.err)}` }
        }
        const value = outcome.value as unknown
        if (typeof value === 'string') return { text: value }
        try {
          return { text: JSON.stringify(value) ?? String(value) }
        } catch {
          return { text: `Error executing tool "${def.name}": the tool returned a non-text result` }
        }
      } finally {
        if (timer) clearTimeout(timer)
        if (onCtrlAbort) ctrl.signal.removeEventListener('abort', onCtrlAbort)
        signal?.removeEventListener('abort', onAbort)
      }
    }

    function parseCalls(calls: ModelToolCall[]): ParsedItem[] {
      return calls.map((call) => {
        if (call.truncated) {
          return { call, preResult: 'Tool arguments arrived incomplete (the stream ended early). Call the tool again.', preOk: false }
        }
        const def = deps.tools.get(call.name)
        if (!def) {
          const decision = guard.beforeCall(call.name, { raw: call.arguments })
          if (decision.action === 'stub') return { call, preResult: decision.result, preOk: false }
          return {
            call,
            preResult: `Unknown tool "${call.name}". Available tools: ${deps.tools.names().join(', ') || '(none)'}.`,
            preOk: false,
          }
        }
        const raw = call.arguments.trim()
        let parsed: unknown
        if (raw === '') {
          parsed = {}
        } else {
          try {
            parsed = JSON.parse(raw) as unknown
          } catch (err) {
            return {
              call,
              preResult: `Invalid tool arguments: ${errorMessage(err)}. Arguments must be a JSON object.`,
              preOk: false,
            }
          }
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { call, preResult: 'Invalid tool arguments: expected a JSON object. Arguments must be a JSON object.', preOk: false }
        }
        const args = parsed as Record<string, unknown>
        const schema = def.parameters as { required?: unknown; properties?: Record<string, unknown> }
        const required = Array.isArray(schema.required) ? schema.required.filter((k): k is string => typeof k === 'string') : []
        const missing = required.filter((k) => !(k in args) || args[k] === undefined)
        if (missing.length) {
          const valid = schema.properties ? Object.keys(schema.properties).join(', ') : '(none)'
          return {
            call,
            preResult: `${call.name} is missing required argument(s): ${missing.join(', ')}. The tool was NOT invoked. Valid parameters: ${valid}.`,
            preOk: false,
          }
        }
        const decision = guard.beforeCall(call.name, args)
        if (decision.action === 'stub') {
          const preOk = decision.result.startsWith('You already ran') || decision.result.includes('(the limit)')
          return { call, preResult: decision.result, preOk }
        }
        return { call, exec: { def, args } }
      })
    }

    async function executeCalls(calls: ModelToolCall[], assistantText: string, assistantSignature?: string): Promise<void> {
      let planUpdatedThisHop = false
      messages.push({
        role: 'assistant',
        content: assistantText,
        // Keep provider tokens (Gemini thoughtSignature) so the history can be replayed verbatim.
        ...(assistantSignature ? { signature: assistantSignature } : {}),
        tool_calls: calls.map((c) => ({
          id: c.id,
          type: 'function' as const,
          function: { name: c.name, arguments: c.arguments },
          ...(c.signature ? { signature: c.signature } : {}),
        })),
      })
      const items = parseCalls(calls)

      const finalizeItem = async (k: number, rawText: string, pre?: { ok: boolean }): Promise<void> => {
        const item = items[k]
        if (isDeleteRequestTool(item.call.name) && isDeleteConfirmationResult(rawText)) {
          pendingCard = 'delete'
        }
        if (item.call.name === 'ask_user' && isAskUserResult(rawText)) {
          pendingCard = 'ask'
        }
        let text = await capResult(rawText, item.exec?.def.resultCapChars ?? resultCapChars)
        const ok = pre ? pre.ok : !isToolResultFailure(rawText)
        if (item.exec) {
          const g = guard.afterCall(item.call.name, item.exec.args, ok, text)
          if (g.note) text += g.note
          if (g.halt) halted = g.halt
        }
        // Budget warnings and plan reminders ride on the next tool result once, not as prompt churn.
        if (pendingNotes.length && !notesDelivered) {
          text += `\n\n${pendingNotes.join('\n\n')}`
          notesDelivered = true
        }
        // Card payloads: capResult may have swapped the model's copy for a preview; the UI event needs the raw JSON.
        const detailSource = isCardPayloadTool(item.call.name) ? rawText : text
        emit({ type: 'tool_result', id: item.call.id, name: item.call.name, ok, summary: summarizeForEvent(text), detail: detailForEvent(detailSource, item.call.name), hop })
        messages.push({ role: 'tool', tool_call_id: item.call.id, name: item.call.name, content: text })
        // update_plan: keep the plan state for the next hop and let the UI render it live.
        if (ok && item.call.name === 'update_plan' && item.exec) {
          const parsed = normalizePlanInput(item.exec.args)
          if (parsed.ok) {
            const prev = plan
            // Model-provided change note wins; otherwise describe the structural diff ourselves.
            const change = parsed.plan.change || (prev ? diffPlans(prev, parsed.plan) : '') || undefined
            plan = { ...parsed.plan, ...(change ? { change } : {}) }
            planStaleToolCount = 0
            planUpdatedThisHop = true
            nudgeText = null
            emit({
              type: 'plan',
              ...(plan.steps ? { steps: plan.steps } : {}),
              ...(plan.phases ? { phases: plan.phases } : {}),
              ...(plan.explanation ? { explanation: plan.explanation } : {}),
              ...(plan.change ? { change: plan.change } : {}),
            })
          }
        }
      }

      let i = 0
      while (i < items.length) {
        const item = items[i]
        if (pendingCard) {
          // A card is waiting for the user — never execute or request more tools in this turn.
          emit({ type: 'tool_call', id: item.call.id, name: item.call.name, args: eventArgs(item.call), hop })
          const why =
            pendingCard === 'delete'
              ? 'the deletion confirmation card is waiting for the user to confirm or cancel'
              : 'the question card is waiting for the user to answer'
          await finalizeItem(i, `Skipped — ${why}.`, { ok: false })
          i++
          continue
        }
        if (!item.exec) {
          emit({ type: 'tool_call', id: item.call.id, name: item.call.name, args: eventArgs(item.call), hop })
          await finalizeItem(i, item.preResult ?? '', { ok: item.preOk ?? false })
          i++
          continue
        }
        if (signal?.aborted) {
          emit({ type: 'tool_call', id: item.call.id, name: item.call.name, args: eventArgs(item.call), hop })
          await finalizeItem(i, `[Tool execution cancelled — ${item.call.name} was skipped.]`, { ok: false })
          i++
          continue
        }
        if (item.exec.def.parallelSafe) {
          // consecutive parallel-safe calls run together (cap = parallelWorkers)
          const batch: number[] = []
          let j = i
          while (j < items.length && batch.length < parallelWorkers && items[j].exec?.def.parallelSafe) {
            batch.push(j)
            j++
          }
          for (const k of batch) {
            emit({ type: 'tool_call', id: items[k].call.id, name: items[k].call.name, args: eventArgs(items[k].call), hop })
          }
          // Parallel batches: keep the status short (tool names only, no query fragments) so it never overflows.
          const batchLabel =
            batch.length === 1
              ? toolStatusLabel(items[batch[0]].call.name, eventArgs(items[batch[0]].call))
              : (() => {
                  const names = [...new Set(batch.map((k) => items[k].call.name))]
                  const labels = [...new Set(names.map((n) => toolStatusLabel(n, {})))]
                  const head = labels.slice(0, 2).join(' · ')
                  return labels.length > 2 ? `${head}…` : head
                })()
          emit({ type: 'status', label: batchLabel })
          const settled = await Promise.all(batch.map((k) => runTool(items[k].exec!.def, items[k].exec!.args)))
          for (let n = 0; n < batch.length; n++) {
            await finalizeItem(batch[n], settled[n].text)
          }
          i = j
          continue
        }
        // write / non-parallel-safe tool — a barrier
        emit({ type: 'tool_call', id: item.call.id, name: item.call.name, args: eventArgs(item.call), hop })
        emit({ type: 'status', label: toolStatusLabel(item.call.name, eventArgs(item.call)) })
        const out = await runTool(item.exec.def, item.exec.args)
        await finalizeItem(i, out.text)
        i++
      }
      // Plan hygiene: if the visible plan has been open for a while without an update,
      // remind the model on the next tool result (one nudge per 4 tool calls).
      if (plan && !planIsComplete(plan) && !planUpdatedThisHop) {
        planStaleToolCount += items.length
        if (planStaleToolCount >= 4) {
          planStaleToolCount = 0
          pendingNotes.push(
            `Plan reminder: your visible plan is still incomplete (${describeOpenPlanSteps(plan)}). Update it with update_plan (full list) and mark finished steps done — do not leave it stale.`,
          )
        }
      }
      pendingNotes = pendingNotes.filter((n) => !n.startsWith('Budget warning:'))
      notesDelivered = false
    }

    let finalText: string | null = null
    let toolCallsExecuted = 0

    for (;;) {
      if (halted !== null) {
        finalText = halted
        break
      }
      if (signal?.aborted) {
        aborted = true
        break
      }
      if (maxHops > 0 && hop >= maxHops) {
        finalText = lastText || stopSummary('budget')
        break
      }
      const isFinalCall = maxHops > 0 && hop >= maxHops - 1
      // Mid-turn steer: the user sent a note while this turn was running. It lands as a user
      // message before the next model call, so the model can act on it from its next step.
      const steerNotes = turn.context?.drainSteer?.() ?? []
      if (steerNotes.length) {
        const joined = steerNotes.join('\n')
        messages.push({
          role: 'user',
          content: `The user sent this while you were working — take it into account for the rest of this turn:\n${joined}`,
        })
        emit({ type: 'steer', text: joined })
      }
      syncSystemMessage()
      if (hop > 0 || (turn.history?.length ?? 0) > 0) await prepareContext()
      if (signal?.aborted) {
        aborted = true
        break
      }
      if (maxHops > 0) {
        const nextHop = hop + 1
        for (const threshold of [0.6, 0.75, 0.9]) {
          const atHop = Math.max(1, Math.ceil(threshold * maxHops))
          if (nextHop >= atHop && !budgetWarned.has(threshold)) {
            budgetWarned.add(threshold)
            const remaining = Math.max(0, maxHops - nextHop)
            pendingNotes.push(
              `Budget warning: ${remaining} of ${maxHops} model turns left (${Math.round(threshold * 100)}% used). Stop exploring; make the edits or give the final answer, and report any blocker.`,
            )
            break
          }
        }
      }
      const toolsForCall = isFinalCall ? undefined : refreshToolSchemas()
      hop++
      const { res, aborted: didAbort, hopText, leakedMarkup } = await callModel(toolsForCall)
      if (didAbort) {
        aborted = true
        lastText = hopText || lastText
        break
      }
      if (!res) return // error event already emitted
      // Abort raced with a provider that resolved anyway (e.g. cancelled request returned empty): stop now.
      if (signal?.aborted) {
        aborted = true
        const streamed = hopText || res.text || ''
        // Text from a hop that also requested tools is narration, not a partial answer.
        lastText = (res.toolCalls?.length ?? 0) > 0 ? '' : streamed || lastText
        break
      }
      steps = hop
      if (res.usage)
        emit({
          type: 'usage',
          promptTokens: res.usage.promptTokens,
          completionTokens: res.usage.completionTokens,
          ...(res.usage.cachedPromptTokens ? { cachedPromptTokens: res.usage.cachedPromptTokens } : {}),
        })
      const text = res.text ?? ''
      const toolCalls = (isFinalCall ? [] : (res.toolCalls ?? [])).map((c) => {
        let id = c.id
        while (seenCallIds.has(id)) id = `${c.id}_${++callIdSeq}`
        seenCallIds.add(id)
        return id === c.id ? c : { ...c, id }
      })
      if (!toolCalls.length) {
        // Raw native tool markup (e.g. DeepSeek DSML) is never a valid final answer.
        if (leakedMarkup && !isFinalCall && !markupNudged) {
          markupNudged = true
          lastText = ''
          nudgeText =
            'Your previous reply contained raw tool-call markup instead of an actual tool call. Do not print tool markup in your answer — call the tool normally, or answer the user in plain text.'
          messages = [{ role: 'system', content: composeSystem() }, ...messages.slice(1)]
          continue
        }
        if (isFinalCall && (leakedMarkup || !text.trim())) {
          lastText = ''
          finalText = stopSummary(leakedMarkup ? 'markup' : 'empty')
          break
        }
        // Pending-step nudge (once): the model tries to answer while its plan still has open steps.
        // Never on the forced final hop (tools are off there; a nudge would waste the answer).
        if (!planNudged && !isFinalCall && plan && !planIsComplete(plan) && text.trim()) {
          planNudged = true
          lastText = ''
          nudgeText = `Your plan is not finished yet: ${describeOpenPlanSteps(plan)}. Continue working with tools, or update the plan with update_plan (full list) — mark finished steps done and drop steps that no longer apply as skipped. Give the final answer only once every step is done or skipped.`
          messages = [{ role: 'system', content: composeSystem() }, ...messages.slice(1)]
          continue
        }
        // Phantom-action guard: models sometimes announce "queued for deletion — please confirm below"
        // without ever calling delete_vault_items. Nudge once so the confirmation card actually appears.
        const phantomDelete =
          /\b(?:queued|marked|scheduled|added)\b[^\n]{0,120}\bfor deletion\b|\bplease confirm below\b|\bconfirm below\b/i.test(text)
        if (!nudged && toolCallsExecuted === 0 && phantomDelete) {
          nudged = true
          lastText = ''
          nudgeText =
            'You told the user something was queued for deletion, but you did not call the delete_vault_items tool. Call delete_vault_items now with the matching items ({kind, title}) so the confirmation card is shown. Never claim something is queued for confirmation without calling the tool.'
          messages = [{ role: 'system', content: composeSystem() }, ...messages.slice(1)]
          continue
        }
        if (!text.trim() && !nudged) {
          nudged = true
          lastText = ''
          nudgeText = "Your previous reply was empty. Answer the user's last message."
          messages = [{ role: 'system', content: composeSystem() }, ...messages.slice(1)]
          continue
        }
        lastText = text
        finalText = text
        break
      }
      toolCallsExecuted += toolCalls.length
      // Tool-hop text is live narration, not the answer — never let it leak into a stopped/aborted final.
      lastText = ''
      await executeCalls(toolCalls, text, res.signature)
      if (pendingCard) {
        finalText =
          pendingCard === 'delete'
            ? 'Select what to delete below, then choose Delete or Cancel.'
            : 'Answer the questions above, then send your answers.'
        break
      }
    }

    if (aborted) {
      emit({ type: 'done', text: lastText, steps, aborted: true })
      return
    }
    emit({ type: 'done', text: finalText ?? lastText, steps })
  }

  return {
    async *stream(turn: AgentTurn): AsyncGenerator<AgentEvent> {
      const queue = createEventQueue<AgentEvent>()
      void runTurn(turn, (e) => queue.push(e))
        .catch((err: unknown) => {
          queue.push({ type: 'error', message: errorMessage(err) })
        })
        .finally(() => queue.close())
      yield* queue.iterate()
    },
  }
}
