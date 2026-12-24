/**
 * Shared agent error taxonomy (Slice 5d.2).
 * Turns provider/network/tool failures into a plain-language card with next steps.
 * Pure module: safe to import on server and client.
 */

export type AgentErrorCode =
  | 'missing_api_key'
  | 'invalid_api_key'
  | 'model_not_found'
  | 'model_no_endpoints'
  | 'local_server_down'
  | 'model_not_loaded'
  | 'rate_limited'
  | 'quota_exceeded'
  | 'context_too_large'
  | 'network_error'
  | 'timeout'
  | 'provider_error'
  | 'busy'
  | 'unknown'

export type AgentErrorActionId =
  | 'retry'
  | 'switch_model'
  | 'open_providers'
  | 'open_models'
  | 'open_usage'
  | 'open_system'
  | 'check_local_server'
  | 'compress'
  | 'new_chat'
  | 'wait'

export interface AgentErrorAction {
  id: AgentErrorActionId
  label: string
  kind?: 'primary' | 'secondary'
  /** Settings tab to open when the action navigates. */
  tab?: string
}

export interface AgentErrorInfo {
  code: AgentErrorCode
  title: string
  /** One-line plain-language cause shown under the title. */
  message: string
  hint?: string
  actions: AgentErrorAction[]
  /** Technical detail (behind "Raw data"), never a secret. */
  details?: string
  retryAfterMs?: number
  provider?: string
  model?: string
  status?: number
}

export interface AgentErrorInput {
  message: string
  status?: number
  provider?: string
  model?: string
  retryAfterMs?: number
}

const PROVIDER_NAMES: Record<string, string> = {
  openrouter: 'OpenRouter',
  gemini: 'Gemini',
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  local: 'local model',
}

function providerName(provider?: string): string {
  if (!provider) return 'Provider'
  const key = provider.toLowerCase()
  return PROVIDER_NAMES[key] ?? provider.charAt(0).toUpperCase() + provider.slice(1)
}

function isLocalProvider(provider?: string, message = ''): boolean {
  const p = (provider ?? '').toLowerCase()
  if (p === 'ollama' || p === 'lmstudio' || p === 'local') return true
  return /localhost|127\.0\.0\.1|:11434|:1234|lm studio|ollama/i.test(message)
}

function retryAfterFrom(message: string, explicit?: number): number | undefined {
  if (typeof explicit === 'number' && explicit > 0) return Math.round(explicit)
  const m = /retry[- ]?after[:\s]+(\d+)\s*(s|sec|seconds)?/i.exec(message)
  if (m) return Number(m[1]) * 1000
  const sec = /(?:try again|wait)\s+(\d+)\s*(?:s|sec|seconds)/i.exec(message)
  if (sec) return Number(sec[1]) * 1000
  return undefined
}

function action(id: AgentErrorActionId, label: string, kind: AgentErrorAction['kind'] = 'secondary'): AgentErrorAction {
  return { id, label, kind, ...(id === 'open_providers' ? { tab: 'providers' } : id === 'open_models' || id === 'check_local_server' || id === 'switch_model' ? { tab: 'models' } : id === 'open_usage' ? { tab: 'usage' } : id === 'open_system' ? { tab: 'system' } : {}) }
}

/**
 * Map a raw failure to the user-facing error card model.
 * Never throws; unknown errors still get a Retry path.
 */
