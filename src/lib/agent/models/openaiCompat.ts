import type { ChatMessage, ModelClient, ModelRequest, ModelResponse, ModelUsage } from './types'
import { ModelError, isRetryableStatus } from './types'
import { DEFAULT_TIMEOUT_MS, LOCAL_IDLE_TIMEOUT_MS, httpModelError, readSSE, timeoutSignal, toModelError } from './shared'
import { ToolCallAccumulator, finalizeToolCalls } from './toolCallAccumulator'

export interface OpenAICompatOptions {
  /** Provider id used in labels/errors: 'lmstudio' | 'openrouter' | custom. */
  provider: string
  /** Base URL including the version segment, e.g. http://127.0.0.1:1234/v1 */
  baseUrl: string
  apiKey?: string
  model: string
  temperature?: number
  timeoutMs?: number
  /** Extra request headers (OpenRouter attribution). */
  headers?: Record<string, string>
  /** Send `stream_options: { include_usage: true }` (OpenRouter supports it). */
  includeUsage?: boolean
  /** Human label override; defaults to "<provider> · <model>". */
  label?: string
}

interface StreamChunk {
  model?: string
  error?: unknown
  choices?: Array<{
    delta?: {
      content?: string | null
      reasoning?: string | null
      reasoning_content?: string | null
      tool_calls?: Array<{
        index?: number | null
        id?: string | number | null
        type?: string
        function?: { name?: string | null; arguments?: string | Record<string, unknown> | null } | null
      }>
    }
    finish_reason?: string | null
  }>
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    prompt_tokens_details?: { cached_tokens?: number } | null
    prompt_cache_hit_tokens?: number
  }
  prompt_progress?: { total?: number; processed?: number; progress?: number } | null

}

function cleanMessages(messages: ChatMessage[]): Array<Record<string, unknown>> {
  return messages.map((m) => {
    const files = m.role === 'user' ? (m.attachments ?? []).filter((a) => a.kind === 'image' || a.kind === 'pdf') : []
    if (files.length) {
      const parts: Array<Record<string, unknown>> = []
      if (m.content) parts.push({ type: 'text', text: m.content })
      for (const a of files) {
        if (a.kind === 'pdf') {
          parts.push({
            type: 'file',
            file: {
              filename: a.name || 'document.pdf',
              file_data: `data:${a.mime || 'application/pdf'};base64,${a.data.toString('base64')}`,
            },
          })
        } else {
          parts.push({
            type: 'image_url',
            image_url: { url: `data:${a.mime};base64,${a.data.toString('base64')}` },
          })
        }
      }
      return { role: m.role, content: parts }
    }
    const out: Record<string, unknown> = { role: m.role, content: m.content ?? '' }
    if (m.role === 'assistant' && m.tool_calls?.length) out.tool_calls = m.tool_calls
    if (m.role === 'tool') {
      out.tool_call_id = m.tool_call_id
      if (m.name) out.name = m.name
    }
    return out
  })
}

