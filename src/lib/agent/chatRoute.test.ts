import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createChatHandler, createCompressHandler, type ChatRouteDeps } from './chatRoute'
import { readUsage } from './usageStore'
import {
  buildChatHistory,
  buildCompressPrompt,
  compressibleTurns,
  formatToolLog,
  parseChatTurns,
  SUMMARY_END_MARKER,
} from './transcripts'
import { ModelError, type ChatMessage, type ModelClient, type ModelRequest, type ModelToolCall } from './models/types'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import type { VaultService } from '@/lib/vault/service'
import { TurnSessionRegistry } from './sessions'
import { createActiveTurnHandler, createJournalDiscardHandler, createJournalGetHandler, createStopHandler } from './chatReliabilityRoutes'
import { appendTurnEvent, listDirtyJournals, recoverTurnJournal } from './turnJournal'
import { loadAttachmentMeta, storeAttachment } from '@/lib/vault/attachments'
import { buildTinyPdf } from '@/lib/attachments/pdfFixture'

// ── harness ─────────────────────────────────────────────────────────────────

type Step =
  | { text?: string; deltas?: string[]; reasoning?: string[]; toolCalls?: ModelToolCall[]; usage?: { promptTokens: number; completionTokens: number; cachedPromptTokens?: number } }
  | { throws: unknown }

function scriptedModel(steps: Step[], label = 'fake · test') {
  const calls: ModelRequest[] = []
  const snapshots: ChatMessage[][] = []
  const toolLists: Array<string[] | null> = []
  let i = 0
  const client: ModelClient = {
    label,
    async chat(req) {
      calls.push(req)
      snapshots.push(structuredClone(req.messages))
      toolLists.push(req.tools ? req.tools.map((t) => t.name) : null)
      const step = steps[Math.min(i++, steps.length - 1)]
      if ('throws' in step) throw step.throws
      for (const r of step.reasoning ?? []) req.onReasoning?.(r)
      for (const d of step.deltas ?? []) req.onDelta?.(d)
      const text = step.text ?? step.deltas?.join('') ?? ''
      return { text, toolCalls: step.toolCalls ?? [], finishReason: step.toolCalls?.length ? 'tool_calls' : 'stop', ...(step.usage ? { usage: step.usage } : {}) }
    },
  }
  return { client, calls, snapshots, toolLists }
}

function toolCall(id: string, name: string, args: Record<string, unknown> = {}): ModelToolCall {
  return { id, name, arguments: JSON.stringify(args) }
}

interface SseRead {
  frames: Array<Record<string, unknown>>
  done: boolean
  status: number
}

async function readSse(res: Response): Promise<SseRead> {
  const raw = await res.text()
  const frames: Array<Record<string, unknown>> = []
  let done = false
  for (const block of raw.split('\n\n')) {
    const line = block.trim()
    if (!line.startsWith('data: ')) continue
    const data = line.slice(6)
    if (data === '[DONE]') {
      done = true
      continue
    }
    frames.push(JSON.parse(data) as Record<string, unknown>)
  }
  return { frames, done, status: res.status }
}

function postJson(url: string, payload: unknown): Request {
  return new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
}

let vaultDir: string
let repo: VaultRepo
let service: VaultService

function handlers(model: ModelClient, engineOptions: ChatRouteDeps['engineOptions'] = {}, extra: Partial<ChatRouteDeps> = {}) {
  const deps: ChatRouteDeps = {
    getVault: async () => service,
    createModel: () => model,
    readEnv: () => ({}),
    engineOptions: { retryDelaysMs: [1, 1], ...engineOptions },
    imageTwin: false,
    ...extra,
  }
  return {
    chat: createChatHandler(deps),
    compress: createCompressHandler(deps),
    deps,
  }
}

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-chat-'))
  await initVault(vaultDir)
  repo = createRepo(vaultDir, { debounceMs: 5 })
  service = { vaultDir, repo, subscribe: () => () => {}, close: async () => {} } as unknown as VaultService
})

afterEach(async () => {
  await repo.close()
  await fs.rm(vaultDir, { recursive: true, force: true })
})

// ── transcripts (unit) ──────────────────────────────────────────────────────

/** Strip the cache-first dynamic tail (<current_context> … </current_context>) prepended to the new user message. */
function stripDynamicTail(content: string): string {
  return content
    .replace(/^<current_context>[\s\S]*?<\/current_context>\n\n/, '')
    .replace(/^<memory_context>[\s\S]*?<\/memory_context>\n\n/, '')
    .replace(/^<reply_contract>[\s\S]*?<\/reply_contract>\n\n/, '')
}

