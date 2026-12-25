/**
 * Plan state for complex tasks (Slice 5m.6, extended for hierarchical plans).
 * Pure module — shared by the agent loop (server), the transcript/journal and the chat UI.
 *
 * Shape: either a flat list of steps (`steps`) or a grouped list of phases (`phases`), never both.
 * A step may carry optional substeps (tasks) when it is genuinely multi-part. Phases have no own
 * status — the UI/prompt derive it from their steps. Legacy plans `{ steps, explanation }` from
 * earlier turns stay valid as flat plans.
 */

export const PLAN_MAX_STEPS = 30
/** Max characters of a step / substep description. */
export const PLAN_DESCRIPTION_MAX_CHARS = 240
export const PLAN_MAX_PHASES = 12
export const PLAN_MAX_SUBSTEPS = 8
export const PLAN_STEP_MAX_CHARS = 200
export const PLAN_PHASE_MAX_CHARS = 120
export const PLAN_EXPLANATION_MAX_CHARS = 300
export const PLAN_CHANGE_MAX_CHARS = 160

export type PlanStepStatus = 'pending' | 'in_progress' | 'done' | 'skipped'

export const PLAN_STATUSES: PlanStepStatus[] = ['pending', 'in_progress', 'done', 'skipped']

export interface PlanSubstep {
  step: string
  status: PlanStepStatus
  /** Optional longer explanation shown in the dock checklist (not in the compact chip). */
  description?: string
}

export interface PlanStep {
  step: string
  status: PlanStepStatus
  /** Optional longer explanation shown in the dock checklist (not in the compact chip). */
  description?: string
  /** Optional 1–8 substeps (tasks) for a genuinely multi-part step. */
  substeps?: PlanSubstep[]
}

export interface PlanPhase {
  phase: string
  steps: PlanStep[]
}

