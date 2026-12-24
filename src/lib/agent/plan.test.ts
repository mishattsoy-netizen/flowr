import { describe, expect, it } from 'vitest'
import {
  describeOpenPlanSteps,
  formatPlanForContinue,
  formatPlanForPrompt,
  normalizePlanInput,
  planCounts,
  planCountsLine,
  planIsComplete,
  PLAN_EXPLANATION_MAX_CHARS,
  PLAN_MAX_STEPS,
  PLAN_STEP_MAX_CHARS,
  type PlanState,
} from './plan'
import { buildContinueHistory, formatTurnMeta, parseChatTurns, variantFromTurn, type TranscriptTurn } from '@/lib/chat/transcript'
import { createUpdatePlanTool } from './tools/plan'

function okPlan(args: unknown): PlanState {
  const res = normalizePlanInput(args)
  if (!res.ok) throw new Error(`expected ok, got: ${res.error}`)
  return res.plan
}

function errText(args: unknown): string {
  const res = normalizePlanInput(args)
  if (res.ok) throw new Error('expected an error')
  return res.error
}

describe('plan input — normalizePlanInput', () => {
  it('accepts a full list with statuses and an explanation', () => {
    const plan = okPlan({
      explanation: 'Fix the failing parser test',
      steps: [
        { step: 'Read the failing test', status: 'done' },
        { step: 'Fix the parser', status: 'in_progress' },
        { step: 'Run the tests', status: 'pending' },
      ],
    })
    expect(plan).toEqual({
      explanation: 'Fix the failing parser test',
      steps: [
        { step: 'Read the failing test', status: 'done' },
        { step: 'Fix the parser', status: 'in_progress' },
        { step: 'Run the tests', status: 'pending' },
      ],
    })
  })

  it('defaults a missing status to pending and accepts plain strings', () => {
    const plan = okPlan({ steps: ['One', { step: 'Two' }] })
    expect(plan.steps).toEqual([
      { step: 'One', status: 'pending' },
      { step: 'Two', status: 'pending' },
    ])
    expect('explanation' in plan).toBe(false)
  })

  it('maps common status aliases', () => {
    const plan = okPlan({
      steps: [
        { step: 'a', status: 'completed' },
        { step: 'b', status: 'in progress' },
        { step: 'c', status: 'todo' },
      ],
    })
    expect(plan.steps.map((s) => s.status)).toEqual(['done', 'in_progress', 'pending'])
    expect(okPlan({ steps: [{ step: 'x', status: 'cancelled' }] }).steps[0].status).toBe('skipped')
  })

  it('collapses whitespace and clips overly long steps and explanations', () => {
    const longStep = `Read   the\n  file ${'x'.repeat(PLAN_STEP_MAX_CHARS + 50)}`
    const longExp = `Fix ${'y'.repeat(PLAN_EXPLANATION_MAX_CHARS + 50)}`
    const plan = okPlan({ steps: [{ step: longStep, status: 'pending' }], explanation: longExp })
    expect(plan.steps[0].step.length).toBeLessThanOrEqual(PLAN_STEP_MAX_CHARS)
    expect(plan.steps[0].step.endsWith('…')).toBe(true)
    expect(plan.steps[0].step).not.toContain('\n')
    expect(plan.explanation!.length).toBeLessThanOrEqual(PLAN_EXPLANATION_MAX_CHARS)
    expect(plan.explanation!.endsWith('…')).toBe(true)
  })

  it('rejects an empty list, too many steps, empty step text and invalid status', () => {
    expect(errText({ steps: [] })).toContain('non-empty array')
    expect(errText({})).toContain('non-empty array')
    expect(errText(null)).toContain('update_plan expects')
    const tooMany = Array.from({ length: PLAN_MAX_STEPS + 1 }, (_, i) => ({ step: `s${i}`, status: 'pending' }))
    expect(errText({ steps: tooMany })).toContain(`at most ${PLAN_MAX_STEPS} steps`)
    expect(errText({ steps: [{ step: '   ', status: 'pending' }] })).toContain('no text')
    expect(errText({ steps: [{ step: 'x', status: 'weird' }] })).toContain('invalid status')
  })

  it('allows at most one in_progress step', () => {
    const err = errText({
      steps: [
        { step: 'a', status: 'in_progress' },
        { step: 'b', status: 'in_progress' },
      ],
    })
    expect(err).toContain('Only one step may be in_progress')
    // done + skipped + pending without in_progress is fine
    expect(() => okPlan({ steps: [{ step: 'a', status: 'done' }, { step: 'b', status: 'pending' }] })).not.toThrow()
  })
})

