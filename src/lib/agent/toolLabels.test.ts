import { describe, expect, it } from 'vitest'
import {
  parseSearchResults,
  taskPillsFor,
  showsRawData,
  toolArgHint,
  toolKind,
  toolStatusLabel,
  toolTitle,
  urlHost,
} from './toolLabels'

describe('toolLabels', () => {
  it('present-tense status labels', () => {
    expect(toolStatusLabel('web_search', { query: 'Pskov weather' })).toBe('Searching the web for “Pskov weather”')
    expect(toolStatusLabel('web_extract', { url: 'https://wttr.in/Pskov?format=j1' })).toBe('Reading wttr.in')
    expect(toolStatusLabel('read_content', { path: 'notes/Journal/trading-journal.md' })).toBe('Reading trading-journal')
    expect(toolStatusLabel('create_task', { title: 'Study maths' })).toBe('Creating task “Study maths”')
    expect(toolStatusLabel('brain_context', {})).toBe('Looking into memory')
    expect(toolStatusLabel('mystery_tool', {})).toBe('Running mystery_tool')
  })

  it('titles, hints, kinds and raw-data rules', () => {
    expect(toolTitle('create_content')).toBe('Wrote a note')
    expect(toolTitle('unknown_tool')).toBe('unknown tool')
    expect(toolArgHint('search_content', { query: 'maturita' })).toBe('maturita')
    expect(toolArgHint('web_extract', { url: 'https://example.com/a/b' })).toBe('example.com/a/b')
    expect(toolArgHint('web_search', { query: 'x'.repeat(80) })).toHaveLength(52)
    expect(toolKind('web_search')).toBe('web')
    expect(toolKind('create_task')).toBe('task')
    expect(toolKind('update_content')).toBe('note')
    expect(toolKind('brain_link')).toBe('brain')
    expect(toolKind('other')).toBe('other')
    expect(showsRawData('update_content')).toBe(true)
    expect(showsRawData('web_extract')).toBe(false)
    expect(showsRawData('web_search')).toBe(false)
  })

  it('urlHost strips www and scheme', () => {
    expect(urlHost('https://www.example.com/x')).toBe('example.com')
    expect(urlHost('wttr.in/Pskov')).toBe('wttr.in')
  })

  it('parses web_search result text', () => {
    const text = [
      'Search results for "Pskov weather" — provider: ddgs',
      '',
      '1. Pskov weather today',
      '   https://example.com/weather',
      '   Fog, +2°C',
      '2. Second result',
      '   https://other.org/page',
      '3. Inline style — https://inline.net/x',
    ].join('\n')
    const res = parseSearchResults(text)
    expect(res).toHaveLength(3)
    expect(res[0]).toEqual({ title: 'Pskov weather today', url: 'https://example.com/weather', snippet: 'Fog, +2°C' })
    expect(res[1]).toEqual({ title: 'Second result', url: 'https://other.org/page' })
    expect(res[2]).toEqual({ title: 'Inline style', url: 'https://inline.net/x' })
    expect(parseSearchResults('No results')).toEqual([])
  })

  it('taskPillsFor covers create, update and list', () => {
    expect(taskPillsFor('create_task', { title: 'Buy paint', status: 'in-progress' })).toEqual([
      { title: 'Buy paint', status: 'in-progress' },
    ])
    expect(taskPillsFor('create_task', { title: 'Buy paint' })).toEqual([{ title: 'Buy paint', status: 'todo' }])
    expect(
      taskPillsFor('update_task', { task: 'Old title', done: true }, 'Updated task "New title" — status done.'),
    ).toEqual([{ title: 'New title', status: 'done' }])
    expect(
      taskPillsFor('update_task', { task: 'Squeaky hinge' }, 'Updated task "Squeaky hinge" — status in-progress.'),
    ).toEqual([{ title: 'Squeaky hinge', status: 'in-progress' }])
    const listed = [
      '- [ ] Study maths — status=todo · priority=high · due=2027-05-20',
      '- [x] Buy cat food — status=done · tags=errands',
      '- [ ] Fix hinge — status=in-progress · workspace=Home',
    ].join('\n')
    expect(taskPillsFor('list_tasks', {}, listed)).toEqual([
      { title: 'Study maths', status: 'todo' },
      { title: 'Buy cat food', status: 'done' },
      { title: 'Fix hinge', status: 'in-progress' },
    ])
    expect(taskPillsFor('list_tasks', {}, 'No tasks yet.')).toEqual([])
    expect(taskPillsFor('web_search', { query: 'x' })).toEqual([])
  })
})