export interface PlanState {
  /** Flat plan (no phases). Mutually exclusive with `phases`. */
  steps?: PlanStep[]
  /** Grouped plan: main phases / milestones, each with steps. */
  phases?: PlanPhase[]
  /** Optional one-line goal from the model. */
  explanation?: string
  /** Small note describing what changed in the latest update (model-provided or auto diff). */
  change?: string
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

function clipText(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

function clipStep(text: string): string {
  return clipText(text, PLAN_STEP_MAX_CHARS)
}

/** Optional step description: trimmed, newlines collapsed, clipped to the limit; undefined if empty. */
function clipDescription(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const one = raw.replace(/\s+/g, ' ').trim()
  if (!one) return undefined
  return one.length > PLAN_DESCRIPTION_MAX_CHARS ? `${one.slice(0, PLAN_DESCRIPTION_MAX_CHARS - 1)}…` : one
}

function statusWord(status: PlanStepStatus): string {
  return status === 'in_progress' ? 'in progress' : status
}

/** "Step 2" for a flat list, `Phase 2 “Fix”, step 3` for a phased plan. */
function stepLabel(phaseTitle: string | null, stepIndex: number): string {
  return phaseTitle !== null ? `Phase “${clipText(phaseTitle, 40)}”, step ${stepIndex + 1}` : `Step ${stepIndex + 1}`
}

function normalizeStepList(
  rawSteps: unknown,
  scope: { phaseTitle: string | null },
): { ok: true; steps: PlanStep[] } | { ok: false; error: string } {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    return {
      ok: false,
      error:
        scope.phaseTitle !== null
          ? `${stepLabel(scope.phaseTitle, 0).replace(/, step 1$/, '')} has no steps — every phase needs at least one step.`
          : 'steps must be a non-empty array of { step, status } (1–30 steps).',
    }
  }
  const steps: PlanStep[] = []
  for (let i = 0; i < rawSteps.length; i++) {
    const item = rawSteps[i]
    let text = ''
    let rawStatus: unknown = undefined
    let rawDescription: unknown = undefined
    let rawSubsteps: unknown = undefined
    if (typeof item === 'string') {
      text = item
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const o = item as Record<string, unknown>
      text = typeof o.step === 'string' ? o.step : typeof o.title === 'string' ? o.title : ''
      rawStatus = o.status
      rawDescription = o.description
      // Accept `tasks` as a friendly alias for substeps.
      rawSubsteps = o.substeps !== undefined ? o.substeps : o.tasks
    }
    const clean = clipStep(text)
    if (!clean) {
      return {
        ok: false,
        error: `${stepLabel(scope.phaseTitle, i)} has no text — every step needs a short "step" string.`,
      }
    }
    const status = normalizeStatus(rawStatus)
    if (!status) {
      return {
        ok: false,
        error: `${stepLabel(scope.phaseTitle, i)} has an invalid status "${String(rawStatus)}". Use one of: ${PLAN_STATUSES.join(', ')}.`,
      }
    }
    const step: PlanStep = { step: clean, status }
    const desc = clipDescription(rawDescription)
    if (desc) step.description = desc
    if (rawSubsteps !== undefined && rawSubsteps !== null) {
      if (!Array.isArray(rawSubsteps)) {
        return { ok: false, error: `${stepLabel(scope.phaseTitle, i)}: substeps must be an array of { step, status }.` }
      }
      if (rawSubsteps.length > PLAN_MAX_SUBSTEPS) {
        return {
          ok: false,
          error: `${stepLabel(scope.phaseTitle, i)} has ${rawSubsteps.length} substeps — at most ${PLAN_MAX_SUBSTEPS} per step.`,
        }
      }
      if (rawSubsteps.length > 0) {
        const substeps: PlanSubstep[] = []
        for (let k = 0; k < rawSubsteps.length; k++) {
          const sub = rawSubsteps[k]
          let subText = ''
          let subStatusRaw: unknown = undefined
          let subDescription: unknown = undefined
          if (typeof sub === 'string') subText = sub
          else if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
            const o = sub as Record<string, unknown>
            subText = typeof o.step === 'string' ? o.step : typeof o.title === 'string' ? o.title : ''
            subStatusRaw = o.status
            subDescription = o.description
          }
          const cleanSub = clipStep(subText)
          if (!cleanSub) {
            return {
              ok: false,
              error: `${stepLabel(scope.phaseTitle, i)}, substep ${k + 1} has no text — every substep needs a short "step" string.`,
            }
          }
          const subStatus = normalizeStatus(subStatusRaw)
          if (!subStatus) {
            return {
              ok: false,
              error: `${stepLabel(scope.phaseTitle, i)}, substep ${k + 1} has an invalid status "${String(subStatusRaw)}". Use one of: ${PLAN_STATUSES.join(', ')}.`,
            }
          }
          const subDesc = clipDescription(subDescription)
          substeps.push({ step: cleanSub, status: subStatus, ...(subDesc ? { description: subDesc } : {}) })
        }
        step.substeps = substeps
      }
    }
    steps.push(step)
  }
  return { ok: true, steps }
}

function countLeafInProgress(steps: PlanStep[]): number {
  let n = 0
  for (const s of steps) {
    if (s.substeps?.length) {
      for (const sub of s.substeps) if (sub.status === 'in_progress') n++
    } else if (s.status === 'in_progress') {
      n++
    }
  }
  return n
}

/**
 * Validate `update_plan` arguments.
 * Pass a flat `steps` list (1–30, steps may carry `substeps`) OR `phases` (1–12 phases, each with
 * 1+ steps; total steps ≤ 30). At most one leaf step may be in_progress.
 */