describe('plan helpers', () => {
  const pendingPlan: PlanState = {
    steps: [
      { step: 'Read', status: 'done' },
      { step: 'Fix', status: 'in_progress' },
      { step: 'Test', status: 'pending' },
      { step: 'Skip me', status: 'skipped' },
    ],
  }

  it('counts statuses and reports completion', () => {
    expect(planCounts(pendingPlan)).toEqual({ total: 4, done: 1, skipped: 1, inProgress: 1, pending: 1, finished: 2 })
    expect(planCountsLine(pendingPlan)).toBe('2/4 done, 1 in progress, 1 pending, 1 skipped')
    expect(planIsComplete(pendingPlan)).toBe(false)
    expect(planIsComplete({ steps: [{ step: 'a', status: 'done' }, { step: 'b', status: 'skipped' }] })).toBe(true)
  })

  it('describes only the open steps for the pending-step nudge', () => {
    expect(describeOpenPlanSteps(pendingPlan)).toBe('2. Fix (in progress); 3. Test (pending)')
  })

  it('formats the <plan> prompt block for open and finished plans', () => {
    const open = formatPlanForPrompt(pendingPlan)
    expect(open.startsWith('<plan>')).toBe(true)
    expect(open.endsWith('</plan>')).toBe(true)
    expect(open).toContain('Progress: 2/4 done, 1 in progress, 1 pending, 1 skipped.')
    expect(open).toContain('2. [in progress] Fix')
    expect(open).toContain('4. [skipped] Skip me')
    expect(open).toContain('Keep this plan current with update_plan')
    expect(open).not.toContain('All steps are finished')

    const done = formatPlanForPrompt({
      explanation: 'Wrap up',
      steps: [
        { step: 'a', status: 'done' },
        { step: 'b', status: 'skipped' },
      ],
    })
    expect(done).toContain('Goal: Wrap up')
    expect(done).toContain('All steps are finished')
    expect(done).not.toContain('Keep this plan current')
  })

  it('formats the Continue annotation with every step', () => {
    const text = formatPlanForContinue(pendingPlan)
    expect(text).toContain('2/4 finished')
    expect(text).toContain('2. [in progress] Fix')
    expect(text).toContain('3. [pending] Test')
  })
})

describe('plan persistence — transcript + Continue', () => {
  const plan: PlanState = {
    explanation: 'Ship 5m.6',
    steps: [
      { step: 'Write the tool', status: 'done' },
      { step: 'Wire the loop', status: 'in_progress' },
    ],
  }

  it('round-trips TurnMeta.plan through the chat transcript and keeps it on the variant', () => {
    const body = [
      '## User',
      '',
      'go',
      '',
      '## Flowr',
      '',
      'Working on it',
      '',
      `<!-- turn: ${formatTurnMeta({ plan })} -->`,
    ].join('\n')
    const turns = parseChatTurns(body)
    expect(turns[1].meta?.plan).toEqual(plan)
    expect(variantFromTurn(turns[1]).plan).toEqual(plan)
  })

  it('annotates the latest assistant turn with its plan in buildContinueHistory', () => {
    const turns: TranscriptTurn[] = [
      { role: 'user', content: 'first', tools: [] },
      { role: 'assistant', content: 'old answer', tools: ['read_content → ok'], meta: { plan: { steps: [{ step: 'Old step', status: 'done' }] } } },
      { role: 'user', content: 'go', tools: [] },
      { role: 'assistant', content: 'Stopped here', tools: ['read_content → ok'], meta: { stopped: true, plan } },
    ]
    const history = buildContinueHistory(turns, 30, null, null)
    const last = history[history.length - 1]
    expect(last.role).toBe('assistant')
    expect(last.content).toContain('Stopped here')
    expect(last.content).toContain('do not repeat successful side effects')
    expect(last.content).toContain('Plan from this reply (1/2 finished)')
    expect(last.content).toContain('2. [in progress] Wire the loop')
    // the older plan is not repeated
    const firstAssistant = history.find((m) => m.role === 'assistant')
    expect(firstAssistant?.content).not.toContain('Old step')
  })
})

describe('update_plan tool', () => {
  const tool = createUpdatePlanTool()

  it('exposes the expected schema and is not parallel-safe', () => {
    expect(tool.name).toBe('update_plan')
    expect(tool.parallelSafe).toBe(false)
    expect(tool.parameters.required).toEqual(['steps'])
    const props = tool.parameters.properties as Record<string, unknown>
    expect(Object.keys(props)).toEqual(expect.arrayContaining(['steps', 'explanation']))
  })

  it('returns a confirmation for a valid plan', async () => {
    const out = await tool.execute(
      {
        steps: [
          { step: 'Read', status: 'done' },
          { step: 'Fix', status: 'in_progress' },
          { step: 'Test', status: 'pending' },
        ],
      },
      {},
    )
    expect(out).toContain('Plan updated — 3 steps: 1 done, 1 in progress, 1 pending.')
    expect(out).toContain('Keep the plan current with update_plan')
  })

  it('tells the model it may finish when all steps are done or skipped', async () => {
    const out = await tool.execute(
      {
        steps: [
          { step: 'Read', status: 'done' },
          { step: 'Test', status: 'skipped' },
        ],
      },
      {},
    )
    expect(out).toContain('All steps are finished — give the final answer now.')
  })

  it('returns a JSON error for an invalid plan', async () => {
    const out = await tool.execute({ steps: [] }, {})
    const parsed = JSON.parse(out) as { error?: string }
    expect(parsed.error).toContain('non-empty array')
  })
})
