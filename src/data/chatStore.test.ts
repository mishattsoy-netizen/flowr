import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatEntity, ChatSummary } from '@/lib/vault/repo/types'

// jsdom-free store tests: zustand + fetch mocks only.
import {
  useChatStore,
  messagesFromTranscript,
  estimateHistoryTokens,
  modelLabelFor,
  type UiMessage,
} from './chatStore'

// ── harness ─────────────────────────────────────────────────────────────────

interface Call {
  url: string
  method: string
  body: unknown
  signal?: AbortSignal | null
}

type Handler = (call: Call) => Response | Promise<Response>

function mockFetch(handler: Handler): Call[] {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = (init?.method ?? 'GET').toUpperCase()
      let body: unknown = null
      if (typeof init?.body === 'string') {
        try {
          body = JSON.parse(init.body)
        } catch {
          body = init.body
        }
      }
      const call: Call = { url, method, body, signal: init?.signal ?? null }
      calls.push(call)
      return handler(call)
    }),
  )
  return calls
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
}

function sse(frames: Array<Record<string, unknown>>, opts: { delayMs?: number } = {}): Response {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const f of frames) {
        if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs))
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(f)}\n\n`))
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

const asst = () => useChatStore.getState().messages.filter((m) => m.role === 'assistant')
const lastAssistant = (): UiMessage => {
  const a = asst()
  return a[a.length - 1]
}

function summary(id: string, updated: string, extra: Partial<ChatSummary> = {}): ChatSummary {
  return { id, title: `Chat ${id}`, path: `chats/${id}.md`, created: updated, updated, ...extra }
}

function chatEntity(id: string, body: string, extra: Partial<ChatEntity> = {}): ChatEntity {
  return { id, title: `Chat ${id}`, path: `chats/${id}.md`, created: '2026-12-20T10:00:00.000Z', updated: '2026-12-20T10:00:00.000Z', body, ...extra }
}

const TURN = (role: 'user' | 'assistant', text: string, tools = '') =>
  `## ${role === 'user' ? 'User' : 'Flowr'}\n\n${text}\n${tools ? `\n${tools}\n` : ''}`

function resetStore() {
  useChatStore.setState({
    conversations: [],
    conversationsLoading: false,
    activeChatId: null,
    mode: 'new',
    messages: [],
    isStreaming: false,
    isCompressing: false,
    notice: null,
    modelLabel: null,
    lastUsage: null,
    tempSummary: null,
    sessions: {},
    recovery: null,
  })
}

beforeEach(() => {
  resetStore()
})

