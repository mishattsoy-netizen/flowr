// Tool-loop hop ceiling. Smart tier gets more room for multi-step chains;
// Light tier stays tight (cheap models shouldn't spin).
export const MAX_TOOL_HOPS_SMART = 8
export const MAX_TOOL_HOPS_LIGHT = 4

/** Resolve hop ceiling from the per-request context flag set in chainRouter. */
export function resolveMaxToolHops(ctx: any): number {
  return ctx?.toolTier === 'smart' ? MAX_TOOL_HOPS_SMART : MAX_TOOL_HOPS_LIGHT
}

// ── Repeat-call loop guard ──────────────────────────────────────────────────
// Nothing stops a model from re-issuing an identical tool call that just
// failed, burning every remaining hop on the same doomed request. This guard
// detects a repeat of a call that ALREADY FAILED and returns a nudge to feed
// back as the tool result, instead of re-running the handler.
//
// Deliberately NOT a hard loop-kill: legitimate retries exist (transient
// errors, re-reading after a write). We only intercept a repeat of something
// that already failed — an identical SUCCESSFUL call is left alone (re-reading
// is valid), and the model stays free to try a *different* call.

/** Stable identity for a tool call: name + canonically-ordered args. */
export function toolCallKey(toolName: string, args: any): string {
  const canon = (v: any): any => {
    if (v === null || typeof v !== 'object') return v
    if (Array.isArray(v)) return v.map(canon)
    return Object.keys(v).sort().reduce((acc: any, k) => { acc[k] = canon(v[k]); return acc }, {})
  }
  let argPart: string
  try {
    argPart = JSON.stringify(canon(args ?? {}))
  } catch {
    argPart = '[unserializable]'
  }
  return `${toolName}:${argPart}`
}

/**
 * If this exact call already failed earlier in the loop, returns a synthetic
 * tool result telling the model to stop repeating it. Returns null when the
 * call should run normally.
 *
 * `failedCalls` is a Map the caller keeps for the duration of one tool loop:
 * key -> the error message from the first failure.
 */
export function checkRepeatedFailure(
  toolName: string,
  args: any,
  failedCalls: Map<string, string>
): { error: string; repeated_call: true } | null {
  const key = toolCallKey(toolName, args)
  const priorError = failedCalls.get(key)
  if (priorError === undefined) return null
  return {
    error: `This exact ${toolName} call already failed with: "${priorError}". Do not repeat it — either change the arguments, use a different tool, or tell the user it could not be done.`,
    repeated_call: true,
  }
}

/** Record a failed call so a later identical call can be short-circuited. */
export function recordToolFailure(
  toolName: string,
  args: any,
  errorMessage: string,
  failedCalls: Map<string, string>
): void {
  failedCalls.set(toolCallKey(toolName, args), errorMessage)
}

// ── Turn-scoped guardrails (design: docs/agent-loop.md §4.7) ────────────────

export type GuardrailLevel = 'strict' | 'lite' | 'full'

export interface GuardrailConfig {
  /**
   * The Nth identical *successful* call is stubbed instead of re-run
   * (2 = second repeat blocked, 3 = third repeat blocked).
   */
  successRepeatStub: number
  /** Consecutive failures of the same tool before a warning is appended. */
  failStreakWarn: number
  /** Consecutive failures of the same tool before the turn halts. */
  failStreakHalt: number
  /** Per-tool call cap for one turn; 0 = unlimited. */
  maxCallsPerTool: number
}

export const GUARDRAIL_CONFIGS: Record<GuardrailLevel, GuardrailConfig> = {
  strict: { successRepeatStub: 2, failStreakWarn: 3, failStreakHalt: 6, maxCallsPerTool: 0 },
  lite: { successRepeatStub: 3, failStreakWarn: 4, failStreakHalt: 8, maxCallsPerTool: 0 },
  full: { successRepeatStub: 3, failStreakWarn: 3, failStreakHalt: 8, maxCallsPerTool: 50 },
}

export const DEFAULT_GUARDRAIL_CONFIG: GuardrailConfig = GUARDRAIL_CONFIGS.lite

export type GuardDecision = { action: 'run' } | { action: 'stub'; result: string }

export interface GuardAfterResult {
  /** Extra text appended to the tool result (warnings). */
  note?: string
  /** When set, the loop stops the turn and uses this as the final message. */
  halt?: string
}

