import { describe, it, expect, vi } from 'vitest'
import { createBuiltinEngine, type BuiltinEngineDeps } from './loop'
import { ToolRegistry } from './registry'
import type { AgentEvent, AgentTurn, ToolDef } from './engine'
import type { ChatMessage, ModelClient, ModelRequest, ModelToolCall, ModelUsage } from './models/types'
import { ModelError } from './models/types'

// ── helpers ──────────────────────────────────────────────────────────────────

type Step =
  | { text?: string; deltas?: string[]; toolCalls?: ModelToolCall[]; usage?: ModelUsage; finishReason?: string }
  | { throw: unknown }

function scriptedModel(steps: Step[]): { client: ModelClient; calls: ModelRequest[]; snapshots: ChatMessage[][] } {
  const calls: ModelRequest[] = []
  const snapshots: ChatMessage[][] = []
  let i = 0
  const client: ModelClient = {
    label: 'fake',
    async chat(req) {
      calls.push(req)
      snapshots.push(structuredClone(req.messages))
      const step = steps[Math.min(i++, steps.length - 1)]
      if ('throw' in step) throw step.throw
      const deltas = step.deltas ?? []
      for (const d of deltas) req.onDelta?.(d)
      const text = step.text ?? (deltas.length ? deltas.join('') : '')
      return {
        text,
        toolCalls: step.toolCalls ?? [],
        finishReason: step.finishReason ?? (step.toolCalls?.length ? 'tool_calls' : 'stop'),
        usage: step.usage,
      }
    },
  }
  return { client, calls, snapshots }
}

function call(id: string, name: string, args: unknown = {}): ModelToolCall {
  return { id, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) }
}

function makeTools(defs: Array<Partial<ToolDef> & { name: string }>): ToolRegistry {
  const reg = new ToolRegistry()
  for (const d of defs) {
    reg.register({
      description: `tool ${d.name}`,
      parameters: { type: 'object', properties: {} },
      execute: async () => `result:${d.name}`,
      ...d,
    })
  }
  return reg
}

function makeEngine(
  model: ModelClient,
  tools: ToolRegistry,
  extra: Partial<BuiltinEngineDeps> = {},
): BuiltinEngineDeps extends never ? never : ReturnType<typeof createBuiltinEngine> {
  return createBuiltinEngine({
    model,
    tools,
    systemPrompt: () => 'SYS',
    retryDelaysMs: [1, 2],
    ...extra,
  })
}

async function run(engine: ReturnType<typeof createBuiltinEngine>, turn: Partial<AgentTurn> & { prompt: string }): Promise<AgentEvent[]> {
  const events: AgentEvent[] = []
  for await (const e of engine.stream({ ...turn })) events.push(e)
  return events
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ── tests ────────────────────────────────────────────────────────────────────

describe('built-in loop — plain answers', () => {
  it('streams text deltas live and ends with done {text, steps}', async () => {
    const { client, calls } = scriptedModel([{ deltas: ['Hel', 'lo'], usage: { promptTokens: 10, completionTokens: 2 } }])
    const events = await run(makeEngine(client, makeTools([])), { prompt: 'hi' })
    expect(events.map((e) => e.type)).toEqual(['status', 'status', 'text', 'text', 'usage', 'done'])
    expect(events.filter((e) => e.type === 'text').map((e) => (e.type === 'text' ? e.delta : ''))).toEqual(['Hel', 'lo'])
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'Hello', steps: 1 })
    expect(calls).toHaveLength(1)
    expect(calls[0].messages.map((m) => m.role)).toEqual(['system', 'user'])
    expect(calls[0].tools).toBeUndefined() // empty registry → no tools offered
  })

  it('nudges once after an empty reply, then finishes', async () => {
    const { client, snapshots } = scriptedModel([{ text: '' }, { deltas: ['Real answer'] }])
    const events = await run(makeEngine(client, makeTools([])), { prompt: 'hi' })
    expect(snapshots).toHaveLength(2)
    expect(snapshots[1][0].content).toContain("Your previous reply was empty. Answer the user's last message.")
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'Real answer', steps: 2 })
  })

  it('returns an empty answer after two empty replies', async () => {
    const { client, calls } = scriptedModel([{ text: '' }, { text: '' }])
    const events = await run(makeEngine(client, makeTools([])), { prompt: 'hi' })
    expect(calls).toHaveLength(2)
    expect(events[events.length - 1]).toEqual({ type: 'done', text: '', steps: 2 })
  })
})