afterEach(() => {
  useChatStore.getState().stop()
  resetStore()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// ── pure helpers ────────────────────────────────────────────────────────────

describe('chat store helpers', () => {
  it('modelLabelFor formats provider labels', () => {
    expect(modelLabelFor({ provider: 'lmstudio', model: 'qwen/qwen3.5-9b' })).toBe('LM Studio · qwen/qwen3.5-9b')
    expect(modelLabelFor({ provider: 'ollama', model: 'llama3.2' })).toBe('Ollama · llama3.2')
    expect(modelLabelFor({ provider: 'gemini', model: 'gemini-2.5-flash' })).toBe('Gemini · gemini-2.5-flash')
    expect(modelLabelFor({ provider: 'ollama', model: '  ' })).toBe('No model selected')
  })

  it('messagesFromTranscript parses turns and tool comments', () => {
    const body = [
      TURN('user', 'make a task'),
      TURN('assistant', 'Done.', '<!-- tool: create_task {"title":"x"} → ok -->\n<!-- tool: read_content {"path":"a.md"} → error -->'),
      TURN('user', 'thanks'),
      TURN('assistant', 'welcome'),
    ].join('\n\n')
    const msgs = messagesFromTranscript({ body })
    expect(msgs.map((m) => `${m.role}:${m.content}`)).toEqual([
      'user:make a task',
      'assistant:Done.',
      'user:thanks',
      'assistant:welcome',
    ])
    expect(msgs[1].tools).toEqual([
      { id: 'md-0', name: 'create_task', args: { title: 'x' }, state: 'ok', summary: undefined },
      { id: 'md-1', name: 'read_content', args: { path: 'a.md' }, state: 'error', summary: undefined },
    ])
  })

  it('messagesFromTranscript restores hop numbers and marks a retried call', () => {
    const log = [
      `<!-- tool: ${JSON.stringify({ name: 'search_files', ok: false, args: { pattern: 'x', path: 'a.ts' }, hop: 1, detail: 'Not a folder: a.ts' })} -->`,
      `<!-- tool: ${JSON.stringify({ name: 'search_files', ok: true, args: { pattern: 'x', path: 'a.ts' }, hop: 2, detail: 'a.ts:1: x' })} -->`,
      `<!-- tool: ${JSON.stringify({ name: 'read_file', ok: true, args: { path: 'a.ts' }, hop: 2 })} -->`,
    ].join('\n')
    const body = [TURN('user', 'fix'), TURN('assistant', 'Done.', log)].join('\n\n')
    const tools = messagesFromTranscript({ body })[1].tools
    expect(tools.map((t) => t.hop)).toEqual([1, 2, 2])
    expect(tools[0].retry).toBeUndefined()
    expect(tools[1].retry).toBe(true)
    expect(tools[2].retry).toBeUndefined()
  })

  it('messagesFromTranscript flags hidden synthetic prompts (card confirmations) and keeps resolved cards', () => {
    const body = [
      TURN('user', 'delete that note'),
      TURN('assistant', 'Which items?'),
      '<!-- card: {"id":"del-1","kind":"delete","status":"deleted","at":1,"items":[{"kind":"note","title":"X"}]} -->',
      TURN('user', 'Confirmed: delete "X".', '<!-- turn: {"at":2,"hidden":true} -->'),
      TURN('assistant', 'Deleted.'),
    ].join('\n\n')
    const msgs = messagesFromTranscript({ body })
    expect(msgs.map((m) => `${m.role}:${m.content}:${m.hidden ? 'hidden' : 'shown'}`)).toEqual([
      'user:delete that note:shown',
      'assistant:Which items?:shown',
      'user:Confirmed: delete "X".:hidden',
      'assistant:Deleted.:shown',
    ])
    expect(msgs[1].toolCards?.map((c) => c.id)).toEqual(['del-1'])
  })

  it('messagesFromTranscript keeps truncated args as text and ignores malformed lines', () => {
    const body = TURN('assistant', 'hi', '<!-- tool: read_content {"path":"aaaa…" → ok -->\n<!-- tool: weird line -->')
    const msgs = messagesFromTranscript({ body })
    expect(msgs[0].tools[0]).toMatchObject({ name: 'read_content', state: 'ok', args: '{"path":"aaaa…"' })
    expect(msgs[0].tools[1]).toMatchObject({ name: 'weird', state: 'ok' })
  })

  it('messagesFromTranscript collapses the covered prefix into a summary chip', () => {
    const body = [
      TURN('user', 'u1'),
      TURN('assistant', 'a1'),
      TURN('user', 'u2'),
      TURN('assistant', 'a2'),
      TURN('user', 'u3'),
      TURN('assistant', 'a3'),
    ].join('\n\n')
    const msgs = messagesFromTranscript({ body, summary: 'SUM', summary_covers: 2 })
    expect(msgs).toHaveLength(5)
    expect(msgs[0]).toMatchObject({ role: 'assistant', content: '', summary: { text: 'SUM', covers: 2 } })
    expect(msgs.slice(1).map((m) => m.content)).toEqual(['u2', 'a2', 'u3', 'a3'])
    // no summary → full history, covers ignored
    expect(messagesFromTranscript({ body, summary: null, summary_covers: 2 })).toHaveLength(6)
  })

  it('messagesFromTranscript restores the stopped marker so it stays after reload and later messages', () => {
    const body = [
      '## User',
      '',
      'hey',
      '',
      '## Flowr',
      '',
      'Partial answer **wor',
      '',
      '<!-- turn: {"stopped":true} -->',
    ].join('\n')
    const msgs = messagesFromTranscript({ body })
    expect(msgs).toHaveLength(2)
    expect(msgs[1]).toMatchObject({ role: 'assistant', content: 'Partial answer **wor', stopped: true })
  })

  it('estimateHistoryTokens grows with content, tools and summaries', () => {
    const m = (text: string): UiMessage => ({ id: text, role: 'user', content: text, tools: [] })
    expect(estimateHistoryTokens([m('abcd')])).toBe(1)
    expect(estimateHistoryTokens([m('a'.repeat(400)), m('b'.repeat(400))])).toBe(200)
    const withTool: UiMessage = {
      id: 't',
      role: 'assistant',
      content: '',
      tools: [{ id: 'c1', name: 'read_content', args: { path: 'notes/x.md' }, state: 'ok', summary: 'x'.repeat(100) }],
    }
    expect(estimateHistoryTokens([withTool])).toBeGreaterThan(30)
    const withSummary: UiMessage = { id: 's', role: 'assistant', content: '', tools: [], summary: { text: 's'.repeat(80), covers: 4 } }
    expect(estimateHistoryTokens([withSummary])).toBe(20)
  })
})

// ── send() ──────────────────────────────────────────────────────────────────

describe('send()', () => {
  it('sends the per-chat approval override and resets it when the chat changes (5m.8d)', async () => {
    const calls = mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return sse([
          { content: 'ok' },
          { type: 'done', content: '', final: 'ok', model: 'fake · test', toolResults: [], chatId: 'k_approval', chatPath: 'chats/x.md', steps: 1 },
        ])
      }
      if (c.url === '/api/vault/chats') return json({ chats: [summary('k_approval', '2026-12-20T12:00:00.000Z')] })
      if (c.url.startsWith('/api/vault/chats/')) return json({ error: 'not found' }, 404)
      return json({ error: 'unexpected' }, 500)
    })

    useChatStore.getState().newChat()
    expect(useChatStore.getState().approvalOverride).toBeNull()
    useChatStore.getState().setApprovalOverride('auto')
    await useChatStore.getState().send('run it')
    const first = (calls.find((c) => c.url === '/api/ai/chat')?.body ?? {}) as { approvalMode?: string }
    expect(first.approvalMode).toBe('auto')
    expect(useChatStore.getState().approvalOverride).toBe('auto')

    // Switching chats clears the override; the next request falls back to Settings.
    useChatStore.getState().newChat()
    expect(useChatStore.getState().approvalOverride).toBeNull()
    await useChatStore.getState().send('fresh chat')
    const second = (calls.filter((c) => c.url === '/api/ai/chat')[1]?.body ?? {}) as { approvalMode?: string }
    expect(second).not.toHaveProperty('approvalMode')

    // Temp chat resets as well.
    useChatStore.getState().setApprovalOverride('allowlist')
    useChatStore.getState().startTempChat()
    expect(useChatStore.getState().approvalOverride).toBeNull()
  })

  it('streams a turn into SSE frames, settles tools and persists the new chat id', async () => {
    const calls = mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return sse([
          { status: 'thinking' },
          { content: 'Hel' },
          { content: 'lo' },
          { type: 'tool_call', id: 'c1', name: 'read_content', args: { path: 'a.md' } },
          { type: 'tool_result', id: 'c1', name: 'read_content', ok: true, summary: 'file body' },
          { type: 'usage', promptTokens: 120, completionTokens: 30 },
          { type: 'done', content: '', final: 'Hello', model: 'Ollama · qwen3', toolResults: [], chatId: 'k_abc', chatPath: 'chats/x.md', steps: 2 },
        ])
      }
      if (c.url === '/api/vault/chats') return json({ chats: [summary('k_abc', '2026-12-20T12:00:00.000Z')] })
      return json({ error: 'unexpected' }, 500)
    })

    await useChatStore.getState().send('Hi there')

    expect(calls[0]).toMatchObject({ url: '/api/ai/chat', method: 'POST', body: { prompt: 'Hi there' } })
    expect(calls[0].body).not.toHaveProperty('chatId')
    expect(calls[0].body).not.toHaveProperty('isTempChat')

    const st = useChatStore.getState()
    expect(st.mode).toBe('chat')
    expect(st.activeChatId).toBe('k_abc')
    expect(st.isStreaming).toBe(false)
    expect(st.modelLabel).toBe('Ollama · qwen3')
    expect(st.lastUsage).toEqual({ promptTokens: 120, completionTokens: 30 })
    expect(st.conversations.map((c) => c.id)).toEqual(['k_abc'])
    expect(calls.some((c) => c.url === '/api/vault/chats' && c.method === 'GET')).toBe(true)

    expect(st.messages).toHaveLength(2)
    expect(st.messages[0]).toMatchObject({ role: 'user', content: 'Hi there' })
    const a = lastAssistant()
    expect(a).toMatchObject({ role: 'assistant', content: 'Hello', streaming: false, status: null, model: 'Ollama · qwen3' })
    expect(a.tools).toEqual([{ id: 'c1', name: 'read_content', args: { path: 'a.md' }, state: 'ok', summary: 'file body' }])
    expect(a.tokens).toEqual({ promptTokens: 120, completionTokens: 30 })
    expect(a.error).toBeFalsy()
  })

  it('continues a saved chat and marks in-loop compression', async () => {
    useChatStore.setState({ mode: 'chat', activeChatId: 'k_1', messages: [] })
    const calls = mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return sse([
          { content: 'Answer' },
          { type: 'compressed', messagesCovered: 4, tokensBefore: 9000, tokensAfter: 1200 },
          { type: 'done', content: '', final: 'Answer', model: 'fake · test', chatId: 'k_1', toolResults: [], steps: 1 },
        ])
      }
      return json({ chats: [] })
    })
    await useChatStore.getState().send('next question')
    expect(calls[0].body).toMatchObject({ prompt: 'next question', chatId: 'k_1' })
    expect(lastAssistant().contextCompressed).toEqual({ tokensBefore: 9000, tokensAfter: 1200 })
    expect(useChatStore.getState().activeChatId).toBe('k_1')
  })

  it('updates the sidebar title live from a chat_title frame', async () => {
    useChatStore.setState({
      mode: 'chat',
      activeChatId: 'k_1',
      conversations: [summary('k_1', '2026-12-20T12:00:00.000Z', { title: 'raw first prompt' })],
      messages: [],
    })
    mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return sse([
          { type: 'chat_title', chatId: 'k_1', title: 'Widget layout cleanup' },
          { type: 'done', content: '', final: 'Named.', model: 'fake · test', chatId: 'k_1', toolResults: [], steps: 1 },
        ])
      }
      return json({ chats: [summary('k_1', '2026-12-20T12:00:00.000Z', { title: 'Widget layout cleanup' })] })
    })
    await useChatStore.getState().send('please tidy the widget header')
    expect(useChatStore.getState().conversations.find((c) => c.id === 'k_1')?.title).toBe('Widget layout cleanup')
  })

  it('emits an error on the assistant message for {error} frames and HTTP failures', async () => {
    mockFetch(() => sse([{ status: 'thinking' }, { error: 'bad key', model: 'fake · test' }]))
    await useChatStore.getState().send('hello')
    expect(lastAssistant()).toMatchObject({ error: 'bad key', streaming: false, status: null })
    expect(useChatStore.getState().isStreaming).toBe(false)

    resetStore()
    mockFetch((c) => {
      if (c.url === '/api/ai/chat') return json({ error: 'Request body must be a JSON object.' }, 400)
      return json({ chats: [] })
    })
    await useChatStore.getState().send('hello')
    expect(lastAssistant().error).toBe('Request body must be a JSON object.')
    expect(useChatStore.getState().isStreaming).toBe(false)
  })

  it('stop() aborts the stream and leaves the partial answer without an error', async () => {
    mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return new Promise<Response>((_resolve, reject) => {
          c.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
        })
      }
      return json({ chats: [] })
    })
    const p = useChatStore.getState().send('slow question')
    await new Promise((r) => setTimeout(r, 15))
    expect(useChatStore.getState().isStreaming).toBe(true)
    useChatStore.getState().stop()
    await p
    expect(useChatStore.getState().isStreaming).toBe(false)
    expect(lastAssistant()).toMatchObject({ streaming: false, status: null })
    expect(lastAssistant().error).toBeFalsy()
  })

  it('temp chats send isTempChat + history and never adopt a chat id', async () => {
    let turn = 0
    const calls = mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        turn++
        const text = turn === 1 ? 'A' : 'B'
        return sse([
          { content: text },
          { type: 'done', content: '', final: text, model: 'fake', chatId: 'k_should_be_ignored', toolResults: [], steps: 1 },
        ])
      }
      return json({ chats: [] })
    })
    useChatStore.getState().startTempChat()
    await useChatStore.getState().send('first')
    expect(calls[0].body).toMatchObject({ prompt: 'first', isTempChat: true, history: [] })
    let st = useChatStore.getState()
    expect(st.mode).toBe('temp')
    expect(st.activeChatId).toBeNull()
    expect(st.messages.map((m) => m.content)).toEqual(['first', 'A'])

    await useChatStore.getState().send('second')
    expect(calls[1].body).toMatchObject({
      prompt: 'second',
      isTempChat: true,
      history: [
        { role: 'user', content: 'first' },
        { role: 'assistant', content: 'A' },
      ],
    })
    st = useChatStore.getState()
    expect(st.mode).toBe('temp')
    expect(st.messages.map((m) => m.content)).toEqual(['first', 'A', 'second', 'B'])
  })
})