describe('transcripts', () => {
  const body = `${SUMMARY_END_MARKER}

## User

What's in my brain?

## Flowr

You have 2 memories.

<!-- tool: brain_context {} → ok -->
<!-- tool: read_content {"path":"x"} → ok -->

## User

Second question

## Flowr

Second answer.`

  it('parses turns, keeps tool logs separate and ignores other comments', () => {
    const turns = parseChatTurns(body)
    expect(turns).toHaveLength(4)
    expect(turns[0]).toEqual({ role: 'user', content: "What's in my brain?", tools: [] })
    expect(turns[1]).toEqual({
      role: 'assistant',
      content: 'You have 2 memories.',
      tools: ['brain_context {} → ok', 'read_content {"path":"x"} → ok'],
    })
    expect(turns[2]).toEqual({ role: 'user', content: 'Second question', tools: [] })
    expect(turns[3]).toEqual({ role: 'assistant', content: 'Second answer.', tools: [] })
  })

  it('formats tool logs as json payloads with bounded detail', () => {
    const log = JSON.parse(formatToolLog('create_task', { title: 'Review notes' }, true)) as Record<string, unknown>
    expect(log).toEqual({ name: 'create_task', ok: true, args: { title: 'Review notes' } })
    expect(JSON.parse(formatToolLog('web_extract', { url: 'https://x' }, false))).toEqual({
      name: 'web_extract',
      ok: false,
      args: { url: 'https://x' },
    })
    const big = JSON.parse(formatToolLog('read_content', { path: 'a'.repeat(400) }, true, 'x'.repeat(3000))) as {
      detail: string
    }
    expect(big.detail.length).toBe(1501)
    expect(big.detail.endsWith('…')).toBe(true)
    expect(JSON.parse(formatToolLog('x', undefined, true))).toEqual({ name: 'x', ok: true })
    expect(formatToolLog('web_search', { query: 'a-->b' }, true)).toContain('--\\u003e')
  })

  it('keeps a delete confirmation payload intact so the card still renders after a reload', () => {
    // 22 items is a realistic duplicate-cleanup batch (~4k chars): past the 1500-char step clip,
    // and the card parsed nothing once the JSON was cut mid-item.
    const items = Array.from({ length: 22 }, (_, i) => ({
      kind: 'chat',
      id: `k_c${String(i).padStart(7, '0')}`,
      title: `Cleanup duplicate chat number ${i} with a long descriptive title`,
      path: `chats/2026-12-25-cleanup-duplicate-chat-number-${i}.md`,
    }))
    const payload = JSON.stringify({ confirmation: 'delete', id: 'del_big22', at: 1798250648281, items, missing: [] })
    expect(payload.length).toBeGreaterThan(1500)
    const stored = JSON.parse(formatToolLog('delete_vault_items', { items: [] }, true, payload)) as { detail: string }
    expect(stored.detail).toBe(payload)
    expect(JSON.parse(stored.detail).items).toHaveLength(22)
    // Non-card tools keep the small clip.
    const clipped = JSON.parse(formatToolLog('delete_other_tool', {}, true, payload)) as { detail: string }
    expect(clipped.detail.length).toBe(1501)
  })

  it('keeps a ref to the full output when the step detail is clipped', () => {
    const ref = '.flowr/cache/tool-details/k_1/turn-0.txt'
    const log = JSON.parse(formatToolLog('read_file', { path: 'a.ts' }, true, 'x'.repeat(3000), ref)) as {
      detail: string
      ref?: string
    }
    expect(log.ref).toBe(ref)
    expect(log.detail.length).toBe(1501)
    expect(JSON.parse(formatToolLog('read_file', { path: 'a.ts' }, true, 'short'))).not.toHaveProperty('ref')
  })

  it('compressibleTurns keeps the last 2 rounds (4 turns)', () => {
    const turns = parseChatTurns(body)
    const { covered, kept } = compressibleTurns(turns)
    expect(covered).toEqual([])
    expect(kept).toHaveLength(4)

    const six = Array.from({ length: 6 }, (_, i) => ({ role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant', content: `m${i}`, tools: [] }))
    const r = compressibleTurns(six)
    expect(r.covered.map((t) => t.content)).toEqual(['m0', 'm1'])
    expect(r.kept.map((t) => t.content)).toEqual(['m2', 'm3', 'm4', 'm5'])
  })

  it('buildChatHistory: summary + turns after the covered prefix, honouring the limit', () => {
    const chatBody = ['## User', 'u0', '## Flowr', 'a1', '## User', 'u2', '## Flowr', 'a3', '## User', 'u4', '## Flowr', 'a5'].join(
      '\n\n',
    )
    const full = buildChatHistory({ body: chatBody, summary: 'SUM', summary_covers: 2 }, 30)
    expect(full[0]).toEqual({ role: 'user', content: '[Summary of the earlier conversation]\n\nSUM' })
    expect(full.slice(1).map((m) => m.content)).toEqual(['u2', 'a3', 'u4', 'a5'])
    expect(full.slice(1).every((m) => m.role === 'user' || m.role === 'assistant')).toBe(true)

    const limited = buildChatHistory({ body: chatBody, summary: 'SUM', summary_covers: 2 }, 2)
    expect(limited.map((m) => m.content)).toEqual(['[Summary of the earlier conversation]\n\nSUM', 'u4', 'a5'])

    const noSummary = buildChatHistory({ body: chatBody, summary: null, summary_covers: 2 }, 30)
    expect(noSummary).toHaveLength(6)
    expect(noSummary[0].content).toBe('u0')
  })

  it('buildCompressPrompt folds the earlier summary together with new turns only', () => {
    const turns = Array.from({ length: 6 }, (_, i) => ({
      role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant',
      content: `msg-${i}`,
      tools: [],
    }))
    const first = buildCompressPrompt({ covered: turns.slice(0, 2), limitTokens: 500 })
    expect(first[0].role).toBe('system')
    expect(first[0].content).toContain('at most about 2000 characters')
    expect(first[1].content).toContain('msg-0')
    expect(first[1].content).not.toContain('Earlier summary')

    const second = buildCompressPrompt({
      existingSummary: 'OLD SUMMARY',
      existingCovers: 2,
      covered: turns.slice(0, 4),
      limitTokens: 500,
    })
    expect(second[1].content).toContain('Earlier summary')
    expect(second[1].content).toContain('OLD SUMMARY')
    expect(second[1].content).toContain('msg-2')
    expect(second[1].content).not.toContain('msg-0')
  })
})

// ── POST /api/ai/chat ───────────────────────────────────────────────────────

describe('per-chat model selection', () => {
  it('uses the request body provider/model over the vault default and saves it on the chat', async () => {
    let seen: { provider: string; model: string } | null = null
    const model = scriptedModel([{ text: 'OK' }]).client
    const { chat } = handlers(model, {}, {
      createModel: ((cfg: { provider: string; model: string }) => {
        seen = { provider: cfg.provider, model: cfg.model }
        return model
      }) as unknown as ChatRouteDeps['createModel'],
    })
    const res = await chat(postJson('http://x/api/ai/chat', {
      prompt: 'hello',
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
    }))
    const sse = await readSse(res)
    expect(seen).toEqual({ provider: 'gemini', model: 'gemini-3.5-flash-lite' })
    const done = sse.frames.find((f) => f.type === 'done')
    expect(done?.type).toBe('done')
    const chats = await repo.listChats()
    expect(chats[0]).toMatchObject({ model_provider: 'gemini', model_id: 'gemini-3.5-flash-lite' })
  })
})

describe('chat route — plain answers and transcripts', () => {
  it('cloud retries show the retry label instead of freezing the previous tool status', async () => {
    const m = scriptedModel([
      { throws: new ModelError('gemini', 'Gemini error: This model is currently experiencing high demand.', { status: 503, retryable: true }) },
      { deltas: ['Recovered answer'] },
    ])
    const { chat } = handlers(m.client, { retryDelaysMs: [0, 0, 0, 0] })
    const { frames, done } = await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'hello' })))
    expect(done).toBe(true)
    const statuses = frames.filter((f) => typeof f.status === 'string').map((f) => String(f.status))
    expect(statuses.some((s) => s.startsWith('Connection problem — retrying (1/4)'))).toBe(true)
    expect(frames.some((f) => typeof f.error === 'string')).toBe(false)
  })

  it('cloud small talk keeps loader/status/timer consistent (no quiet suppression)', async () => {
    await repo.updateConfig({ model: { provider: 'gemini', model: 'gemini-3.5-flash-lite' } })
    const m = scriptedModel([{ deltas: ['Hi'] }])
    const { chat } = handlers(m.client)
    const res = await chat(postJson('http://localhost/api/ai/chat', { prompt: 'hello' }))
    const { frames } = await readSse(res)
    const doneFrame = frames.find((f) => f.type === 'done')
    expect(frames.some((f) => f.type === 'quiet')).toBe(false)
    expect(frames.some((f) => typeof f.status === 'string')).toBe(true)
    expect(doneFrame?.finalStatus).toBe('Greeted the user')
    // no simulated/fake progress bar for cloud models — progress frames are local-only
    expect(frames.some((f) => f.progress === true)).toBe(false)
    expect(frames.some((f) => f.type === 'progress')).toBe(false)
  })

  it('quick no-tool replies still get a settled final status summary', async () => {
    await repo.updateConfig({ model: { provider: 'gemini', model: 'gemini-3.5-flash-lite' } })
    const m = scriptedModel([{ deltas: ['Four.'] }])
    const { chat } = handlers(m.client)
    const res = await chat(postJson('http://localhost/api/ai/chat', { prompt: 'what is two plus two' }))
    const { frames } = await readSse(res)
    const doneFrame = frames.find((f) => f.type === 'done')
    expect(doneFrame?.final).toBe('Four.')
    expect(doneFrame?.finalStatus).toBe('Answered what two plus two is')
  })

  it('records per-turn token usage in the durable usage ledger', async () => {
    const m = scriptedModel([{ text: 'Tracked reply', usage: { promptTokens: 120, completionTokens: 30 } }])
    const { chat } = handlers(m.client)
    const { frames } = await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'count my tokens' })))
    const final = frames.at(-1) as { chatId?: string }
    const rows = readUsage(vaultDir)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      modelLabel: 'fake · test',
      promptTokens: 120,
      completionTokens: 30,
      requests: 1,
      chatId: final.chatId,
    })
    expect(rows[0].durationMs).toBeGreaterThanOrEqual(0)
  })

  it('counts only fresh tokens across hops: cached prompt tokens are excluded from turnTokens and turn meta', async () => {
    const m = scriptedModel([
      {
        toolCalls: [toolCall('c1', 'create_task', { title: 'Fresh tokens task' })],
        usage: { promptTokens: 50, completionTokens: 5, cachedPromptTokens: 30 },
      },
      { text: 'Done.', usage: { promptTokens: 80, completionTokens: 10, cachedPromptTokens: 40 } },
    ])
    const { chat } = handlers(m.client, { contextWindow: 32000 })
    const res = await chat(postJson('http://localhost/api/ai/chat', { prompt: 'make a task' }))
    const { frames } = await readSse(res)
    const usageFrames = frames.filter((f) => f.type === 'usage')
    expect(usageFrames[0]).toMatchObject({ promptTokens: 50, completionTokens: 5, cachedPromptTokens: 30 })
    expect(usageFrames[1]).toMatchObject({ promptTokens: 80, completionTokens: 10, cachedPromptTokens: 40 })
    const doneFrame = frames.find((f) => f.type === 'done') as { chatId?: string; turnTokens?: unknown }
    expect(doneFrame.turnTokens).toEqual({ fresh: 75, cached: 70 })
    const saved = await repo.getChat(String(doneFrame.chatId))
    const turns = parseChatTurns(saved!.body)
    const last = turns[turns.length - 1]
    expect(last.meta?.turnTokens).toEqual({ fresh: 75, cached: 70 })
    expect(last.meta?.tokens).toMatchObject({ promptTokens: 80, completionTokens: 10, cachedPromptTokens: 40 })
  })

  it('applies the per-chat approval override: approvalMode auto runs run_command without an approval card', async () => {
    const m = scriptedModel([
      {
        toolCalls: [
          toolCall('c1', 'run_command', { command: 'echo flowr-approval', description: 'Prints a marker line' }),
        ],
      },
      { text: 'Ran it.' },
    ])
    const { chat } = handlers(m.client, { contextWindow: 32000 })
    const res = await chat(
      postJson('http://localhost/api/ai/chat', {
        prompt: 'run the echo marker',
        approvalMode: 'auto',
        sessionMode: 'code',
      }),
    )
    const { frames, done } = await readSse(res)
    expect(done).toBe(true)
    expect(frames.some((f) => f.type === 'approval_request')).toBe(false)
    const result = frames.find((f) => f.type === 'tool_result') as { ok?: boolean; name?: string } | undefined
    expect(result).toMatchObject({ name: 'run_command', ok: true })
  })

  it('falls back to estimated tokens when a provider omits usage events', async () => {
    const m = scriptedModel([{ text: 'Local answer without usage frames' }])
    const { chat } = handlers(m.client)
    await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'hello local model', isTempChat: true })))
    const rows = readUsage(vaultDir)
    expect(rows).toHaveLength(1)
    expect(rows[0].requests).toBe(1)
    expect(rows[0].promptTokens).toBeGreaterThan(0)
    expect(rows[0].completionTokens).toBeGreaterThan(0)
    expect(rows[0].chatId).toBeNull()
  })

  it('streams SSE frames, creates the chat lazily and writes the markdown transcript', async () => {
    const m = scriptedModel([{ deltas: ['Hello', ' world'] }])
    const { chat } = handlers(m.client)
    const res = await chat(postJson('http://localhost/api/ai/chat', { prompt: 'Hi there' }))
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    const { frames, done, status } = await readSse(res)
    expect(status).toBe(200)
    expect(done).toBe(true)

    expect(frames[0]).toEqual({ contextWindow: 8192 })
    expect(frames.find((f) => typeof f.status === 'string')).toEqual({ status: 'Processing prompt', progress: true })
    const streamed = frames
      .filter((f) => typeof f.content === 'string' && f.content)
      .map((f) => String(f.content))
      .join('')
    expect(streamed).toBe('Hello world')
    expect(frames.some((f) => f.type === 'narration')).toBe(false)
    const final = frames[frames.length - 1]
    expect(final).toMatchObject({
      type: 'done',
      content: '',
      final: 'Hello world',
      model: 'fake · test',
      steps: 1,
      toolResults: [],
    })
    expect(typeof final.chatId).toBe('string')
    expect(String(final.chatPath)).toMatch(/^chats\/\d{4}-\d{2}-\d{2}-hi-there\.md$/)

    // one chat on disk, file is markdown with frontmatter + turns
    const chats = await repo.listChats()
    expect(chats).toHaveLength(1)
    expect(chats[0].title).toBe('Hi there')
    expect(chats[0].model).toBe('fake · test')
    const chatFile = await fs.readFile(path.join(vaultDir, String(final.chatPath)), 'utf8')
    expect(chatFile).toMatch(/^---\n/)
    expect(chatFile).toContain('title: Hi there')
    expect(chatFile).toContain('## User\n\nHi there')
    expect(chatFile).toContain('## Flowr\n\nHello world')
    // Chat mode exposes the compact vault/visual core plus the deferred catalog bridge — never the shell.
    expect(m.toolLists[0]).toEqual(
      expect.arrayContaining([
        'read_content',
        'create_content',
        'render_widget',
        'create_page',
        'web_search',
        'web_extract',
        'tool_search',
        'tool_describe',
      ]),
    )
    expect(m.toolLists[0]).toHaveLength(21)
    expect(m.toolLists[0]).not.toContain('run_command')
  })

  it('renames a new chat from the first step and streams a chat_title frame', async () => {
    const m = scriptedModel([
      { toolCalls: [toolCall('t1', 'set_chat_title', { title: 'Code page widget layout' })] },
      { text: 'Done.' },
    ])
    const { chat } = handlers(m.client)
    const { frames, done } = await readSse(
      await chat(postJson('http://localhost/api/ai/chat', { prompt: 'please rework the code page landing widgets and header' })),
    )
    expect(done).toBe(true)
    expect(m.snapshots[0][0].content).toContain('set_chat_title')
    const chats = await repo.listChats()
    expect(chats[0].title).toBe('Code page widget layout')
    expect(frames.find((f) => f.type === 'chat_title')).toMatchObject({
      chatId: chats[0].id,
      title: 'Code page widget layout',
    })
  })

  it('emits narration frames for tool-hop text and persists only the final answer', async () => {
    const m = scriptedModel([
      { deltas: ['I am listing the files. '], toolCalls: [toolCall('t1', 'list_tasks')] },
      { deltas: ['I am checking your tasks. '], toolCalls: [toolCall('t2', 'list_tasks')] },
      { deltas: ['All done — ', 'you have 0 tasks.'] },
    ])
    const { chat } = handlers(m.client)
    const { frames, done } = await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'check my tasks' })))
    expect(done).toBe(true)
    // Tool-hop text is moved out of the answer via commentary_end (kept as commentary, not
    // retracted to status); the final hop streams as the answer.
    expect(frames.filter((f) => f.type === 'commentary_end')).toHaveLength(2)
    expect(frames.some((f) => f.type === 'text_reset')).toBe(false)
    const answer = frames
      .filter((f) => typeof f.content === 'string' && f.content)
      .map((f) => String(f.content))
      .join('')
    expect(answer).toContain('All done — you have 0 tasks.')
    const doneFrame = frames.find((f) => f.type === 'done')
    expect(doneFrame).toMatchObject({ type: 'done', final: 'All done — you have 0 tasks.' })
    // Hierarchical status narration: first host label, aggregated repeated tool label, then finalizing.
    const statuses = frames.filter((f) => typeof f.status === 'string').map((f) => String(f.status))
    expect(statuses).toContain('Checking tasks')
    expect(statuses).toContain('Checking tasks (2)')
    expect(statuses).toContain('Writing the answer')
    expect(new Set(statuses).size).toBeLessThanOrEqual(4)

    const chats = await repo.listChats()
    expect(chats).toHaveLength(1)
    const saved = await repo.getChat(chats[0].id)
    const turns = parseChatTurns(saved!.body)
    const lastAssistant = turns[turns.length - 1]
    expect(lastAssistant.content).toBe('All done — you have 0 tasks.')
    expect(lastAssistant.meta?.commentary).toEqual(['I am listing the files.', 'I am checking your tasks.'])
    expect(lastAssistant.meta?.finalStatus).toBe('Checked your tasks')
    expect(saved?.body).toContain('"name":"list_tasks"')
  })

  it('uses model-written Status lines as live labels and the frozen final summary (stripped from commentary)', async () => {
    await repo.updateConfig({ model: { provider: 'gemini', model: 'gemini-3.5-flash-lite' } })
    const m = scriptedModel([
      {
        deltas: ['Status: Preparing a formatting showcase\n\n', "I'll test headings, tables and math. "],
        toolCalls: [toolCall('t1', 'list_tasks')],
      },
      {
        deltas: ['Status: Checking how LaTeX renders in chat\n\n', 'Checking the render now. '],
        toolCalls: [toolCall('t2', 'list_tasks')],
      },
      { deltas: ['Everything renders correctly.'] },
    ])
    const { chat } = handlers(m.client)
    const { frames } = await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'show your formatting capabilities' })))
    const statuses = frames.filter((f) => typeof f.status === 'string').map((f) => String(f.status))
    expect(statuses).toEqual(['Preparing a formatting showcase', 'Checking how LaTeX renders in chat'])
    const answer = frames.filter((f) => typeof f.content === 'string' && f.content).map((f) => String(f.content)).join('')
    expect(answer).not.toContain('Status:')
    expect(answer).toContain("I'll test headings, tables and math.")
    expect(answer).toContain('Everything renders correctly.')
    const doneFrame = frames.find((f) => f.type === 'done')
    expect(doneFrame).toMatchObject({ type: 'done', final: 'Everything renders correctly.', finalStatus: 'Checking how LaTeX renders in chat' })
    const chats = await repo.listChats()
    const saved = await repo.getChat(chats[0].id)
    const turns = parseChatTurns(saved!.body)
    const lastAssistant = turns[turns.length - 1]
    expect(lastAssistant.content).toBe('Everything renders correctly.')
    expect(lastAssistant.meta?.commentary).toEqual(["I'll test headings, tables and math.", 'Checking the render now.'])
    expect(lastAssistant.meta?.finalStatus).toBe('Checking how LaTeX renders in chat')
    expect(lastAssistant.meta?.commentary?.join(' ')).not.toContain('Status:')
  })

  it('continues an existing chat: history comes from the file and tool calls are logged as comments', async () => {
    const existing = await repo.createChat({ title: 'Existing', model: 'fake · test' })
    await repo.appendTurn(existing.id, { role: 'user', content: 'Old question' })
    await repo.appendTurn(existing.id, { role: 'assistant', content: 'Old answer' })

    const m = scriptedModel([
      { toolCalls: [toolCall('c1', 'create_task', { title: 'Review trading notes', due: '2026-12-21' })] },
      { deltas: ['Task ', 'created.'] },
    ])
    const { chat } = handlers(m.client, { contextWindow: 32000 })
    const res = await chat(
      postJson('http://localhost/api/ai/chat', { chatId: existing.id, prompt: 'create a task to review my trading notes tomorrow' }),
    )
    const { frames, done } = await readSse(res)
    expect(done).toBe(true)

    const callFrame = frames.find((f) => f.type === 'tool_call')
    expect(callFrame).toMatchObject({ type: 'tool_call', id: 'c1', name: 'create_task' })
    expect(callFrame?.args).toEqual({ title: 'Review trading notes', due: '2026-12-21' })
    const resultFrame = frames.find((f) => f.type === 'tool_result')
    expect(resultFrame).toMatchObject({ type: 'tool_result', id: 'c1', name: 'create_task', ok: true })
    const final = frames[frames.length - 1]
    expect(final).toMatchObject({ type: 'done', final: 'Task created.', chatId: existing.id, steps: 2 })
    expect(final.toolResults).toEqual([
      { id: 'c1', name: 'create_task', ok: true, summary: expect.stringContaining('Created task "Review trading notes"') },
    ])

    // first model call: system + file history + the new prompt
    expect(m.snapshots[0].slice(1).map((x) => `${x.role}:${stripDynamicTail(x.content)}`)).toEqual([
      'user:Old question',
      'assistant:Old answer',
      'user:create a task to review my trading notes tomorrow',
    ])
    // the new user message carries the dynamic tail (date, no memories yet) before the prompt text
    expect(m.snapshots[0][3].content).toMatch(/^<current_context>\nDate: [\s\S]*?<\/current_context>\n\n<reply_contract>[\s\S]*?<\/reply_contract>\n\ncreate a task/)
    // second call fed the tool result back with matching ids
    expect(m.snapshots[1].at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'c1' })
    expect(m.snapshots[1].at(-1)?.content).toContain('Created task "Review trading notes"')

    // the task really landed in the vault
    const tasks = await repo.listTasks()
    expect(tasks).toHaveLength(1)
    expect(tasks[0].title).toBe('Review trading notes')
    expect(tasks[0].due).toBe('2026-12-21')

    // transcript keeps everything, tool log as comments under the assistant turn
    const saved = await repo.getChat(existing.id)
    expect(saved?.body).toContain('## User\n\nOld question')
    expect(saved?.body).toContain('## Flowr\n\nOld answer')
    expect(saved?.body).toContain('## User\n\ncreate a task to review my trading notes tomorrow')
    expect(saved?.body).toContain('## Flowr\n\nTask created.\n\n<!-- tool: {"name":"create_task","ok":true')
    expect(saved?.body).toContain('"detail":"Created task \\"Review trading notes\\" — status todo."} -->')
  })

  it('normal message after an unanswered interrupted turn gets a synthetic assistant closure in history', async () => {
    const existing = await repo.createChat({ title: 'Interrupted', model: 'fake · test' })
    await repo.appendTurn(existing.id, { role: 'user', content: 'Here are my answers to your questions' })
    const m = scriptedModel([{ deltas: ['Hey! How can I help?'] }])
    const { chat } = handlers(m.client, { contextWindow: 32000 })
    await readSse(
      await chat(postJson('http://localhost/api/ai/chat', { chatId: existing.id, prompt: 'hey' })),
    )
    const sent = m.snapshots[0]
    const assistantClosure = sent.find((msg) => msg.role === 'assistant' && /previous reply was interrupted/i.test(msg.content))
    expect(assistantClosure).toBeTruthy()
    expect(sent.at(-1)?.role).toBe('user')
    expect(sent.at(-1)?.content).toContain('hey')
    // The interrupted user turn is closed by a synthetic assistant note before the new prompt.
    const closureIdx = sent.findIndex((msg) => msg.role === 'assistant' && /previous reply was interrupted/i.test(msg.content))
    const oldTurnIdx = sent.findIndex((msg) => msg.role === 'user' && msg.content.includes('Here are my answers'))
    expect(oldTurnIdx).toBeGreaterThanOrEqual(0)
    expect(closureIdx).toBeGreaterThan(oldTurnIdx)
    expect(closureIdx).toBe(sent.length - 2)
  })

  it('temp chats write nothing to disk and use the client-supplied history', async () => {
    const m = scriptedModel([{ deltas: ['ok'] }])
    const { chat } = handlers(m.client, { contextWindow: 32000 })
    const res = await chat(
      postJson('http://localhost/api/ai/chat', {
        prompt: 'temp question',
        isTempChat: true,
        history: [
          { role: 'user', content: 'h1' },
          { role: 'assistant', content: 'h2' },
          { role: 'system', content: 'ignored' },
        ],
      }),
    )
    const { frames, done } = await readSse(res)
    expect(done).toBe(true)
    const final = frames[frames.length - 1]
    expect(final).toMatchObject({ type: 'done', final: 'ok', chatId: null, chatPath: null })
    expect(m.snapshots[0].slice(1).map((x) => `${x.role}:${stripDynamicTail(x.content)}`)).toEqual(['user:h1', 'assistant:h2', 'user:temp question'])
    expect(await repo.listChats()).toHaveLength(0)
    expect(await fs.readdir(path.join(vaultDir, 'chats'))).toEqual([])
  })

  it('writes complete tool output to the cache and keeps a ref in the transcript when the excerpt is clipped', async () => {
    const longBody = 'BIG_CONTENT '.repeat(400)
    const note = await repo.createNote({
      title: 'Big note',
      blocks: [{ id: 'b1', type: 'text', style: 'body', content: longBody }],
    })
    const m = scriptedModel([
      { toolCalls: [toolCall('r1', 'read_content', { path: note.path })] },
      { deltas: ['Read it.'] },
    ])
    const { chat } = handlers(m.client, { contextWindow: 32000 })
    const res = await chat(postJson('http://localhost/api/ai/chat', { prompt: 'read the big note' }))
    const { frames, done } = await readSse(res)
    expect(done).toBe(true)
    const doneFrame = frames.find((f) => f.type === 'done') as { chatPath?: string }
    expect(doneFrame.chatPath).toBeTruthy()
    const md = await fs.readFile(path.join(vaultDir, doneFrame.chatPath as string), 'utf8')
    const line = md.split('\n').find((l) => l.includes('"name":"read_content"'))
    expect(line).toBeTruthy()
    const payload = JSON.parse(line!.replace(/^<!-- tool: /, '').replace(/ -->$/, '')) as { detail: string; ref?: string }
    expect(payload.detail.length).toBe(1501)
    expect(payload.ref).toMatch(/^\.flowr\/cache\/tool-details\/k_[0-9a-f]+\/.+\.txt$/)
    const full = await fs.readFile(path.join(vaultDir, payload.ref as string), 'utf8')
    expect(full.length).toBeGreaterThan(1500)
    expect(full).toContain('BIG')
  })

  it('honours a per-request maxHops: the last hop is offered no tools', async () => {
    const m = scriptedModel([{ toolCalls: [toolCall('c1', 'list_tasks')] }, { deltas: ['Final without tools'] }])
    const { chat } = handlers(m.client, { retryDelaysMs: [1, 1], contextWindow: 32000 })
    const res = await chat(postJson('http://localhost/api/ai/chat', { prompt: 'go', maxHops: 2, isTempChat: true }))
    const { frames } = await readSse(res)
    expect(m.toolLists[0]).toHaveLength(21)
    expect(m.toolLists[1]).toBeNull()
    expect(frames.at(-1)).toMatchObject({ type: 'done', final: 'Final without tools', steps: 2 })
  })

  it('forwards open_in_split / set_split as ui_action frames (5m.7c)', async () => {
    const m = scriptedModel([
      {
        toolCalls: [
          toolCall('u1', 'open_in_split', { kind: 'url', url: 'http://localhost:3200/app' }),
          toolCall('u2', 'set_split', { mode: 'split' }),
        ],
      },
      { deltas: ['Shown in the side pane.'] },
    ])
    const { chat } = handlers(m.client)
    const res = await chat(postJson('http://localhost/api/ai/chat', { prompt: 'show the app', isTempChat: true }))
    const { frames } = await readSse(res)
    const actions = frames.filter((f) => f.type === 'ui_action').map((f) => f.action)
    expect(actions).toEqual(
      expect.arrayContaining([
        { kind: 'open_in_split', target: { kind: 'preview', url: 'http://localhost:3200/app' } },
        { kind: 'set_split', mode: 'split' },
      ]),
    )
    expect(frames.at(-1)).toMatchObject({ type: 'done', final: 'Shown in the side pane.' })
  })
})

