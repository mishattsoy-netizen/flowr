import type { ToolDef } from '../engine'
import {
  normalizePlanInput,
  planCounts,
  planIsComplete,
  PLAN_MAX_PHASES,
  PLAN_MAX_STEPS,
  PLAN_MAX_SUBSTEPS,
  PLAN_DESCRIPTION_MAX_CHARS,
  PLAN_STATUSES,
} from '../plan'

const STEP_SCHEMA = {
  type: 'object',
  properties: {
    step: { type: 'string', description: 'Short imperative description of the step.' },
    description: {
      type: 'string',
      description: `Optional one-sentence detail for this step (what exactly will be done, constraints, files) — shown in the expanded checklist in the Code dock, not in the compact chip. Max ${PLAN_DESCRIPTION_MAX_CHARS} chars.`,
    },
    status: {
      type: 'string',
      enum: [...PLAN_STATUSES],
      description: 'pending | in_progress | done | skipped — the model owns progress.',
    },
    substeps: {
      type: 'array',
      description: `Optional 1–${PLAN_MAX_SUBSTEPS} substeps (tasks) when this step is genuinely multi-part. Leave out for normal steps.`,
      items: {
        type: 'object',
        properties: {
          step: { type: 'string', description: 'Short substep text.' },
          description: {
            type: 'string',
            description: `Optional one-sentence detail for this substep — shown in the expanded checklist in the Code dock. Max ${PLAN_DESCRIPTION_MAX_CHARS} chars.`,
          },
          status: { type: 'string', enum: [...PLAN_STATUSES] },
        },
        required: ['step', 'status'],
      },
    },
  },
  required: ['step', 'status'],
}

/**
 * `update_plan` — the visible task plan for the current reply (Slice 5m.6, hierarchical plans).
 * The tool only validates the list and confirms it; the agent loop keeps the plan state, computes
 * the change note (when the model didn't provide one), injects `<plan>` into the prompt tail on
 * every hop and emits `plan` events for the chat UI. The full list replaces the plan (no diffing).
 */
export function createUpdatePlanTool(): ToolDef {
  return {
    name: 'update_plan',
    description:
      'Create or update the visible task plan for the current reply. Use it at the start of any task that needs 3 or more distinct steps, or any code change, and call it again whenever progress changes. Pass the FULL new plan every time — it replaces the previous one. Two shapes (pass exactly one of them): `phases` for larger work — 1–12 phases (named phases / milestones), each with 1+ steps; or `steps` for a flat plan — 1–30 steps. Each step is { step, status } with status pending, in_progress, done or skipped; the sum of steps across phases is at most 30. A step may carry an optional `description` (one sentence of detail, shown only in the expanded dock checklist) and `substeps` (1–8 { step, status, description? } tasks) ONLY when it is genuinely multi-part — do not add substeps to every step. Keep exactly one leaf step/substep in_progress at a time; mark a step done after its substeps are done; skipped drops a step. Every step must be done or skipped before you give the final answer. Optional `explanation`: one plain-language sentence about the goal. Optional `change`: ONLY when updating an existing plan — a short note about what changed in this update (e.g. "Reordered steps · split step 2 into substeps", "Added phase 2 after the parser test failed"); shown small under the plan.',
    parameters: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          description: `Flat plan: 1–${PLAN_MAX_STEPS} steps in order (no phases). Do not pass together with phases.`,
          items: STEP_SCHEMA,
        },
        phases: {
          type: 'array',
          description: `Grouped plan for larger work: 1–${PLAN_MAX_PHASES} phases (milestones), each with a title and its steps. Do not pass together with steps.`,
          items: {
            type: 'object',
            properties: {
              phase: { type: 'string', description: 'Short phase / milestone title, e.g. "Research" or "Phase 1 — Understand the failure".' },
              steps: { type: 'array', description: 'The steps of this phase (1+).', items: STEP_SCHEMA },
            },
            required: ['phase', 'steps'],
          },
        },
        explanation: { type: 'string', description: 'Optional one-line plain-language goal for the plan.' },
        change: {
          type: 'string',
          description:
            'Only when changing an existing plan: a short description of what changed (reordered, added, removed or edited steps/phases/substeps). Omit on the first plan.',
        },
      },
      additionalProperties: false,
    },
    parallelSafe: false,
    approvalGated: false,
    execute: async (args) => {
      const res = normalizePlanInput(args)
      if (!res.ok) return JSON.stringify({ error: res.error })
      const c = planCounts(res.plan)
      const tail = planIsComplete(res.plan)
        ? 'All steps are finished — give the final answer now.'
        : 'Keep the plan current with update_plan as you work (full list each time).'
      let line = `Plan updated — ${c.total} step${c.total === 1 ? '' : 's'}: ${c.done} done, ${c.inProgress} in progress, ${c.pending} pending`
      if (c.skipped) line += `, ${c.skipped} skipped`
      if (c.substepsTotal) line += ` · substeps ${c.substepsDone + c.substepsSkipped}/${c.substepsTotal} done`
      if (c.phasesTotal) line += ` · phases ${c.phasesFinished}/${c.phasesTotal} finished`
      return `${line}. ${tail}`
    },
  }
}