// ── /compress ───────────────────────────────────────────────────────────────

describe('compress()', () => {
  const body6 = [
    TURN('user', 'q1'),
    TURN('assistant', 'a1'),
    TURN('user', 'q2'),
    TURN('assistant', 'a2'),
    TURN('user', 'q3'),
    TURN('assistant', 'a3'),
  ].join('\n\n')

  it('saved chat: posts chatId, reloads the file and collapses covered turns into a chip', async () => {
    useChatStore.setState({
      mode: 'chat',
      activeChatId: 'k_1',
      messages: [
        { id: 'u', role: 'user', content: 'q1', tools: [] },
        { id: 'a', role: 'assistant', content: 'a1', tools: [] },
      ],
    })
    const calls = mockFetch((c) => {
      if (c.url === '/api/ai/chat/compress') return json({ summary: 'Short summary.', covered: 2, tokensBefore: 900, tokensAfter: 40 })
      if (c.url === '/api/vault/chats/k_1') return json(chatEntity('k_1', body6))
      return json({ error: 'unexpected' }, 500)
    })
    await useChatStore.getState().send('/compress')

    const compressCall = calls.find((c) => c.url === '/api/ai/chat/compress')!
    expect(compressCall.body).toEqual({ chatId: 'k_1' })
    const st = useChatStore.getState()
    expect(st.isCompressing).toBe(false)
    expect(st.notice).toBeNull()
    expect(st.messages).toHaveLength(5)
    expect(st.messages[0].summary).toEqual({ text: 'Short summary.', covers: 2, tokensBefore: 900, tokensAfter: 40 })
    expect(st.messages.slice(1).map((m) => m.content)).toEqual(['q2', 'a2', 'q3', 'a3'])
    expect(st.messages.slice(1).every((m) => !m.summary)).toBe(true)
  })

  it('temp chat: compresses in memory with history, keeps a summary chip', async () => {
    useChatStore.getState().startTempChat()
    useChatStore.setState({
      messages: [
        { id: '1', role: 'user', content: 'q1', tools: [] },
        { id: '2', role: 'assistant', content: 'a1', tools: [] },
        { id: '3', role: 'user', content: 'q2', tools: [] },
        { id: '4', role: 'assistant', content: 'a2', tools: [] },
        { id: '5', role: 'user', content: 'q3', tools: [] },
        { id: '6', role: 'assistant', content: 'a3', tools: [] },
      ],
    })
    const calls = mockFetch((c) => {
      if (c.url === '/api/ai/chat/compress') return json({ summary: 'Temp summary.', covered: 2, tokensBefore: 800, tokensAfter: 50 })
      return json({ error: 'unexpected' }, 500)
    })
    await useChatStore.getState().send('/compact')

    const compressCall = calls.find((c) => c.url === '/api/ai/chat/compress')!
    expect(compressCall.body).toEqual({
      isTempChat: true,
      messages: [
        { role: 'user', content: 'q1' },
        { role: 'assistant', content: 'a1' },
        { role: 'user', content: 'q2' },
        { role: 'assistant', content: 'a2' },
        { role: 'user', content: 'q3' },
        { role: 'assistant', content: 'a3' },
      ],
    })
    const st = useChatStore.getState()
    expect(st.mode).toBe('temp')
    expect(st.tempSummary).toMatchObject({ text: 'Temp summary.', covers: 2 })
    expect(st.messages[0].summary?.text).toBe('Temp summary.')
    expect(st.messages.slice(1).map((m) => m.content)).toEqual(['q2', 'a2', 'q3', 'a3'])
  })

  it('errors become an inline notice without touching the transcript', async () => {
    // nothing to compress yet in a fresh chat
    const calls = mockFetch(() => json({ error: 'unexpected' }, 500))
    await useChatStore.getState().send('/compress')
    expect(calls).toHaveLength(0)
    expect(useChatStore.getState().notice).toMatchObject({ kind: 'error' })
    expect(useChatStore.getState().notice?.text).toContain('Send a message first')

    // server-side refusal
    resetStore()
    useChatStore.setState({
      mode: 'chat',
      activeChatId: 'k_1',
      messages: [{ id: 'u', role: 'user', content: 'q1', tools: [] }],
    })
    mockFetch((c) => {
      if (c.url === '/api/ai/chat/compress') return json({ error: 'Nothing to compress yet — the conversation is still short.' }, 400)
      return json({}, 500)
    })
    await useChatStore.getState().send('/compress')
    const st = useChatStore.getState()
    expect(st.notice).toEqual({ kind: 'error', text: 'Nothing to compress yet — the conversation is still short.' })
    expect(st.messages).toHaveLength(1)
    expect(st.isCompressing).toBe(false)
  })
})

