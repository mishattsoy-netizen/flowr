import { describe, it, expect } from 'vitest'
import { ToolRegistry, TOOL_NAME_RE } from './registry'
import type { ToolDef } from './engine'

function tool(name: string, overrides: Partial<ToolDef> = {}): ToolDef {
  return {
    name,
    description: `the ${name} tool`,
    parameters: { type: 'object', properties: {} },
    execute: async () => 'ok',
    ...overrides,
  }
}

describe('TOOL_NAME_RE', () => {
  it('accepts provider-safe names and rejects the rest', () => {
    expect(TOOL_NAME_RE.test('read_content')).toBe(true)
    expect(TOOL_NAME_RE.test('web-search2')).toBe(true)
    expect(TOOL_NAME_RE.test('a'.repeat(64))).toBe(true)
    expect(TOOL_NAME_RE.test('a'.repeat(65))).toBe(false)
    expect(TOOL_NAME_RE.test('')).toBe(false)
    expect(TOOL_NAME_RE.test('has space')).toBe(false)
    expect(TOOL_NAME_RE.test('dot.name')).toBe(false)
    expect(TOOL_NAME_RE.test('slash/name')).toBe(false)
  })
})

describe('ToolRegistry.register', () => {
  it('registers, gets and reports size', () => {
    const r = new ToolRegistry()
    r.register(tool('read_content'))
    expect(r.size).toBe(1)
    expect(r.has('read_content')).toBe(true)
    expect(r.has('missing')).toBe(false)
    expect(r.get('read_content')?.description).toBe('the read_content tool')
    expect(r.get('missing')).toBeUndefined()
  })

  it('list() returns provider schemas only, in registration order, without execute', () => {
    const r = new ToolRegistry()
    r.register(tool('b_tool'))
    r.register(tool('a_tool', { parameters: { type: 'object', required: ['x'] }, parallelSafe: true, timeoutMs: 5000 }))
    const list = r.list()
    expect(list.map((t) => t.name)).toEqual(['b_tool', 'a_tool'])
    expect(Object.keys(list[0]).sort()).toEqual(['description', 'name', 'parameters'])
    expect(list[1].parameters).toEqual({ type: 'object', required: ['x'] })
    expect(r.list()).not.toBe(list) // caller cannot mutate internal state through the array
  })

  it('rejects a duplicate name', () => {
    const r = new ToolRegistry()
    r.register(tool('dup'))
    expect(() => r.register(tool('dup'))).toThrow(/already registered/)
    expect(r.size).toBe(1)
  })

  it('rejects invalid names', () => {
    const r = new ToolRegistry()
    for (const bad of ['', 'has space', 'dot.name', 'a'.repeat(65)]) {
      expect(() => r.register(tool(bad))).toThrow(/invalid tool name/)
    }
    expect(r.size).toBe(0)
  })

  it('rejects malformed definitions', () => {
    const r = new ToolRegistry()
    expect(() => r.register({ name: 'x', description: '  ', parameters: {}, execute: async () => '' })).toThrow(/description/)
    expect(() => r.register({ name: 'x', description: 'd', parameters: null as unknown as Record<string, unknown>, execute: async () => '' })).toThrow(/parameters/)
    expect(() => r.register({ name: 'x', description: 'd', parameters: { type: 'object' }, execute: 'nope' as unknown as ToolDef['execute'] })).toThrow(/execute/)
    expect(r.size).toBe(0)
  })
})

describe('ToolRegistry.registerPrefixed', () => {
  it('namespaces tools as <prefix>__<name>', () => {
    const r = new ToolRegistry()
    r.registerPrefixed('github', [tool('list_issues'), tool('create_issue')])
    expect(r.names()).toEqual(['github__list_issues', 'github__create_issue'])
    expect(r.get('github__list_issues')?.name).toBe('github__list_issues')
    expect(r.get('list_issues')).toBeUndefined()
  })

  it('is atomic: one bad tool registers nothing', () => {
    const r = new ToolRegistry()
    expect(() => r.registerPrefixed('srv', [tool('ok_one'), tool('bad name')])).toThrow(/invalid tool name/)
    expect(r.size).toBe(0)
  })

  it('rejects a collision with an existing tool and registers nothing from the batch', () => {
    const r = new ToolRegistry()
    r.register(tool('srv__echo'))
    expect(() => r.registerPrefixed('srv', [tool('new_one'), tool('echo')])).toThrow(/already registered/)
    expect(r.names()).toEqual(['srv__echo'])
  })

  it('rejects duplicate names inside the same batch', () => {
    const r = new ToolRegistry()
    expect(() => r.registerPrefixed('srv', [tool('echo'), tool('echo')])).toThrow(/twice/)
    expect(r.size).toBe(0)
  })

  it('rejects prefixes that would produce unsafe names', () => {
    const r = new ToolRegistry()
    expect(() => r.registerPrefixed('bad prefix', [tool('x')])).toThrow(/Invalid tool prefix/)
    expect(() => r.registerPrefixed('', [tool('x')])).toThrow(/Invalid tool prefix/)
    expect(r.size).toBe(0)
  })

  it('keeps tool behaviour (execute, flags) under the new name', async () => {
    const r = new ToolRegistry()
    r.registerPrefixed('fs', [tool('read', { parallelSafe: true, execute: async (args) => `read:${args.path}` })])
    const t = r.get('fs__read')!
    expect(t.parallelSafe).toBe(true)
    expect(await t.execute({ path: 'a.md' }, {})).toBe('read:a.md')
  })
})
