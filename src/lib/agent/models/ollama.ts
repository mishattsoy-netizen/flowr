import type { ChatMessage, ModelClient, ModelRequest, ModelResponse, ModelUsage, ModelToolCall } from './types'
import { ModelError } from './types'
import { DEFAULT_TIMEOUT_MS, LOCAL_IDLE_TIMEOUT_MS, extractErrorMessage, readNdjson, timeoutSignal, toModelError } from './shared'

export interface OllamaOptions {
  baseUrl?: string
  model: string
  temperature?: number
  timeoutMs?: number
  label?: string
}

interface OllamaChunk {
  model?: string
  message?: {
    role?: string
    content?: string | null
    thinking?: string | null
    tool_calls?: Array<{
      id?: string
      function?: { name?: string; index?: number; arguments?: string | Record<string, unknown> | null }
    }>
  }
  done?: boolean
  done_reason?: string
  error?: string
  prompt_eval_count?: number
  eval_count?: number
}

/** Effort level → Ollama `think` level (Ollama accepts low | medium | high | max). */
export function mapOllamaThink(effort: 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'): 'low' | 'medium' | 'high' | 'max' {
  switch (effort) {
    case 'minimal':
    case 'low':
      return 'low'
    case 'medium':
      return 'medium'
    case 'high':
      return 'high'
    case 'xhigh':
    case 'max':
      return 'max'
  }
}

function safeParseArgs(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function toOllamaMessages(messages: ChatMessage[]): Array<Record<string, unknown>> {
  return messages.map((m) => {
    const out: Record<string, unknown> = { role: m.role, content: m.content ?? '' }
    const images = m.role === 'user' ? (m.attachments ?? []).filter((a) => a.kind === 'image') : []
    if (images.length) out.images = images.map((a) => a.data.toString('base64'))
    if (m.role === 'assistant' && m.tool_calls?.length) {
      out.tool_calls = m.tool_calls.map((tc) => ({
        function: { name: tc.function.name, arguments: safeParseArgs(tc.function.arguments) },
      }))
    }
    if (m.role === 'tool' && m.name) out.tool_name = m.name
    return out
  })
}

/** Ollama native chat client: POST /api/chat with NDJSON streaming. */
export function ollama(opts: OllamaOptions): ModelClient {
  const provider = 'ollama'
  const baseUrl = (opts.baseUrl ?? 'http://127.0.0.1:11434').replace(/\/+$/, '')
  const label = opts.label ?? `Ollama · ${opts.model}`
  const timeoutMs = opts.timeoutMs ?? LOCAL_IDLE_TIMEOUT_MS

  async function chat(req: ModelRequest): Promise<ModelResponse> {
    const { signal, dispose, reset } = timeoutSignal(req.signal, timeoutMs)
    try {
      const body: Record<string, unknown> = {
        model: opts.model,
        messages: toOllamaMessages(req.messages),
        stream: true,
      }
      if (req.tools?.length) {
        body.tools = req.tools.map((t) => ({
          type: 'function',
          function: { name: t.name, description: t.description, parameters: t.parameters },
        }))
      }
      if (typeof opts.temperature === 'number') body.options = { temperature: opts.temperature }
      // Ollama `think` (docs/api.md): boolean or "low" | "medium" | "high" | "max".
      if (req.thinking === false) body.think = false
      else if (req.effort || req.thinking === true) body.think = req.effort ? mapOllamaThink(req.effort) : true

      let res: Response
      try {
        res = await fetch(`${baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' },
          body: JSON.stringify(body),
          signal,
        })
      } catch (err) {
        const e = toModelError(provider, err, { baseUrl, callerSignal: req.signal, timeoutMs })
        throw new ModelError(provider, `${e.message}${e.retryable && e.message.startsWith('Cannot reach') ? ' — is Ollama running?' : ''}`, {
          retryable: e.retryable,
        })
      }

      if (!res.ok) {
        let detail = ''
        try {
          detail = extractErrorMessage(await res.text())
        } catch {
          /* ignore */
        }
        if (res.status === 404) {
          throw new ModelError(provider, `Model "${opts.model}" is not installed in Ollama (try "ollama pull ${opts.model}")`, { status: 404, retryable: false })
        }
        throw new ModelError(provider, detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status} ${res.statusText}`.trim(), { status: res.status })
      }
      if (!res.body) throw new ModelError(provider, 'Ollama returned no response body', { retryable: true })

      let text = ''
      let reasoning = ''
      let finishReason: string | null = null
      let usage: ModelUsage | undefined
      let reportedModel: string | undefined
      let sawChunk = false
      const toolCalls: ModelToolCall[] = []

      try {
        await readNdjson(res.body, (line) => {
          reset()
          let chunk: OllamaChunk
          try {
            chunk = JSON.parse(line) as OllamaChunk
          } catch {
            return
          }
          sawChunk = true
          if (chunk.error) throw new ModelError(provider, `Ollama error: ${String(chunk.error).slice(0, 300)}`, { retryable: true })
          if (chunk.model && !reportedModel) reportedModel = chunk.model
          const msg = chunk.message
          if (msg) {
            if (typeof msg.thinking === 'string' && msg.thinking.length > 0) {
              reasoning += msg.thinking
              req.onReasoning?.(msg.thinking)
            }
            if (typeof msg.content === 'string' && msg.content.length > 0) {
              text += msg.content
              req.onDelta?.(msg.content)
            }
            if (Array.isArray(msg.tool_calls)) {
              for (const tc of msg.tool_calls) {
                const name = tc.function?.name ?? ''
                if (!name) continue
                req.onToolCall?.(name)
                const args = tc.function?.arguments
                const argsStr = typeof args === 'string' ? args : args && typeof args === 'object' ? JSON.stringify(args) : ''
                toolCalls.push({
                  id: tc.id || `call_${toolCalls.length}_${name}`,
                  name,
                  arguments: argsStr,
                })
              }
            }
          }
          if (chunk.done) {
            finishReason = chunk.done_reason ?? 'stop'
            if (typeof chunk.prompt_eval_count === 'number' || typeof chunk.eval_count === 'number') {
              usage = {
                promptTokens: Number(chunk.prompt_eval_count ?? 0),
                completionTokens: Number(chunk.eval_count ?? 0),
              }
            }
          }
        })
      } catch (err) {
        if (err instanceof ModelError) throw err
        throw toModelError(provider, err, { baseUrl, callerSignal: req.signal, timeoutMs })
      }

      if (!sawChunk) throw new ModelError(provider, 'Ollama returned an empty stream', { retryable: true })
      if (finishReason === null) finishReason = 'stop'

      return {
        text,
        ...(reasoning ? { reasoning } : {}),
        toolCalls: toolCalls.map((c) => ({ ...c, id: c.id || `call_${toolCalls.indexOf(c)}_${c.name}` })),
        finishReason,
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