describe('built-in loop — tool round-trips', () => {
  it('executes a tool call, feeds the result back with matching ids and finishes next hop', async () => {
    const handler = vi.fn(async (args: Record<string, unknown>) => `CONTENT:${String(args.path)}`)
    const { client, calls, snapshots } = scriptedModel([
      { toolCalls: [call('c1', 'read_content', { path: 'notes/a.md' })] },
      { deltas: ['Done'] },
    ])
    const tools = makeTools([
      {
        name: 'read_content',
        parameters: { type: 'object', required: ['path'], properties: { path: { type: 'string' } } },
        execute: handler,
        parallelSafe: true,
      },
    ])
    const events = await run(makeEngine(client, tools), { prompt: 'read a.md' })
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler.mock.calls[0][0]).toEqual({ path: 'notes/a.md' })
    expect(calls).toHaveLength(2)
    expect(calls[0].tools?.map((t) => t.name)).toEqual(['read_content'])

    const second = snapshots[1]
    expect(second.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool'])
    expect(second[2].tool_calls).toEqual([{ id: 'c1', type: 'function', function: { name: 'read_content', arguments: '{"path":"notes/a.md"}' } }])
    expect(second[3]).toEqual({ role: 'tool', tool_call_id: 'c1', name: 'read_content', content: 'CONTENT:notes/a.md' })

    expect(events.map((e) => e.type)).toEqual(['status', 'tool_call', 'status', 'tool_result', 'status', 'text', 'done'])
    expect(events.find((e) => e.type === 'tool_call')).toEqual({ type: 'tool_call', id: 'c1', name: 'read_content', args: { path: 'notes/a.md' }, hop: 1 })
    expect(events.find((e) => e.type === 'tool_result')).toMatchObject({ id: 'c1', name: 'read_content', ok: true })
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'Done', steps: 2 })
  })

  it('keeps assistant text that arrived together with tool calls', async () => {
    const { client, snapshots } = scriptedModel([
      { deltas: ['Let me check. '], toolCalls: [call('c1', 'read_content', { path: 'a.md' })] },
      { deltas: ['Done'] },
    ])
    const events = await run(makeEngine(client, makeTools([{ name: 'read_content' }])), { prompt: 'go' })
    expect(snapshots[1][2]).toMatchObject({ role: 'assistant', content: 'Let me check. ' })
    expect(snapshots[1][2].tool_calls).toHaveLength(1)
    const texts = events.filter((e) => e.type === 'text').map((e) => (e.type === 'text' ? e.delta : ''))
    expect(texts).toEqual(['Let me check. ', 'Done'])
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'Done', steps: 2 })
  })

  it('runs several parallel-safe calls together and appends results in call order', async () => {
    const timeline: string[] = []
    const reader = (name: string, ms: number): Partial<ToolDef> & { name: string } => ({
      name,
      parallelSafe: true,
      execute: async () => {
        timeline.push(`${name}:start`)
        await sleep(ms)
        timeline.push(`${name}:end`)
        return `r-${name}`
      },
    })
    const writer: Partial<ToolDef> & { name: string } = {
      name: 'write_it',
      execute: async () => {
        timeline.push('write_it:start')
        await sleep(2)
        timeline.push('write_it:end')
        return 'r-write'
      },
    }
    const { client, snapshots } = scriptedModel([
      {
        toolCalls: [
          call('c1', 'read_a'),
          call('c2', 'read_b'),
          call('c3', 'write_it'),
          call('c4', 'read_c'),
        ],
      },
      { deltas: ['ok'] },
    ])
    const tools = makeTools([reader('read_a', 30), reader('read_b', 10), writer, reader('read_c', 5)])
    const events = await run(makeEngine(client, tools), { prompt: 'go' })

    // parallel batch: read_a and read_b start before either ends
    expect(timeline.slice(0, 2)).toEqual(['read_a:start', 'read_b:start'])
    expect(timeline.indexOf('write_it:start')).toBeGreaterThan(timeline.indexOf('read_a:end'))
    expect(timeline.indexOf('write_it:start')).toBeGreaterThan(timeline.indexOf('read_b:end'))
    expect(timeline.indexOf('read_c:start')).toBeGreaterThan(timeline.indexOf('write_it:end'))

    const toolMsgs = snapshots[1].filter((m) => m.role === 'tool')
    expect(toolMsgs.map((m) => m.content)).toEqual(['r-read_a', 'r-read_b', 'r-write', 'r-read_c'])
    const callsInOrder = events.filter((e) => e.type === 'tool_call').map((e) => (e.type === 'tool_call' ? e.id : ''))
    expect(callsInOrder).toEqual(['c1', 'c2', 'c3', 'c4'])
    expect(events[events.length - 1]).toMatchObject({ type: 'done', text: 'ok', steps: 2 })
  })
})

describe('built-in loop — bad tool calls from the model', () => {
  it('unknown tool → error fed back with the available tool list, handler not called', async () => {
    const { client, snapshots } = scriptedModel([{ toolCalls: [call('c1', 'nope', {})] }, { deltas: ['sorry'] }])
    const events = await run(makeEngine(client, makeTools([{ name: 'read_content' }])), { prompt: 'go' })
    const toolMsg = snapshots[1].find((m) => m.role === 'tool')!
    expect(toolMsg.content).toBe('Unknown tool "nope". Available tools: read_content.')
    const result = events.find((e) => e.type === 'tool_result')
    expect(result).toMatchObject({ ok: false })
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'sorry', steps: 2 })
  })

  it('invalid JSON arguments → error fed back, handler not called', async () => {
    const handler = vi.fn(async () => 'x')
    const { client, snapshots } = scriptedModel([{ toolCalls: [call('c1', 'read_content', '{"path": }')] }, { deltas: ['fixed'] }])
    await run(makeEngine(client, makeTools([{ name: 'read_content', execute: handler }])), { prompt: 'go' })
    expect(handler).not.toHaveBeenCalled()
    const toolMsg = snapshots[1].find((m) => m.role === 'tool')!
    expect(toolMsg.content).toMatch(/^Invalid tool arguments: .*Arguments must be a JSON object\.$/)
  })

  it('missing required arguments → clear error, handler not called', async () => {
    const handler = vi.fn(async () => 'x')
    const { client, snapshots } = scriptedModel([{ toolCalls: [call('c1', 'create_task', {})] }, { deltas: ['ok'] }])
    await run(
      makeEngine(
        client,
        makeTools([
          {
            name: 'create_task',
            execute: handler,
            parameters: { type: 'object', required: ['title'], properties: { title: { type: 'string' }, due: { type: 'string' } } },
          },
        ]),
      ),
      { prompt: 'go' },
    )
    expect(handler).not.toHaveBeenCalled()
    const toolMsg = snapshots[1].find((m) => m.role === 'tool')!
    expect(toolMsg.content).toBe('create_task is missing required argument(s): title. The tool was NOT invoked. Valid parameters: title, due.')
  })

  it('truncated tool call is never executed and asks the model to call again', async () => {
    const handler = vi.fn(async () => 'x')
    const { client, snapshots } = scriptedModel([
      { toolCalls: [{ id: 'c1', name: 'read_content', arguments: '{"path":"a', truncated: true }] },
      { deltas: ['retry done'] },
    ])
    await run(makeEngine(client, makeTools([{ name: 'read_content', execute: handler }])), { prompt: 'go' })
    expect(handler).not.toHaveBeenCalled()
    const toolMsg = snapshots[1].find((m) => m.role === 'tool')!
    expect(toolMsg.content).toBe('Tool arguments arrived incomplete (the stream ended early). Call the tool again.')
  })
})

