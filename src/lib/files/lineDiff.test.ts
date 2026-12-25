import { describe, expect, it } from 'vitest'
import { diffLines, diffOps, diffStats } from './lineDiff'

describe('lineDiff', () => {
  it('returns only same/add rows for a new file', () => {
    expect(diffOps('', 'a\nb\n')).toEqual([
      { type: 'add', text: 'a' },
      { type: 'add', text: 'b' },
    ])
    expect(diffStats('', 'a\nb\n')).toEqual({ added: 2, removed: 0 })
  })

  it('marks changed lines as del + add with line numbers', () => {
    const rows = diffLines('one\ntwo\nthree\n', 'one\nTWO\nthree\n', 3)
    expect(rows).toEqual([
      { type: 'same', text: 'one', oldNo: 1, newNo: 1 },
      { type: 'del', text: 'two', oldNo: 2 },
      { type: 'add', text: 'TWO', newNo: 2 },
      { type: 'same', text: 'three', oldNo: 3, newNo: 3 },
    ])
    expect(diffStats('one\ntwo\nthree\n', 'one\nTWO\nthree\n')).toEqual({ added: 1, removed: 1 })
  })

  it('collapses long unchanged runs into gaps', () => {
    const before = ['head', ...Array.from({ length: 20 }, (_, i) => `line ${i}`), 'tail'].join('\n')
    const after = before.replace('line 3', 'LINE 3').replace('tail', 'TAIL')
    const rows = diffLines(before, after, 2)
    const gaps = rows.filter((r) => r.type === 'gap')
    expect(gaps.length).toBeGreaterThan(0)
    expect(rows.some((r) => r.type === 'del' && r.text === 'line 3')).toBe(true)
    expect(rows.some((r) => r.type === 'add' && r.text === 'TAIL')).toBe(true)
    // Context kept around the change: line 2 and line 4 (context 2) stay visible as same rows.
    expect(rows.some((r) => r.type === 'same' && r.text === 'line 2')).toBe(true)
    expect(rows.some((r) => r.type === 'same' && r.text === 'line 4')).toBe(true)
    // Lines far from any change are hidden.
    expect(rows.some((r) => r.type === 'same' && r.text === 'line 15')).toBe(false)
  })

  it('handles no change and trailing-newline differences', () => {
    expect(diffOps('same\n', 'same\n')).toEqual([{ type: 'same', text: 'same' }])
    expect(diffStats('same', 'same\n')).toEqual({ added: 0, removed: 0 })
    expect(diffStats('', '')).toEqual({ added: 0, removed: 0 })
  })

  it('ignores CRLF vs LF', () => {
    expect(diffStats('a\r\nb\r\n', 'a\nb\n')).toEqual({ added: 0, removed: 0 })
  })
})
