import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { readPending, readActivity } from '@/lib/memory/store'
import {
  extractJsonObject,
  reviewGate,
  scheduleMemoryReview,
  buildReviewPrompt,
  readReviewQueue,
  processMemoryReviewQueue,
  type MemoryReviewDeps,
} from './memoryReview'
import type { ModelClient, ModelRequest } from './models/types'

describe('reviewGate — saving slider semantics (pure)', () => {
  it('off never queues', () => {
    expect(reviewGate({ saving: 'off', userText: 'remember I love oil painting', assistantText: 'ok', turnsSinceReview: 5 }).queue).toBe(false)
  })
  it('low only queues explicit remember/preference statements', () => {
    expect(reviewGate({ saving: 'low', userText: 'I like short answers', assistantText: 'ok', turnsSinceReview: 10 })).toMatchObject({ queue: true, reason: 'explicit' })
    expect(reviewGate({ saving: 'low', userText: 'I live in Pskov and work on Flowr', assistantText: 'ok', turnsSinceReview: 10 }).queue).toBe(false)
    expect(reviewGate({ saving: 'low', userText: 'please create a note', assistantText: 'done', turnsSinceReview: 10 }).queue).toBe(false)
  })
  it('default queues explicit signals immediately, personal facts after a cadence and skips task-only turns', () => {
    expect(reviewGate({ saving: 'default', userText: "Remember that I'm learning oil painting", assistantText: 'ok', turnsSinceReview: 0 }).queue).toBe(true)
    expect(reviewGate({ saving: 'default', userText: "I'm studying business in Prague", assistantText: 'ok', turnsSinceReview: 1 }).queue).toBe(false)
    expect(reviewGate({ saving: 'default', userText: "I'm studying business in Prague", assistantText: 'ok', turnsSinceReview: 2 })).toMatchObject({ queue: true, reason: 'personal' })
    expect(reviewGate({ saving: 'default', userText: 'create a task to review notes', assistantText: 'done', turnsSinceReview: 20 }).queue).toBe(false)
    expect(reviewGate({ saving: 'default', userText: 'explain how git rebase works', assistantText: 'long explanation', turnsSinceReview: 2 }).queue).toBe(false)
  })
  it('often queues explicit, personal and meaningful casual turns; skips task-only', () => {
    expect(reviewGate({ saving: 'often', userText: 'I like restrained palettes', assistantText: 'ok', turnsSinceReview: 0 }).queue).toBe(true)
    expect(reviewGate({ saving: 'often', userText: 'my day was calm, painted for two hours and listened to jazz', assistantText: 'sounds nice', turnsSinceReview: 0 }).queue).toBe(true)
    expect(reviewGate({ saving: 'often', userText: 'find my trading note', assistantText: 'found', turnsSinceReview: 0 }).queue).toBe(false)
  })
})

describe('review parsing helpers', () => {
  it('extracts JSON from plain, fenced and surrounded text', () => {
    expect(extractJsonObject('{"ops":[]}')).toEqual({ ops: [] })
    expect(extractJsonObject('```json\n{"ops":[{"op":"create"}]}\n```')).toEqual({ ops: [{ op: 'create' }] })
    expect(extractJsonObject('Sure! {"ops":[]} hope that helps')).toEqual({ ops: [] })
    expect(extractJsonObject('no json here')).toBeNull()
  })
  it('review prompt ignores assistant claims and knows about pending proposals', () => {
    const p = buildReviewPrompt({
      userText: 'where is my memory?',
      assistantText: 'Flowr quirk: saved memories may not appear in folder views. ' + 'x'.repeat(2000),
      groups: ['Preferences'],
      memories: [],
      pending: [
        {
          id: 'p_1', op: 'create', target_id: null, title: 'Prefers tea', body: 'Drinks tea in the morning.',
          group: 'Preferences', tags: [], priority: 'normal', pinned: false, scope: { type: 'global', id: null },
          lifecycle: { temporary: false, active_from: null, active_until: null },
          reason: 'stated', chat_id: 'c1', created_at: '2026-12-21T12:00:00.000Z',
        },
      ],
    })
    expect(p.system).toContain('Never create memories from the assistant')
    expect(p.user).toContain('PENDING (not approved yet) | Prefers tea')
    expect(p.user).toContain('Assistant: Flowr quirk')
    expect(p.user.length).toBeLessThan(1600)
  })

  it('review prompt includes known memories, groups and strict JSON rules', () => {
    const p = buildReviewPrompt({
      userText: 'I prefer tea',
      assistantText: 'Noted.',
      groups: ['Preferences', 'Personal'],
      memories: [
        {
          id: 'm_00000001', title: 'Morning routine', group: 'Personal', tags: ['routine'], priority: 'normal', pinned: false,
          scope: { type: 'global', id: null }, lifecycle: { temporary: false, active_from: null, active_until: null },
          status: 'active', source: { created_by: 'user', chat_id: null, note_paths: [] }, links: [], created: '', updated: '',
          last_confirmed: null, last_used: null, use_count: 0, path: 'memories/x.md', body: 'Drinks coffee at 8.', tokens: 10,
        },
      ],
    })
    expect(p.system).toContain('Return ONLY a JSON object')
    expect(p.system).toContain('Preferences, Personal')
    expect(p.user).toContain('id=m_00000001 | Morning routine')
    expect(p.user).toContain('User: I prefer tea')
  })
})

