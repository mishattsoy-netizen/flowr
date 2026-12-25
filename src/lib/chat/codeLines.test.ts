import { describe, expect, it } from 'vitest'
import { countLines, describeCodeStep, describeReasoningStep, lineDiffStats, splitLines } from './codeLines'

describe('splitLines / countLines', () => {
  it('ignores a single trailing newline', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b'])
    expect(splitLines('a\nb')).toEqual(['a', 'b'])
    expect(splitLines('')).toEqual([])
    expect(splitLines('\n')).toEqual([])
    expect(countLines('one line')).toBe(1)
    expect(countLines('a\r\nb\r\n')).toBe(2)
  })
})

describe('lineDiffStats', () => {
  it('counts pure additions and removals', () => {
    expect(lineDiffStats('', 'a\nb\nc')).toEqual({ added: 3, removed: 0 })
    expect(lineDiffStats('a\nb\nc', '')).toEqual({ added: 0, removed: 3 })
    expect(lineDiffStats('same', 'same')).toEqual({ added: 0, removed: 0 })
  })

  it('counts a small edit inside a larger text', () => {
    const before = ['line1', 'line2', 'line3', 'line4'].join('\n')
    const after = ['line1', 'line2 changed', 'line2 added', 'line3', 'line4'].join('\n')
    expect(lineDiffStats(before, after)).toEqual({ added: 2, removed: 1 })
  })

  it('handles a replaced line and an appended line fragment (edit_file style)', () => {
    expect(lineDiffStats('const a = 1\nconst b = 2', 'const a = 10\nconst b = 2')).toEqual({ added: 1, removed: 1 })
    expect(lineDiffStats('const a = 1', 'const a = 1\nconst b = 2')).toEqual({ added: 1, removed: 0 })
  })
})

describe('describeCodeStep', () => {
  const base = { state: 'ok' as const }

  it('write_file → Write + path + added line count + content output', () => {
    const s = describeCodeStep({ ...base, name: 'write_file', args: { path: 'docs/a.md', content: 'one\ntwo\nthree\n' } })
    expect(s).toMatchObject({ verb: 'Write', subject: 'docs/a.md', mono: true, added: 3 })
    expect(s.output).toBe('one\ntwo\nthree\n')
    expect(s.argsText).toContain('"path": "docs/a.md"')
  })

  it('edit_file → Edit + diffstat + coloured diff preview', () => {
    const s = describeCodeStep({
      ...base,
      name: 'edit_file',
      args: { path: 'src/x.ts', old: 'a\nb', new: 'a\nc\nd' },
    })
    expect(s).toMatchObject({ verb: 'Edit', subject: 'src/x.ts', mono: true, added: 2, removed: 1 })
    expect(s.output).toBe('- a\n- b\n+ a\n+ c\n+ d')
  })

  it('run_command → Run + command + exit code + combined output', () => {
    const detail = JSON.stringify({ exit_code: 2, stdout: 'out', stderr: 'err', truncated: false })
    const s = describeCodeStep({
      ...base,
      name: 'run_command',
      args: { command: 'npm  test', description: 'Runs the test suite' },
      detail,
    })
    expect(s).toMatchObject({ verb: 'Run', subject: 'npm test', mono: true, exitCode: 2, note: 'Runs the test suite' })
    expect(s.output).toContain('out')
    expect(s.output).toContain('err')
  })

  it('a running run_command has no exit code yet', () => {
    const s = describeCodeStep({ state: 'running', name: 'run_command', args: { command: 'npm test' } })
    expect(s.exitCode).toBeUndefined()
    expect(s.subject).toBe('npm test')
  })

  it('read_file / list_files / open_in_split / plan', () => {
    expect(describeCodeStep({ ...base, name: 'read_file', args: { path: 'src/a.ts' }, detail: 'code' })).toMatchObject({
      verb: 'Read',
      subject: 'src/a.ts',
      mono: true,
      output: 'code',
    })
    expect(describeCodeStep({ ...base, name: 'list_files', args: {} })).toMatchObject({ verb: 'List', subject: '.', mono: true })
    expect(
      describeCodeStep({ ...base, name: 'open_in_split', args: { kind: 'file', path: 'assets/r.pdf' } }),
    ).toMatchObject({ verb: 'Open', subject: 'assets/r.pdf', note: 'file' })
    const plan = describeCodeStep({
      ...base,
      name: 'update_plan',
      args: {
        phases: [
          { phase: 'A', steps: [{ step: 's1', status: 'done' }, { step: 's2', status: 'in_progress' }] },
          { phase: 'B', steps: [{ step: 's3', status: 'pending' }] },
        ],
      },
    })
    expect(plan).toMatchObject({ verb: 'Plan', subject: '3 items', note: '1/3 done' })
  })

  it('falls back to the tool name with a hint for other tools', () => {
    const s = describeCodeStep({ ...base, name: 'web_search', args: { query: 'weather' }, detail: 'results' })
    expect(s.verb).toBe('search')
    expect(s.subject).toBe('weather')
    expect(s.output).toBe('results')
  })

  it('parses string arguments too', () => {
    const s = describeCodeStep({ ...base, name: 'write_file', args: JSON.stringify({ path: 'a.txt', content: 'x' }) })
    expect(s).toMatchObject({ verb: 'Write', subject: 'a.txt', added: 1 })
  })
})

describe('describeReasoningStep', () => {
  it('uses the first line as subject and notes the line count', () => {
    expect(describeReasoningStep('First thought\nmore\nmore')).toMatchObject({
      verb: 'Think',
      subject: 'First thought',
      note: '3 lines',
      output: 'First thought\nmore\nmore',
    })
    expect(describeReasoningStep('\n**Formatting the status**\nbody').subject).toBe('Formatting the status')
    expect(describeReasoningStep('## Heading\nbody').subject).toBe('Heading')
  })
})
