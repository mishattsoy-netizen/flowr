/**
 * Plan state for complex tasks (Slice 5m.6).
 * Pure module — shared by the agent loop (server), the transcript/journal and the chat UI.
 */

export const PLAN_MAX_STEPS = 30
export const PLAN_STEP_MAX_CHARS = 200
export const PLAN_EXPLANATION_MAX_CHARS = 300

export type PlanStepStatus = 'pending' | 'in_progress' | 'done' | 'skipped'

export const PLAN_STATUSES: PlanStepStatus[] = ['pending', 'in_progress', 'done', 'skipped']

export interface PlanStep {
  step: string
  status: PlanStepStatus
}

export interface PlanState {
  steps: PlanStep[]
  explanation?: string
}

export type PlanInputResult = { ok: true; plan: PlanState } | { ok: false; error: string }

const STATUS_ALIASES: Record<string, PlanStepStatus> = {
  pending: 'pending',
  todo: 'pending',
  not_started: 'pending',
  in_progress: 'in_progress',
  'in-progress': 'in_progress',
  inprogress: 'in_progress',
  active: 'in_progress',
  doing: 'in_progress',
  done: 'done',
  completed: 'done',
  complete: 'done',
  finished: 'done',
  skipped: 'skipped',
  skip: 'skipped',
  cancelled: 'skipped',
  canceled: 'skipped',
  dropped: 'skipped',
}

function normalizeStatus(raw: unknown): PlanStepStatus | null {
  if (raw === undefined || raw === null || raw === '') return 'pending'
  if (typeof raw !== 'string') return null
  const key = raw.trim().toLowerCase().replace(/\s+/g, '_')
  return STATUS_ALIASES[key] ?? STATUS_ALIASES[key.replace(/_/g, '-')] ?? null
}

function clipStep(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > PLAN_STEP_MAX_CHARS ? `${one.slice(0, PLAN_STEP_MAX_CHARS - 1)}…` : one
}

/**
 * Validate `update_plan` arguments: a full-list replace with 1–30 steps, at most one in_progress.
 * Returns a normalized plan or a model-readable error.
 */
export function normalizePlanInput(args: unknown): PlanInputResult {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return { ok: false, error: 'update_plan expects an object: { steps: [{ step, status }], explanation? }.' }
  }
  const a = args as Record<string, unknown>
  const rawSteps = a.steps
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    return { ok: false, error: 'steps must be a non-empty array of { step, status } (1–30 steps).' }
  }
  if (rawSteps.length > PLAN_MAX_STEPS) {
    return { ok: false, error: `Too many steps (${rawSteps.length}) — a plan has at most ${PLAN_MAX_STEPS} steps. Group small steps together.` }
  }
  const steps: PlanStep[] = []
  let inProgress = 0
  for (let i = 0; i < rawSteps.length; i++) {
    const item = rawSteps[i]
    let text = ''
    let rawStatus: unknown = undefined
    if (typeof item === 'string') {
      text = item
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const o = item as Record<string, unknown>
      text = typeof o.step === 'string' ? o.step : typeof o.title === 'string' ? o.title : ''
      rawStatus = o.status
    }
    const clean = clipStep(text)
    if (!clean) return { ok: false, error: `Step ${i + 1} has no text — every step needs a short "step" string.` }
    const status = normalizeStatus(rawStatus)
    if (!status) {
      return {
        ok: false,
        error: `Step ${i + 1} has an invalid status "${String(rawStatus)}". Use one of: ${PLAN_STATUSES.join(', ')}.`,
      }
    }
    if (status === 'in_progress') inProgress++
    steps.push({ step: clean, status })
  }
  if (inProgress > 1) {
    return { ok: false, error: `Only one step may be in_progress at a time (got ${inProgress}). Mark the others pending, done or skipped.` }
  }
  const rawExplanation = typeof a.explanation === 'string' ? a.explanation.replace(/\s+/g, ' ').trim() : ''
  const explanation =
    rawExplanation.length > PLAN_EXPLANATION_MAX_CHARS
      ? `${rawExplanation.slice(0, PLAN_EXPLANATION_MAX_CHARS - 1)}…`
      : rawExplanation
  return { ok: true, plan: { steps, ...(explanation ? { explanation } : {}) } }
}

export interface PlanCounts {
  total: number
  done: number
  skipped: number
  inProgress: number
  pending: number
  /** Steps that no longer need work (done + skipped). */
  finished: number
}

export function planCounts(plan: PlanState): PlanCounts {
  const counts: PlanCounts = { total: plan.steps.length, done: 0, skipped: 0, inProgress: 0, pending: 0, finished: 0 }
  for (const s of plan.steps) {
    if (s.status === 'done') counts.done++
    else if (s.status === 'skipped') counts.skipped++
    else if (s.status === 'in_progress') counts.inProgress++
    else counts.pending++
  }
  counts.finished = counts.done + counts.skipped
  return counts
}

/** True when every step is done or skipped (no pending or in-progress work left). */
export function planIsComplete(plan: PlanState): boolean {
  return plan.steps.every((s) => s.status === 'done' || s.status === 'skipped')
}

const STATUS_WORD: Record<PlanStepStatus, string> = {
  pending: 'pending',
  in_progress: 'in progress',
  done: 'done',
  skipped: 'skipped',
}

/** One-line counts for tool results and plan headers, e.g. "2/5 done, 1 in progress, 2 pending". */
export function planCountsLine(plan: PlanState): string {
  const c = planCounts(plan)
  const parts: string[] = [`${c.finished}/${c.total} done`]
  if (c.inProgress) parts.push(`${c.inProgress} in progress`)
  if (c.pending) parts.push(`${c.pending} pending`)
  if (c.skipped) parts.push(`${c.skipped} skipped`)
  return parts.join(', ')
}

/** Unfinished steps as "2. Fix the parser (in progress); 3. Run the tests (pending)". */
export function describeOpenPlanSteps(plan: PlanState): string {
  const open: string[] = []
  plan.steps.forEach((s, i) => {
    if (s.status === 'pending' || s.status === 'in_progress') open.push(`${i + 1}. ${s.step} (${STATUS_WORD[s.status]})`)
  })
  return open.join('; ')
}

/**
 * The `<plan>` block appended to the dynamic tail of the system prompt on every hop.
 * Recomputed each hop so the model always sees the current plan.
 */
export function formatPlanForPrompt(plan: PlanState): string {
  const lines: string[] = ['<plan>', `Progress: ${planCountsLine(plan)}.`]
  if (plan.explanation) lines.push(`Goal: ${plan.explanation}`)
  plan.steps.forEach((s, i) => {
    lines.push(`${i + 1}. [${STATUS_WORD[s.status]}] ${s.step}`)
  })
  if (!planIsComplete(plan)) {
    lines.push(
      'Keep this plan current with update_plan (always pass the FULL list): exactly one step in progress while working, mark finished steps done, and skip steps that no longer apply. Every step must be done or skipped before your final answer.',
    )
  } else {
    lines.push('All steps are finished — give the final answer now.')
  }
  lines.push('</plan>')
  return lines.join('\n')
}

/** Plan block appended to the Continue history so a stopped reply resumes with its plan. */
export function formatPlanForContinue(plan: PlanState): string {
  const c = planCounts(plan)
  const steps = plan.steps.map((s, i) => `${i + 1}. [${STATUS_WORD[s.status]}] ${s.step}`).join('; ')
  return `[Plan from this reply (${c.finished}/${c.total} finished) — continue it and keep it current with update_plan, passing the full list every time: ${steps}]`
}