describe('built-in loop — guardrails', () => {
  it('short-circuits a repeat of an identical failing call (handler runs once)', async () => {
    const handler = vi.fn(async () => {
      throw new Error('boom')
    })
    const { client, snapshots } = scriptedModel([
      { toolCalls: [call('c1', 'flaky', { a: 1 })] },
      { toolCalls: [call('c2', 'flaky', { a: 1 })] },
      { deltas: ['done'] },
    ])
    const events = await run(makeEngine(client, makeTools([{ name: 'flaky', execute: handler }])), { prompt: 'go' })
    expect(handler).toHaveBeenCalledTimes(1)
    const toolMsgs = snapshots[2].filter((m) => m.role === 'tool')
    expect(toolMsgs).toHaveLength(2)
    expect(toolMsgs[0].content).toBe('Error executing tool "flaky": boom')
    expect(toolMsgs[1].content).toContain('already failed')
    const results = events.filter((e) => e.type === 'tool_result')
    expect(results.map((r) => (r.type === 'tool_result' ? r.ok : null))).toEqual([false, false])
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'done', steps: 3 })
  })

  it('stubs the third identical successful call instead of re-running it', async () => {
    const handler = vi.fn(async () => 'TASKS')
    const { client, snapshots } = scriptedModel([
      { toolCalls: [call('c1', 'list_tasks', {})] },
      { toolCalls: [call('c2', 'list_tasks', {})] },
      { toolCalls: [call('c3', 'list_tasks', {})] },
      { deltas: ['finish'] },
    ])
    const events = await run(makeEngine(client, makeTools([{ name: 'list_tasks', execute: handler }])), { prompt: 'go' })
    expect(handler).toHaveBeenCalledTimes(2)
    const toolMsgs = snapshots[3].filter((m) => m.role === 'tool')
    expect(toolMsgs[2].content).toContain('You already ran list_tasks with these arguments and got: TASKS')
    const results = events.filter((e) => e.type === 'tool_result')
    expect(results[2]).toMatchObject({ ok: true })
  })

  it('warns after 4 consecutive failures of the same tool and halts at 8', async () => {
    const steps: Step[] = []
    for (let i = 1; i <= 9; i++) steps.push({ toolCalls: [call(`c${i}`, 'bad', { i })] })
    steps.push({ deltas: ['never reached'] })
    const { client, calls } = scriptedModel(steps)
    const failing = vi.fn(async () => {
      throw new Error('nope')
    })
    const events = await run(makeEngine(client, makeTools([{ name: 'bad', execute: failing }])), { prompt: 'go' })
    expect(failing).toHaveBeenCalledTimes(8)
    expect(calls).toHaveLength(8) // no model call after the halt
    const results = events.filter((e) => e.type === 'tool_result')
    expect(results).toHaveLength(8)
    const summaries = results.map((r) => (r.type === 'tool_result' ? r.summary : ''))
    expect(summaries[3]).toContain('bad has failed 4 times in a row')
    expect(summaries[2]).not.toContain('has failed')
    const done = events[events.length - 1]
    expect(done.type).toBe('done')
    if (done.type === 'done') {
      expect(done.text).toContain('I stopped because bad kept failing')
      expect(done.text).toContain('nope')
    }
  })
})

describe('built-in loop — hop budget', () => {
  it('forces a final no-tools call on the last allowed hop and finishes with its text', async () => {
    const failing = vi.fn(async () => {
      throw new Error('always')
    })
    const { client, calls } = scriptedModel([
      { toolCalls: [call('c1', 'fail', { i: 1 })] },
      { toolCalls: [call('c2', 'fail', { i: 2 })] },
      { deltas: ['gave up'] },
    ])
    const events = await run(makeEngine(client, makeTools([{ name: 'fail', execute: failing }]), { maxHops: 3 }), { prompt: 'go' })
    expect(calls).toHaveLength(3)
    expect(calls[0].tools).toBeDefined()
    expect(calls[1].tools).toBeDefined()
    expect(calls[2].tools).toBeUndefined()
    expect(failing).toHaveBeenCalledTimes(2)
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'gave up', steps: 3 })
  })

  it('ends with a clear note when the budget runs out and the model says nothing', async () => {
    const failing = vi.fn(async () => '')
    const { client, calls } = scriptedModel([
      { toolCalls: [call('c1', 'fail', { i: 1 })] },
      { text: '' },
    ])
    const events = await run(makeEngine(client, makeTools([{ name: 'fail', execute: failing }]), { maxHops: 2 }), { prompt: 'go' })
    expect(calls).toHaveLength(2)
    expect(calls[1].tools).toBeUndefined()
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'I stopped after 2 steps without a final answer.', steps: 2 })
  })

  it('per-turn maxHops overrides the engine default', async () => {
    const failing = vi.fn(async () => '')
    const { client, calls } = scriptedModel([{ toolCalls: [call('c1', 'fail', { i: 1 })] }, { deltas: ['end'] }])
    const events = await run(makeEngine(client, makeTools([{ name: 'fail', execute: failing }]), { maxHops: 50 }), { prompt: 'go', maxHops: 2 })
    expect(calls).toHaveLength(2)
    expect(calls[1].tools).toBeUndefined()
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'end', steps: 2 })
  })

  it('wraps raw tool-call markup on the forced final hop instead of leaking it', async () => {
    const read = vi.fn(async () => 'file body')
    const { client, calls } = scriptedModel([
      { toolCalls: [call('c1', 'read_content', { path: 'a.ts' })] },
      {
        deltas: [
          '<｜DSML｜ calls>{"name":"read_content","arguments":{"path":"a.ts"}}',
          '</｜DSML｜ calls>',
        ],
      },
    ])
    const events = await run(
      makeEngine(client, makeTools([{ name: 'read_content', execute: read }]), { maxHops: 2 }),
      { prompt: 'read a.ts' },
    )
    expect(calls).toHaveLength(2)
    expect(calls[1].tools).toBeUndefined()
    const streamed = events.filter((e) => e.type === 'text').map((e) => (e.type === 'text' ? e.delta : '')).join('')
    expect(streamed).toBe('')
    const done = events.find((e) => e.type === 'done')
    expect(done && done.type === 'done' && done.text).toContain('invalid tool markup')
    expect(done && done.type === 'done' && done.text).not.toContain('DSML')
  })

  it('nudges once when a non-final answer is raw tool markup, then accepts a clean answer', async () => {
    const { client, snapshots } = scriptedModel([
      { text: '<｜DSML｜ calls>{"name":"x"}</｜DSML｜ calls>' },
      { deltas: ['Clean answer'] },
    ])
    const events = await run(makeEngine(client, makeTools([])), { prompt: 'go' })
    expect(snapshots).toHaveLength(2)
    expect(snapshots[1][0].content).toContain('raw tool-call markup')
    expect(events.filter((e) => e.type === 'text').map((e) => (e.type === 'text' ? e.delta : '')).join('')).toBe('Clean answer')
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'Clean answer', steps: 2 })
  })

  it('appends a budget warning to the next tool result at 60% of the hop budget', async () => {
    const read = vi.fn(async (args: Record<string, unknown>) => `body:${String(args.path)}`)
    const { client, snapshots } = scriptedModel([
      { toolCalls: [call('c1', 'read_content', { path: 'a' })] },
      { toolCalls: [call('c2', 'read_content', { path: 'b' })] },
      { toolCalls: [call('c3', 'read_content', { path: 'c' })] },
      { deltas: ['Done'] },
    ])
    const events = await run(
      makeEngine(client, makeTools([{ name: 'read_content', execute: read }]), { maxHops: 5 }),
      { prompt: 'go' },
    )
    const flat = (msgs: typeof snapshots[number]) => msgs.filter((m) => m.role === 'tool').map((m) => m.content).join('\n')
    expect(flat(snapshots[2])).not.toContain('Budget warning:')
    expect(flat(snapshots[3])).toContain('Budget warning: 2 of 5 model turns left (60% used)')
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'Done', steps: 4 })
  })
})