export function normalizePlanInput(args: unknown): PlanInputResult {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return {
      ok: false,
      error: 'update_plan expects an object: { phases } or { steps }, with optional explanation and change.',
    }
  }
  const a = args as Record<string, unknown>
  const phasesRaw = a.phases
  const stepsRaw = a.steps
  const hasPhases = phasesRaw !== undefined && phasesRaw !== null
  const hasSteps = stepsRaw !== undefined && stepsRaw !== null

  let steps: PlanStep[] | undefined
  let phases: PlanPhase[] | undefined

  if (hasPhases && hasSteps) {
    return { ok: false, error: 'Pass either phases (grouped plan) or steps (flat plan), not both.' }
  }
  if (!hasPhases && !hasSteps) {
    return { ok: false, error: 'Pass a non-empty array: steps (flat plan) or phases (grouped plan).' }
  }

  if (hasPhases) {
    if (!Array.isArray(phasesRaw) || phasesRaw.length === 0) {
      return { ok: false, error: 'phases must be a non-empty array of { phase, steps } (1–12 phases).' }
    }
    if (phasesRaw.length > PLAN_MAX_PHASES) {
      return {
        ok: false,
        error: `Too many phases (${phasesRaw.length}) — a plan has at most ${PLAN_MAX_PHASES} phases. Group small phases together.`,
      }
    }
    phases = []
    const seen = new Set<string>()
    let totalSteps = 0
    for (let p = 0; p < phasesRaw.length; p++) {
      const item = phasesRaw[p]
      if (typeof item === 'string') {
        return {
          ok: false,
          error: `Phase ${p + 1} needs its steps — phases are objects { phase, steps: [...] }, not plain strings.`,
        }
      }
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return { ok: false, error: `Phase ${p + 1} must be an object { phase, steps: [...] }.` }
      }
      const o = item as Record<string, unknown>
      const rawTitle =
        typeof o.phase === 'string' ? o.phase : typeof o.title === 'string' ? o.title : typeof o.name === 'string' ? o.name : ''
      const title = clipText(rawTitle, PLAN_PHASE_MAX_CHARS)
      if (!title) return { ok: false, error: `Phase ${p + 1} has no title — every phase needs a short "phase" string.` }
      if (seen.has(title.toLowerCase())) {
        return { ok: false, error: `Duplicate phase title “${title}” — give every phase a unique name.` }
      }
      seen.add(title.toLowerCase())
      const res = normalizeStepList(o.steps, { phaseTitle: title })
      if (!res.ok) return res
      totalSteps += res.steps.length
      if (totalSteps > PLAN_MAX_STEPS) {
        return {
          ok: false,
          error: `Too many steps (${totalSteps}) — a plan has at most ${PLAN_MAX_STEPS} steps across all phases. Group small steps together.`,
        }
      }
      phases.push({ phase: title, steps: res.steps })
    }
  } else {
    const res = normalizeStepList(stepsRaw, { phaseTitle: null })
    if (!res.ok) return res
    if (res.steps.length > PLAN_MAX_STEPS) {
      return {
        ok: false,
        error: `Too many steps (${res.steps.length}) — a plan has at most ${PLAN_MAX_STEPS} steps. Group small steps together.`,
      }
    }
    steps = res.steps
  }

  const allSteps = phases ? phases.flatMap((p) => p.steps) : (steps ?? [])
  const inProgress = countLeafInProgress(allSteps)
  if (inProgress > 1) {
    return {
      ok: false,
      error: `Only one step may be in_progress at a time (got ${inProgress}). Mark the others pending, done or skipped.`,
    }
  }

  const rawExplanation = typeof a.explanation === 'string' ? a.explanation.replace(/\s+/g, ' ').trim() : ''
  const explanation =
    rawExplanation.length > PLAN_EXPLANATION_MAX_CHARS
      ? `${rawExplanation.slice(0, PLAN_EXPLANATION_MAX_CHARS - 1)}…`
      : rawExplanation
  const rawChange = typeof a.change === 'string' ? a.change.replace(/\s+/g, ' ').trim() : ''
  const change = rawChange ? clipText(rawChange, PLAN_CHANGE_MAX_CHARS) : ''

  return {
    ok: true,
    plan: {
      ...(phases ? { phases } : { steps: steps ?? [] }),
      ...(explanation ? { explanation } : {}),
      ...(change ? { change } : {}),
    },
  }
}