describe('chat route — memory context in the dynamic tail', () => {
  it('puts pinned memories in the dynamic tail, never in the stable system prefix', async () => {
    await repo.createMemory({
      title: 'Direct answers',
      body: 'Prefers short answers with no filler.',
      group: 'Preferences',
      pinned: true,
    })
    const m = scriptedModel([{ deltas: ['ok'] }])
    const { chat } = handlers(m.client)
    const res = await chat(postJson('http://localhost/api/ai/chat', { prompt: 'hello there', isTempChat: true }))
    const { frames, done } = await readSse(res)
    expect(done).toBe(true)
    expect(frames.at(-1)).toMatchObject({ type: 'done', final: 'ok' })
    const sys = m.snapshots[0][0]
    expect(sys.role).toBe('system')
    expect(sys.content).not.toContain('Direct answers')
    expect(sys.content).not.toContain('Prefers short answers with no filler.')
    expect(sys.content).not.toContain('<memory_context>')
    expect(sys.content).not.toContain('<current_context>')
    const userMsg = m.snapshots[0].at(-1)!.content
    expect(userMsg).toMatch(/^<current_context>\nDate: /)
    expect(userMsg).toContain('<memory_context>')
    expect(userMsg).toContain('## Core profile')
    expect(userMsg).toContain('- Direct answers: Prefers short answers with no filler.')
    expect(userMsg.endsWith('hello there')).toBe(true)
  })

  it('gives the background review only the clean user/assistant texts after a saved turn (not the dynamic tail)', async () => {
    const calls: Array<Record<string, unknown>> = []
    const m = scriptedModel([{ deltas: ['Noted — tea it is.'] }])
    const review = (async (input: unknown) => {
      calls.push(input as Record<string, unknown>)
      return { queued: true, reason: 'explicit' }
    }) as never
    const chat = createChatHandler({
      getVault: async () => service,
      createModel: () => m.client,
      readEnv: () => ({}),
      memoryReview: review,
    })
    const res = await chat(postJson('http://localhost/api/ai/chat', { prompt: 'Remember: I prefer tea to coffee' }))
    const { done } = await readSse(res)
    expect(done).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      vaultDir,
      userText: 'Remember: I prefer tea to coffee',
      assistantText: 'Noted — tea it is.',
    })
    expect(typeof calls[0].chatId).toBe('string')
    expect((calls[0].cfg as { memory?: { saving?: string } }).memory?.saving).toBe('default')
    // saved transcript keeps the clean prompt (no tail blocks)
    const chats = await repo.listChats()
    const saved = await repo.getChat(chats[0].id)
    expect(saved?.body).toContain('Remember: I prefer tea to coffee')
    expect(saved?.body).not.toContain('<current_context>')
    expect(saved?.body).not.toContain('<memory_context>')
  })

  it('skips background review for temp chats', async () => {
    let called = 0
    const m = scriptedModel([{ deltas: ['ok'] }])
    const chat = createChatHandler({
      getVault: async () => service,
      createModel: () => m.client,
      readEnv: () => ({}),
      memoryReview: (async () => {
        called += 1
        return { queued: false, reason: 'no-chat' }
      }) as never,
    })
    await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'Remember: I like tea', isTempChat: true })))
    expect(called).toBe(0)
  })
})