function makeDeps(reply: string | (() => Promise<never>), capture?: ModelRequest[]): MemoryReviewDeps {
  const client: ModelClient = {
    label: 'fake · review',
    chat: async (req) => {
      capture?.push(req)
      if (typeof reply === 'function') await reply()
      return { text: typeof reply === 'string' ? reply : '', toolCalls: [] }
    },
  }
  return {
    createModel: () => client,
    readEnv: () => ({}),
    now: () => new Date('2026-12-21T12:00:00.000Z'),
  }
}

async function waitFor(check: () => Promise<boolean>, timeoutMs = 2000): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 25))
  }
}

describe('background memory review worker', () => {
  let vaultDir: string
  let repo: VaultRepo
  beforeEach(async () => {
    vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-review-'))
    await initVault(vaultDir)
    repo = createRepo(vaultDir, { debounceMs: 5 })
    await repo.updateConfig({ memory: { saving: 'often', ask_before: true, total_tokens: 2000, per_memory_tokens: 300 } })
  })
  afterEach(async () => {
    await repo.close()
    await fs.rm(vaultDir, { recursive: true, force: true })
  })

  it('ask_before=true queues a proposal in Pending without writing a memory', async () => {
    const calls: ModelRequest[] = []
    const reply = JSON.stringify({
      ops: [
        { op: 'create', title: 'Prefers short answers', body: 'No filler, direct replies.', group: 'Preferences', tags: ['tone'], priority: 'high', reason: 'stated clearly' },
      ],
    })
    const res = await scheduleMemoryReview({
      repo, vaultDir, chatId: 'k_1abcd234',
      userText: 'Remember: I prefer short, direct answers with no filler.',
      assistantText: 'Got it — I will keep answers short.',
      createModel: makeDeps(reply, calls).createModel,
      readEnv: () => ({}),
    })
    expect(res.queued).toBe(true)
    await waitFor(async () => (await readPending(vaultDir)).proposals.length === 1)
    const pending = await readPending(vaultDir)
    expect(pending.proposals[0]).toMatchObject({ op: 'create', title: 'Prefers short answers', chat_id: 'k_1abcd234', group: 'Preferences' })
    expect(await repo.listMemories()).toHaveLength(0)
    expect(calls[0].messages[0].content).toContain('Return ONLY a JSON object')
    expect(calls[0].messages[1].content).toContain('Remember: I prefer short')
    await waitFor(async () => (await readReviewQueue(vaultDir)).jobs.length === 0)
    expect((await readReviewQueue(vaultDir)).jobs).toHaveLength(0)
  })

  it('ask_before=false writes the memory directly and logs active/memory activity', async () => {
    await repo.updateConfig({ memory: { ask_before: false } })
    const reply = JSON.stringify({
      ops: [{ op: 'create', title: 'Likes oil painting', body: 'Paints daily and studies classical oil.', group: 'Design', tags: ['art'], reason: 'hobby' }],
    })
    await scheduleMemoryReview({
      repo, vaultDir, chatId: 'k_2abcd234',
      userText: 'Remember that I paint oil every day.',
      assistantText: 'Noted.',
      ...makeDeps(reply),
    })
    await waitFor(async () => (await repo.listMemories()).length === 1)
    const memories = await repo.listMemories()
    expect(memories[0]).toMatchObject({ title: 'Likes oil painting', group: 'Design', source: expect.objectContaining({ created_by: 'agent', chat_id: 'k_2abcd234' }) })
    expect((await readPending(vaultDir)).proposals).toHaveLength(0)
    const acts = await readActivity(vaultDir)
    expect(acts[0]).toMatchObject({ action: 'created', title: 'Likes oil painting' })
  })

  it('drops invalid ops: secrets, unknown target ids and duplicate creates become clean updates', async () => {
    await repo.updateConfig({ memory: { ask_before: false } })
    const existing = await repo.createMemory({ title: 'Morning routine', body: 'Coffee at 8.' })
    const reply = JSON.stringify({
      ops: [
        { op: 'create', title: 'API key', body: 'sk-or-v1-1234567890abcdefghijklmnop', group: 'Other' },
        { op: 'update', target_id: 'm_ffffffff', title: 'Ghost', body: 'nothing', group: 'Other' },
        { op: 'create', title: 'Morning routine', body: 'Coffee at 8, then paints.', group: 'Personal' },
      ],
    })
    await scheduleMemoryReview({ repo, vaultDir, chatId: 'k_3abcd234', userText: 'Remember this', assistantText: 'ok', ...makeDeps(reply) })
    await waitFor(async () => (await repo.getMemory(existing.id))?.body.includes('then paints') === true)
    const memories = await repo.listMemories()
    expect(memories).toHaveLength(1)
    expect(memories[0].title).toBe('Morning routine')
    expect(memories[0].body).toBe('Coffee at 8, then paints.')
  })

  it('honours the gate: off / low task turns do not queue or call the model', async () => {
    await repo.updateConfig({ memory: { saving: 'off' } })
    const calls: ModelRequest[] = []
    const res = await scheduleMemoryReview({
      repo, vaultDir, chatId: 'k_4abcd234',
      userText: 'Remember that I love tea', assistantText: 'ok',
      ...makeDeps('{"ops":[]}', calls),
    })
    expect(res).toMatchObject({ queued: false, reason: 'off' })
    expect(calls).toHaveLength(0)

    await repo.updateConfig({ memory: { saving: 'low' } })
    const res2 = await scheduleMemoryReview({
      repo, vaultDir, chatId: 'k_4abcd234',
      userText: 'Please find my note about trading', assistantText: 'Found it.',
      ...makeDeps('{"ops":[]}', calls),
    })
    expect(res2.queued).toBe(false)
    expect(calls).toHaveLength(0)
    const q = await readReviewQueue(vaultDir)
    expect(q.turnsSinceReview['k_4abcd234']).toBe(1)
  })

  it('durable queue: a failed model call never throws into chat and stays queued for retry', async () => {
    const deps = makeDeps(async () => {
      throw new Error('model exploded')
    })
    await scheduleMemoryReview({ repo, vaultDir, chatId: 'k_5abcd234', userText: 'Remember: I prefer tea', assistantText: 'ok', ...deps })
    await waitFor(async () => ((await readReviewQueue(vaultDir)).jobs[0]?.attempts ?? 0) === 1)
    const q = await readReviewQueue(vaultDir)
    expect(q.jobs).toHaveLength(1)
    expect(q.jobs[0]).toMatchObject({ attempts: 1, lastError: 'model exploded' })
    expect(await repo.listMemories()).toHaveLength(0)
    // a manual second pass retries the failed job without throwing (attempt counter grows)
    await expect(processMemoryReviewQueue(repo, vaultDir, deps)).resolves.toBeUndefined()
    expect((await readReviewQueue(vaultDir)).jobs[0].attempts).toBeGreaterThanOrEqual(1)
  })

  it('temp/no-chat turns are never queued', async () => {
    const noChat = await scheduleMemoryReview({
      repo, vaultDir, chatId: null, userText: 'Remember: I like tea', assistantText: 'ok',
      ...makeDeps('{"ops":[]}'),
    })
    expect(noChat).toEqual({ queued: false, reason: 'no-chat' })
  })
})
