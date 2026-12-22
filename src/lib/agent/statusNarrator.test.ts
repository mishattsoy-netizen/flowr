import { describe, expect, it } from 'vitest'
import { finalStatusFor, hostToolStatus, narratePrompt, toolNarration } from './statusNarrator'

describe('hierarchical status narration', () => {
  it('derives who/what/final phrases from the request', () => {
    expect(narratePrompt('who is elon musk')).toMatchObject({
      working: 'Finding out who elon musk is',
      final: 'Answered who elon musk is',
      genericFinal: false,
      preferToolFinal: true,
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
    expect(finalStatusFor(n, ['web_search'])).toBe('Searched the web')
    expect(finalStatusFor(n, ['web_search'], true)).toBeNull()
    expect(finalStatusFor(narratePrompt('build a study plan'), ['ask_user'])).toBe('Asked you a few questions')
  })

  it('hides status for quick no-tool, no-thinking replies', () => {
    const hi = narratePrompt('how are you?')
    expect(hi.smalltalk).toBe(true)
    expect(finalStatusFor(hi, [], false, { hasThinking: false, durationMs: 3000 })).toBeNull()
    expect(finalStatusFor(hi, [], false, { hasThinking: false, durationMs: 12000 })).toBe('Replied')
    expect(finalStatusFor(hi, [], false, { hasThinking: true, durationMs: 3000 })).toBe('Replied')
    expect(finalStatusFor(hi, ['web_search'], false, { durationMs: 3000 })).toBe('Searched the web')
    expect(finalStatusFor(narratePrompt('what is two plus two'), [], false, { durationMs: 2000 })).toBeNull()
    expect(finalStatusFor(narratePrompt('write a long essay about Rome'), [], false, { durationMs: 20000 })).toBe('Wrote a long essay about Rome')
  })

  it('uses action summaries instead of echoing info-seeking requests, and counts vault actions', () => {
    const lookup = narratePrompt('find out who is b4ne.vfx and write report in chat')
    expect(lookup).toMatchObject({ working: 'Finding out who b4ne.vfx is', final: 'Answered who b4ne.vfx is', preferToolFinal: true })
    expect(finalStatusFor(lookup, ['web_search', 'web_extract'])).toBe('Searched the web')
    expect(finalStatusFor(lookup, ['brain_context', 'brain_context', 'brain_context'])).toBe('Recalled 3 memories')
    expect(finalStatusFor(lookup, Array(10).fill('read_content'))).toBe('Read 10 notes')
    // action tasks keep their custom past-tense summary
    expect(finalStatusFor(narratePrompt('build a study plan for next month'), ['create_content'])).toBe('Built a study plan for next month')
    expect(toolNarration(['web_search', 'read_content'])).toBe('Searched the web and read a note')
  })
})
