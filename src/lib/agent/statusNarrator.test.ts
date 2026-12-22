import { describe, expect, it } from 'vitest'
import { finalStatusFor, hostToolStatus, hostToolStatusForCount, narratePrompt, toolNarration } from './statusNarrator'

describe('hierarchical status narration', () => {
  it('derives who/what/action phrases and marks small talk', () => {
    expect(narratePrompt('who is elon musk')).toMatchObject({ working: 'Finding out who elon musk is' })
    expect(narratePrompt('build a study plan for next month')).toMatchObject({ working: 'Building a study plan for next month' })
    expect(narratePrompt('how are you?')).toMatchObject({ working: 'Replying', smalltalk: true })
    expect(narratePrompt('find out who is b4ne.vfx and write report in chat')).toMatchObject({
      working: 'Finding out who b4ne.vfx is',
    })
  })

  it('keeps local tool fallbacks short', () => {
    expect(hostToolStatus('web_search')).toBe('Searching the web')
    expect(hostToolStatus('read_content')).toBe('Reading a note')
    expect(hostToolStatus('create_task')).toBe('Creating a task')
    expect(hostToolStatus('brain_add_node')).toBe('Saving a memory')
  })


  it('aggregates repeated host tool labels with a count and pluralizes them', () => {
    expect(hostToolStatusForCount('read_content', 1)).toBe('Reading a note')
    expect(hostToolStatusForCount('read_content', 5)).toBe('Reading notes (5)')
    expect(hostToolStatusForCount('create_task', 2)).toBe('Creating tasks (2)')
    expect(hostToolStatusForCount('brain_add_node', 2)).toBe('Saving memories (2)')
    expect(hostToolStatusForCount('run_command', 2)).toBe('Running commands (2)')
    expect(hostToolStatusForCount('web_extract', 2)).toBe('Reading web pages (2)')
    expect(hostToolStatusForCount('web_search', 2)).toBe('Searching the web (2)')
    expect(hostToolStatusForCount('update_tasks', 2)).toBe('Updating tasks (2)')
  })

  it('uses tool action summaries instead of echoing the request', () => {
    expect(toolNarration(['web_search', 'web_extract'])).toBe('Searched the web')
    expect(toolNarration(['brain_context', 'brain_context', 'brain_context'])).toBe('Recalled 3 memories')
    expect(toolNarration(Array(10).fill('read_content'))).toBe('Read 10 notes')
    expect(toolNarration(['brain_add_node'])).toBe('Saved a memory')
    expect(toolNarration(['create_task'])).toBe('Created a task')
    expect(toolNarration(['update_content'])).toBe('Edited a note')
    expect(toolNarration(['web_search', 'read_content'])).toBe('Searched the web and read a note')
  })

  it('prefers model-written custom statuses, then action summaries, then nothing', () => {
    const lookup = narratePrompt('find out who is b4ne.vfx and write report in chat')
    expect(finalStatusFor(lookup, ['web_search'], false, { hasThinking: true, durationMs: 14000 })).toBe('Searched the web')
    expect(
      finalStatusFor(lookup, ['web_search'], false, {
        hasThinking: true,
        durationMs: 14000,
        customStatuses: ['Preparing a showcase', 'Checking how LaTeX renders in chat'],
      }),
    ).toBe('Checking how LaTeX renders in chat')
    expect(finalStatusFor(lookup, ['web_search'], false, { customStatuses: ['Searching for rankings'], durationMs: 5000 })).toBe('Searching for rankings')
    // ask_user fallback only when the model did not narrate
    expect(finalStatusFor(lookup, ['ask_user'], false, { durationMs: 15000 })).toBe('Asked you a few questions')
    expect(finalStatusFor(lookup, ['ask_user'], false, { durationMs: 15000, customStatuses: ['Double-checking with you'] })).toBe('Double-checking with you')
  })

  it('hides status for quick no-tool, no-thinking replies', () => {
    const hi = narratePrompt('how are you?')
    expect(hi.smalltalk).toBe(true)
    expect(finalStatusFor(hi, [], false, { hasThinking: false, durationMs: 3000 })).toBe('Replied')
    expect(finalStatusFor(hi, [], false, { hasThinking: true, durationMs: 3000 })).toBe('Replied')
    expect(finalStatusFor(narratePrompt('show your formatting capabilities'), [], false, { durationMs: 4000, customStatuses: ['Preparing a formatting showcase'] })).toBe('Preparing a formatting showcase')
    expect(finalStatusFor(hi, [], false, { hasThinking: false, durationMs: 12000 })).toBe('Replied')
    expect(finalStatusFor(hi, ['web_search'], false, { durationMs: 3000 })).toBe('Searched the web')
    expect(finalStatusFor(narratePrompt('hey'), [], false, { durationMs: 2000, customStatuses: ['Greeting the user'] })).toBe('Greeting the user')
    expect(finalStatusFor(narratePrompt('hey'), [], false, { durationMs: 2000 })).toBe('Greeted the user')
    expect(finalStatusFor(narratePrompt('what is two plus two'), [], false, { durationMs: 2000 })).toBe('Answered what two plus two is')
    expect(finalStatusFor(narratePrompt('write a long essay about Rome'), [], false, { hasThinking: true, durationMs: 20000 })).toBe('Wrote a long essay about Rome')
  })
})
