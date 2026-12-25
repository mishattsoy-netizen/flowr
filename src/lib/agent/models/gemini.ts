import type { ChatMessage, ModelClient, ModelRequest, ModelResponse, ModelToolCall, ModelUsage } from './types'
import { ModelError } from './types'
import { DEFAULT_TIMEOUT_MS, httpModelError, readSSE, timeoutSignal, toModelError } from './shared'
import { finalizeToolCalls } from './toolCallAccumulator'

export interface GeminiOptions {
  apiKey: string
  model: string
  temperature?: number
  timeoutMs?: number
  label?: string
  /** Override for tests; default https://generativelanguage.googleapis.com/v1beta */
  baseUrl?: string
}

interface GeminiPart {
  text?: string
  /** Thought-summary parts carry thought: true (docs: includeThoughts). */
  thought?: boolean
  functionCall?: { name?: string; args?: Record<string, unknown> }
  /** Opaque signature Gemini 3+ attaches to parts; must be echoed back verbatim. */
  thoughtSignature?: string
}

/**
 * Gemini thinking controls (docs: generationConfig.thinkingConfig):
 *  - Gemini 2.5: thinkingBudget (0 = off, -1 = dynamic default);
 *  - Gemini 3/4: thinkingLevel "minimal" | "low" | "medium" | "high" (cannot be disabled below minimal).
 */
export function geminiThinkingConfig(
  modelId: string,
  req: { effort?: string | null; thinking?: boolean },
): Record<string, unknown> | null {
  const id = modelId.toLowerCase()
  const is25 = id.startsWith('gemini-2.5')
  const isNew = /^gemini-(3|4)/.test(id)
  if (is25) {
    if (req.thinking === false) return { thinkingBudget: 0 }
    if (req.thinking === true) return { includeThoughts: true }
    return null
  }
  if (isNew) {
    const levelMap: Record<string, 'minimal' | 'low' | 'medium' | 'high'> = {
      minimal: 'minimal',
      low: 'low',
      medium: 'medium',
      high: 'high',
      xhigh: 'high',
      max: 'high',
    }
    if (req.thinking === false) return { thinkingLevel: 'minimal' }
    const level = req.effort && levelMap[req.effort] ? levelMap[req.effort] : null
    if (level) return { thinkingLevel: level, includeThoughts: true }
    if (req.thinking === true) return { includeThoughts: true }
    return null
  }
  return null
}

const GEMINI_SCHEMA_KEYS = new Set([
  'type', 'format', 'title', 'description', 'nullable', 'enum',
  'items', 'properties', 'required', 'minItems', 'maxItems', 'minLength', 'maxLength',
  'minimum', 'maximum', 'pattern', 'propertyOrdering', 'default',
])

/**
 * Gemini function declarations take an OpenAPI-subset Schema (protobuf), not
 * full JSON Schema: `type` must be one string (not `['string','null']`),
 * `nullable` replaces null unions, `enum` must not contain null, and unknown
 * keywords (additionalProperties, $schema, examples…) are rejected with HTTP 400.
 */
export function toGeminiSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toGeminiSchema)
  if (!node || typeof node !== 'object') return node
  const src = node as Record<string, unknown>
  const out: Record<string, unknown> = {}
  let type = src.type
  let nullable = src.nullable === true
  if (Array.isArray(type)) {
    const names = type.filter((t): t is string => typeof t === 'string')
    if (names.includes('null')) nullable = true
    type = names.find((t) => t !== 'null') ?? 'string'
  }
  if (typeof type === 'string') out.type = type
  for (const [k, v] of Object.entries(src)) {
    if (k === 'type' || k === 'nullable' || k === 'properties' || k === 'items' || k === 'enum' || k === 'required') continue
    if (!GEMINI_SCHEMA_KEYS.has(k)) continue
    out[k] = v
  }
  if (Array.isArray(src.enum)) {
    if (src.enum.includes(null)) nullable = true
    const vals = src.enum.filter((v) => v !== null)
    if (vals.length) out.enum = vals
  }
  if (nullable) out.nullable = true
  if (src.properties && typeof src.properties === 'object' && !Array.isArray(src.properties)) {
    const props: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(src.properties as Record<string, unknown>)) props[k] = toGeminiSchema(v)
    out.properties = props
  }
  if (src.items !== undefined) out.items = toGeminiSchema(src.items)
  if (Array.isArray(src.required)) {
    const req = src.required.filter((r): r is string => typeof r === 'string')
    if (req.length) out.required = req
  }
  return out
}

interface GeminiChunk {
  candidates?: Array<{
    content?: { role?: string; parts?: GeminiPart[] }
    finishReason?: string
  }>
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number }
  modelVersion?: string
  error?: { message?: string; code?: number; status?: string }
}

