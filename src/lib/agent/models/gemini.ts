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

interface GeminiChunk {
  candidates?: Array<{
    content?: { role?: string; parts?: GeminiPart[] }
    finishReason?: string
  }>
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number }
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
      push('user', [{ text: m.content ?? '' }])
    } else if (m.role === 'assistant') {
      const parts: Array<Record<string, unknown>> = []
      if (m.content) parts.push({ text: m.content })
      for (const tc of m.tool_calls ?? []) {
        parts.push({ functionCall: { name: tc.function.name, args: parseArgsObject(tc.function.arguments) } })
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
    const { signal, dispose } = timeoutSignal(req.signal, timeoutMs)
    try {
      const { system, contents } = toGeminiContents(req.messages)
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
              parameters: t.parameters,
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
      const calls: ModelToolCall[] = []

      try {
        await readSSE(res.body, (payload) => {
          let chunk: GeminiChunk
          try {
            chunk = JSON.parse(payload) as GeminiChunk
          } catch {
            return
          }
          sawChunk = true
          if (chunk.error) {
            const status = typeof chunk.error.code === 'number' ? chunk.error.code : undefined
            throw new ModelError(provider, `Gemini error: ${String(chunk.error.message ?? 'unknown').slice(0, 300)}`, { status })
          }
          if (chunk.modelVersion && !reportedModel) reportedModel = chunk.modelVersion
          if (chunk.usageMetadata) {
            const u = chunk.usageMetadata
            if (typeof u.promptTokenCount === 'number' || typeof u.candidatesTokenCount === 'number') {
              usage = { promptTokens: Number(u.promptTokenCount ?? 0), completionTokens: Number(u.candidatesTokenCount ?? 0) }
            }
          }
          const cand = chunk.candidates?.[0]
          if (!cand) return
          for (const part of cand.content?.parts ?? []) {
            if (typeof part.text === 'string' && part.text.length > 0) {
              if (part.thought === true) {
                reasoning += part.text
                req.onReasoning?.(part.text)
                continue
              }
              text += part.text
              req.onDelta?.(part.text)
            }
            if (part.functionCall?.name) {
              req.onToolCall?.(part.functionCall.name)
              const args = part.functionCall.args
              calls.push({
                id: `call_${calls.length}_${part.functionCall.name}`,
                name: part.functionCall.name,
                arguments: args && typeof args === 'object' ? JSON.stringify(args) : '',
              })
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
      }
    } catch (err) {
      throw toModelError(provider, err, { baseUrl, callerSignal: req.signal, timeoutMs })
    } finally {
      dispose()
    }
  }

  return { label, chat }
}