/** OpenAI-compatible chat-completions streaming client (LM Studio, OpenRouter, future OpenAI-style APIs). */
export function openaiCompat(opts: OpenAICompatOptions): ModelClient {
  const provider = opts.provider
  const baseUrl = opts.baseUrl.replace(/\/+$/, '')
  const label = opts.label ?? `${provider} · ${opts.model}`
  const timeoutMs = opts.timeoutMs ?? (provider === 'lmstudio' ? LOCAL_IDLE_TIMEOUT_MS : DEFAULT_TIMEOUT_MS)

  async function chat(req: ModelRequest): Promise<ModelResponse> {
    const { signal, dispose, reset } = timeoutSignal(req.signal, timeoutMs)
    try {
      const body: Record<string, unknown> = {
        model: opts.model,
        messages: cleanMessages(req.messages),
        stream: true,
      }
      if (typeof opts.temperature === 'number') body.temperature = opts.temperature
      if (req.tools?.length) {
        body.tools = req.tools.map((t) => ({
          type: 'function',
          function: { name: t.name, description: t.description, parameters: t.parameters },
        }))
        body.tool_choice = 'auto'
      }
      if (opts.includeUsage) body.stream_options = { include_usage: true }
      // llama-server (and LM Studio, which ignores it) returns prompt-processing progress chunks for this.
      if (provider === 'lmstudio' && !opts.includeUsage) body.return_progress = true
      else if (provider === 'lmstudio') body.return_progress = true
      // OpenRouter reasoning controls (docs: reasoning.effort = max|xhigh|high|medium|low|minimal|none).
      // LM Studio ignores effort via the API, so nothing is sent there.
      if (provider === 'openrouter') {
        if (req.thinking === false) body.reasoning = { effort: 'none' }
        else if (req.effort) body.reasoning = { effort: req.effort }
        else if (req.thinking === true) body.reasoning = { enabled: true }
      }

      const headers: Record<string, string> = {
        'content-type': 'application/json',
        accept: 'text/event-stream',
        ...(opts.headers ?? {}),
      }
      if (opts.apiKey) headers.authorization = `Bearer ${opts.apiKey}`

      let res: Response
      try {
        res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal,
        })
      } catch (err) {
        throw toModelError(provider, err, { baseUrl, callerSignal: req.signal, timeoutMs })
      }
      if (!res.ok) {
        const err = await httpModelError(provider, res)
        if (res.status === 404) {
          // Local servers: the model id is not installed. OpenRouter: unknown model.
          throw new ModelError(provider, `Model "${opts.model}" was not found (HTTP 404). ${err.message}`, { status: 404, retryable: false })
        }
        throw err
      }
      if (!res.body) throw new ModelError(provider, 'The provider returned no response body', { retryable: true })

      let text = ''
      let reasoning = ''
      let finishReason: string | null = null
      let usage: ModelUsage | undefined
      let reportedModel: string | undefined
      let sawChunk = false
      let providerError: ModelError | null = null
      const acc = new ToolCallAccumulator()
      const seenToolIdx = new Set<number>()

      try {
        await readSSE(res.body, (payload) => {
          reset()
          let chunk: StreamChunk
          try {
            chunk = JSON.parse(payload) as StreamChunk
          } catch {
            return // provider noise — skip the line, never crash the stream
          }
          sawChunk = true
          if (chunk.error) {
            const msg =
              typeof chunk.error === 'string'
                ? chunk.error
                : typeof (chunk.error as { message?: unknown }).message === 'string'
                  ? String((chunk.error as { message: string }).message)
                  : JSON.stringify(chunk.error)
            providerError = new ModelError(provider, `Provider error: ${msg.slice(0, 300)}`, { retryable: true })
            throw providerError
          }
          if (chunk.model && !reportedModel) reportedModel = chunk.model
          if (chunk.usage) {
            const cached =
              Number(chunk.usage.prompt_tokens_details?.cached_tokens ?? chunk.usage.prompt_cache_hit_tokens) || 0
            usage = {
              promptTokens: Number(chunk.usage.prompt_tokens) || 0,
              completionTokens: Number(chunk.usage.completion_tokens) || 0,
              ...(cached > 0 ? { cachedPromptTokens: cached } : {}),
            }
          }
          const pp = chunk.prompt_progress
          if (pp && typeof pp === 'object') {
            const frac =
              typeof pp.progress === 'number'
                ? pp.progress
                : typeof pp.processed === 'number' && typeof pp.total === 'number' && pp.total > 0
                  ? pp.processed / pp.total
                  : undefined
            if (typeof frac === 'number' && Number.isFinite(frac)) {
              req.onProgress?.(Math.min(1, Math.max(0, frac)), 'prompt')
            }
          }
          const choice = chunk.choices?.[0]
          if (!choice) return
          const delta = choice.delta
          if (delta) {
            // OpenRouter streams reasoning as delta.reasoning; some gateways use reasoning_content.
            const rDelta =
              typeof delta.reasoning === 'string' && delta.reasoning.length > 0
                ? delta.reasoning
                : typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0
                  ? delta.reasoning_content
                  : ''
            if (rDelta) {
              reasoning += rDelta
              req.onReasoning?.(rDelta)
            }
            if (typeof delta.content === 'string' && delta.content.length > 0) {
              text += delta.content
              req.onDelta?.(delta.content)
            }
            if (Array.isArray(delta.tool_calls)) {
              for (const tc of delta.tool_calls) {
                const nm = tc.function?.name
                const idx = typeof tc.index === 'number' ? tc.index : 0
                if (nm && !seenToolIdx.has(idx)) {
                  seenToolIdx.add(idx)
                  req.onToolCall?.(nm)
                }
                acc.feed(tc)
              }
            }
          }
          if (typeof choice.finish_reason === 'string' && choice.finish_reason) finishReason = choice.finish_reason
        })
      } catch (err) {
        if (err instanceof ModelError) throw err
        throw toModelError(provider, err, { baseUrl, callerSignal: req.signal, timeoutMs })
      }

      if (!sawChunk) {
        throw new ModelError(provider, 'The provider returned an empty stream', { retryable: true })
      }

      const toolCalls = finalizeToolCalls(acc.materialize(), finishReason, req.tools)
      const effectiveFinish = toolCalls.some((t) => t.truncated) ? 'length' : (finishReason ?? 'stop')
      return {
        text,
        ...(reasoning ? { reasoning } : {}),
        toolCalls,
        finishReason: effectiveFinish,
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

export { isRetryableStatus }