// ── openChat / list / rename / favorite / delete ─────────────────────────────

describe('conversations', () => {
  it('openChat loads turns, summary chip, tool logs and the model label', async () => {
    const body = [
      TURN('user', 'u1'),
      TURN('assistant', 'a2', '<!-- tool: create_task {"title":"x"} → ok -->'),
      TURN('user', 'u3'),
      TURN('assistant', 'a4'),
    ].join('\n\n')
    mockFetch((c) => {
      if (c.url === '/api/vault/chats/k_9') {
        return json(chatEntity('k_9', body, { summary: 'OLD SUM', summary_covers: 2, model: 'LM Studio · qwen/qwen3.5-9b' }))
      }
      return json({}, 500)
    })
    await useChatStore.getState().openChat('k_9')
    const st = useChatStore.getState()
    expect(st.mode).toBe('chat')
    expect(st.activeChatId).toBe('k_9')
    expect(st.modelLabel).toBe('LM Studio · qwen/qwen3.5-9b')
    expect(st.messages[0].summary).toMatchObject({ text: 'OLD SUM', covers: 2 })
    expect(st.messages.slice(1).map((m) => m.content)).toEqual(['u3', 'a4'])
  })

  it('openChat without summary keeps every turn', async () => {
    mockFetch((c) => {
      if (c.url === '/api/vault/chats/k_2') return json(chatEntity('k_2', `${TURN('user', 'hi')}\n\n${TURN('assistant', 'hello')}`))
      return json({}, 500)
    })
    await useChatStore.getState().openChat('k_2')
    expect(useChatStore.getState().messages.map((m) => m.content)).toEqual(['hi', 'hello'])
    expect(useChatStore.getState().messages[0].summary).toBeUndefined()
  })

  it('loadConversations sorts newest first and loads the model label', async () => {
    mockFetch((c) => {
      if (c.url === '/api/vault/chats') {
        return json({ chats: [summary('old', '2026-12-18T09:00:00.000Z'), summary('new', '2026-12-20T09:00:00.000Z'), summary('mid', '2026-12-19T09:00:00.000Z', { favorite: true })] })
      }
      if (c.url === '/api/local/config') {
        return json({
          vaultPath: '/tmp/v',
          model: { provider: 'lmstudio', model: 'qwen/qwen3.5-9b', temperature: 0.7 },
          web: { backend: 'ddgs' },
          localUrls: { ollama_url: 'http://127.0.0.1:11434', lmstudio_url: 'http://127.0.0.1:1234' },
          agent: { auto_compress_at: 0.9 },
          local: { ollama: { url: 'x', reachable: false }, lmstudio: { url: 'y', reachable: false } },
          keys: {},
        })
      }
      return json({}, 500)
    })
    await useChatStore.getState().loadConversations()
    await useChatStore.getState().loadModelLabel()
    const st = useChatStore.getState()
    expect(st.conversations.map((c) => c.id)).toEqual(['new', 'mid', 'old'])
    expect(st.conversations[1].favorite).toBe(true)
    expect(st.conversationsLoading).toBe(false)
    expect(st.modelLabel).toBe('LM Studio · qwen/qwen3.5-9b')
  })

  it('renameChat updates optimistically and rolls back on failure', async () => {
    useChatStore.setState({ conversations: [summary('c1', '2026-12-20T09:00:00.000Z')], mode: 'chat', activeChatId: 'c1' })
    mockFetch((c) => {
      if (c.url === '/api/vault/chats/c1' && c.method === 'PATCH') return json(chatEntity('c1', '', { title: 'New title' }))
      return json({}, 500)
    })
    await useChatStore.getState().renameChat('c1', '  New title  ')
    expect(useChatStore.getState().conversations[0].title).toBe('New title')

    mockFetch((c) => {
      if (c.url === '/api/vault/chats/c1' && c.method === 'PATCH') return json({ error: 'disk full' }, 500)
      return json({}, 500)
    })
    await useChatStore.getState().renameChat('c1', 'Broken')
    expect(useChatStore.getState().conversations[0].title).toBe('New title')
    expect(useChatStore.getState().notice).toEqual({ kind: 'error', text: 'disk full' })
  })

  it('setFavorite sends a PATCH with the flag and flips the list item', async () => {
    useChatStore.setState({ conversations: [summary('c1', '2026-12-20T09:00:00.000Z')] })
    const calls = mockFetch((c) => {
      if (c.url === '/api/vault/chats/c1' && c.method === 'PATCH') return json(chatEntity('c1', '', { favorite: true }))
      return json({}, 500)
    })
    await useChatStore.getState().setFavorite('c1', true)
    expect(calls[0].body).toEqual({ favorite: true })
    expect(useChatStore.getState().conversations[0].favorite).toBe(true)
  })

  it('openChat treats a 404 chat as deleted on disk without a red error', async () => {
    useChatStore.setState({ conversations: [summary('k_gone', '2026-12-20T09:00:00.000Z')] })
    mockFetch((c) => {
      if (c.url === '/api/vault/chats/k_gone') return json({ error: 'chat not found: k_gone' }, 404)
      if (c.url === '/api/vault/chats') return json({ chats: [] })
      return json({}, 500)
    })
    await useChatStore.getState().openChat('k_gone')
    const st = useChatStore.getState()
    expect(st.mode).toBe('new')
    expect(st.activeChatId).toBeNull()
    expect(st.messages).toEqual([])
    expect(st.conversations.map((c) => c.id)).toEqual([])
    expect(st.notice).toBeNull()
  })

  it('removeChat treats a 404 as already deleted', async () => {
    useChatStore.setState({
      conversations: [summary('c1', '2026-12-20T09:00:00.000Z'), summary('c2', '2026-12-19T09:00:00.000Z')],
      mode: 'chat',
      activeChatId: 'c1',
      messages: [{ id: 'u', role: 'user', content: 'hi', tools: [] }],
    })
    mockFetch((c) => {
      if (c.url === '/api/vault/chats/c1' && c.method === 'DELETE') return json({ error: 'chat not found: c1' }, 404)
      return json({}, 500)
    })
    await useChatStore.getState().removeChat('c1')
    const st = useChatStore.getState()
    expect(st.conversations.map((c) => c.id)).toEqual(['c2'])
    expect(st.mode).toBe('new')
    expect(st.activeChatId).toBeNull()
    expect(st.notice).toBeNull()
  })

  it('applyChatFileEvent prunes an externally deleted chat and resets it when active', async () => {
    useChatStore.setState({
      conversations: [summary('c1', '2026-12-20T09:00:00.000Z'), summary('c2', '2026-12-19T09:00:00.000Z')],
      mode: 'chat',
      activeChatId: 'c1',
      messages: [{ id: 'u', role: 'user', content: 'hi', tools: [] }],
    })
    mockFetch((c) => {
      if (c.url === '/api/vault/chats') return json({ chats: [summary('c2', '2026-12-19T09:00:00.000Z')] })
      return json({}, 500)
    })
    useChatStore.getState().applyChatFileEvent({ type: 'file_removed', path: 'chats/c1.md', id: 'c1' })
    let st = useChatStore.getState()
    expect(st.conversations.map((c) => c.id)).toEqual(['c2'])
    expect(st.mode).toBe('new')
    expect(st.activeChatId).toBeNull()
    expect(st.messages).toEqual([])
    expect(st.notice).toBeNull()
    expect(st.deletedChat).toEqual({ id: 'c1', title: expect.any(String) })

    mockFetch((c) => {
      if (c.url === '/api/vault/chats') {
        return json({ chats: [summary('c2', '2026-12-19T09:00:00.000Z'), summary('c3', '2026-12-21T09:00:00.000Z')] })
      }
      return json({}, 500)
    })
    useChatStore.getState().applyChatFileEvent({ type: 'file_changed', path: 'chats/c3.md', id: 'c3' })
    await new Promise((r) => setTimeout(r, 0))
    await new Promise((r) => setTimeout(r, 0))
    st = useChatStore.getState()
    expect(st.conversations.map((c) => c.id)).toEqual(['c3', 'c2'])
  })

  it('removeChat is optimistic: the row and active chat clear before the server responds', async () => {
    useChatStore.setState({
      conversations: [summary('c1', '2026-12-20T09:00:00.000Z'), summary('c2', '2026-12-19T09:00:00.000Z')],
      mode: 'chat',
      activeChatId: 'c1',
      messages: [{ id: 'u', role: 'user', content: 'hi', tools: [] }],
    })
    let release: (() => void) | null = null
    mockFetch((c) => {
      if (c.url === '/api/vault/chats/c1' && c.method === 'DELETE') {
        return new Promise<Response>((resolve) => {
          release = () => resolve(json({ ok: true }))
        })
      }
      return json({}, 500)
    })
    const pending = useChatStore.getState().removeChat('c1')
    await Promise.resolve()
    let st = useChatStore.getState()
    expect(st.conversations.map((c) => c.id)).toEqual(['c2'])
    expect(st.mode).toBe('new')
    expect(st.activeChatId).toBeNull()
    expect(st.messages).toEqual([])
    release!()
    await pending
    st = useChatStore.getState()
    expect(st.conversations.map((c) => c.id)).toEqual(['c2'])
  })

  it('removeChat deletes the file, drops it from the list and resets the active chat', async () => {
    useChatStore.setState({
      conversations: [summary('c1', '2026-12-20T09:00:00.000Z'), summary('c2', '2026-12-19T09:00:00.000Z')],
      mode: 'chat',
      activeChatId: 'c1',
      messages: [{ id: 'u', role: 'user', content: 'hi', tools: [] }],
    })
    const calls = mockFetch((c) => {
      if (c.url === '/api/vault/chats/c1' && c.method === 'DELETE') return json({ ok: true })
      return json({}, 500)
    })
    await useChatStore.getState().removeChat('c1')
    const st = useChatStore.getState()
    expect(calls[0]).toMatchObject({ url: '/api/vault/chats/c1', method: 'DELETE' })
    expect(st.conversations.map((c) => c.id)).toEqual(['c2'])
    expect(st.mode).toBe('new')
    expect(st.activeChatId).toBeNull()
    expect(st.messages).toEqual([])
  })
})