/** Every step of the plan in order, with its phase (when the plan is grouped). */
export interface FlatPlanStep {
  step: PlanStep
  phase: PlanPhase | null
  phaseIndex: number
  /** 1-based position across the whole plan. */
  number: number
}

export function planAllSteps(plan: PlanState): FlatPlanStep[] {
  const out: FlatPlanStep[] = []
  if (plan.phases?.length) {
    plan.phases.forEach((phase, phaseIndex) => {
      phase.steps.forEach((step) => out.push({ step, phase, phaseIndex, number: out.length + 1 }))
    })
  } else {
    for (const step of plan.steps ?? []) out.push({ step, phase: null, phaseIndex: 0, number: out.length + 1 })
  }
  return out
}

export function planSubsteps(plan: PlanState): PlanSubstep[] {
  return planAllSteps(plan).flatMap((s) => s.step.substeps ?? [])
}

/** A step is complete when it is done (and all its substeps are finished) or skipped. */
export function stepIsComplete(step: PlanStep): boolean {
  if (step.status === 'skipped') return true
  if (step.status !== 'done') return false
  if (!step.substeps?.length) return true
  return step.substeps.every((s) => s.status === 'done' || s.status === 'skipped')
}

export function planIsComplete(plan: PlanState): boolean {
  return planAllSteps(plan).every((s) => stepIsComplete(s.step))
}

/** Derived status of a phase (phases have no own status): done / in progress / pending / skipped. */
export function phaseStatus(phase: PlanPhase): PlanStepStatus {
  if (phase.steps.length && phase.steps.every((s) => s.status === 'skipped')) return 'skipped'
  if (phase.steps.every((s) => stepIsComplete(s))) return 'done'
  const started =
    phase.steps.some((s) => stepIsComplete(s)) ||
    phase.steps.some((s) => s.status === 'in_progress' || (s.substeps ?? []).some((x) => x.status === 'in_progress'))
  return started ? 'in_progress' : 'pending'
}

export interface PlanCounts {
  total: number
  done: number
  skipped: number
  inProgress: number
  pending: number
  /** Steps that no longer need work (done + skipped, own status). */
  finished: number
  substepsTotal: number
  substepsDone: number
  substepsSkipped: number
  substepsInProgress: number
  substepsPending: number
  phasesTotal: number
  phasesFinished: number
}

export function planCounts(plan: PlanState): PlanCounts {
  const counts: PlanCounts = {
    total: 0,
    done: 0,
    skipped: 0,
    inProgress: 0,
    pending: 0,
    finished: 0,
    substepsTotal: 0,
    substepsDone: 0,
    substepsSkipped: 0,
    substepsInProgress: 0,
    substepsPending: 0,
    phasesTotal: 0,
    phasesFinished: 0,
  }
  for (const { step } of planAllSteps(plan)) {
    counts.total++
    if (step.status === 'done') counts.done++
    else if (step.status === 'skipped') counts.skipped++
    else if (step.status === 'in_progress') counts.inProgress++
    else counts.pending++
    for (const sub of step.substeps ?? []) {
      counts.substepsTotal++
      if (sub.status === 'done') counts.substepsDone++
      else if (sub.status === 'skipped') counts.substepsSkipped++
      else if (sub.status === 'in_progress') counts.substepsInProgress++
      else counts.substepsPending++
    }
  }
  counts.finished = counts.done + counts.skipped
  if (plan.phases?.length) {
    counts.phasesTotal = plan.phases.length
    for (const phase of plan.phases) {
      if (phase.steps.every((s) => stepIsComplete(s))) counts.phasesFinished++
    }
  }
  return counts
}

