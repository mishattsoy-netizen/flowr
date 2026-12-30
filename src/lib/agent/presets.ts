import type { ToolDef } from './engine'
import type { GuardrailLevel } from './guards'
import type { AgentSessionMode } from './modes'

/**
 * Agent presets — Light · Default · Max (docs/agent-loop.md §11).
 * Presets are bundles of knobs for ONE engine, never three forked loops.
 */

export type AgentPresetId = 'light' | 'default' | 'max'

export type AgentCapability =
  | 'web'
  | 'shell'
  | 'app'
  | 'mcp'
  | 'skills'
  | 'plugins'
  | 'routines'
  | 'delegation'

export type FailoverMode = 'off' | 'one' | 'chain'

export interface AgentPresetConfig {
  /** Model calls per turn; 0 = unlimited. */
  maxHops: number
  /** Concurrent read-only tools. */
  parallelWorkers: number
  toolTimeoutMs: number
  /** In-line tool result cap (chars) before spilling to disk. */
  resultCapChars: number
  /** Start pruning at this share of the context window. */
  pruneAt: number
  /** Compress at this share of the context window. */
  autoCompressAt: number
  retries: number
  failover: FailoverMode
  jsonRepair: boolean
  reasoningReplay: boolean
  guardrails: GuardrailLevel
  capabilities: Record<AgentCapability, boolean>
}

export interface AgentPresetMeta {
  id: AgentPresetId
  label: string
  description: string
  goodFor: string
}

export const PRESET_META: Record<AgentPresetId, AgentPresetMeta> = {
  light: {
    id: 'light',
    label: 'Light',
    description: 'Everyday vault and web work with skills. No shell, plugins or MCP.',
    goodFor: 'Small local models and non-technical vault work.',
  },
  default: {
    id: 'default',
    label: 'Default',
    description: 'Balanced — tools, web and shell with approvals.',
    goodFor: 'Daily driver, small and medium edits.',
  },
  max: {
    id: 'max',
    label: 'Max',
    description: 'Full power: unlimited steps, plugins, routines, subagents.',
    goodFor: 'Heavy coding and long agent runs with the strongest models.',
  },
}

export const PRESET_IDS: AgentPresetId[] = ['light', 'default', 'max']

const CAPS = (over: Partial<Record<AgentCapability, boolean>>): Record<AgentCapability, boolean> => ({
  web: true,
  shell: false,
  app: false,
  skills: true,
  mcp: false,
  plugins: false,
  routines: false,
  delegation: false,
  ...over,
})

export const PRESETS: Record<AgentPresetId, AgentPresetConfig> = {
  light: {
    maxHops: 15,
    parallelWorkers: 2,
    toolTimeoutMs: 20_000,
    resultCapChars: 12_000,
    pruneAt: 0.6,
    autoCompressAt: 0.75,
    retries: 1,
    failover: 'off',
    jsonRepair: false,
    reasoningReplay: false,
    guardrails: 'strict',
    capabilities: CAPS({}),
  },
  default: {
    maxHops: 50,
    parallelWorkers: 4,
    toolTimeoutMs: 30_000,
    resultCapChars: 20_000,
    pruneAt: 0.7,
    autoCompressAt: 0.9,
    retries: 2,
    failover: 'one',
    jsonRepair: true,
    reasoningReplay: false,
    guardrails: 'lite',
    capabilities: CAPS({ shell: true, app: true, mcp: true }),
  },
  max: {
    maxHops: 0,
    parallelWorkers: 8,
    toolTimeoutMs: 120_000,
    resultCapChars: 100_000,
    pruneAt: 0.8,
    autoCompressAt: 0.85,
    retries: 2,
    failover: 'chain',
    jsonRepair: true,
    reasoningReplay: true,
    guardrails: 'full',
    capabilities: CAPS({ shell: true, app: true, mcp: true, plugins: true, routines: true, delegation: true }),
  },
}

/** Unknown / missing preset ids fall back to Default. */
export function normalizePreset(value: unknown): AgentPresetId {
  return value === 'light' || value === 'default' || value === 'max' ? value : 'default'
}

/** Overrides stored in flowr.yaml `agent.overrides` (snake_case keys, camelCase tolerated). */
export type AgentOverrides = Record<string, unknown>

type KnobKey = Exclude<keyof AgentPresetConfig, 'capabilities'>

const KNOB_KEYS: Array<[KnobKey, string[]]> = [
  ['maxHops', ['maxHops', 'max_hops']],
  ['parallelWorkers', ['parallelWorkers', 'parallel_workers']],
  ['toolTimeoutMs', ['toolTimeoutMs', 'tool_timeout_ms']],
  ['resultCapChars', ['resultCapChars', 'result_cap_chars']],
  ['pruneAt', ['pruneAt', 'prune_at']],
  ['autoCompressAt', ['autoCompressAt', 'auto_compress_at']],
  ['retries', ['retries']],
  ['failover', ['failover']],
  ['jsonRepair', ['jsonRepair', 'json_repair']],
  ['reasoningReplay', ['reasoningReplay', 'reasoning_replay']],
  ['guardrails', ['guardrails']],
]

function pick(obj: AgentOverrides, names: string[]): unknown {
  for (const n of names) if (obj[n] !== undefined) return obj[n]
  return undefined
}

