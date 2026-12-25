import { describe, expect, it } from 'vitest'
import {
  describeOpenPlanSteps,
  diffPlans,
  formatPlanForContinue,
  formatPlanForPrompt,
  normalizePlanInput,
  phaseStatus,
  planAllSteps,
  planCounts,
  planCountsLine,
  planIsComplete,
  PLAN_CHANGE_MAX_CHARS,
  PLAN_EXPLANATION_MAX_CHARS,
  PLAN_MAX_PHASES,
  PLAN_MAX_STEPS,
  PLAN_MAX_SUBSTEPS,
  PLAN_STEP_MAX_CHARS,
  type PlanState,
  PLAN_DESCRIPTION_MAX_CHARS,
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

describe('plan input — normalizePlanInput (flat plans)', () => {
  it('accepts a full flat list with statuses and an explanation', () => {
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
    expect('phases' in plan).toBe(false)
  })

  it('maps common status aliases', () => {
    const plan = okPlan({
      steps: [
        { step: 'a', status: 'completed' },
        { step: 'b', status: 'in progress' },
        { step: 'c', status: 'todo' },
      ],
    })
    expect(plan.steps!.map((s) => s.status)).toEqual(['done', 'in_progress', 'pending'])
    expect(okPlan({ steps: [{ step: 'x', status: 'cancelled' }] }).steps![0].status).toBe('skipped')
  })

  it('collapses whitespace and clips overly long steps, explanations and change notes', () => {
    const longStep = `Read   the\n  file ${'x'.repeat(PLAN_STEP_MAX_CHARS + 50)}`
    const longExp = `Fix ${'y'.repeat(PLAN_EXPLANATION_MAX_CHARS + 50)}`
    const longChange = `Changed ${'z'.repeat(PLAN_CHANGE_MAX_CHARS + 50)}`
    const plan = okPlan({
      steps: [{ step: longStep, status: 'pending' }],
      explanation: longExp,
      change: longChange,
    })
    expect(plan.steps![0].step.length).toBeLessThanOrEqual(PLAN_STEP_MAX_CHARS)
    expect(plan.steps![0].step.endsWith('…')).toBe(true)
    expect(plan.steps![0].step).not.toContain('\n')
    expect(plan.explanation!.length).toBeLessThanOrEqual(PLAN_EXPLANATION_MAX_CHARS)
    expect(plan.explanation!.endsWith('…')).toBe(true)
    expect(plan.change!.length).toBeLessThanOrEqual(PLAN_CHANGE_MAX_CHARS)
    expect(plan.change!.endsWith('…')).toBe(true)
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

  it('allows at most one in_progress leaf step', () => {
    const err = errText({
      steps: [
        { step: 'a', status: 'in_progress' },
        { step: 'b', status: 'in_progress' },
      ],
    })
    expect(err).toContain('Only one step may be in_progress')
    expect(() => okPlan({ steps: [{ step: 'a', status: 'done' }, { step: 'b', status: 'pending' }] })).not.toThrow()
  })

  it('rejects passing both steps and phases', () => {
    const err = errText({
      steps: [{ step: 'a', status: 'pending' }],
      phases: [{ phase: 'P1', steps: [{ step: 'a', status: 'pending' }] }],
    })
    expect(err).toContain('either phases')
  })
})

describe('plan input — phases and substeps', () => {
  const phasedArgs = {
    explanation: 'Ship the parser fix',
    change: 'Grouped into phases after the test failed',
    phases: [
      {
        phase: 'Research',
        steps: [
          { step: 'Read the failing test', status: 'done' },
          {
            step: 'Reproduce it locally',
            status: 'in_progress',
            substeps: [
              { step: 'Run npm test src/parser', status: 'done' },
              { step: 'Check the parser log', status: 'in_progress' },
            ],
          },
        ],
      },
      {
        phase: 'Fix and verify',
        steps: [
          { step: 'Change the parser', status: 'pending' },
          { step: 'Run the full suite', status: 'pending' },
        ],
      },
    ],
  }

  it('accepts phases with nested substeps, explanation and change', () => {
    const plan = okPlan(phasedArgs)
    expect('steps' in plan).toBe(false)
    expect(plan.phases).toHaveLength(2)
    expect(plan.phases![0].phase).toBe('Research')
    expect(plan.phases![0].steps[1].substeps).toEqual([
      { step: 'Run npm test src/parser', status: 'done' },
      { step: 'Check the parser log', status: 'in_progress' },
    ])
    expect(plan.explanation).toBe('Ship the parser fix')
    expect(plan.change).toBe('Grouped into phases after the test failed')
    expect(planAllSteps(plan).map((s) => s.number)).toEqual([1, 2, 3, 4])
  })

  it('accepts substeps (and their `tasks` alias) on flat steps', () => {
    const plan = okPlan({
      steps: [
        {
          step: 'Fix the parser',
          status: 'in_progress',
          substeps: ['Read tokenizer.ts', { step: 'Patch precedence', status: 'pending' }],
        },
        { step: 'Run tests', status: 'pending', tasks: [{ step: 'Unit tests', status: 'pending' }] },
      ],
    })
    expect(plan.steps![0].substeps).toEqual([
      { step: 'Read tokenizer.ts', status: 'pending' },
      { step: 'Patch precedence', status: 'pending' },
    ])
    expect(plan.steps![1].substeps).toEqual([{ step: 'Unit tests', status: 'pending' }])
  })

  it('validates phase structure', () => {
    expect(errText({ phases: [] })).toContain('non-empty array')
    expect(errText({ phases: [{ phase: '', steps: [{ step: 'a', status: 'pending' }] }] })).toContain('no title')
    expect(errText({ phases: [{ phase: 'P', steps: [] }] })).toContain('needs at least one step')
    expect(errText({ phases: ['P1'] })).toContain('not plain strings')
    expect(
      errText({
        phases: [
          { phase: 'Same', steps: [{ step: 'a', status: 'pending' }] },
          { phase: 'Same', steps: [{ step: 'b', status: 'pending' }] },
        ],
      }),
    ).toContain('Duplicate phase title')
    const manyPhases = Array.from({ length: PLAN_MAX_PHASES + 1 }, (_, i) => ({
      phase: `P${i}`,
      steps: [{ step: `s${i}`, status: 'pending' }],
    }))
    expect(errText({ phases: manyPhases })).toContain(`at most ${PLAN_MAX_PHASES} phases`)
  })

  it('caps total steps across phases at 30', () => {
    const steps = Array.from({ length: 11 }, (_, i) => ({ step: `s${i}`, status: 'pending' }))
    const res = normalizePlanInput({
      phases: [
        { phase: 'A', steps },
        { phase: 'B', steps },
        { phase: 'C', steps },
      ],
    })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain(`at most ${PLAN_MAX_STEPS} steps across all phases`)
  })

  it('validates substeps (count, text, status)', () => {
    const tooMany = Array.from({ length: PLAN_MAX_SUBSTEPS + 1 }, (_, i) => ({ step: `sub${i}`, status: 'pending' }))
    expect(errText({ steps: [{ step: 'S', status: 'in_progress', substeps: tooMany }] })).toContain(
      `at most ${PLAN_MAX_SUBSTEPS} per step`,
    )
    expect(errText({ steps: [{ step: 'S', status: 'in_progress', substeps: [{ step: '', status: 'pending' }] }] })).toContain(
      'substep 1 has no text',
    )
    expect(errText({ steps: [{ step: 'S', status: 'in_progress', substeps: [{ step: 'x', status: 'bogus' }] }] })).toContain(
      'invalid status',
    )
  })

  it('counts only leaf steps for the one-in_progress rule', () => {
    // parent + its own substep both in_progress = one leaf in progress → allowed
    expect(() => okPlan(phasedArgs)).not.toThrow()
    // a substep in progress in phase 1 + a plain step in progress in phase 2 → two leaves → error
    const err = errText({
      phases: [
        {
          phase: 'One',
          steps: [{ step: 'A', status: 'in_progress', substeps: [{ step: 'a1', status: 'in_progress' }] }],
        },
        { phase: 'Two', steps: [{ step: 'B', status: 'in_progress' }] },
      ],
    })
    expect(err).toContain('Only one step may be in_progress')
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

  const phasedPlan: PlanState = {
    explanation: 'Ship the fix',
    phases: [
      { phase: 'Research', steps: [{ step: 'Read the test', status: 'done' }, { step: 'Reproduce', status: 'done' }] },
      {
        phase: 'Fix and verify',
        steps: [
          {
            step: 'Change the parser',
            status: 'in_progress',
            substeps: [
              { step: 'Patch precedence', status: 'done' },
              { step: 'Check the log', status: 'pending' },
            ],
          },
          { step: 'Run the suite', status: 'pending' },
        ],
      },
    ],
  }

  it('counts statuses and reports completion (flat)', () => {
    expect(planCounts(pendingPlan)).toMatchObject({ total: 4, done: 1, skipped: 1, inProgress: 1, pending: 1, finished: 2 })
    expect(planCountsLine(pendingPlan)).toBe('2/4 done, 1 in progress, 1 pending, 1 skipped')
    expect(planIsComplete(pendingPlan)).toBe(false)
    expect(planIsComplete({ steps: [{ step: 'a', status: 'done' }, { step: 'b', status: 'skipped' }] })).toBe(true)
  })

  it('counts phases and substeps', () => {
    const c = planCounts(phasedPlan)
    expect(c).toMatchObject({
      total: 4,
      done: 2,
      inProgress: 1,
      pending: 1,
      finished: 2,
      substepsTotal: 2,
      substepsDone: 1,
      substepsPending: 1,
      phasesTotal: 2,
      phasesFinished: 1,
    })
    expect(planCountsLine(phasedPlan)).toBe(
      '2/4 done, 1 in progress, 1 pending, substeps 1/2 done, phases 1/2 finished',
    )
  })

  it('needs substeps finished for a done step to count as complete', () => {
    const doneWithOpenSub: PlanState = {
      steps: [
        { step: 'A', status: 'done', substeps: [{ step: 'a1', status: 'pending' }] },
        { step: 'B', status: 'done' },
      ],
    }
    expect(planIsComplete(doneWithOpenSub)).toBe(false)
    // a skipped step ignores its substeps
    expect(
      planIsComplete({
        steps: [
          { step: 'A', status: 'skipped', substeps: [{ step: 'a1', status: 'pending' }] },
          { step: 'B', status: 'done' },
        ],
      }),
    ).toBe(true)
  })

  it('derives phase status from its steps', () => {
    expect(phaseStatus({ phase: 'P', steps: [{ step: 'a', status: 'done' }] })).toBe('done')
    expect(phaseStatus({ phase: 'P', steps: [{ step: 'a', status: 'skipped' }, { step: 'b', status: 'done' }] })).toBe('done')
    expect(phaseStatus({ phase: 'P', steps: [{ step: 'a', status: 'skipped' }] })).toBe('skipped')
    expect(phaseStatus({ phase: 'P', steps: [{ step: 'a', status: 'pending' }] })).toBe('pending')
    expect(phaseStatus({ phase: 'P', steps: [{ step: 'a', status: 'pending' }, { step: 'b', status: 'done' }] })).toBe(
      'in_progress',
    )
    expect(phaseStatus({ phase: 'P', steps: [{ step: 'a', status: 'in_progress' }] })).toBe('in_progress')
  })

  it('describes only the open steps for the pending-step nudge (flat)', () => {
    expect(describeOpenPlanSteps(pendingPlan)).toBe('2. Fix (in progress); 3. Test (pending)')
  })

  it('describes open steps and substeps for phased plans', () => {
    const text = describeOpenPlanSteps(phasedPlan)
    expect(text).toContain('Phase “Fix and verify”: 3. Change the parser (in progress)')
    expect(text).toContain('Phase “Fix and verify”: substep 3.2 “Check the log” of “Change the parser” (pending)')
    expect(text).toContain('Phase “Fix and verify”: 4. Run the suite (pending)')
    expect(text).not.toContain('Research')
  })

  it('formats the <plan> prompt block for flat plans', () => {
    const open = formatPlanForPrompt(pendingPlan)
    expect(open.startsWith('<plan>')).toBe(true)
    expect(open.endsWith('</plan>')).toBe(true)
    expect(open).toContain('Progress: 2/4 done, 1 in progress, 1 pending, 1 skipped.')
    expect(open).toContain('2. [in progress] Fix')
    expect(open).toContain('4. [skipped] Skip me')
    expect(open).toContain('Keep this plan current with update_plan')
    expect(open).not.toContain('All steps are finished')
  })

  it('formats the <plan> prompt block with phases and substeps', () => {
    const text = formatPlanForPrompt(phasedPlan)
    expect(text).toContain('Goal: Ship the fix')
    expect(text).toContain('Phase “Research” [done — 2/2 steps]')
    expect(text).toContain('  1. [done] Read the test')
    expect(text).toContain('Phase “Fix and verify” [in progress — 0/2 steps]')
    expect(text).toContain('  3. [in progress] Change the parser')
    expect(text).toContain('     3.2 [pending] Check the log')
    expect(text).toContain('substeps 1/2 done')
    expect(text).toContain('phases 1/2 finished')
  })

  it('says all steps are finished on a complete plan', () => {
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

  it('formats the Continue annotation with every step (flat and phased)', () => {
    const flat = formatPlanForContinue(pendingPlan)
    expect(flat).toContain('2/4 finished')
    expect(flat).toContain('2. [in progress] Fix')
    expect(flat).toContain('3. [pending] Test')
    const phased = formatPlanForContinue(phasedPlan)
    expect(phased).toContain('Phase “Research”: 1. [done] Read the test')
    expect(phased).toContain('3.2 [pending] Check the log')
  })
})

describe('diffPlans — change descriptions', () => {
  const base: PlanState = {
    steps: [
      { step: 'Read the test', status: 'done' },
      { step: 'Fix the parser', status: 'in_progress' },
      { step: 'Run the tests', status: 'pending' },
    ],
  }

  it('ignores pure status changes', () => {
    const next: PlanState = {
      steps: [
        { step: 'Read the test', status: 'done' },
        { step: 'Fix the parser', status: 'done' },
        { step: 'Run the tests', status: 'done' },
      ],
    }
    expect(diffPlans(base, next)).toBe('')
  })

  it('detects added, removed, edited and reordered steps', () => {
    expect(diffPlans(base, { steps: [...base.steps!, { step: 'Write the changelog', status: 'pending' }] })).toContain(
      'added step “Write the changelog”',
    )
    expect(diffPlans(base, { steps: base.steps!.slice(0, 2) })).toContain('removed step “Run the tests”')
    const reordered: PlanState = { steps: [base.steps![0], base.steps![2], base.steps![1]] }
    expect(diffPlans(base, reordered)).toContain('reordered steps')
    const edited: PlanState = {
      steps: [
        { step: 'Read the test', status: 'done' },
        { step: 'Fix the tokenizer precedence', status: 'in_progress' },
        { step: 'Run the tests', status: 'pending' },
      ],
    }
    expect(diffPlans(base, edited)).toContain('edited step “Fix the parser” → “Fix the tokenizer precedence”')
  })

  it('detects substep changes on a step', () => {
    const withSubs: PlanState = {
      steps: [
        base.steps![0],
        {
          step: 'Fix the parser',
          status: 'in_progress',
          substeps: [
            { step: 'Patch precedence', status: 'pending' },
            { step: 'Check the log', status: 'pending' },
          ],
        },
        base.steps![2],
      ],
    }
    expect(diffPlans(base, withSubs)).toContain('added 2 substeps to “Fix the parser”')
    const fewer: PlanState = {
      steps: [base.steps![0], { step: 'Fix the parser', status: 'in_progress', substeps: [{ step: 'Check the log', status: 'pending' }] }, base.steps![2]],
    }
    expect(diffPlans(withSubs, fewer)).toContain('removed substep “Patch precedence” from “Fix the parser”')
    expect(diffPlans(fewer, withSubs)).toContain('added substep “Patch precedence” to “Fix the parser”')
  })

  it('detects phases being added, removed or reordered', () => {
    const grouped: PlanState = {
      phases: [
        { phase: 'Understand', steps: [base.steps![0], base.steps![1]] },
        { phase: 'Verify', steps: [base.steps![2]] },
      ],
    }
    expect(diffPlans(base, grouped)).toContain('grouped into 2 phases')
    expect(diffPlans(grouped, base)).toContain('removed phases')
    const swapped: PlanState = { phases: [grouped.phases![1], grouped.phases![0]] }
    expect(diffPlans(grouped, swapped)).toContain('reordered phases')
    const added: PlanState = {
      phases: [...grouped.phases!, { phase: 'Write up', steps: [{ step: 'Summarise the fix', status: 'pending' }] }],
    }
    const text = diffPlans(grouped, added)
    expect(text).toContain('added phase “Write up”')
    // steps inside a brand-new phase are not double-reported
    expect(text).not.toContain('added step')
  })

  it('returns an empty string when nothing structural changed', () => {
    expect(diffPlans(base, base)).toBe('')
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

  it('keeps phases, substeps and change through turn meta', () => {
    const phased: PlanState = {
      change: 'Grouped into 2 phases',
      explanation: 'Ship it',
      phases: [
        { phase: 'Research', steps: [{ step: 'Read the test', status: 'done', substeps: [{ step: 'Open the file', status: 'done' }] }] },
        { phase: 'Fix', steps: [{ step: 'Change the parser', status: 'in_progress' }] },
      ],
    }
    const turns = parseChatTurns(`## Flowr\n\nok\n\n<!-- turn: ${formatTurnMeta({ plan: phased })} -->`)
    expect(turns[0].meta?.plan).toEqual(phased)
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
    const firstAssistant = history.find((m) => m.role === 'assistant')
    expect(firstAssistant?.content).not.toContain('Old step')
  })
})

describe('update_plan tool', () => {
  const tool = createUpdatePlanTool()

  it('exposes the expected schema (phases / steps / explanation / change) and is not parallel-safe', () => {
    expect(tool.name).toBe('update_plan')
    expect(tool.parallelSafe).toBe(false)
    const props = tool.parameters.properties as Record<string, unknown>
    expect(Object.keys(props)).toEqual(expect.arrayContaining(['steps', 'phases', 'explanation', 'change']))
    expect(tool.parameters.required).toBeUndefined()
  })

  it('returns a confirmation for a valid flat plan', async () => {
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

  it('reports phases and substeps in the confirmation', async () => {
    const out = await tool.execute(
      {
        phases: [
          { phase: 'Research', steps: [{ step: 'Read', status: 'done' }] },
          {
            phase: 'Fix',
            steps: [
              {
                step: 'Change the parser',
                status: 'in_progress',
                substeps: [{ step: 'Patch', status: 'done' }, { step: 'Check', status: 'pending' }],
              },
            ],
          },
        ],
      },
      {},
    )
    expect(out).toContain('Plan updated — 2 steps: 1 done, 1 in progress, 0 pending')
    expect(out).toContain('substeps 1/2 done')
    expect(out).toContain('phases 1/2 finished')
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

describe('step descriptions (dock checklist)', () => {
  it('keeps an optional step description, collapses whitespace and clips to the limit', () => {
    const r = normalizePlanInput({
      steps: [{ step: 'Build', status: 'pending', description: '  Compile the   app\nand run tests  ' }],
    })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.plan.steps?.[0].description).toBe('Compile the app and run tests')

    const r2 = normalizePlanInput({
      steps: [{ step: 'Build', status: 'pending', description: 'x'.repeat(400) }],
    })
    expect(r2.ok).toBe(true)
    if (r2.ok) {
      const d = r2.plan.steps?.[0].description ?? ''
      expect(d.length).toBe(PLAN_DESCRIPTION_MAX_CHARS)
      expect(d.endsWith('…')).toBe(true)
    }
  })

  it('accepts substep descriptions, ignores empty ones, and rejects non-string descriptions', () => {
    const r = normalizePlanInput({
      steps: [
        {
          step: 'Build',
          status: 'in_progress',
          description: '   ',
          substeps: [{ step: 'Compile', status: 'pending', description: 'Run tsc with noEmit' }],
        },
      ],
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.plan.steps?.[0].description).toBeUndefined()
      expect(r.plan.steps?.[0].substeps?.[0].description).toBe('Run tsc with noEmit')
    }
    const r2 = normalizePlanInput({ steps: [{ step: 'Build', status: 'pending', description: 42 }] })
    expect(r2.ok).toBe(true)
    if (r2.ok) expect(r2.plan.steps?.[0].description).toBeUndefined()
  })
})
