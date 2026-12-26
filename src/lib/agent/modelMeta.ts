import type { FlowrConfig } from '@/lib/vault/schemas'
import { reasoningCapability, type OpenRouterModelReasoning, type ReasoningCapability } from './capabilities'
import { capabilityOverrideFor, getModelCapabilities, type CapabilityOverride } from './modelCapabilities'

export interface ModelPricing {
  /** USD per 1M input tokens. */
  inputPerMillion: number
  /** USD per 1M output tokens. */
  outputPerMillion: number
}

export interface ModelMeta {
  /** Input modalities (text, image, audio, video, pdf, file). */
  input: string[]
  /** Output modalities (text, image, audio, embedding). */
  output: string[]
  tools: boolean
  reasoning: boolean
  /** True only when the model accepts text input and returns text output and is a chat model. */
  chat: boolean
  /** USD per 1M tokens when the provider exposes pricing; absent / null = unknown. */
  pricing?: ModelPricing | null
  /** Provider-reported context window in tokens. */
  contextWindow?: number
  /** Reasoning/effort capability (levels, default, toggle) for the composer + settings. */
  reasoningMeta?: ReasoningCapability
}

/** Parse OpenRouter's per-token `pricing` object into USD per 1M tokens. */
export function parseOpenRouterPricing(pricing: unknown): ModelPricing | null {
  if (!pricing || typeof pricing !== 'object') return null
  const row = pricing as Record<string, unknown>
  const toNum = (v: unknown): number | null => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null
    if (typeof v !== 'string') return null
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  const prompt = toNum(row.prompt)
  const completion = toNum(row.completion)
  // OpenRouter uses -1 for variable / router pricing; treat as unknown.
  if (prompt === null || completion === null || prompt < 0 || completion < 0) return null
  const round = (n: number) => Math.round(n * 1_000_000 * 1_000_000) / 1_000_000
  return { inputPerMillion: round(prompt), outputPerMillion: round(completion) }
}

const DEFAULT_GEMINI_IMAGE = /^gemini-(1\.5|2|3|4|pro|flash|ultra|helium|carbon|argon|neon|hydrogen|omni)/i

function applyOverride(meta: ModelMeta, override: CapabilityOverride | undefined): ModelMeta {
  if (!override) return meta
  const next: ModelMeta = { ...meta, input: [...meta.input], output: [...meta.output] }
  const add = (m: string) => {
    if (!next.input.includes(m)) next.input.push(m)
  }
  const remove = (m: string) => {
    next.input = next.input.filter((x) => x !== m)
  }
  for (const [flag, mod] of [
    ['vision', 'image'],
    ['pdf', 'pdf'],
    ['video', 'video'],
    ['audio', 'audio'],
  ] as const) {
    const v = override[flag]
    if (v === true) add(mod)
    else if (v === false) remove(mod)
  }
  if (typeof override.tools === 'boolean') next.tools = override.tools
  next.chat = isChatMeta(next)
  return next
}

function isChatMeta(m: ModelMeta): boolean {
  return m.chat && m.input.includes('text') && m.output.includes('text')
}

