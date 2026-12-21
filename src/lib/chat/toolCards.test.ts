import { describe, expect, it } from 'vitest'
import {
  cardDeadline,
  formatCountdown,
  formatQuestionnaireFollowUp,
  formatToolCardComment,
  latestQuestionnaire,
  normalizeQuestionnaireInput,
  parseQuestionnairePayload,
  parseToolCardLine,
  type QuestionnairePayload,
} from './toolCards'
import { parseChatTurns } from './transcript'
import { createAskUserTool } from '@/lib/agent/tools/askUser'

const VALID = {
  title: 'How should I get the transcript?',
  intro: 'Pick one way.',
  questions: [
    {
      id: 'approach',
      question: 'Which approach?',
      type: 'single',
      options: [
        { label: 'Local transcription', description: 'Downloads audio and transcribes on this PC' },
        { label: 'Paste it yourself' },
        { label: 'Other' },
      ],
    },
    { id: 'multi', question: 'What else?', type: 'multi', options: ['Notes', 'Summary'] },
    { id: 'extra', question: 'Anything else?', type: 'text', optional: true },
  ],
}

describe('questionnaire validation', () => {
  it('normalizes questions, adds ids, drops a model-supplied Other option and keeps types', () => {
    const r = normalizeQuestionnaireInput(VALID, { id: 'ask_test', now: 1000 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.payload).toMatchObject({ kind: 'ask_user', id: 'ask_test', at: 1000, title: 'How should I get the transcript?' })
    expect(r.payload.questions).toHaveLength(3)
    expect(r.payload.questions[0]).toMatchObject({ id: 'approach', type: 'single' })
    expect(r.payload.questions[0].options.map((o) => o.label)).toEqual(['Local transcription', 'Paste it yourself'])
    expect(r.payload.questions[1]).toMatchObject({ type: 'multi', options: [{ label: 'Notes' }, { label: 'Summary' }] })
    expect(r.payload.questions[2]).toMatchObject({ type: 'text', options: [], optional: true })
  })

  it('generates unique ids and defaults missing types to single', () => {
    const r = normalizeQuestionnaireInput({
      questions: [
        { question: 'First?', options: ['A', 'B'] },
        { id: 'q1', question: 'Second?', options: ['C', 'D'] },
      ],
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.payload.questions.map((q) => q.id)).toEqual(['q1', 'q1-2'])
    expect(r.payload.questions.every((q) => q.type === 'single')).toBe(true)
  })

  it('rejects malformed questionnaires with fixable errors', () => {
    expect(normalizeQuestionnaireInput({}).ok).toBe(false)
    expect(normalizeQuestionnaireInput({ questions: [] }).ok).toBe(false)
    expect(normalizeQuestionnaireInput({ questions: [{ question: 'Pick', options: ['Only one'] }] }).ok).toBe(false)
    expect(normalizeQuestionnaireInput({ questions: [{ question: 'Pick', options: ['A', 'A'] }] }).ok).toBe(false)
    expect(normalizeQuestionnaireInput({ questions: [{ question: 'Pick', options: ['A', 'Other'] }] }).ok).toBe(false)
    expect(
      normalizeQuestionnaireInput({
        questions: Array.from({ length: 7 }, (_, i) => ({ question: `Q${i}`, options: ['A', 'B'] })),
      }).ok,
    ).toBe(false)
    const long = normalizeQuestionnaireInput({
      questions: [{ question: 'Q', options: ['A'.repeat(120), 'B'.repeat(120)], optional: true }],
      title: 't'.repeat(400),
      intro: 'i'.repeat(500),
    })
    expect(long.ok).toBe(true)
  })

  it('parses payloads, resolves latest questionnaire and ignores junk', () => {
    const r = normalizeQuestionnaireInput(VALID, { id: 'ask_x', now: 42 })
    if (!r.ok) throw new Error(r.error)
    const json = JSON.stringify(r.payload)
    expect(parseQuestionnairePayload(json)).toMatchObject({ id: 'ask_x', at: 42 })
    expect(parseQuestionnairePayload('{"kind":"ask_user"}')).toBeNull()
    expect(parseQuestionnairePayload('not json')).toBeNull()
    expect(
      latestQuestionnaire([
        { name: 'ask_user', detail: json },
        { name: 'create_task', detail: '{}' },
      ])?.id,
    ).toBe('ask_x')
  })
})

describe('tool card records', () => {
  const card = {
    id: 'ask_1',
    kind: 'ask_user' as const,
    status: 'answered' as const,
    at: 100,
    title: 'Questions',
    answers: [{ question: 'Which?', answer: 'Local' }],
  }

  it('formats and parses card comments, including --> escaping', () => {
    const line = formatToolCardComment({ ...card, title: 'What --> now' })
    expect(line.startsWith('<!-- card: ')).toBe(true)
    expect(line).not.toContain('--> now')
    const parsed = parseToolCardLine(line)
    expect(parsed).toMatchObject({ id: 'ask_1', status: 'answered', title: 'What --> now' })
  })

  it('attaches card comments to the preceding turn in parseChatTurns', () => {
    const body = `## User\n\nhi\n\n## Flowr\n\nChoose below\n\n<!-- tool: {"name":"ask_user","ok":true,"args":{}} -->\n\n${formatToolCardComment(card)}`
    const turns = parseChatTurns(body)
    expect(turns).toHaveLength(2)
    expect(turns[1].content).toBe('Choose below')
    expect(turns[1].cards?.[0]).toMatchObject({ id: 'ask_1', answers: [{ question: 'Which?', answer: 'Local' }] })
    expect(turns[1].tools).toHaveLength(1)
  })

  it('parses deletion cards', () => {
    const line = formatToolCardComment({
      id: 'del_1',
      kind: 'delete',
      status: 'deleted',
      at: 200,
      items: [{ kind: 'task', title: 'Old task', path: 'tasks/old.md' }],
    })
    expect(parseToolCardLine(line)).toMatchObject({
      kind: 'delete',
      status: 'deleted',
      items: [{ kind: 'task', title: 'Old task', path: 'tasks/old.md' }],
    })
  })
})

describe('questionnaire follow-up + timeouts', () => {
  const payload: QuestionnairePayload = {
    kind: 'ask_user',
    id: 'ask_1',
    title: 'Pick',
    at: 1000,
    questions: [{ id: 'q1', question: 'Which?', type: 'single', options: [{ label: 'A' }, { label: 'B' }] }],
  }

  it('formats hidden follow-up answers with skipped items', () => {
    const text = formatQuestionnaireFollowUp(payload, [
      { question: 'Which?', answer: 'A' },
      { question: 'Extra?', answer: '' },
    ])
    expect(text).toContain('Here are my answers')
    expect(text).toContain('1. Which?\n   Answer: A')
    expect(text).toContain('2. Extra?\n   Answer: Skipped')
  })

  it('computes deadlines, countdowns and never-mode', () => {
    expect(cardDeadline(1000, 3)).toBe(1000 + 180_000)
    expect(cardDeadline(1000, 0)).toBeNull()
    expect(cardDeadline(1000, -1)).toBeNull()
    expect(cardDeadline(undefined, 3)).toBeNull()
    expect(formatCountdown(179_000)).toBe('2:59')
    expect(formatCountdown(0)).toBe('0:00')
  })
})

describe('ask_user tool', () => {
  it('is registered as a non-approval tool with a provider-safe schema and validates input', async () => {
    const tool = createAskUserTool()
    expect(tool.name).toBe('ask_user')
    expect(tool.parallelSafe).toBe(false)
    expect(tool.approvalGated).toBe(false)
    expect((tool.parameters as { required?: string[] }).required).toEqual(['questions'])
    const bad = JSON.parse(await tool.execute({ questions: [] }, {}))
    expect(bad.error).toMatch(/non-empty array/i)
    const ok = JSON.parse(await tool.execute(VALID, {}))
    expect(ok).toMatchObject({ kind: 'ask_user' })
    expect(ok.questions).toHaveLength(3)
    expect(ok.questions[0].options.map((o: { label: string }) => o.label)).toEqual(['Local transcription', 'Paste it yourself'])
  })
})
