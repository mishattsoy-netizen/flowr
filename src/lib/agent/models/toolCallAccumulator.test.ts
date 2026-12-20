import { describe, it, expect } from 'vitest'
import { ToolCallAccumulator, finalizeToolCalls, isArgumentsClosed } from './toolCallAccumulator'

describe('isArgumentsClosed', () => {
  it('is true once brackets balance (trailing comma is fine, not strict JSON)', () => {
    expect(isArgumentsClosed('{"path":"a.md"}')).toBe(true)
    expect(isArgumentsClosed('{"a":1,}')).toBe(true)
    expect(isArgumentsClosed('{"a":[1,{"b":2}]}')).toBe(true)
  })
  it('is false while brackets are open or nothing was sent yet', () => {
    expect(isArgumentsClosed('')).toBe(false)
    expect(isArgumentsClosed('{')).toBe(false)
    expect(isArgumentsClosed('{"path":"a')).toBe(false)
    expect(isArgumentsClosed('{"a":[1,2]')).toBe(false)
  })
  it('ignores brackets inside strings and escaped quotes', () => {
    expect(isArgumentsClosed('{"text":"}}} [ {"}')).toBe(true)
    expect(isArgumentsClosed('{"text":"a\\"}"}')).toBe(true)
    expect(isArgumentsClosed('{"text":"open { bracket')).toBe(false)
  })
})

describe('ToolCallAccumulator', () => {
  it('joins argument fragments and keeps parallel calls by index', () => {
    const acc = new ToolCallAccumulator()
    acc.feed({ index: 0, id: 'call_a', function: { name: 'read_content', arguments: '{"path":' } })
    acc.feed({ index: 1, id: 'call_b', function: { name: 'list_tasks', arguments: '{}' } })
    acc.feed({ index: 0, function: { arguments: '"notes/a.md"}' } })
    const calls = acc.materialize()
    expect(calls).toEqual([
      { id: 'call_a', name: 'read_content', arguments: '{"path":"notes/a.md"}' },
      { id: 'call_b', name: 'list_tasks', arguments: '{}' },
    ])
  })

  it('assigns the name instead of appending when providers repeat it every chunk', () => {
    const acc = new ToolCallAccumulator()
    for (const part of ['{"query":', '"flowr"', '}']) {
      acc.feed({ index: 0, id: 'c1', function: { name: 'web_search', arguments: part } })
    }
    expect(acc.materialize()[0]).toEqual({ id: 'c1', name: 'web_search', arguments: '{"query":"flowr"}' })
  })

  it('opens a new slot when Ollama-style providers reuse index 0 with a fresh id and name', () => {
    const acc = new ToolCallAccumulator()
    acc.feed({ index: 0, id: 'call_1', function: { name: 'read_content', arguments: '{"path":"a.md"}' } })
    acc.feed({ index: 0, id: 'call_2', function: { name: 'list_content', arguments: '{"dir":""}' } })
    const calls = acc.materialize()
    expect(calls).toHaveLength(2)
    expect(calls[0]).toMatchObject({ id: 'call_1', name: 'read_content' })
    expect(calls[1]).toMatchObject({ id: 'call_2', name: 'list_content', arguments: '{"dir":""}' })
  })

  it('opens a new slot for the same tool repeated after its arguments closed, but not mid-args', () => {
    const same = new ToolCallAccumulator()
    same.feed({ index: 0, id: 'c1', function: { name: 'read_content', arguments: '{"path":"a.md"}' } })
    same.feed({ index: 0, id: 'c2', function: { name: 'read_content', arguments: '{"path":"b.md"}' } })
    expect(same.materialize().map((c) => c.id)).toEqual(['c1', 'c2'])

    const mid = new ToolCallAccumulator()
    mid.feed({ index: 0, id: 'c1', function: { name: 'read_content', arguments: '{"path":' } })
    mid.feed({ index: 0, id: 'c2', function: { name: 'read_content', arguments: '"a.md"}' } })
    expect(mid.materialize()).toEqual([{ id: 'c1', name: 'read_content', arguments: '{"path":"a.md"}' }])
  })

  it('handles a fresh id without a name as the same call (LM Studio/Kimi style fragments)', () => {
    const acc = new ToolCallAccumulator()
    acc.feed({ index: 0, id: 'c1', function: { name: 'web_search', arguments: '{"query":' } })
    acc.feed({ index: 0, id: 'c2', function: { arguments: '"abc"}' } })
    expect(acc.materialize()).toEqual([{ id: 'c1', name: 'web_search', arguments: '{"query":"abc"}' }])
  })

  it('stringifies integer ids and synthesises missing ones', () => {
    const acc = new ToolCallAccumulator()
    acc.feed({ index: 0, id: 42, function: { name: 'list_tasks', arguments: '{}' } })
    acc.feed({ index: 1, function: { name: 'list_content', arguments: '{}' } })
    const calls = acc.materialize()
    expect(calls[0].id).toBe('42')
    expect(calls[1].id).toBe('call_1_list_content')
  })

  it('accepts arguments sent as an object and ignores null/empty deltas', () => {
    const acc = new ToolCallAccumulator()
    acc.feed(null)
    acc.feed(undefined)
    acc.feed({ index: 0, id: 'c1', function: { name: 'create_task', arguments: { title: 'x' } } })
    expect(acc.materialize()[0].arguments).toBe('{"title":"x"}')
  })
})

describe('finalizeToolCalls', () => {
  const tools = [
    { name: 'list_tasks', parameters: { type: 'object', properties: {} } },
    { name: 'create_task', parameters: { type: 'object', required: ['title'], properties: { title: { type: 'string' } } } },
  ]

  it('turns empty arguments into {} only when the tool has no required parameters', () => {
    const out = finalizeToolCalls(
      [
        { id: 'a', name: 'list_tasks', arguments: '' },
        { id: 'b', name: 'create_task', arguments: '   ' },
      ],
      'tool_calls',
      tools,
    )
    expect(out[0]).toMatchObject({ arguments: '{}' })
    expect(out[0].truncated).toBeUndefined()
    expect(out[1]).toMatchObject({ arguments: '' })
    expect(out[1].truncated).toBeUndefined()
  })

  it('marks incomplete arguments with no finish_reason as truncated (dropped stream)', () => {
    const out = finalizeToolCalls([{ id: 'a', name: 'read_content', arguments: '{"path":"no' }], null)
    expect(out[0].truncated).toBe(true)
    const empty = finalizeToolCalls([{ id: 'b', name: 'list_tasks', arguments: '' }], null)
    expect(empty[0].truncated).toBe(true)
  })

  it('keeps malformed arguments with a finish_reason intact so the loop can report them', () => {
    const out = finalizeToolCalls([{ id: 'a', name: 'read_content', arguments: '{"path": }' }], 'tool_calls')
    expect(out[0]).toEqual({ id: 'a', name: 'read_content', arguments: '{"path": }' })
  })

  it('passes valid JSON through unchanged and synthesises a missing id', () => {
    const out = finalizeToolCalls([{ id: '', name: 'x_tool', arguments: '{"a":1}' }], 'tool_calls')
    expect(out[0]).toEqual({ id: 'call_0_x_tool', name: 'x_tool', arguments: '{"a":1}' })
  })
})
