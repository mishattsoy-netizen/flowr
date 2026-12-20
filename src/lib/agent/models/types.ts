import type { ToolSchema } from '../engine'

/** OpenAI-style chat message used between the loop and every model client. */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>
  tool_call_id?: string
  /** Tool name for `role: 'tool'` messages (required by Gemini, useful elsewhere). */
  name?: string
}

export interface ModelToolCall {
  id: string
  name: string
  /** Raw JSON string as produced by the model ('' when it sent nothing). */
  arguments: string
  /** True when the stream ended before the arguments were complete. Never execute these. */
  truncated?: boolean
}

export interface ModelUsage {
  promptTokens: number
  completionTokens: number
}

export interface ModelRequest {
  messages: ChatMessage[]
  tools?: ToolSchema[]
  signal?: AbortSignal
  onDelta?: (text: string) => void
}

export interface ModelResponse {
  text: string
  toolCalls: ModelToolCall[]
  finishReason?: string
  usage?: ModelUsage
  /** Model id the provider reported answering (may differ from the requested alias). */
  model?: string
}

export interface ModelClient {
  /** Human label, e.g. "LM Studio · qwen/qwen3.5-9b" — shown in status + errors. */
  label: string
  chat(req: ModelRequest): Promise<ModelResponse>
}

/** HTTP statuses worth retrying (rate limit, server hiccup, timeout). */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500
}

export class ModelError extends Error {
  readonly provider: string
  readonly status?: number
  readonly retryable: boolean

  constructor(provider: string, message: string, opts: { status?: number; retryable?: boolean } = {}) {
    super(message)
    this.name = 'ModelError'
    this.provider = provider
    this.status = opts.status
    this.retryable = opts.retryable ?? (opts.status !== undefined ? isRetryableStatus(opts.status) : false)
  }
}

export type ModelProviderId = 'ollama' | 'lmstudio' | 'openrouter' | 'gemini'

export interface ModelClientConfig {
  provider: ModelProviderId
  model: string
  temperature?: number
  /** Root URL for Ollama (default http://127.0.0.1:11434). */
  ollamaUrl?: string
  /** Root URL for LM Studio (default http://127.0.0.1:1234; `/v1` is appended). */
  lmstudioUrl?: string
  /** OpenAI-compatible base for OpenRouter (default https://openrouter.ai/api/v1). */
  openrouterUrl?: string
  timeoutMs?: number
}

/** Secrets read from `<vault>/.flowr/.env` — never logged. */
export type ModelEnv = Record<string, string | undefined>