describe('built-in loop — plan reminders', () => {
  const planTool = { name: 'update_plan', execute: async () => 'Plan updated' }

  it('reminds the model after 4 tool calls without a plan update while steps remain open', async () => {
    const read = vi.fn(async (args: Record<string, unknown>) => `body:${String(args.path)}`)
    const { client, snapshots } = scriptedModel([
      {
        toolCalls: [
          call('p1', 'update_plan', {
            steps: [
              { step: 'Read files', status: 'done' },
              { step: 'Write fix', status: 'in_progress' },
            ],
          }),
        ],
      },
      { toolCalls: [call('r1', 'read_content', { path: 'a' })] },
      { toolCalls: [call('r2', 'read_content', { path: 'b' })] },
      { toolCalls: [call('r3', 'read_content', { path: 'c' })] },
      { toolCalls: [call('r4', 'read_content', { path: 'd' })] },
      { toolCalls: [call('r5', 'read_content', { path: 'e' })] },
      {
        toolCalls: [
          call('p2', 'update_plan', {
            steps: [
              { step: 'Read files', status: 'done' },
              { step: 'Write fix', status: 'done' },
            ],
          }),
        ],
      },
      { deltas: ['Done'] },
    ])
    const events = await run(makeEngine(client, makeTools([planTool, { name: 'read_content', execute: read }])), {
      prompt: 'go',
    })
    const toolText = (msgs: typeof snapshots[number]) =>
      msgs.filter((m) => m.role === 'tool').map((m) => m.content).join('\n')
    expect(toolText(snapshots[4])).not.toContain('Plan reminder:')
    expect(toolText(snapshots[5])).not.toContain('Plan reminder:')
    expect(toolText(snapshots[6])).toContain('Plan reminder: your visible plan is still incomplete')
    expect(toolText(snapshots[6])).toContain('Write fix')
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'Done', steps: 8 })
  })
})

describe('built-in loop — tool failures and result caps', () => {
  it('a throwing tool becomes an error string result and the loop continues', async () => {
    const { client, snapshots } = scriptedModel([{ toolCalls: [call('c1', 'boom')] }, { deltas: ['recovered'] }])
    const events = await run(
      makeEngine(
        client,
        makeTools([
          {
            name: 'boom',
            execute: async () => {
              throw new Error('kaboom')
            },
          },
        ]),
      ),
      { prompt: 'go' },
    )
    const toolMsg = snapshots[1].find((m) => m.role === 'tool')!
    expect(toolMsg.content).toBe('Error executing tool "boom": kaboom')
    expect(events.find((e) => e.type === 'tool_result')).toMatchObject({ ok: false })
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'recovered', steps: 2 })
  })

  it('a hanging tool times out with a readable error (default timeout override)', async () => {
    const { client, snapshots } = scriptedModel([{ toolCalls: [call('c1', 'hang')] }, { deltas: ['ok'] }])
    const events = await run(
      makeEngine(
        client,
        makeTools([
          {
            name: 'hang',
            execute: (() => new Promise<string>(() => {})) as ToolDef['execute'],
          },
        ]),
        { toolTimeoutMs: 30 },
      ),
      { prompt: 'go' },
    )
    const toolMsg = snapshots[1].find((m) => m.role === 'tool')!
    expect(toolMsg.content).toBe('Error executing tool "hang": timed out after 0s')
    expect(events.find((e) => e.type === 'tool_result')).toMatchObject({ ok: false })
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'ok', steps: 2 })
  })

  it('spills an oversized result to disk when persistResult is provided', async () => {
    const big = 'B'.repeat(30_000)
    const persist = vi.fn(async (_text: string) => '/vault/.flowr/cache/tool-results/turn-1.txt')
    const { client, snapshots } = scriptedModel([{ toolCalls: [call('c1', 'huge')] }, { deltas: ['ok'] }])
    const events = await run(
      makeEngine(client, makeTools([{ name: 'huge', execute: async () => big }]), { resultCapChars: 20_000, persistResult: persist }),
      { prompt: 'go' },
    )
    expect(persist).toHaveBeenCalledTimes(1)
    expect(persist.mock.calls[0][0]).toHaveLength(30_000)
    const toolMsg = snapshots[1].find((m) => m.role === 'tool')!
    expect(toolMsg.content).toBe(`Tool result too large (30000 chars) — full output saved to: /vault/.flowr/cache/tool-results/turn-1.txt. Preview: ${big.slice(0, 2000)}`)
    expect(events.find((e) => e.type === 'tool_result')).toMatchObject({ ok: true })
  })

  it('honours a per-tool resultCapChars override (read_page/page_kit return full pages)', async () => {
    const big = 'P'.repeat(8_000)
    const persist = vi.fn(async (_text: string) => '/vault/.flowr/cache/tool-results/turn-1.txt')
    const { client, snapshots } = scriptedModel([{ toolCalls: [call('c1', 'page')] }, { deltas: ['ok'] }])
    await run(
      makeEngine(client, makeTools([{ name: 'page', execute: async () => big, resultCapChars: 20_000 }]), { resultCapChars: 5_000, persistResult: persist, contextWindow: 200_000 }),
      { prompt: 'go' },
    )
    expect(persist).not.toHaveBeenCalled()
    const toolMsg = snapshots[1].find((m) => m.role === 'tool')!
    expect(toolMsg.content).toHaveLength(8_000)
  })

  it('truncates head+tail in-line when nothing can persist the result', async () => {
    const big = 'B'.repeat(30_000)
    const { client, snapshots } = scriptedModel([{ toolCalls: [call('c1', 'huge')] }, { deltas: ['ok'] }])
    await run(makeEngine(client, makeTools([{ name: 'huge', execute: async () => big }]), { resultCapChars: 20_000 }), { prompt: 'go' })
    const toolMsg = snapshots[1].find((m) => m.role === 'tool')!
    expect(toolMsg.content).toContain('… [truncated ')
    expect(toolMsg.content.length).toBeLessThanOrEqual(20_050)
  })

  it('treats tool JSON {error} as a failure for the UI event', async () => {
    const { client } = scriptedModel([{ toolCalls: [call('c1', 'soft')] }, { deltas: ['ok'] }])
    const events = await run(
      makeEngine(client, makeTools([{ name: 'soft', execute: async () => '{"error":"not allowed"}' }])),
      { prompt: 'go' },
    )
    expect(events.find((e) => e.type === 'tool_result')).toMatchObject({ ok: false })
  })

  it('passes the vault dir, chat id and signal into tool context', async () => {
    const seen: Array<Record<string, unknown>> = []
    const { client } = scriptedModel([{ toolCalls: [call('c1', 'ctx')] }, { deltas: ['ok'] }])
    const ctrl = new AbortController()
    await run(
      makeEngine(
        client,
        makeTools([
          {
            name: 'ctx',
            execute: async (_args, c) => {
              seen.push({ vaultDir: c.vaultDir, chatId: c.chatId, hasSignal: !!c.signal })
              return 'ok'
            },
          },
        ]),
      ),
      { prompt: 'go', chatId: 'chat-7', signal: ctrl.signal, context: { vaultDir: '/tmp/vault' } },
    )
    expect(seen[0]).toEqual({ vaultDir: '/tmp/vault', chatId: 'chat-7', hasSignal: true })
  })
})