function brief(text: string, max: number): string {
  const oneLine = text.replace(/\s+/g, ' ').trim()
  return oneLine.length > max ? `${oneLine.slice(0, max)}…` : oneLine
}

/**
 * Per-turn guard state: repeat-failure short-circuit (via guards.ts helpers),
 * repeated-success stub, consecutive-failure warning/halt and a per-tool cap.
 * Deliberately stateful per turn — create one instance per user turn.
 */
export class ToolGuard {
  readonly config: GuardrailConfig
  private readonly failed = new Map<string, string>()
  private readonly successes = new Map<string, { count: number; first: string }>()
  private readonly calls = new Map<string, number>()
  private streak: { tool: string; count: number } = { tool: '', count: 0 }
  /** Last 16 call signatures for short repeating-cycle detection (A,B,A,B…). */
  private readonly history: Array<{ key: string; ok: boolean }> = []
  private lastCycleKey = ''

  constructor(config: Partial<GuardrailConfig> = {}) {
    this.config = { ...DEFAULT_GUARDRAIL_CONFIG, ...config }
  }

  /** Returns the repeated-cycle signature when the recent calls form 2+ identical laps. */
  private repeatedCycle(): { period: number; key: string; names: string[] } | null {
    for (let period = 2; period <= 4; period++) {
      if (this.history.length < period * 2) continue
      const lap = this.history.slice(-period)
      const prev = this.history.slice(-period * 2, -period)
      if (!lap.every((h) => h.ok) || !prev.every((h) => h.ok)) continue
      if (lap.every((h, i) => h.key === prev[i].key)) {
        const key = lap.map((h) => h.key).join('|')
        return { period, key, names: lap.map((h) => h.key.split(':')[0]) }
      }
    }
    return null
  }

  /** Decide whether a call may run, or replace it with a stub result. */
  beforeCall(name: string, args: unknown): GuardDecision {
    const repeat = checkRepeatedFailure(name, args, this.failed)
    if (repeat) return { action: 'stub', result: repeat.error }

    const key = toolCallKey(name, args)
    const done = this.successes.get(key)
    if (done && done.count + 1 >= this.config.successRepeatStub) {
      return {
        action: 'stub',
        result: `You already ran ${name} with these arguments and got: ${done.first}`,
      }
    }

    if (this.config.maxCallsPerTool > 0) {
      const used = this.calls.get(name) ?? 0
      if (used >= this.config.maxCallsPerTool) {
        return {
          action: 'stub',
          result: `${name} has already been called ${used} times this turn (the limit). Continue with what you have.`,
        }
      }
    }
    this.calls.set(name, (this.calls.get(name) ?? 0) + 1)
    return { action: 'run' }
  }

  /** Record the outcome of an executed call; may add a warning or halt. */
  afterCall(name: string, args: unknown, ok: boolean, resultText: string): GuardAfterResult {
    const key = toolCallKey(name, args)
    this.history.push({ key, ok })
    if (this.history.length > 16) this.history.shift()
    if (ok) {
      this.failed.delete(key)
      if (this.streak.tool === name) this.streak = { tool: '', count: 0 }
      const prev = this.successes.get(key)
      this.successes.set(key, { count: (prev?.count ?? 0) + 1, first: prev?.first ?? brief(resultText, 300) })
      const cycle = this.repeatedCycle()
      if (cycle && cycle.key !== this.lastCycleKey) {
        this.lastCycleKey = cycle.key
        return {
          note: `\n\nNote: you are repeating the same cycle of ${cycle.period} tool calls (${cycle.names.join(' → ')}). Break the cycle — use a different approach or answer with what you have.`,
        }
      }
      if (!cycle) this.lastCycleKey = ''
      return {}
    }

    this.lastCycleKey = ''
    if (!this.failed.has(key)) this.failed.set(key, brief(resultText, 300))
    this.successes.delete(key)
    this.streak = this.streak.tool === name ? { tool: name, count: this.streak.count + 1 } : { tool: name, count: 1 }
    const count = this.streak.count
    if (count >= this.config.failStreakHalt) {
      return { halt: `I stopped because ${name} kept failing. Last error: ${brief(resultText, 200)}` }
    }
    if (count >= this.config.failStreakWarn) {
      return { note: `\n\nNote: ${name} has failed ${count} times in a row — change approach or stop.` }
    }
    return {}
  }
}