describe('chat route — reasoning controls', () => {
  it('streams {type:"thinking"} frames and forwards effort/thinking to the model', async () => {
    const m = scriptedModel([{ reasoning: ['Deep ', 'thought. '], deltas: ['Answer'] }])
    const { chat } = handlers(m.client)
    const res = await chat(postJson('http://localhost/api/ai/chat', { prompt: 'think hard', effort: 'high', thinking: true, isTempChat: true }))
    const { frames, done } = await readSse(res)
    expect(done).toBe(true)
    const thinking = frames.filter((f) => f.type === 'thinking').map((f) => f.delta)
    expect(thinking).toEqual(['Deep ', 'thought. '])
    const thinkingIdx = frames.findIndex((f) => f.type === 'thinking')
    const contentIdx = frames.findIndex((f) => typeof f.content === 'string' && f.content === 'Answer')
    expect(thinkingIdx).toBeLessThan(contentIdx)
    expect(frames.at(-1)).toMatchObject({ type: 'done', final: 'Answer' })
    expect(m.calls[0].effort).toBe('high')
    expect(m.calls[0].thinking).toBe(true)
  })

  it('ignores unknown effort values, falls back to config defaults, and keeps thinking undefined when unset', async () => {
    const m = scriptedModel([{ deltas: ['ok'] }])
    const { chat } = handlers(m.client)
    const { frames } = await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'hi', effort: 'turbo', thinking: 'yes', isTempChat: true })))
    expect(frames.at(-1)).toMatchObject({ type: 'done', final: 'ok' })
    expect(m.calls[0].effort).toBeNull()
    expect(m.calls[0].thinking).toBeUndefined()
  })
})

describe('chat route — errors', () => {
  it('emits an error envelope with HTTP 200 when the model fails, and stores the error card on an assistant turn', async () => {
    const m = scriptedModel([{ throws: new ModelError('fake', 'bad key', { status: 401, retryable: false }) }])
    const { chat } = handlers(m.client)
    const res = await chat(postJson('http://localhost/api/ai/chat', { prompt: 'hello' }))
    expect(res.status).toBe(200)
    const { frames, done } = await readSse(res)
    expect(done).toBe(true)
    const err = frames.find((f) => typeof f.error === 'string')
    expect(err).toMatchObject({ error: 'bad key', model: 'fake · test', code: 'invalid_api_key' })
    expect(Array.isArray(err?.actions)).toBe(true)
    expect(frames.some((f) => f.type === 'done')).toBe(false)

    const chats = await repo.listChats()
    expect(chats).toHaveLength(1)
    const saved = await repo.getChat(chats[0].id)
    expect(saved?.body).toContain('## User\n\nhello')
    expect(saved?.body).toContain('## Flowr')
    expect(saved?.body).toContain('"code":"invalid_api_key"')
  })

  it('emits an error envelope when no model is configured and writes no chat', async () => {
    const deps: ChatRouteDeps = {
      getVault: async () => service,
      createModel: () => {
        throw new ModelError('ollama', 'No model is selected — choose one in Settings → Models.', { retryable: false })
      },
      readEnv: () => ({}),
    }
    const handler = createChatHandler(deps)
    const { frames, done } = await readSse(await handler(postJson('http://localhost/api/ai/chat', { prompt: 'hi' })))
    expect(done).toBe(true)
    expect(frames).toHaveLength(1)
    expect(frames[0]).toMatchObject({
      error: 'No model is selected — choose one in Settings → Models.',
      model: 'system',
      code: 'model_not_found',
    })
    expect(await repo.listChats()).toHaveLength(0)
  })

  it('emits an error envelope when no vault is open', async () => {
    const handler = createChatHandler({
      getVault: async () => null,
      createModel: () => scriptedModel([]).client,
      readEnv: () => ({}),
    })
    const { frames, done } = await readSse(await handler(postJson('http://localhost/api/ai/chat', { prompt: 'hi' })))
    expect(done).toBe(true)
    expect(frames).toHaveLength(1)
    expect(frames[0]).toMatchObject({ error: 'No vault is open — open a vault first.', code: 'unknown' })
    expect(Array.isArray(frames[0].actions)).toBe(true)
  })

  it('missing prompt → error frame; malformed body → 400 JSON', async () => {
    const { chat } = handlers(scriptedModel([]).client)
    const missing = await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: '  ' })))
    expect(missing.frames).toEqual([{ error: 'prompt is required.' }])
    expect(missing.done).toBe(true)

    const bad = await chat(new Request('http://localhost/api/ai/chat', { method: 'POST', body: 'not json' }))
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({ error: 'Request body must be a JSON object.' })
  })
})

// ── auto-compress persistence ───────────────────────────────────────────────

