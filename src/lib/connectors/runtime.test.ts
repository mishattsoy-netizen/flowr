import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { setEnvKey, clearEnvKey } from '@/lib/vault/env'
import {
  listConnectors,
  listRoutines,
  patchConnector,
  patchRoutine,
  removeConnector,
  removeRoutine,
  routineDue,
  upsertConnector,
  upsertRoutine,
} from './store'
import { executeRoutine, handleTelegramMessage, runConnector, telegramSend } from './runtime'

function resp(json: unknown, status = 200): Response {
  return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('connector runtime (Telegram channel + http source + routines)', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-conn-'))
  })
  afterEach(() => {
    clearEnvKey(dir, 'TELEGRAM_BOT_TOKEN')
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('stores connectors + routines and computes due times', () => {
    const c = upsertConnector(dir, { kind: 'http-json', name: 'News', config: { url: 'https://example.test/news', ttlMin: 5 } })
    expect(listConnectors(dir)).toHaveLength(1)
    patchConnector(dir, c.id, { enabled: false })
    expect(listConnectors(dir)[0].enabled).toBe(false)
    expect(removeConnector(dir, c.id)).toBe(true)
    expect(listConnectors(dir)).toHaveLength(0)

    const r = upsertRoutine(dir, {
      name: 'Hourly',
      trigger: { type: 'interval', minutes: 60 },
      action: { type: 'agent_prompt', prompt: 'Summarise tasks' },
    })
    expect(routineDue(r, new Date())).toBe(true)
    patchRoutine(dir, r.id, { lastRunAt: new Date().toISOString() })
    expect(routineDue(listRoutines(dir)[0], new Date())).toBe(false)
    expect(routineDue(listRoutines(dir)[0], new Date(Date.now() + 61 * 60_000))).toBe(true)

    const daily = upsertRoutine(dir, {
      name: 'Morning',
      trigger: { type: 'daily', time: '09:00' },
      action: { type: 'agent_prompt', prompt: 'Morning plan' },
    })
    expect(routineDue(daily, new Date(2026, 11, 26, 8, 59))).toBe(false)
    expect(routineDue(daily, new Date(2026, 11, 26, 9, 1))).toBe(true)
    patchRoutine(dir, daily.id, { lastRunAt: new Date(2026, 11, 26, 9, 1).toISOString() })
    expect(routineDue(listRoutines(dir).find((x) => x.id === daily.id)!, new Date(2026, 11, 26, 9, 30))).toBe(false)
    expect(routineDue(listRoutines(dir).find((x) => x.id === daily.id)!, new Date(2026, 11, 27, 9, 1))).toBe(true)
    expect(removeRoutine(dir, daily.id)).toBe(true)
  })

  it('http-json connector fetches, caches, refreshes and caps errors', async () => {
    const c = upsertConnector(dir, { kind: 'http-json', name: 'Feed', config: { url: 'https://feed.test/rss', ttlMin: 10 } })
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      return resp({ items: [{ title: 'Hello' }] })
    }) as unknown as typeof fetch
    const first = await runConnector(dir, c.id, 'fetch', {}, { fetchImpl })
    expect(first).toMatchObject({ ok: true, cached: false })
    expect(calls).toBe(1)
    const second = await runConnector(dir, c.id, 'fetch', {}, { fetchImpl })
    expect(second).toMatchObject({ ok: true, cached: true })
    expect(calls).toBe(1)
    await runConnector(dir, c.id, 'refresh', {}, { fetchImpl })
    expect(calls).toBe(2)

    const failing = (async () => new Response('nope', { status: 503 })) as unknown as typeof fetch
    const bad = await runConnector(dir, c.id, 'refresh', {}, { fetchImpl: failing })
    expect(bad).toMatchObject({ ok: false })
    expect(bad.error).toContain('HTTP 503')
    expect(await runConnector(dir, 'missing', 'fetch', {}, { fetchImpl })).toMatchObject({ ok: false })
  })

  it('telegram send uses sendMessage and reports failures', async () => {
    setEnvKey(dir, 'TELEGRAM_BOT_TOKEN', '123:abc')
    const seen: Array<{ url: string; body: unknown }> = []
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      seen.push({ url: String(url), body: JSON.parse(String(init?.body ?? '{}')) })
      return resp({ ok: true, result: {} })
    }) as unknown as typeof fetch
    const r = await telegramSend(dir, '555', 'hello from flowr', { fetchImpl, telegramApiBase: 'https://tg.test' })
    expect(r.ok).toBe(true)
    expect(seen[0].url).toBe('https://tg.test/bot123:abc/sendMessage')
    expect(seen[0].body).toMatchObject({ chat_id: '555', text: 'hello from flowr' })
    const failImpl = (async () => resp({ ok: false, description: 'Forbidden' }, 403)) as unknown as typeof fetch
    expect(await telegramSend(dir, '555', 'x', { fetchImpl: failImpl })).toMatchObject({ ok: false, error: 'Forbidden' })
  })

  it('telegram inbound enforces the allowlist and maps the chat to a Flowr chat', async () => {
    const c = upsertConnector(dir, { kind: 'telegram', name: 'Telegram', config: { allow: ['555'], approvalMode: 'auto' } })
    const denied = await handleTelegramMessage(dir, c, { chatId: '999', text: 'hi' }, { runAgent: async () => ({ ok: true, text: 'should not run' }) })
    expect(denied).toContain('Allowlist this chat id')
    expect(denied).toContain('999')

    let promptSeen = ''
    const allowed = await handleTelegramMessage(dir, c, { chatId: '555', text: 'What is on my plate?' }, {
      runAgent: async (_vault, input) => {
        promptSeen = input.prompt
        expect(input.approvalMode).toBe('auto')
        return { ok: true, chatId: 'k_newchat', text: 'Three tasks today.' }
      },
    })
    expect(promptSeen).toBe('What is on my plate?')
    expect(allowed).toBe('Three tasks today.')
    expect(listConnectors(dir)[0].config.chatMap).toEqual({ '555': 'k_newchat' })
  })

  it('routines run agent prompts (and record status/errors)', async () => {
    const r = upsertRoutine(dir, {
      name: 'Brief',
      trigger: { type: 'interval', minutes: 5 },
      action: { type: 'agent_prompt', prompt: 'Give me a brief' },
    })
    let seenPrompt = ''
    const okRes = await executeRoutine(dir, r, {
      runAgent: async (_vault, input) => {
        seenPrompt = input.prompt
        return { ok: true, text: 'Brief done' }
      },
    })
    expect(okRes).toMatchObject({ ok: true, text: 'Brief done' })
    expect(seenPrompt).toBe('Give me a brief')
    const after = listRoutines(dir)[0]
    expect(after.lastStatus).toBe('ok')
    expect(after.lastRunAt).toBeTruthy()

    const badRes = await executeRoutine(dir, listRoutines(dir)[0], {
      runAgent: async () => ({ ok: false, error: 'provider down' }),
    })
    expect(badRes.ok).toBe(false)
    expect(listRoutines(dir)[0].lastStatus).toBe('error')
    expect(listRoutines(dir)[0].lastError).toContain('provider down')
  })
})
