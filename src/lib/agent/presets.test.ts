import { describe, it, expect } from 'vitest'
import {
  PRESETS,
  PRESET_META,
  PRESET_IDS,
  normalizePreset,
  resolvePresetConfig,
  effectivePresetConfig,
  requestCapabilityTool,
  parseCapabilityRequest,
  type AgentPresetConfig,
} from './presets'
import { builtinTools } from './tools'
import type { VaultRepo } from '@/lib/vault/repo'

const fakeRepo = {} as unknown as VaultRepo
const webDeps = { repo: fakeRepo, web: { config: {} as never, env: {} } }

describe('agent presets — bundles', () => {
  it('exposes Light / Default / Max with the documented knobs', () => {
    const l: AgentPresetConfig = PRESETS.light
    expect(l.maxHops).toBe(15)
    expect(l.parallelWorkers).toBe(2)
    expect(l.toolTimeoutMs).toBe(20_000)
    expect(l.resultCapChars).toBe(12_000)
    expect(l.pruneAt).toBe(0.6)
    expect(l.autoCompressAt).toBe(0.75)
    expect(l.retries).toBe(1)
    expect(l.failover).toBe('off')
    expect(l.jsonRepair).toBe(false)
    expect(l.reasoningReplay).toBe(false)
    expect(l.guardrails).toBe('strict')

    const d = PRESETS.default
    expect(d.maxHops).toBe(50)
    expect(d.parallelWorkers).toBe(4)
    expect(d.toolTimeoutMs).toBe(30_000)
    expect(d.resultCapChars).toBe(20_000)
    expect(d.pruneAt).toBe(0.7)
    expect(d.autoCompressAt).toBe(0.9)
    expect(d.retries).toBe(2)
    expect(d.failover).toBe('one')
    expect(d.jsonRepair).toBe(true)
    expect(d.reasoningReplay).toBe(false)
    expect(d.guardrails).toBe('lite')

    const m = PRESETS.max
    expect(m.maxHops).toBe(0)
    expect(m.parallelWorkers).toBe(8)
    expect(m.toolTimeoutMs).toBe(120_000)
    expect(m.resultCapChars).toBe(100_000)
    expect(m.pruneAt).toBe(0.8)
    expect(m.autoCompressAt).toBe(0.85)
    expect(m.retries).toBe(2)
    expect(m.failover).toBe('chain')
    expect(m.jsonRepair).toBe(true)
    expect(m.reasoningReplay).toBe(true)
    expect(m.guardrails).toBe('full')
  })

  it('capabilities differ per preset', () => {
    expect(PRESETS.light.capabilities).toMatchObject({
      web: true, skills: true, shell: false, mcp: false, plugins: false, routines: false, delegation: false,
    })
    expect(PRESETS.default.capabilities).toMatchObject({
      web: true, skills: true, shell: true, mcp: true, plugins: false, routines: false, delegation: false,
    })
    expect(PRESETS.max.capabilities).toMatchObject({
      web: true, skills: true, shell: true, mcp: true, plugins: true, routines: true, delegation: true,
    })
  })

  it('metadata exists for every preset', () => {
    for (const id of PRESET_IDS) {
      expect(PRESET_META[id].label.length).toBeGreaterThan(0)
      expect(PRESET_META[id].description.length).toBeGreaterThan(0)
    }
  })
})

describe('resolvePresetConfig — overrides', () => {
  it('unknown or missing presets fall back to Default', () => {
    expect(normalizePreset('nope')).toBe('default')
    expect(normalizePreset(undefined)).toBe('default')
    expect(normalizePreset('max')).toBe('max')
    expect(resolvePresetConfig('weird').maxHops).toBe(PRESETS.default.maxHops)
  })

  it('merges overrides and capabilities; ignores unknown keys / bad values', () => {
    const c = resolvePresetConfig('light', {
      max_hops: 25,
      parallelWorkers: 3,
      auto_compress_at: 0.8,
      failover: 'one',
      json_repair: true,
      guardrails: 'lite',
      capabilities: { shell: true, bogus: true },
      nonsense: 42,
      pruneAt: 7,
    })
    expect(c.maxHops).toBe(25)
    expect(c.parallelWorkers).toBe(3)
    expect(c.autoCompressAt).toBe(0.8)
    expect(c.failover).toBe('one')
    expect(c.jsonRepair).toBe(true)
    expect(c.guardrails).toBe('lite')
    expect(c.capabilities.shell).toBe(true)
    expect(c.capabilities.mcp).toBe(false)
    // invalid pruneAt (not 0–1) is ignored
    expect(c.pruneAt).toBe(0.6)
    expect((c as unknown as Record<string, unknown>).nonsense).toBeUndefined()
  })

  it('failover "off" never switches models', () => {
    expect(resolvePresetConfig('light').failover).toBe('off')
    expect(resolvePresetConfig('light', { failover: 'bogus' }).failover).toBe('off')
  })

  it('effectivePresetConfig applies preset, overrides and flowr.yaml auto_compress_at', () => {
    const c = effectivePresetConfig({ preset: 'max', overrides: { max_hops: 12 }, auto_compress_at: 0.88 })
    expect(c.maxHops).toBe(12)
    expect(c.parallelWorkers).toBe(8)
    expect(c.autoCompressAt).toBe(0.88)
    const d = effectivePresetConfig({ preset: 'bogus' })
    expect(d.maxHops).toBe(PRESETS.default.maxHops)
  })
})