describe('built-in loop — retries and errors', () => {
  it('retries a retryable model error twice, then succeeds', async () => {
    const { client, calls } = scriptedModel([
      { throw: new ModelError('fake', 'rate limited', { status: 429 }) },
      { throw: new ModelError('fake', 'rate limited', { status: 429 }) },
      { deltas: ['ok'] },
    ])
    const events = await run(makeEngine(client, makeTools([])), { prompt: 'go' })
    expect(calls).toHaveLength(3)
    const statuses = events.filter((e) => e.type === 'status').map((e) => (e.type === 'status' ? e.label : ''))
    expect(statuses).toEqual([
      'Thinking…',
      'Connection problem — retrying (1/2)…',
      'Connection problem — retrying (2/2)…',
      'Answering…',
    ])
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'ok', steps: 1 })
  })

  it('emits an error event after the retry budget is exhausted (no done)', async () => {
    const { client, calls } = scriptedModel([{ throw: new ModelError('fake', 'still overloaded', { status: 503 }) }])
    const events = await run(makeEngine(client, makeTools([])), { prompt: 'go' })
    expect(calls).toHaveLength(3)
    expect(events[events.length - 1]).toEqual({ type: 'error', message: 'still overloaded', provider: 'fake', status: 503, retryable: true })
    expect(events.some((e) => e.type === 'done')).toBe(false)
  })

  it('gives Gemini high-demand/server failures 4 retries instead of 2, then succeeds', async () => {
    let calls = 0
    const client: ModelClient = {
      label: 'gemini',
      async chat(req) {
        calls += 1
        if (calls <= 4) {
          throw new ModelError('gemini', 'Gemini error: This model is currently experiencing high demand.', { status: 503, retryable: true })
        }
        req.onDelta?.('ok')
        return { text: 'ok', toolCalls: [], finishReason: 'stop' }
      },
    }
    const events = await run(makeEngine(client, makeTools([])), { prompt: 'go' })
    expect(calls).toBe(5)
    const statuses = events.filter((e) => e.type === 'status').map((e) => (e.type === 'status' ? e.label : ''))
    expect(statuses).toContain('Connection problem — retrying (4/4)…')
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'ok', steps: 1 })
  })

  it('emits retry_reset after a mid-stream error so partial text can be replaced', async () => {
    let calls = 0
    const client: ModelClient = {
      label: 'gemini',
      async chat(req) {
        calls += 1
        if (calls === 1) {
          req.onDelta?.('partial ')
          throw new ModelError('gemini', 'Gemini error: high demand', { status: 503, retryable: true })
        }
        req.onDelta?.('full answer')
        return { text: 'full answer', toolCalls: [], finishReason: 'stop' }
      },
    }
    const events = await run(makeEngine(client, makeTools([])), { prompt: 'go' })
    const types = events.map((e) => e.type)
    expect(calls).toBe(2)
    expect(types).toContain('retry_reset')
    expect(types.indexOf('retry_reset')).toBeGreaterThan(types.indexOf('text'))
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'full answer', steps: 1 })
  })

  it('a non-retryable error stops immediately', async () => {
    const { client, calls } = scriptedModel([{ throw: new ModelError('fake', 'bad key', { status: 401, retryable: false }) }])
    const events = await run(makeEngine(client, makeTools([])), { prompt: 'go' })
    expect(calls).toHaveLength(1)
    expect(events[events.length - 1]).toEqual({ type: 'error', message: 'bad key', provider: 'fake', status: 401, retryable: false })
  })
})

describe('built-in loop — abort', () => {
  it('abort mid-stream keeps the partial text and ends with done {aborted: true}', async () => {
    const ctrl = new AbortController()
    const model: ModelClient = {
      label: 'fake',
      async chat(req) {
        req.onDelta?.('partial')
        await new Promise<void>((_resolve, reject) => {
          req.signal?.addEventListener('abort', () => reject(new ModelError('fake', 'aborted', { status: 499, retryable: true })))
        })
        return { text: '', toolCalls: [] }
      },
    }
    const engine = makeEngine(model, makeTools([]))
    const promise = run(engine, { prompt: 'go', signal: ctrl.signal })
    setTimeout(() => ctrl.abort(), 15)
    const events = await promise
    expect(events.filter((e) => e.type === 'text')).toEqual([{ type: 'text', delta: 'partial', hop: 1 }])
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'partial', steps: 0, aborted: true })
  })

  it('abort during a tool run cancels the running tool and skips the rest, every call gets a result', async () => {
    const ctrl = new AbortController()
    const { client, snapshots } = scriptedModel([
      { toolCalls: [call('c1', 'slow'), call('c2', 'fast')] },
      { deltas: ['never'] },
    ])
    const started = vi.fn()
    const tools = makeTools([
      {
        name: 'slow',
        execute: async (_args, ctx) => {
          started()
          await new Promise<void>((resolve) => ctx.signal?.addEventListener('abort', () => resolve()))
          return 'late'
        },
      },
      { name: 'fast', parallelSafe: true },
    ])
    const engine = makeEngine(client, tools)
    const promise = run(engine, { prompt: 'go', signal: ctrl.signal })
    setTimeout(() => ctrl.abort(), 20)
    const events = await promise
    expect(started).toHaveBeenCalledTimes(1)
    expect(snapshots).toHaveLength(1) // no second model call
    const results = events.filter((e) => e.type === 'tool_result')
    expect(results).toHaveLength(2)
    expect(results[0]).toMatchObject({ id: 'c1', ok: false, summary: '[Tool execution cancelled — slow was aborted.]' })
    expect(results[1]).toMatchObject({ id: 'c2', ok: false, summary: '[Tool execution cancelled — fast was skipped.]' })
    expect(events[events.length - 1]).toMatchObject({ type: 'done', aborted: true })
  })
})