/** Heuristic metadata for Google Gemini models (the provider does not expose modalities per model). */
export function geminiModelMeta(model: string, override?: CapabilityOverride): ModelMeta {
  const id = model.toLowerCase().replace(/^models\//, '')
  const transcribe = /transcribe|speech-to-text|stt/.test(id)
  const audioOut = /^lyria|tts|audio-preview/.test(id)
  const imageOut = /imagen|image|banana/.test(id)
  const embedding = /embedding|embed/.test(id)
  const nonChat = transcribe || audioOut || imageOut || embedding || /robotics|computer-use|deep-research/.test(id)
  const input = ['text']
  const output = ['text']
  if (transcribe) input.push('audio')
  if (embedding) output.splice(0, output.length, 'embedding')
  else if (audioOut) output.splice(0, output.length, 'audio')
  else if (imageOut) output.splice(0, output.length, 'image')
  if (!nonChat && (DEFAULT_GEMINI_IMAGE.test(id) || /^gemma-/.test(id))) {
    if (DEFAULT_GEMINI_IMAGE.test(id)) input.push('image', 'audio', 'video', 'pdf')
  }
  const reasoningMeta = reasoningCapability({ provider: 'gemini', model: id })
  const meta: ModelMeta = {
    input: [...new Set(input)],
    output,
    tools: !nonChat && /^(gemini|gemma)/.test(id) && !/^gemma-/.test(id),
    reasoning: reasoningMeta.supported,
    chat: !nonChat && input.includes('text') && output.includes('text'),
    ...(/^gemini-(1\.5|2|3|4)/.test(id) ? { contextWindow: 1_048_576 } : {}),
    reasoningMeta,
  }
  return applyOverride(meta, override)
}

function openRouterMetaFromRow(row: Record<string, unknown>): ModelMeta {
  const arch = (row.architecture ?? {}) as Record<string, unknown>
  const input = Array.isArray(arch.input_modalities)
    ? (arch.input_modalities as unknown[]).filter((x): x is string => typeof x === 'string').map((x) => x.toLowerCase())
    : typeof arch.modality === 'string'
      ? arch.modality.split('->')[0].split('+').map((s) => s.trim().toLowerCase()).filter(Boolean)
      : ['text']
  const output = Array.isArray(arch.output_modalities)
    ? (arch.output_modalities as unknown[]).filter((x): x is string => typeof x === 'string').map((x) => x.toLowerCase())
    : typeof arch.modality === 'string'
      ? arch.modality.split('->')[1]?.split('+').map((s) => s.trim().toLowerCase()).filter(Boolean) ?? ['text']
      : ['text']
  const params = Array.isArray(row.supported_parameters)
    ? (row.supported_parameters as unknown[]).filter((x): x is string => typeof x === 'string')
    : []
  const tools = params.includes('tools') || params.includes('tool_choice')
  const reasoning = params.includes('reasoning') || params.includes('include_reasoning') || !!row.reasoning
  const inputClean = [...new Set(input.map((m) => (m === 'file' ? 'pdf' : m)))]
  const outputClean = [...new Set(output)]
  const pricing = parseOpenRouterPricing(row.pricing)
  const ctxRaw = typeof row.context_length === 'number' ? row.context_length : typeof (row.top_provider as Record<string, unknown> | undefined)?.context_length === 'number' ? ((row.top_provider as Record<string, unknown>).context_length as number) : null
  const contextWindow = ctxRaw && ctxRaw >= 1000 && ctxRaw <= 20_000_000 ? Math.round(ctxRaw) : undefined
  const reasoningMeta = reasoningCapability(
    { provider: 'openrouter', model: typeof row.id === 'string' ? row.id : '' },
    (row.reasoning && typeof row.reasoning === 'object' ? row.reasoning : null) as OpenRouterModelReasoning | null,
  )
  const meta: ModelMeta = {
    input: inputClean.length ? inputClean : ['text'],
    output: outputClean.length ? outputClean : ['text'],
    tools,
    reasoning,
    chat: inputClean.includes('text') && outputClean.includes('text'),
    ...(pricing ? { pricing } : {}),
    ...(contextWindow ? { contextWindow } : {}),
    reasoningMeta,
  }
  return meta
}

/** Pure fallback when OpenRouter metadata isn't available (offline / request failed). */
export function fallbackModelMeta(provider: string, model: string, override?: CapabilityOverride): ModelMeta {
  const id = model.toLowerCase()
  if (provider === 'gemini') return geminiModelMeta(model, override)
  const embedding = /embed|embedding/.test(id)
  const audioOut = /(^|[-_/])(tts|speech|audio-preview)/.test(id)
  const imageOut = /dall-e|image|flux|stable-diffusion/.test(id) && !/vision/.test(id)
  const output = embedding ? ['embedding'] : audioOut ? ['audio'] : imageOut ? ['image'] : ['text']
  const fbCap = reasoningCapability({ provider, model })
  const meta: ModelMeta = {
    input: ['text'],
    output,
    tools: !embedding && !audioOut && !imageOut,
    reasoning: /deepseek-r1|qwq|thinking|reasoner|o1|o3|r1/.test(id) || fbCap.supported,
    chat: !embedding && !audioOut && !imageOut,
    reasoningMeta: fbCap,
  }
  return applyOverride(meta, override)
}

async function fetchOpenRouterRows(): Promise<Record<string, unknown>[]> {
  try {
    const res = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(5000) })
    if (!res.ok) return []
    const j = (await res.json()) as { data?: unknown }
    return Array.isArray(j.data) ? (j.data as Record<string, unknown>[]) : []
  } catch {
    return []
  }
}

export interface ModelMetaInputs {
  local: {
    ollama: { models?: string[] }
    lmstudio: { models?: string[] }
  }
  cloud: { openrouter?: string[]; gemini?: string[] }
}

/** Build a `provider:model` → ModelMeta map for every listed model (used by settings pills + chat picker). */
export async function buildModelMeta(cfg: Pick<FlowrConfig, 'local' | 'model_capabilities'>, inputs: ModelMetaInputs): Promise<Record<string, ModelMeta>> {
  const out: Record<string, ModelMeta> = {}
  const override = (provider: string, model: string) => capabilityOverrideFor(cfg, provider, model)

  for (const model of inputs.cloud.gemini ?? []) {
    out[`gemini:${model}`] = geminiModelMeta(model, override('gemini', model))
  }

  const orModels = inputs.cloud.openrouter ?? []
  if (orModels.length) {
    const rows = await fetchOpenRouterRows()
    const byId = new Map<string, Record<string, unknown>>()
    for (const r of rows) if (typeof r.id === 'string') byId.set(r.id, r)
    for (const model of orModels) {
      const row = byId.get(model)
      const base = row ? openRouterMetaFromRow(row) : fallbackModelMeta('openrouter', model)
      out[`openrouter:${model}`] = applyOverride(base, override('openrouter', model))
    }
  }

  const locals: Array<['ollama' | 'lmstudio', string[]]> = [
    ['ollama', inputs.local.ollama.models ?? []],
    ['lmstudio', inputs.local.lmstudio.models ?? []],
  ]
  for (const [provider, models] of locals) {
    for (const model of models) {
      const ov = override(provider, model)
      let caps
      try {
        caps = await getModelCapabilities(provider, model, cfg)
      } catch {
        caps = null
      }
      const id = model.toLowerCase()
      const embedding = /embed|embedding/.test(id) || /nomic-embed|text-embedding/.test(id)
      const input = ['text']
      if (caps?.vision || ov?.vision) input.push('image')
      if (caps?.pdf || ov?.pdf) input.push('pdf')
      if (caps?.video || ov?.video) input.push('video')
      if (caps?.audio || ov?.audio) input.push('audio')
      const output = embedding ? ['embedding'] : ['text']
      const tools = typeof caps?.tools === 'boolean' ? caps.tools : /tool/i.test(id)
      const reasoning = reasoningCapability({ provider, model }).supported
      const base: ModelMeta = {
        input: [...new Set(input)],
        output,
        tools,
        reasoning,
        chat: !embedding && input.includes('text') && output.includes('text'),
        // Local models run on the user's machine: no per-token cost.
        pricing: { inputPerMillion: 0, outputPerMillion: 0 },
      }
      out[`${provider}:${model}`] = applyOverride(base, ov)
    }
  }
  return out
}
