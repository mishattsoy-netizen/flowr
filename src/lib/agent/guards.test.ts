import { describe, it, expect } from 'vitest'
import {
  resolveMaxToolHops,
  MAX_TOOL_HOPS_SMART,
  MAX_TOOL_HOPS_LIGHT,
  toolCallKey,
  checkRepeatedFailure,
  recordToolFailure,
  ToolGuard,
  GUARDRAIL_CONFIGS,
} from './guards'

describe('resolveMaxToolHops', () => {
  it('gives smart tier the higher ceiling', () => {
    expect(resolveMaxToolHops({ toolTier: 'smart' })).toBe(MAX_TOOL_HOPS_SMART)
  })
  it('gives light tier the tight ceiling', () => {
    expect(resolveMaxToolHops({ toolTier: 'light' })).toBe(MAX_TOOL_HOPS_LIGHT)
  })
  it('defaults to the tight ceiling for unknown/missing tier (preserves legacy 4)', () => {
    expect(resolveMaxToolHops({})).toBe(MAX_TOOL_HOPS_LIGHT)
    expect(resolveMaxToolHops(undefined)).toBe(MAX_TOOL_HOPS_LIGHT)
  })
})

describe('toolCallKey', () => {
  it('is stable regardless of argument key order', () => {
    expect(toolCallKey('create_content', { a: 1, b: 2 }))
      .toBe(toolCallKey('create_content', { b: 2, a: 1 }))
  })
  it('distinguishes different tools with identical args', () => {
    expect(toolCallKey('create_content', { id: 'x' }))
      .not.toBe(toolCallKey('delete_content', { id: 'x' }))
  })
  it('distinguishes different args for the same tool', () => {
    expect(toolCallKey('create_content', { title: 'a' }))
      .not.toBe(toolCallKey('create_content', { title: 'b' }))
  })
})

describe('checkRepeatedFailure', () => {
  it('returns null for a call that has not failed before', () => {
    const failed = new Map<string, string>()
    expect(checkRepeatedFailure('create_content', { title: 'x' }, failed)).toBe(null)
  })

  it('intercepts an identical call that already failed, and surfaces the original error', () => {
    const failed = new Map<string, string>()
    recordToolFailure('create_content', { title: 'x' }, 'permission denied', failed)

    const result = checkRepeatedFailure('create_content', { title: 'x' }, failed)
    expect(result).not.toBe(null)
    expect(result!.repeated_call).toBe(true)
    expect(result!.error).toContain('permission denied')
    expect(result!.error).toContain('already failed')
  })

  it('does NOT intercept a different call to the same tool (model may retry differently)', () => {
    const failed = new Map<string, string>()
    recordToolFailure('create_content', { title: 'x' }, 'boom', failed)
    expect(checkRepeatedFailure('create_content', { title: 'different' }, failed)).toBe(null)
  })

  it('does NOT intercept a call that previously SUCCEEDED (re-reads stay legal)', () => {
    const failed = new Map<string, string>()
    // nothing recorded — a success is never recorded
    expect(checkRepeatedFailure('list_content', { searchQuery: 'tasks' }, failed)).toBe(null)
  })

  it('matches irrespective of arg key ordering', () => {
    const failed = new Map<string, string>()
    recordToolFailure('update_content', { id: '1', title: 't' }, 'not found', failed)
    expect(checkRepeatedFailure('update_content', { title: 't', id: '1' }, failed)).not.toBe(null)
  })
})


describe('ToolGuard — repeated-failure short-circuit', () => {
  it('stubs the second identical call after a failure and leaves other calls alone', () => {
    const g = new ToolGuard()
    expect(g.beforeCall('read_content', { path: 'a.md' })).toEqual({ action: 'run' })
    g.afterCall('read_content', { path: 'a.md' }, false, 'Error executing tool "read_content": ENOENT')
    const second = g.beforeCall('read_content', { path: 'a.md' })
    expect(second.action).toBe('stub')
    if (second.action === 'stub') expect(second.result).toContain('already failed')
    expect(g.beforeCall('read_content', { path: 'b.md' })).toEqual({ action: 'run' })
  })
})

describe('ToolGuard — repeated successful call', () => {
  it('runs the first two identical calls, stubs the third with the earlier result', () => {
    const g = new ToolGuard() // lite: successRepeatStub 3
    g.beforeCall('list_tasks', {})
    g.afterCall('list_tasks', {}, true, 'TASK LIST CONTENT')
    expect(g.beforeCall('list_tasks', {})).toEqual({ action: 'run' })
    g.afterCall('list_tasks', {}, true, 'TASK LIST CONTENT')
    const third = g.beforeCall('list_tasks', {})
    expect(third.action).toBe('stub')
    if (third.action === 'stub') {
      expect(third.result).toContain('You already ran list_tasks with these arguments and got: TASK LIST CONTENT')
    }
  })

  it('strict config stubs the second identical call; different args are unaffected', () => {
    const g = new ToolGuard(GUARDRAIL_CONFIGS.strict)
    g.beforeCall('list_tasks', { status: 'open' })
    g.afterCall('list_tasks', { status: 'open' }, true, 'ok')
    expect(g.beforeCall('list_tasks', { status: 'open' }).action).toBe('stub')
    expect(g.beforeCall('list_tasks', { status: 'done' })).toEqual({ action: 'run' })
  })

  it('a failure clears the success record: repeating the failed call reports the failure guard', () => {
    const g = new ToolGuard()
    g.beforeCall('read_content', { path: 'a.md' })
    g.afterCall('read_content', { path: 'a.md' }, true, 'content 1')
    g.beforeCall('read_content', { path: 'a.md' })
    g.afterCall('read_content', { path: 'a.md' }, false, 'Error executing tool "read_content": gone')
    const next = g.beforeCall('read_content', { path: 'a.md' })
    expect(next.action).toBe('stub')
    if (next.action === 'stub') expect(next.result).toContain('already failed')
  })
})