/** One-line counts for tool results and the <plan> block, e.g. "2/5 done, 1 in progress, 2 pending". */
export function planCountsLine(plan: PlanState): string {
  const c = planCounts(plan)
  const parts: string[] = [`${c.finished}/${c.total} done`]
  if (c.inProgress) parts.push(`${c.inProgress} in progress`)
  if (c.pending) parts.push(`${c.pending} pending`)
  if (c.skipped) parts.push(`${c.skipped} skipped`)
  let line = parts.join(', ')
  if (c.substepsTotal) {
    const subFinished = c.substepsDone + c.substepsSkipped
    line += `, substeps ${subFinished}/${c.substepsTotal} done`
  }
  if (c.phasesTotal) line += `, phases ${c.phasesFinished}/${c.phasesTotal} finished`
  return line
}

/**
 * Unfinished steps/substeps for the pending-step nudge, e.g.
 * `2. Fix the parser (in progress); substep 2.1 “Run tests” of “Fix the parser” (pending)`.
 * Phased plans prefix the phase name. Limited to 6 items.
 */
export function describeOpenPlanSteps(plan: PlanState): string {
  const open: string[] = []
  for (const item of planAllSteps(plan)) {
    const { step, phase, number } = item
    const prefix = phase ? `Phase “${clipText(phase.phase, 40)}”: ` : ''
    if ((step.status === 'pending' || step.status === 'in_progress') && open.length < 6) {
      open.push(`${prefix}${number}. ${step.step} (${statusWord(step.status)})`)
    }
    const subs = step.substeps ?? []
    for (let k = 0; k < subs.length; k++) {
      const sub = subs[k]
      if ((sub.status === 'pending' || sub.status === 'in_progress') && open.length < 6) {
        open.push(`${prefix}substep ${number}.${k + 1} “${sub.step}” of “${step.step}” (${statusWord(sub.status)})`)
      }
    }
  }
  if (!open.length) return ''
  return open.join('; ')
}

function promptStepLines(steps: FlatPlanStep[]): string[] {
  const lines: string[] = []
  for (const { step, number } of steps) {
    lines.push(`${number}. [${statusWord(step.status)}] ${step.step}`)
    const subs = step.substeps ?? []
    subs.forEach((sub, k) => {
      lines.push(`   ${number}.${k + 1} [${statusWord(sub.status)}] ${sub.step}`)
    })
  }
  return lines
}

/**
 * The `<plan>` block appended to the dynamic tail of the system prompt on every hop.
 * Recomputed each hop so the model always sees the current plan.
 */
