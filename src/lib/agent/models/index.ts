import type { ModelClient, ModelClientConfig, ModelEnv } from './types'
import { ModelError } from './types'
import { openaiCompat } from './openaiCompat'
import { ollama } from './ollama'
import { gemini } from './gemini'

const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434'
const DEFAULT_LMSTUDIO_URL = 'http://127.0.0.1:1234'
const DEFAULT_OPENROUTER_URL = 'https://openrouter.ai/api/v1'

export function lmstudioBaseUrl(root: string | undefined): string {
  const cleaned = (root?.trim() || DEFAULT_LMSTUDIO_URL).replace(/\/+$/, '')
  return /\/v1$/i.test(cleaned) ? cleaned : `${cleaned}/v1`
}

export function ollamaBaseUrl(root: string | undefined): string {
  return (root?.trim() || DEFAULT_OLLAMA_URL).replace(/\/+$/, '')
}

/**
 * Pick the model client for the configured provider.
 * Throws ModelError (non-retryable) for configuration problems: missing model,
 * missing API key, unknown provider — so the chat route can show it verbatim.
 */
export function createModelClient(cfg: ModelClientConfig, env: ModelEnv): ModelClient {
  const provider = cfg.provider
  const model = cfg.model?.trim()
  if (!model) {
    throw new ModelError(provider, 'No model is selected — choose one in Settings → Models.', { retryable: false })
  }
  switch (provider) {
    case 'ollama':
      return ollama({
        baseUrl: ollamaBaseUrl(cfg.ollamaUrl),
        model,
        temperature: cfg.temperature,
        timeoutMs: cfg.timeoutMs,
      })
    case 'lmstudio':
      return openaiCompat({
        provider: 'lmstudio',
        baseUrl: lmstudioBaseUrl(cfg.lmstudioUrl),
        model,
        temperature: cfg.temperature,
        timeoutMs: cfg.timeoutMs,
        label: `LM Studio · ${model}`,
      })
    case 'openrouter': {
      const apiKey = env.OPENROUTER_API_KEY?.trim()
      if (!apiKey) {
        throw new ModelError('openrouter', 'OPENROUTER_API_KEY is not set — add it in Settings → Providers.', { retryable: false })
      }
      return openaiCompat({
        provider: 'openrouter',
        baseUrl: (cfg.openrouterUrl?.trim() || DEFAULT_OPENROUTER_URL).replace(/\/+$/, ''),
        apiKey,
        model,
        temperature: cfg.temperature,
        timeoutMs: cfg.timeoutMs,
        includeUsage: true,
        headers: {
          'HTTP-Referer': 'https://github.com/mishattsoy-netizen/flowr',
          'X-Title': 'Flowr',
        },
        label: `OpenRouter · ${model}`,
      })
    }
    case 'gemini': {
      const apiKey = env.GEMINI_API_KEY?.trim()
      if (!apiKey) {
        throw new ModelError('gemini', 'GEMINI_API_KEY is not set — add it in Settings → Providers.', { retryable: false })
      }
      return gemini({ apiKey, model, temperature: cfg.temperature, timeoutMs: cfg.timeoutMs })
    }
    default:
      throw new ModelError(String(provider), `Unknown model provider "${String(provider)}".`, { retryable: false })
  }
}

export { ModelError, isRetryableStatus } from './types'
export type {
  ChatMessage,
  ModelAttachment,
  ModelClient,
  ModelClientConfig,
  ModelEnv,
  ModelProviderId,
  ModelRequest,
  ModelResponse,
  ModelToolCall,
  ModelUsage,
} from './types'
export { openaiCompat } from './openaiCompat'
export { ollama } from './ollama'
export { gemini } from './gemini'