describe('built-in loop — context management', () => {
  it('prunes/hard-trims the context before the next model call when over pruneAt', async () => {
    const { client, snapshots } = scriptedModel([
      { toolCalls: [call('c1', 'read')] },
      { toolCalls: [call('c2', 'read2')] },
      { deltas: ['ok'] },
    ])
    const tools = makeTools([
      { name: 'read', parallelSafe: true, execute: async () => 'R'.repeat(9000) },
      { name: 'read2', parallelSafe: true, execute: async () => 'small' },
    ])
    // window 1200 → pruneAt 0.7 = 840 tokens (~3360 chars); first result 9000 chars
    const events = await run(makeEngine(client, tools, { contextWindow: 1200, pruneAt: 0.7, resultCapChars: 100_000 }), { prompt: 'go' })
    expect(snapshots).toHaveLength(3)
    const toolAfterFirst = snapshots[1].find((m) => m.role === 'tool' && m.name === 'read')!
    expect(toolAfterFirst.content).toContain('… [trimmed to fit the context window] …')
    expect(toolAfterFirst.content.length).toBeLessThan(2000)
    const labels = events.filter((e) => e.type === 'status').map((e) => (e.type === 'status' ? e.label : ''))
    expect(labels).toContain('Trimmed old tool results…')
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'ok', steps: 3 })
  })

  it('auto-compresses with the compactor when usage crosses autoCompressAt and keeps the summary in the system prompt', async () => {
    const compactor = vi.fn(async (_msgs: ChatMessage[], _opts: { limitTokens: number }) => ({
      summary: 'SUMMARY OF OLD CHAT',
      covered: 1,
    }))
    const { client, snapshots } = scriptedModel([{ toolCalls: [call('c1', 'ping')] }, { deltas: ['ok'] }])
    const tools = makeTools([{ name: 'ping', execute: async () => 'pong' }])
    const history = [
      { role: 'user' as const, content: 'h1 '.repeat(700) },
      { role: 'assistant' as const, content: 'h2 '.repeat(700) },
    ]
    const events = await run(
      makeEngine(client, tools, { contextWindow: 1000, pruneAt: 0.7, autoCompressAt: 0.9, compactor }),
      { prompt: 'go', history },
    )
    expect(compactor).toHaveBeenCalledTimes(1)
    const covered = compactor.mock.calls[0][0]
    expect(covered.map((m) => m.role)).toEqual(['user']) // only h1 sits older than the last 2 rounds

    // first model call already carries the summary; h1 is gone, h2 + prompt stay
    const first = snapshots[0]
    expect(first[0].role).toBe('system')
    expect(first[0].content).toContain('<conversation_summary>\nSUMMARY OF OLD CHAT\n</conversation_summary>')
    expect(first.some((m) => m.content.startsWith('h1'))).toBe(false)
    expect(first.some((m) => m.content.startsWith('h2'))).toBe(true)
    expect(first[first.length - 1]).toEqual({ role: 'user', content: 'go' })

    // second call carries the same summary plus the tool result
    const second = snapshots[1]
    expect(second[0].content).toContain('SUMMARY OF OLD CHAT')
    expect(second[second.length - 1].content).toBe('pong')

    const compressed = events.find((e) => e.type === 'compressed')
    expect(compressed).toBeDefined()
    if (compressed?.type === 'compressed') {
      expect(compressed.messagesCovered).toBe(1)
      expect(compressed.tokensBefore).toBeGreaterThan(compressed.tokensAfter)
    }
    // compressed event comes before the first text delta
    const compIdx = events.findIndex((e) => e.type === 'compressed')
    const textIdx = events.findIndex((e) => e.type === 'text')
    expect(compIdx).toBeLessThan(textIdx)
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'ok', steps: 2 })
  })

  it('hard-stops the turn after a delete confirmation and skips any queued tool calls', async () => {
    const del = vi.fn(async () =>
      JSON.stringify({ confirmation: 'delete', items: [{ kind: 'task', id: 't_1', title: 'A' }], missing: [] }),
    )
    const runTool = vi.fn(async () => 'SHOULD NOT RUN')
    const { client, calls } = scriptedModel([
      {
        toolCalls: [
          call('d1', 'delete_vault_items', { items: [{ kind: 'task', title: 'A' }] }),
          call('r1', 'run_command', { command: 'rm tasks/a.md' }),
        ],
      },
      { deltas: ['This second hop must never run.'] },
    ])
    const tools = makeTools([
      { name: 'delete_vault_items', execute: del },
      { name: 'run_command', execute: runTool },
    ])
    const events = await run(makeEngine(client, tools), { prompt: 'delete A' })
    expect(calls).toHaveLength(1)
    expect(del).toHaveBeenCalledTimes(1)
    expect(runTool).not.toHaveBeenCalled()
    const skipped = events.find((e) => e.type === 'tool_result' && e.name === 'run_command')
    expect(skipped).toMatchObject({ ok: false })
    expect(events[events.length - 1]).toEqual({
      type: 'done',
      text: 'Select what to delete below, then choose Delete or Cancel.',
      steps: 1,
    })
  })

  it('keeps a large delete confirmation payload whole in the tool_result detail', async () => {
    // 120 items > 20k chars: capResult swaps the model's copy for a preview, and the old 6000-char
    // detail clip cut the JSON mid-item — the card then had nothing to parse.
    const items = Array.from({ length: 120 }, (_, i) => ({
      kind: 'chat',
      id: `k_${String(i).padStart(8, '0')}`,
      title: `Cleanup test chat number ${i} with a fairly long descriptive title`,
      path: `chats/2026-12-25-cleanup-test-chat-number-${i}.md`,
    }))
    const payload = JSON.stringify({ confirmation: 'delete', id: 'del_big120', at: 1798250648281, items, missing: [] })
    expect(payload.length).toBeGreaterThan(20_000)
    const del = vi.fn(async () => payload)
    const { client, calls } = scriptedModel([
      { toolCalls: [call('d1', 'delete_vault_items', { items: [{ kind: 'chat', path: 'chats/x.md' }] })] },
      { deltas: ['This second hop must never run.'] },
    ])
    const tools = makeTools([{ name: 'delete_vault_items', execute: del }])
    const events = await run(makeEngine(client, tools), { prompt: 'delete them all' })
    expect(calls).toHaveLength(1)
    const ev = events.find((e) => e.type === 'tool_result' && e.name === 'delete_vault_items')
    expect(ev && ev.type === 'tool_result' ? ev.detail : null).toBe(payload)
    expect(ev && ev.type === 'tool_result' && ev.detail ? JSON.parse(ev.detail).items : []).toHaveLength(120)
  })

  it('hard-stops the turn after a brain_remove_node confirmation payload too', async () => {
    const del = vi.fn(async () =>
      JSON.stringify({
        confirmation: 'delete',
        id: 'del_mem1',
        at: 1,
        items: [{ kind: 'memory', id: 'b_1', title: 'Memory A', path: 'brain/main/a.md' }],
        missing: [],
      }),
    )
    const runTool = vi.fn(async () => 'SHOULD NOT RUN')
    const { client, calls } = scriptedModel([
      {
        toolCalls: [
          call('m1', 'brain_remove_node', { id: 'b_1' }),
          call('r1', 'run_command', { command: 'rm brain/main/a.md' }),
        ],
      },
      { deltas: ['This second hop must never run.'] },
    ])
    const tools = makeTools([
      { name: 'brain_remove_node', execute: del },
      { name: 'run_command', execute: runTool },
    ])
    const events = await run(makeEngine(client, tools), { prompt: 'forget memory A' })
    expect(calls).toHaveLength(1)
    expect(del).toHaveBeenCalledTimes(1)
    expect(runTool).not.toHaveBeenCalled()
    const skipped = events.find((e) => e.type === 'tool_result' && e.name === 'run_command')
    expect(skipped).toMatchObject({ ok: false })
    expect(events[events.length - 1]).toMatchObject({
      type: 'done',
      text: 'Select what to delete below, then choose Delete or Cancel.',
    })
  })

  it('does not call the compactor below the threshold', async () => {
    const compactor = vi.fn(async (_msgs: ChatMessage[], _opts: { limitTokens: number }) => ({ summary: 'x' }))
    const { client } = scriptedModel([{ toolCalls: [call('c1', 'ping')] }, { deltas: ['ok'] }])
    await run(
      makeEngine(client, makeTools([{ name: 'ping' }]), { contextWindow: 4000, autoCompressAt: 0.9, compactor }),
      { prompt: 'go', history: [{ role: 'user', content: 'short' }, { role: 'assistant', content: 'reply' }] },
    )
    expect(compactor).not.toHaveBeenCalled()
  })

  it('continues the turn with pruned context when the compactor throws', async () => {
    const compactor = vi.fn(async (_msgs: ChatMessage[], _opts: { limitTokens: number }): Promise<{ summary: string }> => {
      throw new Error('summariser down')
    })
    const { client, calls } = scriptedModel([{ toolCalls: [call('c1', 'ping')] }, { deltas: ['ok'] }])
    const history = [
      { role: 'user' as const, content: 'h1 '.repeat(700) },
      { role: 'assistant' as const, content: 'h2 '.repeat(700) },
    ]
    const events = await run(
      makeEngine(client, makeTools([{ name: 'ping' }]), { contextWindow: 1000, pruneAt: 0.7, autoCompressAt: 0.9, compactor }),
      { prompt: 'go', history },
    )
    expect(calls).toHaveLength(2)
    expect(events.some((e) => e.type === 'compressed')).toBe(false)
    expect(events.some((e) => e.type === 'error')).toBe(false)
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'ok', steps: 2 })
  })
  it('switches to a fallback model after primary retries are exhausted', async () => {
    const primary = scriptedModel([{ throw: new ModelError('model', 'primary unavailable', { retryable: true }) }])
    const fallback = scriptedModel([{ text: 'fallback answer' }])
    const engine = makeEngine(primary.client, new ToolRegistry(), { maxRetries: 1, fallbackModels: [fallback.client] })
    const events = await run(engine, { prompt: 'hello' })
    expect(primary.calls.length).toBe(2)
    expect(fallback.calls.length).toBe(1)
    expect(events.some((e) => e.type === 'status' && /Switching to fallback model/.test(e.label))).toBe(true)
    expect(events.find((e) => e.type === 'done')).toMatchObject({ text: 'fallback answer' })
  })

  it('does not switch to a fallback model on authentication errors', async () => {
    const primary = scriptedModel([{ throw: new ModelError('model', 'Invalid API key', { retryable: false, status: 401 }) }])
    const fallback = scriptedModel([{ text: 'should not run' }])
    const engine = makeEngine(primary.client, new ToolRegistry(), { fallbackModels: [fallback.client] })
    const events = await run(engine, { prompt: 'hello' })
    expect(fallback.calls.length).toBe(0)
    expect(events.some((e) => e.type === 'status' && /Switching to fallback model/.test(e.label))).toBe(false)
    expect(events.some((e) => e.type === 'error')).toBe(true)
  })

})