/** Merge preset base with `overrides`; unknown keys/values are ignored. */
export function resolvePresetConfig(preset: unknown, overrides?: AgentOverrides | null): AgentPresetConfig {
  const base = PRESETS[normalizePreset(preset)]
  const cfg: AgentPresetConfig = {
    ...base,
    capabilities: { ...base.capabilities },
  }
  if (!overrides || typeof overrides !== 'object') return cfg
  const o = overrides as AgentOverrides

  for (const [key, names] of KNOB_KEYS) {
    const v = pick(o, names)
    if (v === undefined) continue
    if (key === 'failover') {
      if (v === 'off' || v === 'one' || v === 'chain') cfg.failover = v
    } else if (key === 'guardrails') {
      if (v === 'strict' || v === 'lite' || v === 'full') cfg.guardrails = v
    } else if (key === 'jsonRepair' || key === 'reasoningReplay') {
      if (typeof v === 'boolean') cfg[key] = v
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      if (key === 'pruneAt' || key === 'autoCompressAt') {
        if (v > 0 && v < 1) cfg[key] = v
      } else {
        ;(cfg as unknown as Record<string, number>)[key] = Math.max(0, v)
      }
    }
  }

  const caps = pick(o, ['capabilities'])
  if (caps && typeof caps === 'object' && !Array.isArray(caps)) {
    for (const c of Object.keys(cfg.capabilities) as AgentCapability[]) {
      const v = (caps as Record<string, unknown>)[c]
      if (typeof v === 'boolean') cfg.capabilities[c] = v
    }
  }
  return cfg
}

/** Resolve the effective preset config from the flowr.yaml `agent` section. */
export function effectivePresetConfig(agent: {
  preset?: unknown
  overrides?: unknown
  auto_compress_at?: unknown
}): AgentPresetConfig {
  const cfg = resolvePresetConfig(agent.preset, (agent.overrides ?? null) as AgentOverrides | null)
  if (typeof agent.auto_compress_at === 'number' && Number.isFinite(agent.auto_compress_at)) {
    const v = agent.auto_compress_at
    if (v > 0 && v < 1) cfg.autoCompressAt = v
  }
  return cfg
}

// ── Capability requests (request_capability tool + chat switch card) ───────

export const CAPABILITY_INFO: Record<AgentCapability, { label: string; hint: string }> = {
  web: { label: 'Web tools', hint: 'Web tools need the Default or Max agent' },
  shell: { label: 'Shell commands', hint: 'Shell commands need the Default or Max agent' },
  app: { label: 'App & file tools', hint: 'File tools and the split-pane tools need the Default or Max agent' },
  mcp: { label: 'MCP tools', hint: 'MCP tools need the Default or Max agent' },
  skills: { label: 'Skills', hint: 'Skills need the Default or Max agent' },
  plugins: { label: 'Plugins', hint: 'Plugins need the Max agent' },
  routines: { label: 'Routines', hint: 'Routines need the Max agent' },
  delegation: { label: 'Subagents', hint: 'Subagents need the Max agent' },
}

const REQUESTABLE: AgentCapability[] = ['shell', 'mcp', 'plugins', 'routines', 'delegation']

export interface CapabilityRequest {
  capability: AgentCapability
  hint: string
  /** Presets that would enable the capability, in recommended order. */
  switch: AgentPresetId[]
}

/** Parse a `request_capability` tool result (JSON) for the chat switch card. */
export function parseCapabilityRequest(detail: string | null | undefined): CapabilityRequest | null {
  if (!detail || typeof detail !== 'string') return null
  const s = detail.trim()
  if (!s.startsWith('{')) return null
  try {
    const j = JSON.parse(s) as Record<string, unknown>
    const cap = j.capability
    if (typeof cap !== 'string' || !(cap in CAPABILITY_INFO)) return null
    if (typeof j.hint !== 'string') return null
    const sw = Array.isArray(j.switch) ? j.switch.filter((x): x is AgentPresetId => x === 'light' || x === 'default' || x === 'max') : []
    return { capability: cap as AgentCapability, hint: j.hint, switch: sw }
  } catch {
    return null
  }
}

/** Built-in tool present in every preset: asks to switch when a capability is off. */
export function requestCapabilityTool(config: AgentPresetConfig, sessionMode?: AgentSessionMode): ToolDef {
  return {
    name: 'request_capability',
    description:
      'Use this when the user asks for something that needs a capability this agent preset does not have (shell commands, MCP tools, plugins, routines or subagents). It returns a short message explaining which agent preset would enable it — relay that message to the user and stop; never claim the action was done.',
    parameters: {
      type: 'object',
      properties: {
        capability: {
          type: 'string',
          enum: REQUESTABLE,
          description: 'The capability needed: shell, mcp, plugins, routines or delegation.',
        },
      },
      required: ['capability'],
      additionalProperties: false,
    },
    parallelSafe: true,
    execute: async (args) => {
      const raw = typeof args.capability === 'string' ? args.capability : ''
      if (!REQUESTABLE.includes(raw as AgentCapability)) {
        return JSON.stringify({
          error: `Unknown capability "${raw}". Use one of: ${REQUESTABLE.join(', ')}.`,
        })
      }
      const capability = raw as AgentCapability
      if (sessionMode === 'chat' && capability === 'shell') {
        return JSON.stringify({
          capability,
          hint: 'Shell commands are only available in Code sessions — switch to the Code tab for coding work.',
          switch: [],
          message: 'Shell is a Code-session capability — tell the user to open the Code tab for shell commands.',
        })
      }
      if (config.capabilities[capability]) {
        return `The capability "${capability}" is already available in this chat.`
      }
      const info = CAPABILITY_INFO[capability]
      const sw = PRESET_IDS.filter((id) => PRESETS[id].capabilities[capability])
      return JSON.stringify({
        capability,
        hint: info.hint,
        switch: sw,
        message: `${info.hint} — tell the user to switch this chat.`,
      })
    },
  }
}