export function classifyAgentError(input: AgentErrorInput): AgentErrorInfo {
  const raw = (input.message ?? '').trim() || 'Something went wrong.'
  const msg = raw.toLowerCase()
  const inferred = /(?:HTTP\s*|status\s*|request failed \()?(\d{3})\)?/i.exec(raw)
  const status =
    input.status ??
    (inferred && Number(inferred[1]) >= 400 && Number(inferred[1]) <= 599 ? Number(inferred[1]) : undefined)
  const local = isLocalProvider(input.provider, raw)
  const pName = providerName(input.provider)
  const retryAfterMs = retryAfterFrom(raw, input.retryAfterMs)
  const base = {
    ...(input.provider ? { provider: input.provider } : {}),
    ...(input.model ? { model: input.model } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    details: raw.length > 600 ? `${raw.slice(0, 600)}…` : raw,
  }

  const keyProblem =
    status === 401 ||
    status === 403 ||
    /api key|api[_-]?key|invalid key|unauthorized|authentication|not authorized|missing.*key|key.*missing|no key/i.test(msg)
  if (keyProblem) {
    const missing = /missing|no .*key|not set|empty/i.test(msg)
    const code: AgentErrorCode = missing ? 'missing_api_key' : 'invalid_api_key'
    return {
      ...base,
      code,
      title: missing ? `${pName} key is missing` : `${pName} key is invalid`,
      message: missing
        ? `Flowr needs an API key for ${pName} before it can answer.`
        : `${pName} rejected the saved API key.`,
      hint: 'Add or replace the key in Settings → Providers, then retry.',
      actions: [action('open_providers', 'Open Providers', 'primary'), action('retry', 'Retry')],
    }
  }

  // Provider lists the model in its public catalogue (so it shows in the picker), but no endpoint
  // serves it for this request — most commonly because the model has no tool-capable endpoints.
  const noToolEndpoint = /no endpoints? found.*tool|support tool use|does not support tool use|tools? (?:are )?not supported/i.test(msg)
  if (noToolEndpoint || /no endpoints? found|no provider (?:found|available)|provider routing/i.test(msg)) {
    const modelLabel = input.model ? `“${input.model}”` : 'This model'
    return {
      ...base,
      code: 'model_no_endpoints',
      title: noToolEndpoint ? 'This model can’t use tools' : 'No active endpoint for this model',
      message: noToolEndpoint
        ? `${pName} lists ${modelLabel} in its catalogue, but none of its endpoints support tool use — Flowr needs tool support to run its agent.`
        : `${pName} lists ${modelLabel} in its catalogue, but no endpoint is currently serving it for this request.`,
      hint: 'Models in the picker come from the provider’s public catalogue, so a listed model can still be unavailable once selected. Pick a model that supports tools.',
      actions: [action('open_models', 'Choose model', 'primary')],
    }
  }

  if (
    status === 404 ||
    /model.*(not found|does not exist|unavailable)|no such model|unknown model|model_not_found|no model is selected|select a model|choose one in settings/i.test(msg)
  ) {
    return {
      ...base,
      code: 'model_not_found',
      title: 'Model not found',
      message: input.model ? `${pName} can’t find “${input.model}”.` : 'The selected model is not available from this provider.',
      hint: local
        ? 'Download/pull the model or pick another one.'
        : 'Models in the picker come from the provider’s catalogue, which can include entries with no active endpoint. Pick another model.',
      actions: [action('open_models', local ? 'Check local server' : 'Choose model', 'primary'), action('retry', 'Retry')],
    }
  }

  if (
    /econnrefused|fetch failed|failed to fetch|connect econnrefused|enotfound|server.*(down|not running|unreachable)|cannot connect|connection refused/i.test(msg) &&
    local
  ) {
    return {
      ...base,
      code: 'local_server_down',
      title: `${pName} isn’t running`,
      message: `Flowr couldn’t reach ${pName}. Start the local server and try again.`,
      hint: input.provider === 'ollama' ? 'Check that Ollama is running on its configured URL.' : 'Check that LM Studio’s local server is running.',
      actions: [action('check_local_server', 'Check local server', 'primary'), action('retry', 'Retry')],
    }
  }

  if (/model.*(loading|not loaded|still loading)|loading model|model is not loaded/i.test(msg)) {
    return {
      ...base,
      code: 'model_not_loaded',
      title: 'Model is still loading',
      message: `${pName} is loading the model for the first time.`,
      hint: 'Large local models can take a minute or more to load.',
      actions: [action('wait', 'Wait and retry', 'primary')],
    }
  }

  if (status === 429 || /rate.?limit|too many requests|429/i.test(msg)) {
    return {
      ...base,
      code: 'rate_limited',
      title: 'Rate limit reached',
      message: retryAfterMs
        ? `The provider asked Flowr to slow down. Try again in about ${Math.ceil(retryAfterMs / 1000)} seconds.`
        : 'The provider is temporarily limiting requests.',
      hint: 'Wait a moment, switch model, or add a fallback model in Settings → Models.',
      actions: [action('retry', 'Retry', 'primary'), action('switch_model', 'Switch model'), action('open_providers', 'Providers')],
    }
  }

  if (/quota|insufficient.*(credit|balance)|billing|credit.*exhaust|usage limit|out of credits|limit reached for billing/i.test(msg)) {
    return {
      ...base,
      code: 'quota_exceeded',
      title: 'Quota exhausted',
      message: `${pName} reports that this account’s quota or credits are used up.`,
      hint: 'Switch to another model/provider or check your plan and billing.',
      actions: [action('switch_model', 'Switch model', 'primary'), action('open_providers', 'Open Providers'), action('open_usage', 'Usage')],
    }
  }

  if (/context.*(length|window|limit)|maximum context|too many tokens|token limit|context_length_exceeded|prompt is too long|request too large/i.test(msg)) {
    return {
      ...base,
      code: 'context_too_large',
      title: 'Conversation is too long',
      message: 'This chat no longer fits in the model’s context window.',
      hint: 'Compress the conversation into a summary, or start a new chat.',
      actions: [action('compress', 'Compress conversation', 'primary'), action('new_chat', 'New chat')],
    }
  }

  if (status === 408 || /timeout|timed out|taking longer than usual|aborted by timeout/i.test(msg)) {
    return {
      ...base,
      code: 'timeout',
      title: 'The model took too long',
      message: 'No answer arrived in time.',
      hint: 'Retry — local models can be slow on the first token.',
      actions: [action('retry', 'Retry', 'primary'), action('switch_model', 'Switch model')],
    }
  }

  if (
    /fetch failed|network|enotfound|econnreset|econnaborted|socket|offline|internet|failed to fetch|connection.*(closed|reset|lost)|upstream connect/i.test(msg) ||
    (status !== undefined && status >= 500)
  ) {
    const server = status !== undefined && status >= 500
    return {
      ...base,
      code: server ? 'provider_error' : 'network_error',
      title: server ? `${pName} had a server problem` : 'Connection dropped',
      message: server
        ? `${pName} returned an error while answering.`
        : 'Flowr couldn’t reach the provider. Check your connection and try again.',
      hint: server ? 'Retry, or switch to another model.' : 'Your vault still works offline — retry when you’re back online.',
      actions: [action('retry', 'Retry', 'primary'), ...(server ? [action('switch_model', 'Switch model')] : [])],
    }
  }

  if (/busy|already running|waiting for the active/i.test(msg)) {
    return {
      ...base,
      code: 'busy',
      title: 'A reply is already running',
      message: 'This chat already has an active turn.',
      hint: 'Stop the current reply or wait for it to finish.',
      actions: [action('retry', 'Retry', 'primary')],
    }
  }

  return {
    ...base,
    code: 'unknown',
    title: 'Something went wrong',
    message: raw,
    hint: 'Retry the message. If it keeps failing, open the technical details.',
    actions: [action('retry', 'Retry', 'primary'), action('open_system', 'System')],
  }
}

/** SSE/JSON error envelope shared by chat routes (keeps `error` for older clients). */
export interface AgentErrorEnvelope extends AgentErrorInfo {
  error: string
}

export function toErrorEnvelope(info: AgentErrorInfo): AgentErrorEnvelope {
  // `error` keeps the raw provider cause for older clients/logs; the card reads title/message/actions.
  return { ...info, error: info.details ?? info.message }
}

/** Normalize an unknown error frame (older server or fetch failure) into the card model. */
export function normalizeErrorInfo(
  frame: Partial<AgentErrorEnvelope> | { error?: unknown } | null | undefined,
  fallback?: { message?: string; provider?: string; model?: string },
): AgentErrorInfo {
  if (frame && typeof frame === 'object' && typeof (frame as AgentErrorInfo).code === 'string' && Array.isArray((frame as AgentErrorInfo).actions)) {
    const f = frame as Partial<AgentErrorEnvelope>
    return {
      code: (f.code as AgentErrorCode) ?? 'unknown',
      title: typeof f.title === 'string' ? f.title : 'Something went wrong',
      message: typeof f.message === 'string' ? f.message : typeof f.error === 'string' ? f.error : 'Something went wrong.',
      ...(typeof f.hint === 'string' ? { hint: f.hint } : {}),
      actions: f.actions as AgentErrorAction[],
      ...(typeof f.details === 'string' ? { details: f.details } : {}),
      ...(typeof f.retryAfterMs === 'number' ? { retryAfterMs: f.retryAfterMs } : {}),
      ...(typeof f.provider === 'string' ? { provider: f.provider } : {}),
      ...(typeof f.model === 'string' ? { model: f.model } : {}),
      ...(typeof f.status === 'number' ? { status: f.status } : {}),
    }
  }
  const message =
    frame && typeof frame === 'object' && typeof (frame as { error?: unknown }).error === 'string'
      ? ((frame as { error: string }).error)
      : fallback?.message ?? 'Something went wrong.'
  return classifyAgentError({ message, provider: fallback?.provider, model: fallback?.model })
}