describe('chat route — auto-compress persistence', () => {
  const h1 = `alpha ${'trade notes '.repeat(120)}`
  const h2 = `beta ${'risk review '.repeat(120)}`

  it('summarises in-loop at the threshold and persists the summary + marker after the turn', async () => {
    const existing = await repo.createChat({ title: 'Long chat', model: 'fake · test' })
    await repo.appendTurn(existing.id, { role: 'user', content: h1 })
    await repo.appendTurn(existing.id, { role: 'assistant', content: h2 })
    await repo.appendTurn(existing.id, { role: 'user', content: 'small q3' })
    await repo.appendTurn(existing.id, { role: 'assistant', content: 'small a4' })

    const m = scriptedModel([
      { text: 'IN-LOOP SUMMARY' }, // compactor call
      { deltas: ['Answer one'] }, // real answer
      { text: 'Persisted summary of early chat' }, // post-turn persistent compress
    ])
    const { chat } = handlers(m.client, { contextWindow: 1900 })
    const res = await chat(postJson('http://localhost/api/ai/chat', { chatId: existing.id, prompt: 'help me now' }))
    const { frames, done } = await readSse(res)
    expect(done).toBe(true)
    expect(frames.some((f) => f.type === 'compressed')).toBe(true)
    expect(frames.at(-1)).toMatchObject({ type: 'done', final: 'Answer one' })

    // the model saw: summary request → real turn with injected summary → persist summary request
    expect(m.calls).toHaveLength(3)
    expect(m.snapshots[0][0].content).toContain('You compress conversations')
    expect(m.snapshots[1][0].content).toContain('<conversation_summary>\nIN-LOOP SUMMARY\n</conversation_summary>')
    expect(m.snapshots[2][0].content).toContain('You compress conversations')

    const saved = await repo.getChat(existing.id)
    expect(saved?.summary).toBe('Persisted summary of early chat')
    expect(saved?.summary_covers).toBe(2)
    expect(saved?.body.startsWith(SUMMARY_END_MARKER)).toBe(true)
    // originals are still on disk below the marker
    expect(saved?.body).toContain('alpha trade notes')
    expect(saved?.body).toContain('beta risk review')
    expect(saved?.body).toContain('help me now')
    expect(saved?.body).toContain('Answer one')
    const raw = await fs.readFile(path.join(vaultDir, saved!.path), 'utf8')
    expect(raw).toContain('summary: Persisted summary of early chat')
    expect(raw).toContain('summary_covers: 2')

    // next turn: history = persisted summary + turns after the covered prefix (h1/h2 gone from the prompt)
    const m2 = scriptedModel([{ deltas: ['ok'] }])
    const second = handlers(m2.client, { contextWindow: 32000 })
    await readSse(await second.chat(postJson('http://localhost/api/ai/chat', { chatId: existing.id, prompt: 'next question' })))
    const firstCall = m2.snapshots[0]
    expect(firstCall[1]).toEqual({ role: 'user', content: '[Summary of the earlier conversation]\n\nPersisted summary of early chat' })
    expect(firstCall.map((x) => x.content).join('\n')).not.toContain('alpha trade notes')
    expect(firstCall.slice(2).map((x) => `${x.role}:${stripDynamicTail(x.content)}`)).toEqual([
      'user:small q3',
      'assistant:small a4',
      'user:help me now',
      'assistant:Answer one',
      'user:next question',
    ])
  })
})

// ── POST /api/ai/chat/compress ──────────────────────────────────────────────

describe('compress route', () => {
  const longTurn = (label: string) => `${label} ${'conversation content about trading plans and risk '.repeat(12)}`

  async function seedChat(rounds: number): Promise<string> {
    const c = await repo.createChat({ title: 'Seeded', model: 'fake · test' })
    for (let i = 1; i <= rounds; i++) {
      await repo.appendTurn(c.id, { role: 'user', content: longTurn(`question ${i}`) })
      await repo.appendTurn(c.id, { role: 'assistant', content: longTurn(`answer ${i}`) })
    }
    return c.id
  }

  it('compresses a saved chat: summary written to frontmatter, originals kept below the marker', async () => {
    const chatId = await seedChat(3)
    const m = scriptedModel([{ text: 'Short summary of round one.' }])
    const { compress } = handlers(m.client)
    const res = await compress(postJson('http://localhost/api/ai/chat/compress', { chatId }))
    expect(res.status).toBe(200)
    const json = (await res.json()) as { summary: string; covered: number; tokensBefore: number; tokensAfter: number }
    expect(json.summary).toBe('Short summary of round one.')
    expect(json.covered).toBe(2)
    expect(json.tokensBefore).toBeGreaterThan(json.tokensAfter)

    const saved = await repo.getChat(chatId)
    expect(saved?.summary).toBe('Short summary of round one.')
    expect(saved?.summary_covers).toBe(2)
    expect(saved?.body.startsWith(SUMMARY_END_MARKER)).toBe(true)
    // originals stay in the file
    expect(saved?.body).toContain('question 1')
    expect(saved?.body).toContain('answer 3')
    const raw = await fs.readFile(path.join(vaultDir, saved!.path), 'utf8')
    expect(raw).toContain('summary: Short summary of round one.')
    expect(raw).toContain('summary_covers: 2')
    // history = summary + turns after the covered prefix (last 2 rounds = 4 turns)
    const history = buildChatHistory(saved!, 30)
    expect(history[0].content).toContain('[Summary of the earlier conversation]')
    expect(history.slice(1).map((h) => h.content.split(' ').slice(0, 2).join(' '))).toEqual([
      'question 2',
      'answer 2',
      'question 3',
      'answer 3',
    ])
  })

  it('rejects when there is nothing new, when the summary is not shorter, and when it is empty', async () => {
    const chatId = await seedChat(3)

    // short chat
    const short = await repo.createChat({ title: 'Short', model: 'fake · test' })
    await repo.appendTurn(short.id, { role: 'user', content: 'only one message' })
    const nothing = handlers(scriptedModel([{ text: 'x' }]).client)
    const r0 = await nothing.compress(postJson('http://localhost/api/ai/chat/compress', { chatId: short.id }))
    expect(r0.status).toBe(400)
    expect((await r0.json()).error).toContain('Nothing to compress yet')

    // summary not shorter than what it replaces
    const bloated = handlers(scriptedModel([{ text: `huge ${'summary '.repeat(600)}` }]).client)
    const r1 = await bloated.compress(postJson('http://localhost/api/ai/chat/compress', { chatId }))
    expect(r1.status).toBe(400)
    expect((await r1.json()).error).toContain('not shorter')
    expect((await repo.getChat(chatId))?.summary).toBeUndefined()

    // empty summary
    const blank = handlers(scriptedModel([{ text: '   ' }]).client)
    const r2 = await blank.compress(postJson('http://localhost/api/ai/chat/compress', { chatId }))
    expect(r2.status).toBe(400)
    expect((await r2.json()).error).toContain('empty summary')

    // real compress, then nothing new
    const ok = handlers(scriptedModel([{ text: 'First summary.' }]).client)
    expect((await ok.compress(postJson('http://localhost/api/ai/chat/compress', { chatId }))).status).toBe(200)
    const r3 = await ok.compress(postJson('http://localhost/api/ai/chat/compress', { chatId }))
    expect(r3.status).toBe(400)
    expect((await r3.json()).error).toContain('Nothing new to compress')

    // more rounds arrive → covered grows → compresses again, folding the old summary in
    await repo.appendTurn(chatId, { role: 'user', content: longTurn('question 4') })
    await repo.appendTurn(chatId, { role: 'assistant', content: longTurn('answer 4') })
    const m2 = scriptedModel([{ text: 'Second summary.' }])
    const again = handlers(m2.client)
    const r4 = await again.compress(postJson('http://localhost/api/ai/chat/compress', { chatId }))
    expect(r4.status).toBe(200)
    const j4 = (await r4.json()) as { covered: number; summary: string }
    expect(j4.covered).toBe(4)
    expect(j4.summary).toBe('Second summary.')
    expect(m2.snapshots[0][1].content).toContain('Earlier summary')
    expect(m2.snapshots[0][1].content).toContain('First summary.')
    expect(m2.snapshots[0][1].content).not.toContain('question 1')

    const final = await repo.getChat(chatId)
    expect(final?.summary).toBe('Second summary.')
    expect(final?.summary_covers).toBe(4)
    // marker is not duplicated
    expect(final?.body.split(SUMMARY_END_MARKER)).toHaveLength(2)
  })

  it('compresses temp chats in memory only', async () => {
    const messages = Array.from({ length: 6 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: longTurn(`turn ${i}`),
    }))
    const m = scriptedModel([{ text: 'Temp summary.' }])
    const { compress } = handlers(m.client)
    const res = await compress(postJson('http://localhost/api/ai/chat/compress', { isTempChat: true, messages }))
    expect(res.status).toBe(200)
    const json = (await res.json()) as { summary: string; covered: number; tokensBefore: number; tokensAfter: number }
    expect(json).toMatchObject({ summary: 'Temp summary.', covered: 2 })
    expect(json.tokensBefore).toBeGreaterThan(json.tokensAfter)
    expect(await repo.listChats()).toHaveLength(0)

    // existing in-memory summary is folded in on the next call
    const m2 = scriptedModel([{ text: 'Temp summary 2.' }])
    const older = handlers(m2.client)
    const eight = [
      ...messages,
      { role: 'user', content: longTurn('turn 6') },
      { role: 'assistant', content: longTurn('turn 7') },
    ]
    const res2 = await older.compress(
      postJson('http://localhost/api/ai/chat/compress', { isTempChat: true, messages: eight, summary: 'Temp summary.', summary_covers: 2 }),
    )
    const json2 = (await res2.json()) as { covered: number }
    expect(json2.covered).toBe(4)
    expect(m2.snapshots[0][1].content).toContain('Temp summary.')
  })

  it('validates its inputs (missing chat, missing payload, model errors)', async () => {
    const { compress } = handlers(scriptedModel([{ text: 'x' }]).client)
    const notFound = await compress(postJson('http://localhost/api/ai/chat/compress', { chatId: 'k_deadbeef' }))
    expect(notFound.status).toBe(404)
    expect((await notFound.json()).error).toBe('Chat not found: k_deadbeef')

    const missing = await compress(postJson('http://localhost/api/ai/chat/compress', {}))
    expect(missing.status).toBe(400)
    expect((await missing.json()).error).toContain('Pass chatId')

    const chatId = await seedChat(3)
    const broken = createCompressHandler({
      getVault: async () => service,
      createModel: () => scriptedModel([{ throws: new ModelError('fake', 'provider down', { status: 500 }) }]).client,
      readEnv: () => ({}),
      engineOptions: { retryDelaysMs: [1, 1] },
    })
    const failed = await broken(postJson('http://localhost/api/ai/chat/compress', { chatId }))
    expect(failed.status).toBe(500)
    expect((await failed.json()).error).toBe('provider down')
  })
})

// ── Slice 5d: stop / continue / retry / journal / sessions ───────────────────

