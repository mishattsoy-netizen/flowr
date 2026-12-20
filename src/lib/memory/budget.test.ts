import { describe, expect, it } from 'vitest'
import {
  MEMORY_BUDGET_PRESETS,
  clampMemoryBudget,
  clampInt,
  estimateMemoryTokens,
  type MemoryBudgetPreset,
} from './budget'
import { DEFAULT_MEMORY_GROUPS, resolveGroupName, groupIdFor } from './groups'

describe('memory budget presets', () => {
  it('locks the agreed numbers: Low 1k/150, Default 2k/300, High 6k/500, Ultra 20k/1000', () => {
    expect(MEMORY_BUDGET_PRESETS.low).toEqual({ total: 1000, perMemory: 150 })
    expect(MEMORY_BUDGET_PRESETS.default).toEqual({ total: 2000, perMemory: 300 })
    expect(MEMORY_BUDGET_PRESETS.high).toEqual({ total: 6000, perMemory: 500 })
    expect(MEMORY_BUDGET_PRESETS.ultra).toEqual({ total: 20000, perMemory: 1000 })
  })

  it('uses the exact configured value when it fits under the 40% safety limit', () => {
    const b = clampMemoryBudget(20000, 64000, 1000)
    expect(b.effective).toBe(20000)
    expect(b.configured).toBe(20000)
    expect(b.safetyLimit).toBe(25600)
    expect(b.clamped).toBe(false)
    expect(b.coreLimit).toBe(5000)
    expect(b.perMemory).toBe(1000)
    expect(b.contextWindow).toBe(64000)
  })

  it('clamps Ultra on a small 8k window to 3.2k while remembering what the user configured', () => {
    const b = clampMemoryBudget(20000, 8192, 1000)
    expect(b.effective).toBe(3276)
    expect(b.configured).toBe(20000)
    expect(b.clamped).toBe(true)
    expect(b.coreLimit).toBe(819)
  })

  it('clamps Default on a 4k model below 2k', () => {
    const b = clampMemoryBudget(2000, 4096, 300)
    expect(b.effective).toBe(1638)
    expect(b.clamped).toBe(true)
  })

  it('falls back to 8192 for an unknown/invalid window and clamps invalid numbers', () => {
    expect(clampMemoryBudget(2000, 0, 300).contextWindow).toBe(8192)
    expect(clampInt(Number.NaN, 250, 50000)).toBe(250)
    expect(clampMemoryBudget(10, 64000, 1).configured).toBe(250)
    expect(clampMemoryBudget(999999, 1_000_000, 999999).perMemory).toBe(4000)
  })

  it('estimateMemoryTokens stays ~4 chars per token', () => {
    expect(estimateMemoryTokens('a'.repeat(400))).toBe(100)
    expect(estimateMemoryTokens('')).toBe(0)
  })
})

describe('memory groups', () => {
  it('has the locked default groups in order', () => {
    expect(DEFAULT_MEMORY_GROUPS.map((g) => g.name)).toEqual([
      'Personal', 'Preferences', 'Work', 'Design', 'Health', 'Development', 'Other',
    ])
  })
  it('resolves case-insensitive id/name and custom group names', () => {
    expect(resolveGroupName('preferences', [])).toBe('Preferences')
    expect(resolveGroupName('design', [])).toBe('Design')
    expect(resolveGroupName('Trading', [])).toBe('Trading')
    expect(resolveGroupName('', [])).toBe('Other')
    expect(resolveGroupName('trading', [{ id: 'trading', name: 'Trading' }])).toBe('Trading')
    expect(groupIdFor('Trading Journal', [])).toBe('trading-journal')
    expect(groupIdFor('Work', [])).toBe('work')
  })
})

// Compile-time sanity: preset names stay constrained.
const p: MemoryBudgetPreset = 'custom'
void p
