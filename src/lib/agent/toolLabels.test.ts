import { describe, expect, it } from 'vitest'
import {
  brainPillsFor,
  countWords,
  parseNoteResult,
  parseSearchResults,
  parseVaultRefs,
  parseWebProvider,
  webProviderLabel,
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
    expect(toolStatusLabel('web_search', { query: 'Pskov weather' })).toBe('Searching the web for “Pskov weather”…')
    expect(toolStatusLabel('web_extract', { url: 'https://wttr.in/Pskov?format=j1' })).toBe('Reading wttr.in…')
    expect(toolStatusLabel('read_content', { path: 'notes/Journal/trading-journal.md' })).toBe('Reading trading-journal…')
    expect(toolStatusLabel('create_task', { title: 'Study maths' })).toBe('Creating task “Study maths”…')
    expect(toolStatusLabel('brain_context', {})).toBe('Looking into memory…')
    expect(toolStatusLabel('mystery_tool', {})).toBe('Running mystery_tool…')
    expect(toolStatusLabel('list_tasks', {})).toBe('Listing tasks…')
    expect(toolStatusLabel('update_tasks', { tasks: ['a', 'b', 'c'] })).toBe('Updating 3 tasks…')
    expect(
      toolStatusLabel('run_command', {
        command: 'pip install yt-dlp',
        description: 'Installs the yt-dlp downloader so I can fetch the reel.',
      }),
    ).toBe('Installs the yt-dlp downloader so I can fetch the reel…')
    expect(toolStatusLabel('run_command', { command: 'pip install yt-dlp' })).toBe('Running pip install yt-dlp…')
  })


  it('clips long status labels at word boundaries so they stay one line', () => {
    const label = toolStatusLabel('web_search', { query: 'alpha beta gamma delta epsilon zeta eta theta' })
    expect(label).toBe('Searching the web for “alpha beta gamma delta epsilon”…')
    expect(label).not.toContain('ze”')
    expect(toolStatusLabel('create_task', { title: 'alpha beta gamma delta epsilon zeta eta' })).toBe(
      'Creating task “alpha beta gamma delta epsilon”…',
    )
  })

  it('titles, hints, kinds and raw-data rules', () => {
    expect(toolTitle('create_content')).toBe('Wrote a note')
    expect(toolTitle('unknown_tool')).toBe('unknown tool')
    expect(toolArgHint('search_content', { query: 'maturita' })).toBe('maturita')
    expect(toolArgHint('web_extract', { url: 'https://example.com/a/b' })).toBe('example.com/a/b')
    expect(toolArgHint('web_search', { query: 'x'.repeat(80) })).toHaveLength(52)
    expect(
      toolArgHint('run_command', { command: 'pip install yt-dlp', description: 'Installs the video downloader' }),
    ).toBe('Installs the video downloader')
    expect(toolArgHint('run_command', { command: 'echo hi' })).toBe('echo hi')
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

  it('parses the web provider from search and extract details', () => {
    expect(parseWebProvider('Search results for "news" — provider: tavily\n\n1. A\n   https://a.test')).toEqual({
      raw: 'tavily',
      label: 'Tavily',
    })
    expect(parseWebProvider('No results for "zzz" (provider: ddgs).')?.label).toBe('Free')
    expect(parseWebProvider('Search results — provider: searxng, cached')?.label).toBe('SearXNG')
    expect(parseWebProvider('Title: A\nURL: https://a.test\nProvider: jina-reader\n\nBody')?.label).toBe('Free')
    expect(parseWebProvider('Title: A\nURL: https://a.test\nProvider: local\n\nBody')?.label).toBe('Free')
    expect(parseWebProvider('Title: A\nProvider: firecrawl\n\nBody')?.label).toBe('Firecrawl')
    expect(parseWebProvider('just a snippet with no provider')).toBeNull()
    expect(webProviderLabel('brave')).toBe('Brave')
    expect(webProviderLabel('exa')).toBe('Exa')
    expect(webProviderLabel('custom-search')).toBe('Custom-search')
  })

  it('taskPillsFor covers create, update and list', () => {
    expect(taskPillsFor('create_task', { title: 'Buy paint', status: 'in-progress' })).toEqual([
      { title: 'Buy paint', status: 'in-progress' },
    ])
    expect(taskPillsFor('create_task', { title: 'Buy paint' })).toEqual([{ title: 'Buy paint', status: 'todo' }])
    expect(
      taskPillsFor('update_tasks', { tasks: ['A', 'B'] }, 'Updated 2 tasks: "A" (done), "B" (in-progress).'),
    ).toEqual([
      { title: 'A', status: 'done' },
      { title: 'B', status: 'in-progress' },
    ])
    expect(taskPillsFor('update_tasks', { tasks: ['Squeaky hinge'], done: true })).toEqual([
      { title: 'Squeaky hinge', status: 'done' },
    ])
    const listed = [
      '- [ ] Study maths — status=todo · priority=high · due=2027-05-20',
      '- [x] Buy cat food — status=done · tags=errands',
      '- [ ] Fix hinge — status=in-progress · folder=Home',
    ].join('\n')
    expect(taskPillsFor('list_tasks', {}, listed)).toEqual([
      { title: 'Study maths', status: 'todo' },
      { title: 'Buy cat food', status: 'done' },
      { title: 'Fix hinge', status: 'in-progress' },
    ])
    expect(taskPillsFor('list_tasks', {}, 'No tasks yet.')).toEqual([])
    expect(taskPillsFor('web_search', { query: 'x' })).toEqual([])
  })

  it('parseVaultRefs turns vault listings into pills', () => {
    const text = [
      '[note] notes/new-note-2.md — New Note',
      '[folder] notes/untitled/',
      '[note] notes/untitled/untitled-note.md — Untitled Note',
      '[canvas] canvases/board.excalidraw — Mood board',
      '[note] notes/x.md "X note" — some snippet here',
      '[note] notes/plain.md',
      'not a ref',
    ].join('\n')
    expect(parseVaultRefs(text)).toEqual([
      { kind: 'note', title: 'New Note', path: 'notes/new-note-2.md' },
      { kind: 'folder', title: 'untitled', path: 'notes/untitled' },
      { kind: 'note', title: 'Untitled Note', path: 'notes/untitled/untitled-note.md' },
      { kind: 'canvas', title: 'Mood board', path: 'canvases/board.excalidraw' },
      { kind: 'note', title: 'X note', path: 'notes/x.md', snippet: 'some snippet here' },
      { kind: 'note', title: 'plain', path: 'notes/plain.md' },
    ])
  })

  it('parseNoteResult reads created/updated note text', () => {
    expect(parseNoteResult('Created note "Trading Journal" at notes/Journal/trading-journal.md.')).toEqual({
      kind: 'note',
      title: 'Trading Journal',
      path: 'notes/Journal/trading-journal.md',
    })
    expect(parseNoteResult('Updated note "Draft" at notes/draft.md.')).toEqual({
      kind: 'note',
      title: 'Draft',
      path: 'notes/draft.md',
    })
    expect(parseNoteResult('No results for "x".')).toBeNull()
  })

  it('brainPillsFor parses memory add/update results into brain pills', () => {
    expect(brainPillsFor('brain_add_node', { label: 'Prefers tea' }, 'Added memory node "Prefers tea" — id b_12345678, path brain/main/prefers-tea.md.')).toEqual([
      { kind: 'brain', title: 'Prefers tea', path: 'brain/main/prefers-tea.md' },
    ])
    expect(brainPillsFor('brain_update_node', { id: 'b_12345678' }, 'Updated brain node b_12345678 "Prefers tea".')).toEqual([
      { kind: 'brain', title: 'Prefers tea' },
    ])
    expect(brainPillsFor('brain_remove_node', { id: 'b_12345678' }, '{}')).toEqual([])
  })

  it('countWords counts streamed words', () => {
    expect(countWords('')).toBe(0)
    expect(countWords('  ')).toBe(0)
    expect(countWords('one two  three\nfour')).toBe(4)
  })

  it('widget steps read as Building / Built a widget', () => {
    expect(toolStatusLabel('render_widget', { title: 'Coffee tracker' })).toBe('Building widget Coffee tracker…')
    expect(toolStatusLabel('render_widget', {})).toBe('Building widget…')
    expect(toolTitle('render_widget', { title: 'Coffee tracker' })).toBe('Built a widget')
    expect(toolArgHint('render_widget', { title: 'Coffee tracker' })).toBe('Coffee tracker')
  })
})