describe('chat route — reliability (stop, continue, retry, journal)', () => {
  function relDeps(model: ModelClient, sessions: TurnSessionRegistry): ChatRouteDeps {
    return {
      getVault: async () => service,
      createModel: () => model,
      readEnv: () => ({}),
      sessions,
      memoryReview: null,
      // Roomier context: the system prompt + tools sit close to the default 8192 window, and these
      // reliability tests assert on the history that reaches the model, not on pruning.
      engineOptions: { retryDelaysMs: [1, 1], contextWindow: 32000 },
    }
  }

  it('stop endpoint aborts only the targeted turn, saves partial text + stopped meta, and cleans the journal', async () => {
    const sessions = new TurnSessionRegistry()
    const chat = await repo.createChat({ title: 'Stop test' })
    const started: { resolve?: () => void; onStart?: () => void } = {}
    const abortable: ModelClient = {
      label: 'fake · test',
      async chat(req) {
        req.onDelta?.('Partial answer')
        started.onStart?.()
        await new Promise<void>((resolve) => {
          started.resolve = resolve
          if (req.signal?.aborted) return resolve()
          req.signal?.addEventListener('abort', () => resolve(), { once: true })
          setTimeout(resolve, 2000)
        })
        return { text: '', toolCalls: [] }
      },
    }
    const handler = createChatHandler(relDeps(abortable, sessions))
    const stopReq = createStopHandler({ sessions })
    const res = await handler(postJson('http://localhost/api/ai/chat', { prompt: 'write something', chatId: chat.id }))
    // Wait until the partial delta reached the durable journal before pressing Stop.
    for (let i = 0; i < 50; i++) {
      if (recoverTurnJournal(vaultDir, chat.id)?.text.includes('Partial answer')) break
      await new Promise((r) => setTimeout(r, 10))
    }
    expect(recoverTurnJournal(vaultDir, chat.id)?.text).toContain('Partial answer')
    const stopRes = await stopReq(postJson('http://localhost/api/ai/chat/stop', { chatId: chat.id }))
    expect(stopRes.status).toBe(200)
    expect(await stopRes.json()).toMatchObject({ ok: true, stopped: true, chatId: chat.id })
    started.resolve?.()
    const { frames, done } = await readSse(res)
    expect(done).toBe(true)
    expect(frames.at(-1)).toMatchObject({ type: 'done', chatId: chat.id, aborted: true, stopped: true })
    const saved = await repo.getChat(chat.id)
    expect(saved?.body).toContain('Partial answer')
    expect(saved?.body).toContain('"stopped":true')
    expect(listDirtyJournals(vaultDir)).not.toContain(chat.id)
    expect(sessions.findByChat(chat.id)).toBeUndefined()
  })

  it('continue reuses the last user turn and passes the partial assistant reply to the model', async () => {
    const sessions = new TurnSessionRegistry()
    const chat = await repo.createChat({ title: 'Continue test' })
    await repo.appendTurn(chat.id, { role: 'user', content: 'explain trading' })
    const partialMeta = JSON.stringify({ durationMs: 10, stopped: true })
    await repo.appendTurn(chat.id, { role: 'assistant', content: 'Trading is ', toolLog: undefined, meta: partialMeta })
    const m = scriptedModel([{ text: 'about risk management.' }])
    const handler = createChatHandler(relDeps(m.client, sessions))
    const res = await handler(postJson('http://localhost/api/ai/chat', { prompt: '', mode: 'continue', chatId: chat.id }))
    const { frames, done } = await readSse(res)
    expect(done).toBe(true)
    expect(frames.at(-1)).toMatchObject({ type: 'done', final: 'about risk management.' })
    const snapshot = m.snapshots[0]
    expect(snapshot.some((x) => x.role === 'assistant' && x.content === 'Trading is')).toBe(true)
    const finalUser = snapshot.at(-1)!
    expect(finalUser.role).toBe('user')
    expect(finalUser.content).toContain('Continue the previous reply')
    const saved = await repo.getChat(chat.id)
    expect(saved!.body.match(/## User/g)?.length).toBe(1)
    expect(saved!.body).toContain('about risk management.')
  })

  it('continue history tells the model which tools already ran in a stopped attempt', async () => {
    const chat = await repo.createChat({ title: 'Continue tools' })
    await repo.appendTurn(chat.id, { role: 'user', content: 'create tasks' })
    const toolLog = formatToolLog('create_task', { title: 'Alpha task' }, true, 'Created task "Alpha task".')
    await repo.appendTurn(chat.id, {
      role: 'assistant',
      content: '',
      toolLog,
      meta: JSON.stringify({ stopped: true }),
    })
    const m = scriptedModel([{ text: 'Finished.' }])
    const handler = createChatHandler(relDeps(m.client, new TurnSessionRegistry()))
    const res = await handler(postJson('http://localhost/api/ai/chat', { prompt: '', mode: 'continue', chatId: chat.id }))
    const { done } = await readSse(res)
    expect(done).toBe(true)
    const snapshot = m.snapshots[0]
    const stoppedCtx = snapshot.find((x) => x.role === 'assistant')
    expect(stoppedCtx?.content).toContain('create_task')
    expect(stoppedCtx?.content).toContain('Alpha task')
    expect(stoppedCtx?.content).toMatch(/do not repeat successful side effects/i)
    expect(snapshot.at(-1)?.content).toContain('Never repeat tool calls that already succeeded')
  })

  it('continue after a crash passes journal partialText to the model without duplicating the user turn', async () => {
    const sessions = new TurnSessionRegistry()
    const chat = await repo.createChat({ title: 'Crash continue' })
    await repo.appendTurn(chat.id, { role: 'user', content: 'plan my week' })
    appendTurnEvent(vaultDir, chat.id, { type: 'start', at: 1, turnId: 't1', prompt: 'plan my week' })
    appendTurnEvent(vaultDir, chat.id, { type: 'text', at: 2, delta: 'Monday: ' })
    const m = scriptedModel([{ text: 'gym, then study.' }])
    const handler = createChatHandler(relDeps(m.client, sessions))
    const res = await handler(
      postJson('http://localhost/api/ai/chat', { prompt: '', mode: 'continue', chatId: chat.id, partialText: 'Monday: ' }),
    )
    const { done } = await readSse(res)
    expect(done).toBe(true)
    expect(m.snapshots[0].some((x) => x.role === 'assistant' && x.content === 'Monday:')).toBe(true)
    const saved = await repo.getChat(chat.id)
    expect(saved!.body.match(/## User/g)?.length).toBe(1)
  })

  it('retry reuses the last user prompt, skips the failed error turn, and reports a typed error card', async () => {
    const sessions = new TurnSessionRegistry()
    const m1 = scriptedModel([{ throws: new ModelError('fake', 'rate limit exceeded; retry-after: 5', { status: 429 }) }])
    const handler1 = createChatHandler(relDeps(m1.client, sessions))
    const res1 = await handler1(postJson('http://localhost/api/ai/chat', { prompt: 'hello there' }))
    const first = await readSse(res1)
    const errFrame = first.frames.find((f) => typeof f.error === 'string')
    expect(errFrame).toMatchObject({ code: 'rate_limited', retryAfterMs: 5000 })
    const chats = await repo.listChats()
    expect(chats).toHaveLength(1)
    const chatId = chats[0].id
    expect(listDirtyJournals(vaultDir)).not.toContain(chatId)

    const m2 = scriptedModel([{ text: 'Recovered after retry' }])
    const handler2 = createChatHandler(relDeps(m2.client, sessions))
    const res2 = await handler2(postJson('http://localhost/api/ai/chat', { prompt: '', mode: 'retry', chatId }))
    const second = await readSse(res2)
    expect(second.frames.at(-1)).toMatchObject({ type: 'done', final: 'Recovered after retry' })
    const snapshot = m2.snapshots[0]
    // The previous error assistant turn is not fed back into the model; the original user prompt is.
    expect(snapshot.some((x) => x.role === 'assistant' && x.content.includes('bad'))).toBe(false)
    const lastUser = snapshot.filter((x) => x.role === 'user').at(-1)!
    expect(stripDynamicTail(lastUser.content)).toBe('hello there')
    const saved = await repo.getChat(chatId)
    expect(saved!.body.match(/## User/g)?.length).toBe(1)
    expect(saved!.body).toContain('Recovered after retry')
  })

  it('journal endpoint returns dirty partial turns and discards them', async () => {
    const chat = await repo.createChat({ title: 'Journal test' })
    await repo.appendTurn(chat.id, { role: 'user', content: 'make a report' })
    appendTurnEvent(vaultDir, chat.id, { type: 'start', at: 10, turnId: 't1', prompt: 'make a report' })
    appendTurnEvent(vaultDir, chat.id, { type: 'text', at: 11, delta: 'Drafting ' })
    const getHandler = createJournalGetHandler({ getVault: async () => service })
    const discard = createJournalDiscardHandler({ getVault: async () => service })
    const res = await getHandler(new Request(`http://localhost/api/ai/chat/journal?chatId=${chat.id}`))
    const json = (await res.json()) as { turn: { chatId: string; text: string; done: boolean } | null }
    expect(json.turn).toMatchObject({ chatId: chat.id, text: 'Drafting ', done: false })
    expect(recoverTurnJournal(vaultDir, chat.id)?.text).toBe('Drafting ')
    const del = await discard.DELETE(new Request(`http://localhost/api/ai/chat/journal?chatId=${chat.id}`, { method: 'DELETE' }))
    expect(del.status).toBe(200)
    expect(listDirtyJournals(vaultDir)).not.toContain(chat.id)
    const after = await getHandler(new Request(`http://localhost/api/ai/chat/journal?chatId=${chat.id}`))
    expect(((await after.json()) as { turn: unknown }).turn).toBeNull()
  })
})

describe('ask_user questionnaire tool', () => {
  it('returns the payload, stops the turn and preserves the full questionnaire in the transcript', async () => {
    const m = scriptedModel([
      {
        toolCalls: [
          toolCall('q1', 'ask_user', {
            title: 'Choose a way',
            questions: [
              { id: 'approach', question: 'How should I get the reel transcript?', options: [{ label: 'Local transcription' }, { label: 'Paste it yourself' }] },
              { id: 'extra', question: 'Anything else?', type: 'text', optional: true },
            ],
          }),
          toolCall('t2', 'create_task', { title: 'Should not be created' }),
        ],
      },
      { text: 'waiting should not happen' },
    ])
    const { chat } = handlers(m.client)
    const { frames, done } = await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'ask me' })))
    expect(done).toBe(true)
    expect(m.calls).toHaveLength(1)

    const askRes = frames.find((f) => f.type === 'tool_result' && f.name === 'ask_user')
    expect(askRes).toMatchObject({ name: 'ask_user', ok: true })
    const payload = JSON.parse(String(askRes?.detail)) as { kind: string; id: string; questions: Array<{ id: string; type: string }> }
    expect(payload.kind).toBe('ask_user')
    expect(payload.questions[0]).toMatchObject({ id: 'approach', type: 'single' })
    expect(payload.questions[1]).toMatchObject({ id: 'extra', type: 'text' })

    const skipped = frames.find((f) => f.type === 'tool_result' && f.name === 'create_task')
    expect(skipped).toMatchObject({ name: 'create_task', ok: false })
    expect(String(skipped?.detail)).toMatch(/question card is waiting/i)
    expect(await fs.readdir(path.join(vaultDir, 'tasks'))).toEqual([])

    const chats = await repo.listChats()
    expect(chats).toHaveLength(1)
    const saved = await repo.getChat(chats[0].id)
    expect(saved?.body).toContain('"name":"ask_user"')
    expect(saved?.body).toContain('\\"kind\\":\\"ask_user\\"')
    expect(saved?.body).toContain('\\"question\\":\\"Anything else?\\"')
    expect(saved?.body).toMatch(/Answer the questions above/)
  })

  it('reports invalid ask_user arguments as a normal tool error and lets the loop continue', async () => {
    const m = scriptedModel([
      { toolCalls: [toolCall('bad', 'ask_user', { questions: [] })] },
      { text: 'I could not build the question card.' },
    ])
    const { chat } = handlers(m.client)
    const { frames, done } = await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'ask' })))
    expect(done).toBe(true)
    expect(m.calls).toHaveLength(2)
    const res = frames.find((f) => f.type === 'tool_result' && f.name === 'ask_user')
    expect(res).toMatchObject({ ok: false })
    expect(String(res?.detail)).toMatch(/non-empty array/i)
  })
})

