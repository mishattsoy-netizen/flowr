/** Pure context-meter helpers (docs/agent-loop.md §7b). Usable from client components and tests. */

export const DEFAULT_CONTEXT_WINDOW = 8192
/** Auto-compress threshold shown in the meter (matches flowr.yaml `agent.auto_compress_at` default). */
export const WARN_AT = 0.7
export const DANGER_AT = 0.9

export type MeterTone = 'ok' | 'warn' | 'danger'

export interface MeterInfo {
  used: number
  window: number
  pct: number
  tone: MeterTone
  /** True when the number comes from a real usage frame; false = char-based estimate. */
  exact: boolean
  /** e.g. "Context 14.2k / 8.2k (173%)" */
  title: string
  /** e.g. "14.2k / 8.2k (43%)" — with a "≈" prefix for estimates. */
  compact: string
}

export function meterTone(ratio: number): MeterTone {
  if (ratio >= DANGER_AT) return 'danger'
  if (ratio >= WARN_AT) return 'warn'
  return 'ok'
}

/** 850 → "850", 14 200 → "14.2k", 8 192 → "8.2k", 1 200 000 → "1.2M". */
/**
 * Fresh tokens of one reply (fresh prompt tokens + completion tokens) — cached prompt tokens
 * (provider prompt cache hits) are NOT counted. Prefers the accumulated whole-reply split and
 * falls back to the last model-call usage for older transcripts.
 */
export function freshTokensOf(m: {
  tokens?: { promptTokens: number; completionTokens: number; cachedPromptTokens?: number } | null
  turnTokens?: { fresh: number; cached: number } | null
}): number {
  if (m.turnTokens) return Math.max(0, Math.round(m.turnTokens.fresh))
  if (!m.tokens) return 0
  const cached = Math.max(0, Math.min(m.tokens.promptTokens, m.tokens.cachedPromptTokens ?? 0))
  return Math.max(0, m.tokens.promptTokens - cached + m.tokens.completionTokens)
}

export function formatTokens(n: number): string {
  const v = Math.max(0, Math.round(n))
  if (v < 1000) return String(v)
  if (v < 1_000_000) {
    const k = v / 1000
    return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`
  }
  return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
}

/** Char-based rough token estimate (same 4-chars-per-token rule as the server). */
export function estimateTokensFromChars(text: string): number {
  return Math.ceil(text.length / 4)
}

export interface MeterInput {
  /** Real usage from the last model call of this chat, if any. */
  promptTokens?: number | null
  completionTokens?: number | null
  /** Fallback estimate (used before the first usage frame / for temp chats). */
  estimateTokens?: number | null
  /** Model context window; unknown/0 → null (hide the bar rather than lie). */
  window?: number | null
}

export function meterInfo(input: MeterInput): MeterInfo | null {
  const win = input.window ?? 0
  if (!win || win <= 0) return null
  const hasReal = typeof input.promptTokens === 'number' && input.promptTokens > 0
  const est = Math.max(0, Math.round(input.estimateTokens ?? 0))
  const used = hasReal ? Math.round((input.promptTokens ?? 0) + (input.completionTokens ?? 0)) : est
  const pct = Math.max(0, Math.round((used / win) * 100))
  const ratio = used / win
  const nums = `${formatTokens(used)} / ${formatTokens(win)} (${pct}%)`
  return {
    used,
    window: win,
    pct,
    tone: meterTone(ratio),
    exact: hasReal,
    compact: hasReal ? nums : `≈ ${nums}`,
    title: `Context ${hasReal ? '' : '≈ '}${nums}`,
  }
}

export function toneColor(tone: MeterTone): string {
  switch (tone) {
    case 'danger':
      return '#CC3925'
    case 'warn':
      return '#D9A441'
    default:
      return 'var(--bone-50)'
  }
}