describe('reliability: error cards, continue/retry, recovery and background sessions', () => {
  it('streams pre-tool narration separately and keeps only the final answer after done', async () => {
    useChatStore.setState({ mode: 'new', messages: [] })
    mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return sse([
          { type: 'session', chatId: 'k_narr', turnId: 't1' },
          { content: 'I am listing the files. ' },
          { type: 'narration', text: 'I am listing the files. ' },
          { type: 'text_reset' },
          { type: 'tool_call', id: 't1', name: 'list_content', args: {} },
          { type: 'tool_result', id: 't1', name: 'list_content', ok: true, summary: '3 items' },
          { content: 'Done. ' },
          { content: 'Found 2 notes.' },
          { type: 'done', content: '', final: 'Done. Found 2 notes.', chatId: 'k_narr', model: 'fake', toolResults: [], steps: 1, turnId: 't1' },
        ])
      }
      if (c.url === '/api/vault/chats') return json({ chats: [] })
      return json({}, 500)
    })
    await useChatStore.getState().send('list my files')
    const a = lastAssistant()
    expect(a.content).toBe('Done. Found 2 notes.')
    expect(a.narration).toBeUndefined()
    expect(a.tools).toHaveLength(1)
    expect(a.content).not.toContain('I am listing')
  })

  it('keeps streamed activity narration in the status row until done promotes the final answer', async () => {
    useChatStore.setState({ mode: 'new', messages: [] })
    mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return sse([
          { type: 'session', chatId: 'k_narr2', turnId: 't1' },
          { type: 'narration', delta: 'Checking ', hop: 1 },
          { type: 'narration', delta: 'your files. ', hop: 1 },
          { type: 'narration', text: 'Checking your files. ', hop: 1 },
          { type: 'tool_call', id: 't1', name: 'list_content', args: {} },
          { type: 'tool_result', id: 't1', name: 'list_content', ok: true, summary: '3 items' },
          { type: 'narration', delta: 'Done. ', hop: 2 },
          { type: 'narration', delta: 'Found 2 notes.', hop: 2 },
          { type: 'done', content: '', final: 'Done. Found 2 notes.', chatId: 'k_narr2', model: 'fake', toolResults: [], steps: 2, turnId: 't1' },
        ])
      }
      if (c.url === '/api/vault/chats') return json({ chats: [] })
      return json({}, 500)
    })
    await useChatStore.getState().send('list my files')
    const a = lastAssistant()
    expect(a.content).toBe('Done. Found 2 notes.')
    expect(a.narration).toBeUndefined()
    expect(a.narrationLive).toBe(false)
    expect(a.tools).toHaveLength(1)
    expect(a.content).not.toContain('Checking your files')
  })

  it('prefers the authoritative final frame over streamed draft text', async () => {
    useChatStore.setState({ mode: 'new', messages: [] })
    mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return sse([
          { type: 'session', chatId: 'k_fin', turnId: 't1' },
          { content: 'draft text' },
          { type: 'done', content: '', final: 'clean final', chatId: 'k_fin', model: 'fake', toolResults: [], steps: 1, turnId: 't1' },
        ])
      }
      if (c.url === '/api/vault/chats') return json({ chats: [] })
      return json({}, 500)
    })
    await useChatStore.getState().send('hi')
    expect(lastAssistant().content).toBe('clean final')
  })

  it('stores a structured error card from an error envelope frame', async () => {
    mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return sse([
          {
            error: 'Incorrect API key provided',
            code: 'invalid_api_key',
            title: 'OpenRouter key is invalid',
            message: 'OpenRouter rejected the saved API key.',
            hint: 'Add or replace the key in Settings → Providers, then retry.',
            details: 'Incorrect API key provided',
            actions: [
              { id: 'open_providers', label: 'Open Providers', kind: 'primary', tab: 'providers' },
              { id: 'retry', label: 'Retry' },
            ],
          },
        ])
      }
      return json({ chats: [] })
    })
    await useChatStore.getState().send('hello')
    const a = lastAssistant()
    expect(a.errorInfo).toMatchObject({ code: 'invalid_api_key', title: 'OpenRouter key is invalid' })
    expect(a.errorInfo?.actions.map((x) => x.id)).toEqual(['open_providers', 'retry'])
    expect(useChatStore.getState().sessions.new?.error?.code).toBe('invalid_api_key')
  })

  it('continueReply sends mode continue without adding a user bubble and passes partial text', async () => {
    useChatStore.setState({ mode: 'chat', activeChatId: 'k_cont', messages: [] })
    const calls = mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return sse([
          { content: ' more' },
          { type: 'done', final: ' more', model: 'fake', chatId: 'k_cont', toolResults: [], steps: 1 },
        ])
      }
      if (c.url === '/api/vault/chats') return json({ chats: [] })
      return json({}, 500)
    })
    useChatStore.setState({
      messages: [
        { id: 'u1', role: 'user', content: 'explain', tools: [] },
        { id: 'a1', role: 'assistant', content: 'partial', tools: [], stopped: true, streaming: false },
      ],
    })
    await useChatStore.getState().continueReply()
    const chatCall = calls.find((c) => c.url === '/api/ai/chat')!
    expect(chatCall.body).toMatchObject({ mode: 'continue', chatId: 'k_cont', prompt: '', partialText: 'partial' })
    const st = useChatStore.getState()
    expect(st.messages.filter((m) => m.role === 'user')).toHaveLength(1)
    expect(st.messages.filter((m) => m.role === 'assistant')).toHaveLength(2)
    expect(st.messages.at(-1)?.content).toBe(' more')
  })

  it('retryReply reuses the last user message, trims the failed reply and sends mode retry', async () => {
    useChatStore.setState({ mode: 'chat', activeChatId: 'k_retry', messages: [] })
    const calls = mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return sse([
          { content: 'Recovered' },
          { type: 'done', final: 'Recovered', model: 'fake', chatId: 'k_retry', toolResults: [], steps: 1 },
        ])
      }
      if (c.url === '/api/vault/chats') return json({ chats: [] })
      return json({}, 500)
    })
    useChatStore.setState({
      messages: [
        { id: 'u1', role: 'user', content: 'hello', tools: [] },
        {
          id: 'a1',
          role: 'assistant',
          content: '',
          tools: [],
          error: 'boom',
          errorInfo: { code: 'unknown', title: 'Something went wrong', message: 'boom', actions: [{ id: 'retry', label: 'Retry', kind: 'primary' }] },
        },
      ],
    })
    await useChatStore.getState().retryReply()
    expect(calls.find((c) => c.url === '/api/ai/chat')!.body).toMatchObject({ mode: 'retry', chatId: 'k_retry', prompt: '' })
    const st = useChatStore.getState()
    expect(st.messages).toHaveLength(2)
    expect(st.messages[0].content).toBe('hello')
    expect(st.messages[1].content).toBe('Recovered')
    expect(st.messages[1].errorInfo).toBeUndefined()
  })

  it('openChat recovers a dirty journal into a synthetic message and discardRecovery removes it', async () => {
    const calls = mockFetch((c) => {
      if (c.url === '/api/vault/chats/k_rec') return json(chatEntity('k_rec', `${TURN('user', 'make a report')}`))
      if (c.url.startsWith('/api/ai/chat/journal?')) {
        return json({
          turn: {
            chatId: 'k_rec',
            turnId: 't1',
            prompt: 'make a report',
            text: 'Drafting',
            reasoning: '',
            tools: [{ id: 'c1', name: 'web_search', args: {}, ok: true, summary: 'ok' }],
            approvals: [],
            status: null,
            error: null,
            usage: null,
            startedAt: 1,
            updatedAt: 2,
            aborted: false,
            done: false,
            steps: 1,
          },
        })
      }
      if (c.url.startsWith('/api/ai/chat/journal?') && c.method === 'DELETE') return json({ ok: true })
      if (c.url.startsWith('/api/ai/chat/journal')) return json({ ok: true })
      return json({}, 500)
    })
    await useChatStore.getState().openChat('k_rec')
    let st = useChatStore.getState()
    expect(st.recovery?.chatId).toBe('k_rec')
    expect(st.messages.at(-1)).toMatchObject({ role: 'assistant', content: 'Drafting' })
    expect(st.messages.at(-1)?.recovered?.turnId).toBe('t1')
    expect(st.messages.at(-1)?.tools[0]).toMatchObject({ name: 'web_search', state: 'ok' })

    mockFetch((c) => {
      if (c.url.includes('/api/ai/chat/journal') && c.method === 'DELETE') return json({ ok: true })
      return json({}, 500)
    })
    await useChatStore.getState().discardRecovery()
    st = useChatStore.getState()
    expect(st.recovery).toBeNull()
    expect(st.messages.some((m) => m.recovered)).toBe(false)
    expect(calls.length).toBeGreaterThan(0)
  })

  it('a normal message after a pending recovery clears recovery and sends the new text, not a continue', async () => {
    const recoveryTurn = {
      chatId: 'k_rec2',
      turnId: 't1',
      mode: 'normal' as const,
      prompt: 'old task',
      text: 'Drafting',
      reasoning: '',
      tools: [],
      approvals: [],
      status: null,
      error: null,
      usage: null,
      plan: null,
      startedAt: 1,
      updatedAt: 2,
      aborted: false,
      done: false,
      steps: 1,
    }
    useChatStore.setState({
      conversations: [summary('k_rec2', '2026-12-21T10:00:00.000Z')],
      mode: 'chat',
      activeChatId: 'k_rec2',
      recovery: recoveryTurn,
      messages: [
        { id: 'u1', role: 'user', content: 'old task', tools: [] },
        { id: 'a1', role: 'assistant', content: 'Drafting', tools: [], recovered: recoveryTurn },
      ],
    })
    const calls = mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return sse([
          { type: 'session', chatId: 'k_rec2', turnId: 't2' },
          { content: 'Hey! How can I help?' },
          { type: 'done', content: '', final: 'Hey! How can I help?', chatId: 'k_rec2', model: 'fake', toolResults: [], steps: 1, turnId: 't2' },
        ])
      }
      if (c.url === '/api/vault/chats') return json({ chats: [] })
      return json({}, 500)
    })
    await useChatStore.getState().send('hey')
    const st = useChatStore.getState()
    expect(st.recovery).toBeNull()
    const chatCall = calls.find((c) => c.url === '/api/ai/chat')
    const sentBody = (chatCall?.body ?? {}) as { prompt?: string; mode?: string }
    expect(sentBody.prompt).toBe('hey')
    expect(sentBody.mode).toBeUndefined()
    expect(st.messages.some((m) => m.role === 'user' && m.content === 'hey')).toBe(true)
    // The old interrupted reply stays in the transcript (rendered as a compact history chip when older).
    expect(st.messages.some((m) => m.recovered)).toBe(true)
    expect(st.messages.at(-1)?.content).toBe('Hey! How can I help?')
  })

  it('switching chats keeps a background stream alive, marks it unread and restores its live transcript', async () => {
    useChatStore.setState({
      conversations: [summary('k_bg', '2026-12-21T10:00:00.000Z')],
      mode: 'chat',
      activeChatId: 'k_bg',
      messages: [],
    })
    let releaseA: (() => void) | null = null
    mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return new Promise<Response>((resolve) => {
          releaseA = () =>
            resolve(
              sse([
                { content: 'A1' },
                { content: 'A2' },
                { type: 'done', final: 'A1A2', model: 'fake', chatId: 'k_bg', toolResults: [], steps: 1 },
              ]),
            )
        })
      }
      if (c.url === '/api/vault/chats') return json({ chats: [summary('k_bg', '2026-12-21T10:00:00.000Z')] })
      if (c.url === '/api/ai/chat/journal?chatId=k_bg') return json({ turn: null })
      if (c.url === '/api/vault/chats/k_bg') return json(chatEntity('k_bg', `${TURN('user', 'first')}`))
      return json({}, 500)
    })
    const p = useChatStore.getState().send('first')
    await new Promise((r) => setTimeout(r, 10))
    expect(useChatStore.getState().sessions.k_bg?.isStreaming).toBe(true)
    // Start a new chat while k_bg is still streaming: the old stream must not be aborted.
    useChatStore.getState().newChat()
    let st = useChatStore.getState()
    expect(st.mode).toBe('new')
    expect(st.isStreaming).toBe(false)
    expect(st.sessions.k_bg?.isStreaming).toBe(true)
    expect(releaseA).toBeTruthy()
    releaseA!()
    await p
    st = useChatStore.getState()
    expect(st.sessions.k_bg).toMatchObject({ isStreaming: false, unread: true })
    // Opening the chat restores the buffered live transcript instead of only the stale disk file.
    await useChatStore.getState().openChat('k_bg')
    st = useChatStore.getState()
    expect(st.mode).toBe('chat')
    expect(st.activeChatId).toBe('k_bg')
    expect(st.messages.some((m) => m.content === 'A1A2')).toBe(true)
  })

  it('first message in a new chat promotes to its saved id immediately and keeps loading progress across chat switches', async () => {
    let ctl: ReadableStreamDefaultController<Uint8Array> | null = null
    const enc = new TextEncoder()
    const calls = mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            ctl = controller
            controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: 'session', chatId: 'k_first', turnId: 't1' })}\n\n`))
            controller.enqueue(enc.encode(`data: ${JSON.stringify({ status: 'Loading local model…', progress: true })}\n\n`))
          },
        })
        return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
      }
      if (c.url === '/api/vault/chats') {
        return json({ chats: [summary('k_first', '2026-12-21T12:00:00.000Z', { title: 'hey' })] })
      }
      return json({}, 500)
    })
    const p = useChatStore.getState().send('hey')
    await new Promise((r) => setTimeout(r, 20))
    let st = useChatStore.getState()
    expect(st.mode).toBe('chat')
    expect(st.activeChatId).toBe('k_first')
    expect(st.sessions.k_first).toMatchObject({ isStreaming: true, status: 'Loading local model…', chatId: 'k_first' })
    expect(st.sessions.new).toBeUndefined()
    expect(calls.some((c) => c.url === '/api/vault/chats')).toBe(true)
    const before = lastAssistant()
    expect(before.status).toBe('Loading local model…')
    expect(before.statusStartedAt).toBe(before.startedAt)

    // Leave the loading chat and come back: the live session + timestamps must be restored, not reset.
    useChatStore.getState().newChat()
    st = useChatStore.getState()
    expect(st.mode).toBe('new')
    expect(st.isStreaming).toBe(false)
    expect(st.sessions.k_first?.isStreaming).toBe(true)
    await useChatStore.getState().openChat('k_first')
    st = useChatStore.getState()
    expect(st.mode).toBe('chat')
    expect(st.activeChatId).toBe('k_first')
    expect(st.isStreaming).toBe(true)
    const after = lastAssistant()
    expect(after.status).toBe('Loading local model…')
    expect(after.startedAt).toBe(before.startedAt)
    expect(after.statusStartedAt).toBe(before.statusStartedAt)

    ctl!.enqueue(enc.encode(`data: ${JSON.stringify({ status: 'Loading local model…', progress: true })}\n\n`))
    await new Promise((r) => setTimeout(r, 10))
    expect(lastAssistant().statusStartedAt).toBe(before.statusStartedAt)
    ctl!.enqueue(enc.encode(`data: ${JSON.stringify({ content: 'Hi **the' })}\n\n`))
    await new Promise((r) => setTimeout(r, 10))
    expect(lastAssistant().content).toBe('Hi **the')
    ctl!.enqueue(
      enc.encode(`data: ${JSON.stringify({ type: 'done', final: 'Hi **there**', model: 'fake', chatId: 'k_first', toolResults: [], steps: 1 })}\n\n`),
    )
    ctl!.enqueue(enc.encode('data: [DONE]\n\n'))
    ctl!.close()
    await p
    st = useChatStore.getState()
    expect(st.isStreaming).toBe(false)
    expect(st.sessions.k_first).toMatchObject({ isStreaming: false })
  })

  it('leaving a brand-new chat before the session frame arrives keeps the old stream in the background and does not hijack the new chat', async () => {
    let ctl: ReadableStreamDefaultController<Uint8Array> | null = null
    const enc = new TextEncoder()
    mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            ctl = controller
          },
        })
        return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
      }
      if (c.url === '/api/vault/chats') return json({ chats: [summary('k_late', '2026-12-21T12:00:00.000Z', { title: 'first' })] })
      return json({}, 500)
    })
    const p = useChatStore.getState().send('first')
    await new Promise((r) => setTimeout(r, 10))
    expect(useChatStore.getState().sessions.new?.isStreaming).toBe(true)
    // Click New Chat before the server's session frame has arrived.
    useChatStore.getState().newChat()
    let st = useChatStore.getState()
    expect(st.mode).toBe('new')
    expect(st.messages).toEqual([])
    ctl!.enqueue(enc.encode(`data: ${JSON.stringify({ type: 'session', chatId: 'k_late', turnId: 't9' })}\n\n`))
    ctl!.enqueue(enc.encode(`data: ${JSON.stringify({ content: 'Late answer' })}\n\n`))
    await new Promise((r) => setTimeout(r, 20))
    st = useChatStore.getState()
    // Still on the fresh empty chat; the old stream was moved to its saved chat id, not taken over.
    expect(st.mode).toBe('new')
    expect(st.activeChatId).toBeNull()
    expect(st.messages).toEqual([])
    expect(st.sessions.new).toBeUndefined()
    expect(st.sessions.k_late).toMatchObject({ isStreaming: true, chatId: 'k_late' })
    ctl!.enqueue(
      enc.encode(`data: ${JSON.stringify({ type: 'done', final: 'Late answer', model: 'fake', chatId: 'k_late', toolResults: [], steps: 1 })}\n\n`),
    )
    ctl!.enqueue(enc.encode('data: [DONE]\n\n'))
    ctl!.close()
    await p
    st = useChatStore.getState()
    expect(st.sessions.k_late).toMatchObject({ isStreaming: false, unread: true })
    await useChatStore.getState().openChat('k_late')
    st = useChatStore.getState()
    expect(st.activeChatId).toBe('k_late')
    expect(st.messages.some((m) => m.content === 'Late answer')).toBe(true)
  })

  it('stopping, leaving and returning restores the stopped notice instead of a stuck Processing animation', async () => {
    let ctl: ReadableStreamDefaultController<Uint8Array> | null = null
    const enc = new TextEncoder()
    mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            ctl = controller
            controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: 'session', chatId: 'k_stale', turnId: 't1' })}\n\n`))
            controller.enqueue(enc.encode(`data: ${JSON.stringify({ status: 'Processing…', progress: true })}\n\n`))
          },
        })
        if (c.signal) {
          c.signal.addEventListener('abort', () => {
            try {
              ctl!.error(new DOMException('Aborted', 'AbortError'))
            } catch {
              /* already closed */
            }
          })
        }
        return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
      }
      if (c.url === '/api/vault/chats') return json({ chats: [summary('k_stale', '2026-12-21T12:00:00.000Z', { title: 'hey' })] })
      if (c.url === '/api/ai/chat/stop') return json({ ok: true })
      return json({}, 500)
    })
    useChatStore.setState({ mode: 'chat', activeChatId: 'k_stale', messages: [] })
    const p = useChatStore.getState().send('delete them')
    await new Promise((r) => setTimeout(r, 20))
    expect(lastAssistant().status).toBe('Processing…')
    expect(lastAssistant().streaming).toBe(true)

    useChatStore.getState().stop()
    await p
    expect(lastAssistant()).toMatchObject({ streaming: false, stopped: true, status: null })
    // Leave and come back: no live Processing animation may be revived from a stale snapshot.
    useChatStore.getState().newChat()
    await useChatStore.getState().openChat('k_stale')
    const st = useChatStore.getState()
    const last = st.messages.filter((m) => m.role === 'assistant').at(-1)!
    expect(last).toMatchObject({ streaming: false, stopped: true, status: null, statusProgress: false })
    expect(last.status).toBeNull()
  })

  it('settles an orphaned streaming message before starting the next turn in the same chat', async () => {
    useChatStore.setState({
      mode: 'chat',
      activeChatId: 'k_orphan',
      messages: [
        { id: 'u1', role: 'user', content: 'first', tools: [] },
        {
          id: 'a1',
          role: 'assistant',
          content: 'partial text',
          tools: [],
          streaming: true,
          status: 'Processing…',
          statusProgress: true,
          startedAt: Date.now() - 5000,
        },
      ],
    })
    mockFetch((c) => {
      if (c.url === '/api/ai/chat') {
        return sse([
          { content: 'Second reply' },
          { type: 'done', final: 'Second reply', model: 'fake', chatId: 'k_orphan', toolResults: [], steps: 1 },
        ])
      }
      if (c.url === '/api/vault/chats') return json({ chats: [] })
      return json({}, 500)
    })
    await useChatStore.getState().send('next')
    const msgs = useChatStore.getState().messages
    const old = msgs.find((m) => m.id === 'a1')!
    expect(old).toMatchObject({ streaming: false, stopped: true, status: null, statusProgress: false, progressPct: null })
    expect(msgs.at(-1)).toMatchObject({ role: 'assistant', content: 'Second reply', streaming: false })
  })
})