describe('Slice 5e — attachments in chat', () => {
  const vision = { provider: 'gemini', model: 'gemini-2.5-flash', vision: true, video: true, pdf: true, maxImageCount: 10, maxImageBytes: 1024 * 1024 }
  const textOnly = { provider: 'ollama', model: 'qwen3', vision: false, video: false, pdf: false, maxImageCount: 0, maxImageBytes: 0, unknown: true }
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

  it('inlines extracted text for the model and persists attachment metadata without duplicating text', async () => {
    const full = 'secret attachment body '.repeat(80)
    const att = await storeAttachment(vaultDir, { name: 'notes.txt', bytes: Buffer.from(full) })
    const m = scriptedModel([{ text: 'done' }])
    const { chat } = handlers(m.client, {}, { getCapabilities: async () => vision })
    const { frames, done } = await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'summarize', attachments: [{ id: att.id }] })))
    expect(done).toBe(true)
    expect(frames.some((f) => typeof f.error === 'string')).toBe(false)
    const sent = m.calls[0].messages[m.calls[0].messages.length - 1]
    expect(sent.content).toContain('[Attached file: notes.txt]')
    expect(sent.content).toContain(full.trim())
    expect(sent.attachments).toBeUndefined()
    const chats = await repo.listChats()
    const saved = await repo.getChat(chats[0].id)
    const turns = parseChatTurns(saved!.body)
    expect(turns[0].content).toBe('summarize')
    expect(turns[0].meta?.attachments?.[0]).toMatchObject({ id: att.id, name: 'notes.txt', kind: 'text', chars: full.length })
    expect(saved!.body).not.toContain(full.trim())
  })


  it('renders PDF pages to images for vision models without native PDF input', async () => {
    const pdf = await storeAttachment(vaultDir, { name: 'report.pdf', bytes: buildTinyPdf(2) })
    const visionNoPdf = { provider: 'lmstudio', model: 'qwen-vl', vision: true, video: false, pdf: false, maxImageCount: 3, maxImageBytes: 2 * 1024 * 1024 }
    const m = scriptedModel([{ text: 'read it' }])
    const { chat } = handlers(m.client, {}, { getCapabilities: async () => visionNoPdf })
    const res = await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'read this pdf', attachments: [{ id: pdf.id }] })))
    expect(res.done).toBe(true)
    expect(res.frames.some((f) => typeof f.error === 'string')).toBe(false)
    const sent = m.calls[0].messages[m.calls[0].messages.length - 1]
    expect(sent.attachments).toHaveLength(2)
    expect(sent.attachments?.[0]).toMatchObject({ kind: 'image', mime: 'image/jpeg' })
    expect(sent.attachments?.[0].name).toContain('page 1')
    expect(sent.attachments?.[1].name).toContain('page 2')
    expect(sent.attachments?.[0].data[0]).toBe(0xff)
    expect(sent.attachments?.[0].data[1]).toBe(0xd8)
    expect(sent.content).toContain('text extracted; 2 page images attached')
    expect(sent.content).toContain('Page 1')
  })

  it('sends image bytes only to vision models and blocks text-only models before the model call', async () => {
    const img = await storeAttachment(vaultDir, { name: 'pixel.png', bytes: png })
    const blockedModel = scriptedModel([{ text: 'should not run' }])
    const blocked = handlers(blockedModel.client, {}, { getCapabilities: async () => textOnly })
    const res1 = await readSse(await blocked.chat(postJson('http://localhost/api/ai/chat', { prompt: 'describe', attachments: [{ id: img.id }] })))
    expect(String(res1.frames.find((f) => typeof f.error === 'string')?.error)).toMatch(/not supported/i)
    expect(blockedModel.calls).toHaveLength(0)

    const visionModel = scriptedModel([{ text: 'a pixel' }])
    const ok = handlers(visionModel.client, {}, { getCapabilities: async () => vision })
    const res2 = await readSse(await ok.chat(postJson('http://localhost/api/ai/chat', { prompt: 'describe', attachments: [{ id: img.id }] })))
    expect(res2.done).toBe(true)
    expect(res2.frames.some((f) => typeof f.error === 'string')).toBe(false)
    const sent = visionModel.calls[0].messages[visionModel.calls[0].messages.length - 1]
    expect(sent.attachments?.[0]).toMatchObject({ kind: 'image', mime: 'image/png' })
    expect(sent.attachments?.[0].data.equals(png)).toBe(true)
  })
})


describe('attachment memory across turns (mixed text + image)', () => {
  const vision = { provider: 'gemini', model: 'gemini-2.5-flash', vision: true, video: true, pdf: true, maxImageCount: 10, maxImageBytes: 1024 * 1024 }
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

  it('re-sends earlier image bytes and extracted text on a later turn with no new attachments', async () => {
    const txt = await storeAttachment(vaultDir, { name: 'spec.md', bytes: Buffer.from('# Spec\nimportant details') })
    const img = await storeAttachment(vaultDir, { name: 'scene.png', bytes: png })
    const m = scriptedModel([{ text: 'First answer about all files.' }, { text: 'Second answer from memory.' }])
    const { chat } = handlers(m.client, { contextWindow: 32000 }, { getCapabilities: async () => vision })
    const r1 = await readSse(await chat(postJson('http://localhost/api/ai/chat', {
      prompt: 'Review the files',
      attachments: [{ id: txt.id }, { id: img.id }],
    })))
    expect(r1.done).toBe(true)
    const firstChatId = String(r1.frames.find((f) => f.type === 'done')?.chatId)
    const r2 = await readSse(await chat(postJson('http://localhost/api/ai/chat', {
      prompt: 'What about the image?',
      chatId: firstChatId,
    })))
    expect(r2.done).toBe(true)
    expect(m.calls).toHaveLength(2)
    const hist = m.calls[1].messages
    const firstUser = hist.find((msg) => msg.role === 'user' && msg.content.includes('Review the files'))
    expect(firstUser?.content).toContain('[Attached file: spec.md]')
    expect(firstUser?.content).toContain('important details')
    expect(firstUser?.attachments?.[0]).toMatchObject({ kind: 'image', mime: 'image/png' })
    expect(firstUser?.attachments?.[0].data.equals(png)).toBe(true)
  })
})


describe('image twin generation on first vision use', () => {
  const vision = { provider: 'gemini', model: 'gemini-2.5-flash', vision: true, video: false, pdf: true, maxImageCount: 10, maxImageBytes: 1024 * 1024 }
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  const twin = JSON.stringify({
    summary: 'Whiteboard with a three-step launch plan.',
    description: 'A photo of a whiteboard with three numbered columns and sticky notes.',
    ocrText: '1. Research\\n2. Build\\n3. Launch',
    visualData: 'Three columns with sticky notes and arrows.',
    notes: '',
  })
  it('saves a structured twin in the background after the image is sent to a vision model', async () => {
    const img = await storeAttachment(vaultDir, { name: 'board.png', bytes: png })
    const engine = scriptedModel([{ text: 'I see a launch plan.' }])
    const twinCalls: string[] = []
    const client: ModelClient = {
      label: engine.client.label,
      async chat(req) {
        if ((req.messages[0]?.content ?? '').includes('text twin')) {
          twinCalls.push('twin')
          return { text: twin, toolCalls: [] }
        }
        return engine.client.chat(req)
      },
    }
    const { chat } = handlers(client, {}, { getCapabilities: async () => vision, imageTwin: true })
    const res = await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'what is this?', attachments: [{ id: img.id }] })))
    expect(res.done).toBe(true)
    let saved = await loadAttachmentMeta(vaultDir, img.id)
    for (let i = 0; i < 20 && !saved?.twin; i++) {
      await new Promise((r) => setTimeout(r, 25))
      saved = await loadAttachmentMeta(vaultDir, img.id)
    }
    expect(twinCalls).toHaveLength(1)
    expect(saved?.twin?.summary).toContain('Whiteboard')
    expect(saved?.twin?.ocrText).toContain('2. Build')
    expect(saved?.caption).toContain('Whiteboard')
  })
})

