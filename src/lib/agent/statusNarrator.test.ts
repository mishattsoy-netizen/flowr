import { describe, expect, it } from 'vitest'
import { finalStatusFor, hostToolStatus, narratePrompt } from './statusNarrator'

describe('hierarchical status narration', () => {
  it('derives who/what/final phrases from the request', () => {
    expect(narratePrompt('who is elon musk')).toEqual({
      working: 'Finding out who elon musk is',
      final: 'Answered who elon musk is',
      genericFinal: false,
    })
    expect(narratePrompt('who is Timothée Chalamet?').final).toBe('Answered who Timothée Chalamet is')
    expect(narratePrompt('what is a vector database')).toMatchObject({
      working: 'Finding out what a vector database is',
      final: 'Answered what a vector database is',
    })
  })

  it('handles build/help/edit/summarize/notes prompts like a short process summary', () => {
    expect(narratePrompt('build a study plan for next month')).toMatchObject({
      working: 'Building a study plan for next month',
      final: 'Built a study plan for next month',
    })
    expect(narratePrompt('help me with my trading journal')).toMatchObject({
      working: 'Helping with my trading journal',
      final: 'Helped with my trading journal',
    })
    expect(narratePrompt('edit my note about Dune')).toMatchObject({ working: 'Editing my note about Dune', final: 'Edited my note about Dune' })
    expect(narratePrompt('summarize report.pdf and create a note')).toMatchObject({
      working: 'Summarizing report.pdf',
      final: 'Summarized report.pdf and created a note',
    })
  })

  it('falls back to attachments/review/greeting/working labels', () => {
    expect(narratePrompt('', true)).toMatchObject({ working: 'Reviewing your attachments', final: 'Reviewed your attachments' })
    expect(narratePrompt('hey')).toMatchObject({ working: 'Replying', final: 'Replied' })
    expect(narratePrompt('sounds good, do that')).toMatchObject({ working: 'Working on your request' })
  })

  it('keeps local tool fallbacks short and hierarchical', () => {
    expect(hostToolStatus('web_search')).toBe('Searching the web')
    expect(hostToolStatus('search_content')).toBe('Searching notes')
    expect(hostToolStatus('mystery')).toBe('Working on your request')
  })

  it('refines the generic final label from tools and skips it when stopped', () => {
    const n = narratePrompt('go ahead and do it')
    expect(finalStatusFor(n, ['update_content'])).toBe('Edited a note')
    expect(finalStatusFor(n, ['web_search'])).toBe('Answered your question')
    expect(finalStatusFor(n, ['web_search'], true)).toBeNull()
    expect(finalStatusFor(narratePrompt('build a study plan'), ['ask_user'])).toBe('Asked you a few questions')
  })
})
