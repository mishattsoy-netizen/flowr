import { describe, expect, it } from 'vitest'
import { cleanDescription, normalizeSkillProposal, skillSlug, SKILL_DESCRIPTION_MAX_CHARS } from './agent'
import { checkSkillStructure } from './structure'

function skillBody(): string {
  const rules = Array.from(
    { length: 18 },
    (_, i) => `- Rule ${i + 1}: keep each step small and prove it with a check you actually ran.`,
  ).join('\n')
  return [
    '# Sample Skill',
    '',
    'Core principle: do the thing the right way.',
    '',
    '## When to Use',
    '',
    'Use when the sample workflow runs.',
    '',
    '## Steps',
    '',
    '1. Read the files.',
    '2. Make one small edit.',
    '3. Run the checks.',
    '',
    '## Rules',
    '',
    rules,
    '',
    '## Common rationalizations',
    '',
    '| Excuse | Reality |',
    '|---|---|',
    '| "Just this once" | No exceptions. |',
    '',
    '## Red flags',
    '',
    '- Skipping the checks.',
    '',
  ].join('\n')
}

describe('normalizeSkillProposal (review → Pending)', () => {
  it('accepts a valid skill op, normalises the name and keeps the reason/chat id', () => {
    const p = normalizeSkillProposal(
      { op: 'skill', name: 'Weekly Desk Tidy', description: 'Use when tidying the desk each Friday.', body: skillBody(), reason: 'repeatable' },
      { chatId: 'k_1' },
    )
    expect(p).toMatchObject({
      op: 'skill',
      name: 'weekly-desk-tidy',
      description: 'Use when tidying the desk each Friday.',
      reason: 'repeatable',
      chat_id: 'k_1',
    })
    expect(p?.id).toMatch(/^p_/)
    expect(checkSkillStructure(p!.body)).toEqual([])
  })

  it('rejects anything create_skill would reject', () => {
    const base = { op: 'skill', name: 'ok-name', description: 'Use when x.', body: skillBody() }
    expect(normalizeSkillProposal({ ...base, op: 'create', title: 'x', body: 'y' })).toBeNull()
    expect(normalizeSkillProposal({ ...base, name: 'Bad Name!' })).toBeNull()
    expect(normalizeSkillProposal({ ...base, description: 'Handles things.' })).toBeNull()
    expect(normalizeSkillProposal({ ...base, description: 'Use when x: y.' })).toBeNull()
    expect(normalizeSkillProposal({ ...base, body: '# Too short' })).toBeNull()
    expect(normalizeSkillProposal({ ...base, body: '' })).toBeNull()
  })
})

describe('skill slug + description rules', () => {
  it('skillSlug normalises names and rejects non-kebab input', () => {
    expect(skillSlug('Weekly Review 2')).toBe('weekly-review-2')
    expect(skillSlug('  under_scores_here ')).toBe('under-scores-here')
    expect(skillSlug('bad!')).toBeNull()
    expect(skillSlug('')).toBeNull()
    expect(skillSlug('x'.repeat(65))).toBeNull()
  })

  it('cleanDescription enforces "Use when", length and no colon', () => {
    expect(cleanDescription('Use when reviewing a diff')).toEqual({ description: 'Use when reviewing a diff' })
    expect('error' in cleanDescription('Reviews diffs')).toBe(true)
    expect('error' in cleanDescription('Use when a: b')).toBe(true)
    expect('error' in cleanDescription(`Use when ${'x'.repeat(SKILL_DESCRIPTION_MAX_CHARS)}`)).toBe(true)
    expect('error' in cleanDescription('   ')).toBe(true)
  })
})
