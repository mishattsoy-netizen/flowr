/**
 * Memory budget presets + auto safety clamp (pure, shared by server and UI).
 * effective_total = min(configured, floor(0.40 × model context window)).
 */

export type MemoryBudgetPreset = 'low' | 'default' | 'high' | 'ultra' | 'custom';

export interface MemoryBudgetPresetSpec {
  total: number;
  perMemory: number;
}

export const MEMORY_BUDGET_PRESETS: Record<Exclude<MemoryBudgetPreset, 'custom'>, MemoryBudgetPresetSpec> = {
  low: { total: 1000, perMemory: 150 },
  default: { total: 2000, perMemory: 300 },
  high: { total: 6000, perMemory: 500 },
  ultra: { total: 20000, perMemory: 1000 },
};

export const MEMORY_BUDGET_PRESET_LABELS: Array<{ value: MemoryBudgetPreset; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'default', label: 'Default' },
  { value: 'high', label: 'High' },
  { value: 'ultra', label: 'Ultra' },
  { value: 'custom', label: 'Custom' },
];

export const MEMORY_TOKEN_RANGE = { min: 250, max: 50000 } as const;
export const MEMORY_PER_MEMORY_RANGE = { min: 50, max: 4000 } as const;
export const MEMORY_SAFETY_SHARE = 0.4;
export const MEMORY_CORE_SHARE = 0.25;

export function memoryPresetValues(preset: MemoryBudgetPreset): MemoryBudgetPresetSpec | null {
  if (preset === 'custom') return null;
  return MEMORY_BUDGET_PRESETS[preset];
}

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export interface EffectiveMemoryBudget {
  /** The number the user configured in flowr.yaml. */
  configured: number;
  /** After the auto safety clamp: what the prompt builder may actually use. */
  effective: number;
  /** 40% of the model context window. */
  safetyLimit: number;
  clamped: boolean;
  /** Always-on core profile allowance (25% of effective). */
  coreLimit: number;
  perMemory: number;
  contextWindow: number;
}

export function clampMemoryBudget(configured: number, contextWindow: number, perMemory: number): EffectiveMemoryBudget {
  const safeConfigured = clampInt(configured, MEMORY_TOKEN_RANGE.min, MEMORY_TOKEN_RANGE.max);
  const window = Number.isFinite(contextWindow) && contextWindow > 0 ? Math.floor(contextWindow) : 8192;
  const safetyLimit = Math.floor(window * MEMORY_SAFETY_SHARE);
  const effective = Math.max(0, Math.min(safeConfigured, safetyLimit));
  return {
    configured: safeConfigured,
    effective,
    safetyLimit,
    clamped: effective < safeConfigured,
    coreLimit: Math.floor(effective * MEMORY_CORE_SHARE),
    perMemory: clampInt(perMemory, MEMORY_PER_MEMORY_RANGE.min, MEMORY_PER_MEMORY_RANGE.max),
    contextWindow: window,
  };
}

/** ~4 chars per token — matches src/lib/agent/context.ts CHARS_PER_TOKEN. */
export function estimateMemoryTokens(text: string): number {
  return Math.ceil((text ?? '').length / 4);
}