export function formatPlanForPrompt(plan: PlanState): string {
  const lines: string[] = ['<plan>', `Progress: ${planCountsLine(plan)}.`]
  if (plan.explanation) lines.push(`Goal: ${plan.explanation}`)
  if (plan.phases?.length) {
    let cursor = 0
    for (const phase of plan.phases) {
      const flat = planAllSteps(plan).slice(cursor, cursor + phase.steps.length)
      cursor += phase.steps.length
      const doneCount = phase.steps.filter((s) => stepIsComplete(s)).length
      lines.push(`Phase “${phase.phase}” [${statusWord(phaseStatus(phase))} — ${doneCount}/${phase.steps.length} steps]`)
      for (const line of promptStepLines(flat)) lines.push(`  ${line}`)
    }
  } else {
    lines.push(...promptStepLines(planAllSteps(plan)))
  }
  if (!planIsComplete(plan)) {
    lines.push(
      'Keep this plan current with update_plan (always pass the FULL list, with the same phases/steps so it replaces cleanly): exactly one leaf step in progress while working, mark finished steps and substeps done, skip steps that no longer apply. When you reorder, split, expand or edit parts of the plan, pass a short `change` note (e.g. "Reordered steps · split step 2 into substeps"). Every step must be done or skipped before your final answer.',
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
  const parts: string[] = []
  if (plan.phases?.length) {
    let cursor = 0
    const all = planAllSteps(plan)
    for (const phase of plan.phases) {
      const slice = all.slice(cursor, cursor + phase.steps.length)
      cursor += phase.steps.length
      const steps = slice
        .map(({ step, number }) => {
          const subs = (step.substeps ?? []).map((sub, k) => `   ${number}.${k + 1} [${statusWord(sub.status)}] ${sub.step}`)
          return [`${number}. [${statusWord(step.status)}] ${step.step}`, ...subs].join(' / ')
        })
        .join('; ')
      parts.push(`Phase “${phase.phase}”: ${steps}`)
    }
  } else {
    for (const { step, number } of planAllSteps(plan)) {
      parts.push(`${number}. [${statusWord(step.status)}] ${step.step}`)
      ;(step.substeps ?? []).forEach((sub, k) => parts.push(`   ${number}.${k + 1} [${statusWord(sub.status)}] ${sub.step}`))
    }
  }
  return `[Plan from this reply (${c.finished}/${c.total} finished) — continue it and keep it current with update_plan, passing the full list every time: ${parts.join('; ')}]`
}

// ── Change descriptions ─────────────────────────────────────────────────────

const DIFF_QUOTE = '“'

function normText(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase()
}

function short(s: string): string {
  return clipText(s, 36)
}

function diffSubsteps(prev: PlanStep, next: PlanStep): string[] {
  const p = prev.substeps ?? []
  const n = next.substeps ?? []
  if (!p.length && !n.length) return []
  const touched = short(next.step)
  const pT = p.map((s) => s.step)
  const nT = n.map((s) => s.step)
  const pSet = new Set(pT.map(normText))
  const nSet = new Set(nT.map(normText))
  const parts: string[] = []
  const sameLen = pT.length === nT.length
  const editedIdx = new Set<number>()
  if (sameLen) {
    for (let i = 0; i < pT.length; i++) {
      if (normText(pT[i]) !== normText(nT[i]) && !nSet.has(normText(pT[i])) && !pSet.has(normText(nT[i]))) editedIdx.add(i)
    }
  }
  const added = nT.filter((t, i) => !editedIdx.has(i) && !pSet.has(normText(t)))
  const removed = pT.filter((t, i) => !editedIdx.has(i) && !nSet.has(normText(t)))
  if (editedIdx.size === 1) {
    const i = [...editedIdx][0]
    parts.push(`edited substep ${DIFF_QUOTE}${short(pT[i])}” → ${DIFF_QUOTE}${short(nT[i])}” of ${DIFF_QUOTE}${touched}”`)
  } else if (editedIdx.size > 1) {
    parts.push(`edited ${editedIdx.size} substeps of ${DIFF_QUOTE}${touched}”`)
  }
  if (added.length === 1) parts.push(`added substep ${DIFF_QUOTE}${short(added[0])}” to ${DIFF_QUOTE}${touched}”`)
  else if (added.length > 1) parts.push(`added ${added.length} substeps to ${DIFF_QUOTE}${touched}”`)
  if (removed.length === 1) parts.push(`removed substep ${DIFF_QUOTE}${short(removed[0])}” from ${DIFF_QUOTE}${touched}”`)
  else if (removed.length > 1) parts.push(`removed ${removed.length} substeps from ${DIFF_QUOTE}${touched}”`)
  const commonPrev = pT.map(normText).filter((t) => nSet.has(t))
  const commonNext = nT.map(normText).filter((t) => pSet.has(t))
  if (commonPrev.length > 1 && commonPrev.join('|') !== commonNext.join('|')) {
    parts.push(`reordered substeps of ${DIFF_QUOTE}${touched}”`)
  }
  return parts
}

function diffStepLists(prev: PlanStep[], next: PlanStep[]): string[] {
  const parts: string[] = []
  const pTexts = prev.map((s) => s.step)
  const nTexts = next.map((s) => s.step)
  const pSet = new Set(pTexts.map(normText))
  const nSet = new Set(nTexts.map(normText))
  const sameLen = prev.length === next.length
  const editedPrev = new Set<number>()
  const editedNext = new Set<number>()
  for (let i = 0; i < Math.min(prev.length, next.length); i++) {
    if (normText(pTexts[i]) === normText(nTexts[i])) continue
    if (sameLen && !nSet.has(normText(pTexts[i])) && !pSet.has(normText(nTexts[i]))) {
      editedPrev.add(i)
      editedNext.add(i)
    }
  }
  if (editedNext.size === 1) {
    const i = [...editedNext][0]
    parts.push(`edited step ${DIFF_QUOTE}${short(pTexts[i])}” → ${DIFF_QUOTE}${short(nTexts[i])}”`)
  } else if (editedNext.size > 1) {
    parts.push(`edited ${editedNext.size} steps`)
  }
  const added = nTexts.filter((t, i) => !editedNext.has(i) && !pSet.has(normText(t)))
  const removed = pTexts.filter((t, i) => !editedPrev.has(i) && !nSet.has(normText(t)))
  if (added.length === 1) parts.push(`added step ${DIFF_QUOTE}${short(added[0])}”`)
  else if (added.length > 1) parts.push(`added ${added.length} steps`)
  if (removed.length === 1) parts.push(`removed step ${DIFF_QUOTE}${short(removed[0])}”`)
  else if (removed.length > 1) parts.push(`removed ${removed.length} steps`)
  const commonPrev = pTexts.map(normText).filter((t) => nSet.has(t))
  const commonNext = nTexts.map(normText).filter((t) => pSet.has(t))
  if (commonPrev.length > 1 && commonPrev.join('|') !== commonNext.join('|')) parts.push('reordered steps')
  for (const ns of next) {
    const ps = prev.find((x) => normText(x.step) === normText(ns.step))
    if (ps) parts.push(...diffSubsteps(ps, ns))
  }
  return parts
}

/**
 * Small human description of what a plan update changed (structural changes only — status ticks are
 * visible from the checklist): added/removed/reordered/edited steps, substeps and phases.
 * Empty string when nothing structural changed.
 */
export function diffPlans(prev: PlanState, next: PlanState): string {
  const parts: string[] = []
  const prevPhases = prev.phases ?? null
  const nextPhases = next.phases ?? null
  if (prevPhases && nextPhases) {
    const pTitles = prevPhases.map((p) => p.phase)
    const nTitles = nextPhases.map((p) => p.phase)
    const pSet = new Set(pTitles)
    const nSet = new Set(nTitles)
    for (const t of nTitles) if (!pSet.has(t)) parts.push(`added phase ${DIFF_QUOTE}${short(t)}”`)
    for (const t of pTitles) if (!nSet.has(t)) parts.push(`removed phase ${DIFF_QUOTE}${short(t)}”`)
    const commonPrev = pTitles.filter((t) => nSet.has(t))
    const commonNext = nTitles.filter((t) => pSet.has(t))
    if (commonPrev.length > 1 && commonPrev.join('|') !== commonNext.join('|')) parts.push('reordered phases')
    for (const np of nextPhases) {
      const pp = prevPhases.find((x) => x.phase === np.phase)
      if (pp) parts.push(...diffStepLists(pp.steps, np.steps))
    }
  } else if (prevPhases && !nextPhases) {
    parts.push('removed phases — back to a flat list')
    parts.push(...diffStepLists(prevPhases.flatMap((p) => p.steps), next.steps ?? []))
  } else if (!prevPhases && nextPhases) {
    parts.push(`grouped into ${nextPhases.length} phase${nextPhases.length === 1 ? '' : 's'}`)
    parts.push(...diffStepLists(prev.steps ?? [], nextPhases.flatMap((p) => p.steps)))
  } else {
    parts.push(...diffStepLists(prev.steps ?? [], next.steps ?? []))
  }
  const uniq = [...new Set(parts.filter(Boolean))]
  if (!uniq.length) return ''
  let out = uniq.join(' · ')
  if (out.length > PLAN_CHANGE_MAX_CHARS) out = `${out.slice(0, PLAN_CHANGE_MAX_CHARS - 1)}…`
  return out
}