describe('ToolGuard — failure streaks', () => {
  it('warns at 4 consecutive failures of the same tool, halts at 8', () => {
    const g = new ToolGuard() // lite: warn 4 / halt 8
    for (let i = 1; i <= 3; i++) {
      expect(g.afterCall('bad_tool', { i }, false, `Error executing tool "bad_tool": fail ${i}`)).toEqual({})
    }
    const fourth = g.afterCall('bad_tool', { i: 4 }, false, 'Error executing tool "bad_tool": fail 4')
    expect(fourth.note).toContain('bad_tool has failed 4 times in a row')
    expect(fourth.halt).toBeUndefined()
    for (let i = 5; i <= 7; i++) {
      const r = g.afterCall('bad_tool', { i }, false, `Error executing tool "bad_tool": fail ${i}`)
      expect(r.halt).toBeUndefined()
      expect(r.note).toContain(`${i} times in a row`)
    }
    const eighth = g.afterCall('bad_tool', { i: 8 }, false, 'Error executing tool "bad_tool": fail 8')
    expect(eighth.halt).toBe('I stopped because bad_tool kept failing. Last error: Error executing tool "bad_tool": fail 8')
  })

  it('a success resets the streak; a different failing tool starts its own count', () => {
    const g = new ToolGuard()
    for (let i = 1; i <= 3; i++) g.afterCall('a', { i }, false, 'err')
    expect(g.afterCall('a', { ok: 1 }, true, 'fine')).toEqual({})
    expect(g.afterCall('a', { i: 9 }, false, 'err')).toEqual({}) // streak restarted at 1
    for (let i = 1; i <= 3; i++) g.afterCall('b', { i }, false, 'err')
    expect(g.afterCall('b', { i: 4 }, false, 'err').note).toContain('b has failed 4 times in a row')
    expect(g.afterCall('a', { i: 10 }, false, 'err')).toEqual({}) // switching tool resets the streak
  })
})

describe('ToolGuard — repeating call cycles', () => {
  it('warns once when the same A,B cycle repeats with identical args', () => {
    const g = new ToolGuard()
    g.beforeCall('search', { q: 'a' }); expect(g.afterCall('search', { q: 'a' }, true, 'A')).toEqual({})
    g.beforeCall('read_content', { path: 'x' }); expect(g.afterCall('read_content', { path: 'x' }, true, 'B')).toEqual({})
    g.beforeCall('search', { q: 'a' }); expect(g.afterCall('search', { q: 'a' }, true, 'A')).toEqual({})
    g.beforeCall('read_content', { path: 'x' })
    const note = g.afterCall('read_content', { path: 'x' }, true, 'B')
    expect(note.note).toContain('repeating the same cycle of 2 tool calls')
    expect(note.note).toContain('search → read_content')
  })

  it('does not warn when the second lap uses different args', () => {
    const g = new ToolGuard()
    g.beforeCall('search', { q: 'a' }); g.afterCall('search', { q: 'a' }, true, 'A')
    g.beforeCall('read_content', { path: 'x' }); g.afterCall('read_content', { path: 'x' }, true, 'B')
    g.beforeCall('search', { q: 'b' }); g.afterCall('search', { q: 'b' }, true, 'A2')
    g.beforeCall('read_content', { path: 'x' })
    expect(g.afterCall('read_content', { path: 'x' }, true, 'B')).toEqual({})
  })
})

describe('ToolGuard — per-tool call cap (full)', () => {
  it('stubs calls beyond maxCallsPerTool with a hint to continue', () => {
    const g = new ToolGuard({ ...GUARDRAIL_CONFIGS.full, maxCallsPerTool: 2 })
    expect(g.beforeCall('search', { q: '1' })).toEqual({ action: 'run' })
    expect(g.beforeCall('search', { q: '2' })).toEqual({ action: 'run' })
    const third = g.beforeCall('search', { q: '3' })
    expect(third.action).toBe('stub')
    if (third.action === 'stub') expect(third.result).toContain('search has already been called 2 times this turn')
    expect(g.beforeCall('other', {})).toEqual({ action: 'run' })
  })

  it('lite config has no per-tool cap', () => {
    const g = new ToolGuard()
    for (let i = 0; i < 120; i++) expect(g.beforeCall('web_search', { q: `q${i}` }).action).toBe('run')
  })
})