it('messagesFromTranscript carries persisted message timestamps (meta.at)', () => {
  const body = '## User\n\nhi\n\n## Flowr\n\nhello\n\n<!-- turn: {"at":1700000000000,"durationMs":5} -->\n'
  const msgs = messagesFromTranscript({ body })
  expect(msgs[0].at).toBeUndefined()
  expect(msgs[1].at).toBe(1700000000000)
})

// ── mid-turn settings changes never interrupt the agent ─────────────────────
describe('settings changes during a streaming turn', () => {
  it('queues a manual Compact click instead of interrupting the reply', async () => {
    useChatStore.setState({
      mode: 'chat',
      activeChatId: 'k_stream',
      isStreaming: true,
      compressQueued: false,
      messages: [
        { id: 'u1', role: 'user', content: 'q', tools: [] },
        { id: 'a1', role: 'assistant', content: 'partial', tools: [], streaming: true },
      ],
    })
    const calls = mockFetch(() => json({ error: 'unexpected' }, 500))
    await useChatStore.getState().compress()
    const st = useChatStore.getState()
    expect(st.compressQueued).toBe(true)
    expect(st.isStreaming).toBe(true) // still streaming — nothing was interrupted
    expect(st.isCompressing).toBe(false)
    expect(calls).toHaveLength(0)
    useChatStore.setState({ isStreaming: false, compressQueued: false })
  })

  it('defers the chat-model PATCH while streaming; applies selection for the next turn', async () => {
    useChatStore.setState({
      mode: 'chat',
      activeChatId: 'k_model',
      isStreaming: true,
      modelSelection: { provider: 'gemini', model: 'gemini-3.5-flash-lite', effort: 'high', thinking: true },
      conversations: [summary('k_model', '2026-12-26T10:00:00.000Z')],
      sessions: {},
    })
    const calls = mockFetch(() => json({ error: 'unexpected' }, 500))
    await useChatStore.getState().setModelSelection({ provider: 'openrouter', model: 'deepseek/deepseek-v4.1-flash-1214', effort: 'max' })
    const st = useChatStore.getState()
    // Selection is updated immediately for the NEXT turn (the running turn keeps its snapshot).
    expect(st.modelSelection?.model).toBe('deepseek/deepseek-v4.1-flash-1214')
    expect(st.modelSelection?.effort).toBe('max')
    // No chat metadata write raced the streaming turn.
    expect(calls).toHaveLength(0)
    useChatStore.setState({ isStreaming: false })
  })

  it('applies model selection immediately when no turn is running', async () => {
    useChatStore.setState({
      mode: 'chat',
      activeChatId: 'k_idle',
      isStreaming: false,
      modelSelection: { provider: 'gemini', model: 'gemini-3.5-flash-lite', effort: 'high', thinking: true },
      conversations: [summary('k_idle', '2026-12-26T10:00:00.000Z')],
      sessions: {},
    })
    const calls = mockFetch((c) => {
      if (c.url.startsWith('/api/vault/chats/k_idle')) return json(chatEntity('k_idle', ''))
      return json({ ok: true })
    })
    await useChatStore.getState().setModelSelection({ effort: 'low' })
    expect(calls.some((c) => c.url.startsWith('/api/vault/chats/k_idle') && c.method === 'PATCH')).toBe(true)
    expect(useChatStore.getState().modelSelection?.effort).toBe('low')
  })

  it('approval override changes apply to the next turn only (no interrupt)', () => {
    useChatStore.setState({ mode: 'chat', activeChatId: 'k_appr', isStreaming: true, approvalOverride: null })
    useChatStore.getState().setApprovalOverride('off')
    expect(useChatStore.getState().approvalOverride).toBe('off')
    expect(useChatStore.getState().isStreaming).toBe(true)
    useChatStore.setState({ isStreaming: false, approvalOverride: null })
  })
})