describe('active turn recovery endpoint', () => {
  it('reports live status/narration/approvals for a running turn and journal discard is refused while active', async () => {
    const sessions = new TurnSessionRegistry()
    const chat = await repo.createChat({ title: 'Active test' })
    const session = sessions.register({ chatId: chat.id, turnId: 't-active', kind: 'cloud' })
    session.status = 'running'
    appendTurnEvent(vaultDir, chat.id, { type: 'start', at: Date.now(), turnId: 't-active', prompt: 'do it', model: 'fake · test' })
    appendTurnEvent(vaultDir, chat.id, { type: 'narration', at: Date.now(), text: 'I am checking the files.' })
    appendTurnEvent(vaultDir, chat.id, { type: 'approval_request', at: Date.now(), id: 'ap1', command: 'dir', prefix: 'dir', description: 'List files' })
    const active = createActiveTurnHandler({ sessions, getVault: async () => service })
    const res = await active(new Request(`http://localhost/api/ai/chat/active?chatId=${chat.id}`))
    const data = (await res.json()) as Record<string, unknown>
    expect(data.active).toBe(true)
    expect((data.session as Record<string, unknown>).turnId).toBe('t-active')
    expect((data.live as Record<string, unknown>).narration).toBe('I am checking the files.')
    expect((data.approvals as Array<Record<string, unknown>>)[0]).toMatchObject({ id: 'ap1', decision: null })
    const discard = createJournalDiscardHandler({ sessions, getVault: async () => service })
    const refused = await discard.DELETE(new Request(`http://localhost/api/ai/chat/journal?chatId=${chat.id}`, { method: 'DELETE' }))
    expect(refused.status).toBe(409)
    expect(listDirtyJournals(vaultDir)).toContain(chat.id)
    sessions.remove(session)
    const off = await active(new Request(`http://localhost/api/ai/chat/active?chatId=${chat.id}`))
    expect(((await off.json()) as Record<string, unknown>).active).toBe(false)
  })

  it('keeps the last status label while a command approval is pending', async () => {
    const sessions = new TurnSessionRegistry()
    const chat = await repo.createChat({ title: 'Approval status' })
    const session = sessions.register({ chatId: chat.id, turnId: 't-approval', kind: 'cloud' })
    session.status = 'waiting_approval'
    const at = Date.now()
    appendTurnEvent(vaultDir, chat.id, { type: 'start', at, turnId: 't-approval', prompt: 'run it', model: 'fake · test' })
    appendTurnEvent(vaultDir, chat.id, { type: 'status', at: at + 1, label: 'Running the Hermes command' })
    appendTurnEvent(vaultDir, chat.id, { type: 'tool_call', at: at + 2, id: 'c1', name: 'run_command', args: { command: 'hermes --help' } })
    appendTurnEvent(vaultDir, chat.id, { type: 'thinking', at: at + 3, delta: 'hmm' })
    appendTurnEvent(vaultDir, chat.id, { type: 'approval_request', at: at + 4, id: 'ap1', command: 'hermes --help', prefix: 'hermes' })
    const active = createActiveTurnHandler({ sessions, getVault: async () => service })
    const res = await active(new Request(`http://localhost/api/ai/chat/active?chatId=${chat.id}`))
    const data = (await res.json()) as { live: { status: string | null; statusAt: number | null } }
    expect(data.live.status).toBe('Running the Hermes command')
    expect(typeof data.live.statusAt).toBe('number')
    // After the approval resolves the turn runs again: the header keeps its label through
    // tool_result / thinking / answer text, like the live stream (no dots-only gap).
    session.status = 'running'
    appendTurnEvent(vaultDir, chat.id, { type: 'approval_resolved', at: at + 5, id: 'ap1', decision: 'allow_once' })
    appendTurnEvent(vaultDir, chat.id, { type: 'tool_result', at: at + 6, id: 'c1', name: 'run_command', ok: true, summary: 'ok', detail: 'ok' })
    appendTurnEvent(vaultDir, chat.id, { type: 'thinking', at: at + 7, delta: 'next' })
    appendTurnEvent(vaultDir, chat.id, { type: 'text', at: at + 8, delta: 'Done.' })
    const res2 = await active(new Request(`http://localhost/api/ai/chat/active?chatId=${chat.id}`))
    const data2 = (await res2.json()) as { live: { status: string | null } }
    expect(data2.live.status).toBe('Running the Hermes command')
    sessions.remove(session)
  })
})

describe('chat route — real session modes, workspace and deferred tools', () => {
  it('Code mode gets the coding toolset + workspace snapshot, and its mode stays locked', async () => {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-code-chat-'))
    await fs.writeFile(path.join(project, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }))
    await fs.writeFile(path.join(project, 'README.md'), '# Demo project\n')
    try {
      const m = scriptedModel([{ text: 'Workspace inspected.' }])
      const { chat } = handlers(m.client)
      await readSse(
        await chat(
          postJson('http://localhost/api/ai/chat', {
            prompt: 'inspect this project',
            sessionMode: 'code',
            projectRoot: project,
            projectName: 'Demo',
          }),
        ),
      )
      expect(m.toolLists[0]).toEqual(
        expect.arrayContaining(['read_file', 'search_files', 'edit_file', 'run_command', 'update_plan', 'tool_search', 'tool_describe']),
      )
      expect(m.toolLists[0]).not.toContain('render_widget')
      expect(m.toolLists[0]).not.toContain('design_tokens')
      expect((m.toolLists[0] ?? []).length).toBeLessThanOrEqual(18)
      const sys = m.snapshots[0][0].content
      expect(sys).toContain('You are Flowr in Code mode')
      expect(sys).toContain('## Workspace snapshot')
      expect(sys).toContain(path.resolve(project))
      expect(sys).toMatch(/Shell: (Windows PowerShell|POSIX sh)/)
      expect(sys).not.toContain('## Interactive pages & widgets')

      const chats = await repo.listChats()
      expect(chats[0].session_mode).toBe('code')
      expect(chats[0].project_root).toBe(path.resolve(project))

      // Second turn tries to switch back to Chat + another root: the stored mode/root wins.
      const m2 = scriptedModel([{ text: 'Still code.' }])
      const h2 = handlers(m2.client)
      await readSse(
        await h2.chat(
          postJson('http://localhost/api/ai/chat', {
            prompt: 'again',
            chatId: chats[0].id,
            sessionMode: 'chat',
            projectRoot: path.join(project, 'other'),
          }),
        ),
      )
      expect(m2.toolLists[0]).toContain('read_file')
      expect(m2.toolLists[0]).not.toContain('render_widget')
      expect(m2.snapshots[0][0].content).toContain('You are Flowr in Code mode')
      expect(m2.snapshots[0][0].content).toContain(path.resolve(project))
      expect(m2.snapshots[0][0].content).not.toContain(path.join(project, 'other'))
    } finally {
      await fs.rm(project, { recursive: true, force: true })
    }
  })

  it('Chat mode stays Chat even when the request asks for Code', async () => {
    const m = scriptedModel([{ text: 'Hello.' }])
    const { chat } = handlers(m.client)
    await readSse(await chat(postJson('http://localhost/api/ai/chat', { prompt: 'hi' })))
    const chats = await repo.listChats()
    expect(chats[0].session_mode).toBe('chat')

    const m2 = scriptedModel([{ text: 'Still chat.' }])
    const h2 = handlers(m2.client, { contextWindow: 32000 })
    await readSse(
      await h2.chat(
        postJson('http://localhost/api/ai/chat', {
          prompt: 'try code',
          chatId: chats[0].id,
          sessionMode: 'code',
          projectRoot: vaultDir,
        }),
      ),
    )
    expect(m2.toolLists[0]).toHaveLength(21)
    expect(m2.toolLists[0]).not.toContain('run_command')
    expect(m2.toolLists[0]).toContain('render_widget')
    expect(m2.snapshots[0][0].content.startsWith('You are Flowr')).toBe(true)
    expect(m2.snapshots[0][0].content).not.toContain('## Workspace snapshot')
  })

  it('Chat mode refuses shell/screenshot discovery and keeps file tools inside the vault', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-chat-outside-'))
    try {
      await fs.writeFile(path.join(outside, 'secret.txt'), 'outside')
      const m = scriptedModel([
        { toolCalls: [toolCall('s1', 'tool_search', { query: 'run shell command screenshot open app' })] },
        { toolCalls: [toolCall('l1', 'list_files', { path: outside })] },
        { text: 'That needs a desktop Code session — or send me the screenshot.' },
      ])
      const { chat } = handlers(m.client)
      const { frames, done } = await readSse(
        await chat(postJson('http://localhost/api/ai/chat', { prompt: 'open hermes and send screenshot of it here' })),
      )
      expect(done).toBe(true)
      expect(m.toolLists[0]).not.toContain('run_command')
      const searchRes = frames.find((f) => f.type === 'tool_result' && f.name === 'tool_search')
      expect(JSON.stringify(searchRes)).toContain('Not available in Chat mode')
      const listRes = frames.find((f) => f.type === 'tool_result' && f.name === 'list_files')
      expect(listRes).toMatchObject({ ok: false })
      expect(JSON.stringify(listRes)).toContain('outside the vault')
    } finally {
      await fs.rm(outside, { recursive: true, force: true })
    }
  })

  it('loads a deferred schema on demand via tool_search then tool_describe and calls it next hop', async () => {
    const m = scriptedModel([
      { toolCalls: [toolCall('s1', 'tool_search', { query: 'task' })] },
      { toolCalls: [toolCall('d1', 'tool_describe', { names: ['list_tasks'] })] },
      { toolCalls: [toolCall('t1', 'list_tasks', {})] },
      { text: 'Done.' },
    ])
    const { chat } = handlers(m.client)
    const { frames, done } = await readSse(
      await chat(postJson('http://localhost/api/ai/chat', { prompt: 'what tasks?', isTempChat: true })),
    )
    expect(done).toBe(true)
    expect(m.toolLists[0]).not.toContain('list_tasks')
    expect(m.toolLists[1]).not.toContain('list_tasks')
    expect(m.toolLists[2]).toContain('list_tasks')
    const results = frames.filter((f) => f.type === 'tool_result') as Array<{ name?: string; ok?: boolean }>
    expect(results.some((f) => f.name === 'tool_search' && f.ok)).toBe(true)
    expect(results.some((f) => f.name === 'tool_describe' && f.ok)).toBe(true)
    expect(results.some((f) => f.name === 'list_tasks' && f.ok)).toBe(true)
  })

  it('Code mode edits a relative project file without an outside-vault approval card', async () => {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-code-write-'))
    try {
      const m = scriptedModel([
        { toolCalls: [toolCall('w1', 'write_file', { path: 'notes/hello.txt', content: 'hello project\n' })] },
        { text: 'Wrote it.' },
      ])
      const { chat } = handlers(m.client, { contextWindow: 32000 })
      const { frames } = await readSse(
        await chat(
          postJson('http://localhost/api/ai/chat', {
            prompt: 'write a file',
            sessionMode: 'code',
            projectRoot: project,
            approvalMode: 'auto',
          }),
        ),
      )
      expect(frames.some((f) => f.type === 'approval_request')).toBe(false)
      const result = frames.find((f) => f.type === 'tool_result') as { name?: string; ok?: boolean } | undefined
      expect(result).toMatchObject({ name: 'write_file', ok: true })
      expect(await fs.readFile(path.join(project, 'notes', 'hello.txt'), 'utf8')).toBe('hello project\n')
    } finally {
      await fs.rm(project, { recursive: true, force: true })
    }
  })
})
