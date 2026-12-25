import type { ToolSchema } from '../engine'
import type { AttachmentMeta } from '@/lib/attachments/types'

/** Multimodal attachment passed to a model adapter (bytes stay in memory for this turn only). */
export interface ModelAttachment {
  kind: 'image' | 'video' | 'pdf';
  mime: string;
  data: Buffer;
  name?: string;
}

/** OpenAI-style chat message used between the loop and every model client. */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  /** Image/video/PDF parts on a user message (current turn or rehydrated history). Never persisted in transcripts. */
  attachments?: ModelAttachment[]
  /** History-only attachment metadata from the transcript; hydrated into parts/text before the model call. */
  historyAttachments?: AttachmentMeta[]
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: { name: string; arguments: string }
    /** Opaque provider token for this call (Gemini thoughtSignature) — echo it back unchanged. */
    signature?: string
  }>
  tool_call_id?: string
  /** Tool name for `role: 'tool'` messages (required by Gemini, useful elsewhere). */
  name?: string
  /** Opaque provider token for the assistant text part (Gemini thoughtSignature). */
  signature?: string
}

export interface ModelToolCall {
  id: string
  name: string
  /** Raw JSON string as produced by the model ('' when it sent nothing). */
  arguments: string
  /** True when the stream ended before the arguments were complete. Never execute these. */
  truncated?: boolean
  /** Opaque provider token attached to this call (Gemini thoughtSignature). */
  signature?: string
}

export interface ModelUsage {
  promptTokens: number
  completionTokens: number
  /** Part of promptTokens served from the provider's prompt cache (cheap reuse, not fresh work). */
  cachedPromptTokens?: number
}

/** Reasoning effort levels (superset of what providers accept; mapped per provider). */
export type EffortLevel = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export const EFFORT_LEVELS: readonly EffortLevel[] = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max']
export const EFFORT_LABELS: Record<EffortLevel, string> = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra High',
  max: 'Max',
}
export function isEffortLevel(v: unknown): v is EffortLevel {
  return typeof v === 'string' && (EFFORT_LEVELS as readonly string[]).includes(v)
}

export interface ModelRequest {
  messages: ChatMessage[]
  tools?: ToolSchema[]
  signal?: AbortSignal
  onDelta?: (text: string) => void
  /** Reasoning effort for models that accept it (undefined = model default). */
  effort?: EffortLevel | null
  /** Thinking on/off for reasoning models (undefined = model default). */
  thinking?: boolean
  /** Streaming reasoning text, when the provider returns it separately. */
  onReasoning?: (text: string) => void
  /** Real local progress: fraction 0..1 of prompt processing (llama-server `return_progress`). */
  onProgress?: (fraction: number, phase?: 'load' | 'prompt') => void
  /** Fires as soon as the model starts emitting a tool call (name known), before arguments finish. */
  onToolCall?: (name: string) => void
}

export interface ModelResponse {
  text: string
  /** Full reasoning text when the provider streamed it separately (for transcripts/debugging). */
  reasoning?: string
  toolCalls: ModelToolCall[]
  finishReason?: string
  usage?: ModelUsage
  /** Model id the provider reported answering (may differ from the requested alias). */
  model?: string
  /** Opaque provider token for the assistant text part (Gemini thoughtSignature). */
  signature?: string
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