function parseArgsObject(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

type GeminiContent = { role: 'user' | 'model'; parts: Array<Record<string, unknown>> }

/**
 * Convert loop messages to Gemini `contents`:
 *  - system messages → systemInstruction text;
 *  - assistant tool calls → functionCall parts (role "model");
 *  - tool results → functionResponse parts (role "user"); consecutive tool
 *    results and any following user text merge into one content (Gemini
 *    rejects non-alternating roles in some models).
 */
function toGeminiContents(messages: ChatMessage[]): { system: string; contents: GeminiContent[] } {
  const systemParts: string[] = []
  const contents: GeminiContent[] = []
  const push = (role: 'user' | 'model', parts: Array<Record<string, unknown>>) => {
    if (!parts.length) return
    const last = contents[contents.length - 1]
    if (last && last.role === role) last.parts.push(...parts)
    else contents.push({ role, parts: [...parts] })
  }
  for (const m of messages) {
    if (m.role === 'system') {
      if (m.content?.trim()) systemParts.push(m.content)
    } else if (m.role === 'user') {
      const parts: Array<Record<string, unknown>> = []
      if (m.content) parts.push({ text: m.content })
      for (const a of m.attachments ?? []) {
        if (a.kind === 'image' || a.kind === 'video' || a.kind === 'pdf') {
          parts.push({ inlineData: { mimeType: a.mime, data: a.data.toString('base64') } })
        }
      }
      if (!parts.length) parts.push({ text: '' })
      push('user', parts)
    } else if (m.role === 'assistant') {
      const parts: Array<Record<string, unknown>> = []
      let pendingSig = m.signature
      if (m.content) {
        parts.push({ text: m.content, ...(pendingSig ? { thoughtSignature: pendingSig } : {}) })
        pendingSig = undefined
      }
      for (const tc of m.tool_calls ?? []) {
        const sig = tc.signature ?? pendingSig
        if (sig) pendingSig = undefined
        parts.push({
          functionCall: { name: tc.function.name, args: parseArgsObject(tc.function.arguments) },
          ...(sig ? { thoughtSignature: sig } : {}),
        })
      }
      push('model', parts)
    } else if (m.role === 'tool') {
      push('user', [
        { functionResponse: { name: m.name || 'tool', response: { result: m.content ?? '' } } },
      ])
    }
  }
  return { system: systemParts.join('\n\n'), contents }
}

/**
 * Gemini 3+ requires every functionCall part in the history to carry a
 * thoughtSignature. Calls we captured ourselves already have the real one;
 * history from another model / an older chat has none — Google's documented
 * escape hatch is this placeholder (degraded, but accepted).
 */
export const SKIP_THOUGHT_SIGNATURE = 'skip_thought_signature_validator'

/** True when the model enforces thought signatures on function calls (Gemini 3+). */
export function needsThoughtSignatures(modelId: string): boolean {
  return /^gemini-(3|4)/i.test(modelId.replace(/^models\//, ''))
}

function mapFinishReason(raw: string | undefined): string {
  switch ((raw ?? '').toUpperCase()) {
    case 'STOP':
      return 'stop'
    case 'MAX_TOKENS':
      return 'length'
    case 'SAFETY':
    case 'RECITATION':
    case 'BLOCKLIST':
    case 'PROHIBITED_CONTENT':
      return 'content_filter'
    default:
      return raw ? raw.toLowerCase() : 'stop'
  }
}

/** Google Gemini REST client (`:streamGenerateContent?alt=sse`). */
export function gemini(opts: GeminiOptions): ModelClient {
  const provider = 'gemini'
  const apiKey = opts.apiKey?.trim()
  if (!apiKey) {
    throw new ModelError(provider, 'GEMINI_API_KEY is not set — add it in Settings → Providers.', { retryable: false })
  }
  const modelId = opts.model.replace(/^models\//, '')
  const baseUrl = (opts.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '')
  const label = opts.label ?? `Gemini · ${modelId}`
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS

  async function chat(req: ModelRequest): Promise<ModelResponse> {
    const { signal, dispose, reset } = timeoutSignal(req.signal, timeoutMs)
    try {
      const { system, contents } = toGeminiContents(req.messages)
      if (needsThoughtSignatures(modelId)) {
        for (const content of contents) {
          if (content.role !== 'model') continue
          const callParts = content.parts.filter((part) => part.functionCall !== undefined)
          if (!callParts.length) continue
          if (content.parts.some((part) => typeof part.thoughtSignature === 'string' && part.thoughtSignature)) continue
          callParts[0].thoughtSignature = SKIP_THOUGHT_SIGNATURE
        }
      }
      const body: Record<string, unknown> = { contents }
      if (system) body.systemInstruction = { parts: [{ text: system }] }
      const genConfig: Record<string, unknown> = {}
      if (typeof opts.temperature === 'number') genConfig.temperature = opts.temperature
      const thinkingConfig = geminiThinkingConfig(modelId, { effort: req.effort, thinking: req.thinking })
      if (thinkingConfig) genConfig.thinkingConfig = thinkingConfig
      if (Object.keys(genConfig).length) body.generationConfig = genConfig
      if (req.tools?.length) {
        body.tools = [
          {
            functionDeclarations: req.tools.map((t) => ({
              name: t.name,
              description: t.description,
              parameters: toGeminiSchema(t.parameters),
            })),
          },
        ]
      }

      let res: Response
      try {
        res = await fetch(`${baseUrl}/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'text/event-stream',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(body),
          signal,
        })
      } catch (err) {
        throw toModelError(provider, err, { baseUrl, callerSignal: req.signal, timeoutMs })
      }

      if (!res.ok) {
        const err = await httpModelError(provider, res)
        if (res.status === 404) {
          throw new ModelError(provider, `Model "${modelId}" was not found (HTTP 404). ${err.message}`, { status: 404, retryable: false })
        }
        throw err
      }
      if (!res.body) throw new ModelError(provider, 'Gemini returned no response body', { retryable: true })

      let text = ''
      let reasoning = ''
      let finishReason: string | null = null
      let usage: ModelUsage | undefined
      let reportedModel: string | undefined
      let sawChunk = false
      let textSignature: string | undefined
      const calls: ModelToolCall[] = []

      try {
        await readSSE(res.body, (payload) => {
          reset()
          let chunk: GeminiChunk
          try {
            chunk = JSON.parse(payload) as GeminiChunk
          } catch {
            return
          }
          sawChunk = true
          if (chunk.error) {
            const status = typeof chunk.error.code === 'number' ? chunk.error.code : undefined
            // 5xx / 429 / unknown stream errors are transient server problems — always retry them.
            const retryable = status === undefined ? true : !(status >= 400 && status < 500 && status !== 429)
            throw new ModelError(provider, `Gemini error: ${String(chunk.error.message ?? 'unknown').slice(0, 300)}`, {
              ...(status !== undefined ? { status } : {}),
              retryable,
            })
          }
          if (chunk.modelVersion && !reportedModel) reportedModel = chunk.modelVersion
          if (chunk.usageMetadata) {
            const u = chunk.usageMetadata
            if (typeof u.promptTokenCount === 'number' || typeof u.candidatesTokenCount === 'number') {
              const cached = Number(u.cachedContentTokenCount ?? 0) || 0
              usage = {
                promptTokens: Number(u.promptTokenCount ?? 0),
                completionTokens: Number(u.candidatesTokenCount ?? 0),
                ...(cached > 0 ? { cachedPromptTokens: cached } : {}),
              }
            }
          }
          const cand = chunk.candidates?.[0]
          if (!cand) return
          for (const part of cand.content?.parts ?? []) {
            const sig = typeof part.thoughtSignature === 'string' && part.thoughtSignature ? part.thoughtSignature : undefined
            if (typeof part.text === 'string' && part.text.length > 0) {
              if (part.thought === true) {
                reasoning += part.text
                if (sig) textSignature = sig
                req.onReasoning?.(part.text)
                continue
              }
              text += part.text
              if (sig) textSignature = sig
              req.onDelta?.(part.text)
            }
            if (part.functionCall?.name) {
              req.onToolCall?.(part.functionCall.name)
              const args = part.functionCall.args
              calls.push({
                id: `call_${calls.length}_${part.functionCall.name}`,
                name: part.functionCall.name,
                arguments: args && typeof args === 'object' ? JSON.stringify(args) : '',
                ...(sig ? { signature: sig } : {}),
              })
            } else if (sig) {
              textSignature = sig
            }
          }
          if (cand.finishReason) finishReason = mapFinishReason(cand.finishReason)
        })
      } catch (err) {
        if (err instanceof ModelError) throw err
        throw toModelError(provider, err, { baseUrl, callerSignal: req.signal, timeoutMs })
      }

      if (!sawChunk) throw new ModelError(provider, 'Gemini returned an empty stream', { retryable: true })

      return {
        text,
        ...(reasoning ? { reasoning } : {}),
        toolCalls: finalizeToolCalls(calls, finishReason ?? 'stop', req.tools),
        finishReason: finishReason ?? 'stop',
        ...(usage ? { usage } : {}),
        ...(reportedModel ? { model: reportedModel } : {}),
        ...(textSignature ? { signature: textSignature } : {}),
      }
    } catch (err) {
      throw toModelError(provider, err, { baseUrl, callerSignal: req.signal, timeoutMs })
    } finally {
      dispose()
    }
  }

  return { label, chat }
}
