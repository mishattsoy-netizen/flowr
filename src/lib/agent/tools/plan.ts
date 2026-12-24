import type { ToolDef } from '../engine'
import { normalizePlanInput, planCounts, planIsComplete, PLAN_MAX_STEPS, PLAN_STATUSES } from '../plan'

/**
 * `update_plan` — the visible task plan for the current reply (Slice 5m.6).
 * The tool only validates the list and confirms it; the agent loop keeps the plan state,
 * injects it into the prompt tail on every hop and emits `plan` events for the chat UI.
 * The full list replaces the plan (no diffing).
 */
export function createUpdatePlanTool(): ToolDef {
  return {
    name: 'update_plan',
    description:
      'Create or update the visible task plan for the current reply. Use it at the start of any task that needs 3 or more distinct steps, or any code change, and call it again whenever progress changes. Pass the FULL list of steps every time (it replaces the previous plan): steps is 1–30 objects { step, status } where status is pending, in_progress, done or skipped. Keep exactly one step in_progress while you work; mark finished steps done and abandoned steps skipped; every step must be done or skipped before you give the final answer. Steps are short imperative lines ("Read the failing test", "Fix the parser"). Optional explanation: one plain-language sentence about the goal.',
    parameters: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          description: `The complete plan, 1–${PLAN_MAX_STEPS} steps, in order.`,
          items: {
            type: 'object',
            properties: {
              step: { type: 'string', description: 'Short imperative description of the step.' },
              status: {
                type: 'string',
                enum: [...PLAN_STATUSES],
                description: 'pending | in_progress | done | skipped — exactly one in_progress at a time.',
              },
            },
            required: ['step', 'status'],
          },
        },
        explanation: { type: 'string', description: 'Optional one-line plain-language goal for the plan.' },
      },
      required: ['steps'],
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
      return `Plan updated — ${c.total} step${c.total === 1 ? '' : 's'}: ${c.done} done, ${c.inProgress} in progress, ${c.pending} pending${c.skipped ? `, ${c.skipped} skipped` : ''}. ${tail}`
    },
  }
}