describe('built-in loop — plan state (5m.6)', () => {
  const planTool = { name: 'update_plan', execute: async () => 'Plan updated' }

  it('emits plan events and injects <plan> into the system prompt on the next hop', async () => {
    const { client, snapshots } = scriptedModel([
      {
        toolCalls: [
          call('c1', 'update_plan', {
            explanation: 'Fix the parser test',
            steps: [
              { step: 'Read the test', status: 'done' },
              { step: 'Fix the parser', status: 'in_progress' },
              { step: 'Run the tests', status: 'pending' },
            ],
          }),
        ],
      },
      {
        toolCalls: [
          call('c2', 'update_plan', {
            steps: [
              { step: 'Read the test', status: 'done' },
              { step: 'Fix the parser', status: 'done' },
              { step: 'Run the tests', status: 'done' },
            ],
          }),
        ],
      },
      { deltas: ['All fixed'] },
    ])
    const events = await run(makeEngine(client, makeTools([planTool])), { prompt: 'fix the parser' })
    const plans = events.filter((e): e is Extract<AgentEvent, { type: 'plan' }> => e.type === 'plan')
    expect(plans).toHaveLength(2)
    expect(plans[0]).toEqual({
      type: 'plan',
      explanation: 'Fix the parser test',
      steps: [
        { step: 'Read the test', status: 'done' },
        { step: 'Fix the parser', status: 'in_progress' },
        { step: 'Run the tests', status: 'pending' },
      ],
    })
    // Hop 1 has no plan yet; hop 2 sees the open plan; hop 3 sees the finished one.
    expect(snapshots[0][0].content).not.toContain('<plan>')
    expect(snapshots[1][0].content).toContain('<plan>')
    expect(snapshots[1][0].content).toContain('2. [in progress] Fix the parser')
    expect(snapshots[1][0].content).toContain('Goal: Fix the parser test')
    expect(snapshots[2][0].content).toContain('3/3 done')
    expect(snapshots[2][0].content).toContain('All steps are finished')
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'All fixed', steps: 3 })
  })

  it('nudges once when the model answers with open plan steps, then accepts the answer', async () => {
    const { client, snapshots, calls } = scriptedModel([
      {
        toolCalls: [
          call('c1', 'update_plan', {
            steps: [
              { step: 'Step one', status: 'in_progress' },
              { step: 'Step two', status: 'pending' },
            ],
          }),
        ],
      },
      { text: 'Done early' },
      { text: 'Final answer' },
    ])
    const events = await run(makeEngine(client, makeTools([planTool])), { prompt: 'go' })
    expect(calls).toHaveLength(3)
    expect(snapshots[2][0].content).toContain('Your plan is not finished yet: 1. Step one (in progress); 2. Step two (pending).')
    expect(events.filter((e) => e.type === 'done')).toEqual([{ type: 'done', text: 'Final answer', steps: 3 }])
  })

  it('does not nudge when every step is done or skipped', async () => {
    const { client, calls } = scriptedModel([
      {
        toolCalls: [
          call('c1', 'update_plan', {
            steps: [
              { step: 'Do it', status: 'done' },
              { step: 'Not needed', status: 'skipped' },
            ],
          }),
        ],
      },
      { text: 'Finished' },
    ])
    const events = await run(makeEngine(client, makeTools([planTool])), { prompt: 'go' })
    expect(calls).toHaveLength(2)
    expect(events.filter((e) => e.type === 'done')).toEqual([{ type: 'done', text: 'Finished', steps: 2 }])
  })

  it('ignores an update_plan call whose arguments are invalid', async () => {
    const { client, snapshots } = scriptedModel([
      {
        toolCalls: [
          call('c1', 'update_plan', {
            steps: [
              { step: 'a', status: 'in_progress' },
              { step: 'b', status: 'in_progress' },
            ],
          }),
        ],
      },
      { text: 'ok' },
    ])
    const events = await run(makeEngine(client, makeTools([planTool])), { prompt: 'go' })
    expect(events.some((e) => e.type === 'plan')).toBe(false)
    expect(snapshots[1][0].content).not.toContain('<plan>')
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'ok', steps: 2 })
  })

  it('emits phased plans with substeps and injects the phase tree into the prompt', async () => {
    const { client, snapshots } = scriptedModel([
      {
        toolCalls: [
          call('c1', 'update_plan', {
            phases: [
              { phase: 'Research', steps: [{ step: 'Read the test', status: 'done' }] },
              {
                phase: 'Fix',
                steps: [
                  {
                    step: 'Change the parser',
                    status: 'in_progress',
                    substeps: [
                      { step: 'Patch precedence', status: 'done' },
                      { step: 'Check the log', status: 'pending' },
                    ],
                  },
                ],
              },
            ],
          }),
        ],
      },
      {
        toolCalls: [
          call('c2', 'update_plan', {
            phases: [
              { phase: 'Research', steps: [{ step: 'Read the test', status: 'done' }] },
              {
                phase: 'Fix',
                steps: [
                  {
                    step: 'Change the parser',
                    status: 'done',
                    substeps: [
                      { step: 'Patch precedence', status: 'done' },
                      { step: 'Check the log', status: 'done' },
                    ],
                  },
                ],
              },
            ],
          }),
        ],
      },
      { deltas: ['Fixed'] },
    ])
    const events = await run(makeEngine(client, makeTools([planTool])), { prompt: 'fix it' })
    const plans = events.filter((e): e is Extract<AgentEvent, { type: 'plan' }> => e.type === 'plan')
    expect(plans).toHaveLength(2)
    expect(plans[0].phases).toHaveLength(2)
    expect(plans[0].phases![1].steps[0].substeps).toHaveLength(2)
    expect(plans[0].steps).toBeUndefined()
    expect(snapshots[1][0].content).toContain('Phase “Fix” [in progress — 0/1 steps]')
    expect(snapshots[1][0].content).toContain('2.1 [done] Patch precedence')
    expect(snapshots[2][0].content).toContain('All steps are finished')
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'Fixed', steps: 3 })
  })

  it('auto-describes structural plan changes and lets a model change note win', async () => {
    const { client } = scriptedModel([
      {
        toolCalls: [
          call('c1', 'update_plan', {
            steps: [
              { step: 'Read', status: 'done' },
              { step: 'Fix', status: 'in_progress' },
            ],
          }),
        ],
      },
      {
        toolCalls: [
          call('c2', 'update_plan', {
            steps: [
              { step: 'Read', status: 'done' },
              {
                step: 'Fix',
                status: 'in_progress',
                substeps: [
                  { step: 'Patch parser', status: 'in_progress' },
                  { step: 'Check log', status: 'pending' },
                ],
              },
            ],
          }),
        ],
      },
      {
        toolCalls: [
          call('c3', 'update_plan', {
            change: 'Split step 2 into substeps and finished it',
            steps: [
              { step: 'Read', status: 'done' },
              {
                step: 'Fix',
                status: 'done',
                substeps: [
                  { step: 'Patch parser', status: 'done' },
                  { step: 'Check log', status: 'done' },
                ],
              },
            ],
          }),
        ],
      },
      { deltas: ['Done'] },
    ])
    const events = await run(makeEngine(client, makeTools([planTool])), { prompt: 'go' })
    const plans = events.filter((e): e is Extract<AgentEvent, { type: 'plan' }> => e.type === 'plan')
    expect(plans).toHaveLength(3)
    expect(plans[0].change).toBeUndefined()
    expect(plans[1].change).toContain('added 2 substeps to “Fix”')
    expect(plans[2].change).toBe('Split step 2 into substeps and finished it')
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'Done', steps: 4 })
  })
})