describe('capability gating — tools', () => {
  const names = (preset: AgentPresetConfig) =>
    builtinTools({ ...webDeps, preset }).map((t) => t.name)

  it('Light registers web tools and request_capability, no shell/plugins/MCP tools', () => {
    const list = names(PRESETS.light)
    expect(list).toContain('web_search')
    expect(list).toContain('web_extract')
    expect(list).toContain('request_capability')
    expect(list).toContain('list_content')
    expect(list).not.toContain('run_command')
    // no mcp / plugin / routine / delegation tools exist yet
    const gated = builtinTools({ ...webDeps, preset: PRESETS.light })
    expect(gated.filter((t) => t.capability && !PRESETS.light.capabilities[t.capability])).toHaveLength(0)
  })

  it('Default and Max keep web tools and register the capability requester', () => {
    for (const id of ['default', 'max'] as const) {
      const list = names(PRESETS[id])
      expect(list).toContain('web_search')
      expect(list).toContain('web_extract')
      expect(list).toContain('request_capability')
      expect(list).toContain('run_command')
    }
  })

  it('disabling web capability removes web tools', () => {
    const noWeb = resolvePresetConfig('default', { capabilities: { web: false } })
    const list = names(noWeb)
    expect(list).not.toContain('web_search')
    expect(list).not.toContain('web_extract')
    expect(list).toContain('list_content')
    expect(list).toContain('request_capability')
    expect(list).toContain('run_command')
  })
})

describe('request_capability tool', () => {
  it('returns the switch hint on Light for shell', async () => {
    const out = await requestCapabilityTool(PRESETS.light).execute({ capability: 'shell' }, {})
    const parsed = parseCapabilityRequest(out)
    expect(parsed).not.toBeNull()
    expect(parsed?.capability).toBe('shell')
    expect(parsed?.hint).toContain('Shell commands need the Default or Max agent')
    expect(parsed?.switch).toEqual(['default', 'max'])
  })

  it('returns "already available" on Default / Max when the capability is on', async () => {
    expect(await requestCapabilityTool(PRESETS.default).execute({ capability: 'shell' }, {}))
      .toContain('already available')
    expect(await requestCapabilityTool(PRESETS.max).execute({ capability: 'shell' }, {}))
      .toContain('already available')
    expect(await requestCapabilityTool(PRESETS.max).execute({ capability: 'mcp' }, {}))
      .toContain('already available')
  })

  it('plugins on Default only offer Max', async () => {
    const out = await requestCapabilityTool(PRESETS.default).execute({ capability: 'plugins' }, {})
    const parsed = parseCapabilityRequest(out)
    expect(parsed?.hint).toContain('Plugins need the Max agent')
    expect(parsed?.switch).toEqual(['max'])
  })

  it('rejects unknown capabilities with an error payload', async () => {
    const out = await requestCapabilityTool(PRESETS.light).execute({ capability: 'nope' }, {})
    expect(JSON.parse(out)).toMatchObject({ error: expect.stringContaining('Unknown capability') })
  })

  it('parseCapabilityRequest ignores plain text and malformed JSON', () => {
    expect(parseCapabilityRequest('The capability "shell" is already available in this chat.')).toBeNull()
    expect(parseCapabilityRequest('{bad json')).toBeNull()
    expect(parseCapabilityRequest(null)).toBeNull()
  })
})
