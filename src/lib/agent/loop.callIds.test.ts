import { describe, expect, it } from 'vitest'
import { createBuiltinEngine } from './loop'
import type { AgentEvent } from './engine'
import { ToolRegistry } from './registry'
import type { ModelClient } from './models/types'

describe('loop tool-call ids across hops', () => {
  it('renames colliding provider-synthesised ids so steps never share a key', async () => {
    const reg = new ToolRegistry()
    reg.register({ name: 'ping', description: 'p', parameters: { type: 'object', properties: {} }, execute: async () => 'pong' })
    let hop = 0
    const model: ModelClient = {
      label: 'fake',
      async chat() {
        hop++
        if (hop === 1) return { text: '', toolCalls: [{ id: 'call_0_ping', name: 'ping', arguments: '{}' }] }
        if (hop === 2) return { text: '', toolCalls: [{ id: 'call_0_ping', name: 'ping', arguments: '{}' }] }
        return { text: 'done', toolCalls: [] }
      },
    }
    const engine = createBuiltinEngine({ model, tools: reg, systemPrompt: () => 'SYS', retryDelaysMs: [1] })
    const events: AgentEvent[] = []
    for await (const e of engine.stream({ prompt: 'go' })) events.push(e)
    const callIds = events.filter((e) => e.type === 'tool_call').map((e) => (e as { id: string }).id)
    expect(callIds).toHaveLength(2)
    expect(new Set(callIds).size).toBe(2)
    expect(callIds[0]).toBe('call_0_ping')
    const resultIds = events.filter((e) => e.type === 'tool_result').map((e) => (e as { id: string }).id)
    expect(resultIds).toEqual(callIds)
  })
})