describe('built-in loop — mid-turn steer', () => {
  it('delivers a steer note as a user message before the next hop and emits a steer event', async () => {
    const pending: string[] = []
    const { client, snapshots } = scriptedModel([
      { toolCalls: [call('c1', 'read_content', { path: 'notes/a.md' })] },
      { deltas: ['Done'] },
    ])
    const tools = makeTools([
      {
        name: 'read_content',
        parameters: { type: 'object', required: ['path'], properties: { path: { type: 'string' } } },
        execute: async () => {
          // The user types a note while the tool is running.
          pending.push('also update the README')
          return 'CONTENT'
        },
        parallelSafe: true,
      },
    ])
    const events = await run(makeEngine(client, tools), {
      prompt: 'read a.md',
      context: { drainSteer: () => pending.splice(0, pending.length) },
    })
    expect(snapshots[0].map((m) => m.role)).toEqual(['system', 'user'])
    const second = snapshots[1]
    const steerMsg = second[second.length - 1]
    expect(steerMsg.role).toBe('user')
    expect(steerMsg.content).toContain('also update the README')
    expect(events.some((e) => e.type === 'steer' && e.text === 'also update the README')).toBe(true)
    expect(events.find((e) => e.type === 'tool_call')).toMatchObject({ name: 'read_content', hop: 1 })
    expect(events.find((e) => e.type === 'tool_result')).toMatchObject({ name: 'read_content', hop: 1 })
    expect(events[events.length - 1]).toEqual({ type: 'done', text: 'Done', steps: 2 })
  })
})
