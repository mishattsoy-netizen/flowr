import { EFFORT_LEVELS, EFFORT_LABELS, type EffortLevel } from './models/types'

/**
 * Which reasoning controls a model gets (task 5.9b).
 * Rules come from provider docs:
 *  - OpenRouter: `GET /api/v1/models` → `reasoning { supported_efforts, default_effort,
 *    default_enabled, mandatory }`; `supported_efforts: null` = all gateway levels,
 *    omitted = no effort selection (toggle only), missing `reasoning` object = not a reasoning model.
 *  - Ollama: `think` accepts boolean or low | medium | high | max for thinking models.
 *  - Gemini: 2.5 → thinkingBudget (0 = off); 3/4 → thinkingLevel minimal..high (cannot be disabled).
 *  - LM Studio: the chat-completions API ignores effort, so no controls are shown.
 */

export interface OpenRouterModelReasoning {
  supported_efforts?: string[] | null
  default_effort?: string | null
  default_enabled?: boolean
  mandatory?: boolean
  supports_max_tokens?: boolean
}

export interface ReasoningCapability {
  supported: boolean
  /** Effort levels offered, low → high. Empty = toggle only (no levels). */
  levels: EffortLevel[]
  /** Provider-reported default level (if any). */
  defaultLevel: EffortLevel | null
  /** Level to pre-select when the user turns thinking on ("Recommended"). */
  recommendedLevel: EffortLevel | null
  /** False = the model cannot turn reasoning off (send the lowest level instead). */
  canDisable: boolean
  defaultEnabled: boolean
  toggleOnly: boolean
}

export const NO_REASONING: ReasoningCapability = {
  supported: false,
  levels: [],
  defaultLevel: null,
  recommendedLevel: null,
  canDisable: true,
  defaultEnabled: false,
  toggleOnly: false,
}

const OLLAMA_THINKING_RE = /(qwen3|qwen4|deepseek-r1|qwq|gpt-oss|magistral|phi4-reasoning|reasoning)/i

function midLevel(levels: EffortLevel[]): EffortLevel | null {
  if (!levels.length) return null
  if (levels.includes('medium')) return 'medium'
  return levels[Math.floor((levels.length - 1) / 2)] ?? null
}

/** Pick the OpenRouter `reasoning` metadata object for a model id from the /models list. */
export function openRouterMetaFromModels(
  models: Array<{ id?: unknown; reasoning?: unknown }>,
  modelId: string,
): OpenRouterModelReasoning | null {
  const want = modelId.trim().toLowerCase()
  for (const m of models) {
    if (typeof m.id !== 'string') continue
    if (m.id.toLowerCase() !== want) continue
    if (!m.reasoning || typeof m.reasoning !== 'object') return null
    return m.reasoning as OpenRouterModelReasoning
  }
  return null
}

export function reasoningCapability(
  model: { provider: string; model: string },
  meta?: OpenRouterModelReasoning | null,
): ReasoningCapability {
  const rawId = (model.model || '').trim().toLowerCase().replace(/^models\//, '')
  if (!rawId) return NO_REASONING

  switch (model.provider) {
    case 'openrouter': {
      if (!meta || typeof meta !== 'object') return NO_REASONING
      let levels: EffortLevel[]
      if (meta.supported_efforts === null) levels = [...EFFORT_LEVELS]
      else if (Array.isArray(meta.supported_efforts)) {
        const allowed = meta.supported_efforts.map((s) => String(s).toLowerCase())
        levels = EFFORT_LEVELS.filter((l) => allowed.includes(l))
      } else levels = []
      const defaultRaw = typeof meta.default_effort === 'string' ? meta.default_effort.toLowerCase() : null
      const defaultLevel = defaultRaw && (EFFORT_LEVELS as readonly string[]).includes(defaultRaw) ? (defaultRaw as EffortLevel) : null
      const defaultEnabled = typeof meta.default_enabled === 'boolean' ? meta.default_enabled : defaultRaw !== 'none'
      return {
        supported: true,
        levels,
        defaultLevel,
        recommendedLevel: defaultLevel ?? midLevel(levels),
        canDisable: meta.mandatory !== true,
        defaultEnabled,
        toggleOnly: levels.length === 0,
      }
    }
    case 'ollama': {
      if (!OLLAMA_THINKING_RE.test(rawId)) return NO_REASONING
      return {
        supported: true,
        levels: ['low', 'medium', 'high'],
        defaultLevel: null,
        recommendedLevel: 'medium',
        canDisable: true,
        defaultEnabled: true,
        toggleOnly: false,
      }
    }
    case 'gemini': {
      if (/^gemini-2\.5/.test(rawId)) {
        return {
          supported: true,
          levels: [],
          defaultLevel: null,
          recommendedLevel: null,
          canDisable: true,
          defaultEnabled: true,
          toggleOnly: true,
        }
      }
      if (/^gemini-(3|4)/.test(rawId)) {
        return {
          supported: true,
          levels: ['minimal', 'low', 'medium', 'high'],
          defaultLevel: null,
          recommendedLevel: 'medium',
          canDisable: false,
          defaultEnabled: true,
          toggleOnly: false,
        }
      }
      return NO_REASONING
    }
    // LM Studio ignores reasoning_effort via the API (lmstudio-bug-tracker #988, #1250).
    default:
      return NO_REASONING
  }
}

export function effortLabel(level: EffortLevel): string {
  return EFFORT_LABELS[level]
}
