import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { setEnvKey, clearEnvKey } from '@/lib/vault/env'
import { upsertConnector } from './store'
import { handleTelegramMessage } from './runtime'

function resp(json: unknown, status = 200): Response {
  return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('Telegram attachments + /model', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-tgmedia-'))
    setEnvKey(dir, 'TELEGRAM_BOT_TOKEN', '123:abc')
  })
  afterEach(() => {
    clearEnvKey(dir, 'TELEGRAM_BOT_TOKEN')
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('downloads a photo from Telegram and passes it as an attachment to the agent', async () => {
    const c = upsertConnector(dir, { kind: 'telegram', name: 'Telegram', config: { allow: ['555'] } })
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
    const seen: Array<{ prompt: string; attachments?: Array<{ id: string }>; surface?: string }> = []
    const fetchImpl = (async (url: string) => {
      if (String(url).includes('/getFile')) return resp({ ok: true, result: { file_path: 'photos/file_1.jpg' } })
      if (String(url).includes('/file/bot')) return new Response(new Uint8Array(jpeg), { status: 200 })
      return resp({ ok: false }, 404)
    }) as unknown as typeof fetch
    const reply = await handleTelegramMessage(
      dir,
      c,
      { chatId: '555', text: '', media: [{ fileId: 'f1', fileName: 'photo-1.jpg', mime: 'image/jpeg' }] },
      {
        fetchImpl,
        telegramApiBase: 'https://tg.test',
        runAgent: async (_v, input) => {
          seen.push({ prompt: input.prompt, attachments: input.attachments, surface: input.surface })
          return { ok: true, chatId: 'k_media', text: 'I see a photo.' }
        },
      },
    )
    expect(reply).toBe('I see a photo.')
    expect(seen).toHaveLength(1)
    expect(seen[0].attachments).toHaveLength(1)
    expect(typeof seen[0].attachments![0].id).toBe('string')
    expect(seen[0].attachments![0].id.length).toBeGreaterThan(4)
    expect(seen[0].prompt).toContain('attachment')
    expect(seen[0].surface).toBe('telegram')
  })

  it('still refuses attachments from non-allowlisted chats without downloading', async () => {
    const c = upsertConnector(dir, { kind: 'telegram', name: 'Telegram', config: { allow: ['555'] } })
    let fetched = 0
    const fetchImpl = (async () => {
      fetched++
      return resp({ ok: true, result: {} })
    }) as unknown as typeof fetch
    const reply = await handleTelegramMessage(
      dir,
      c,
      { chatId: '999', text: '', media: [{ fileId: 'f1' }] },
      { fetchImpl, runAgent: async () => ({ ok: true, text: 'x' }) },
    )
    expect(reply).toContain('Allowlist this chat id')
    expect(fetched).toBe(0)
  })

  it('/model lists models and applies the chosen one to the next new chat', async () => {
    const c = upsertConnector(dir, { kind: 'telegram', name: 'Telegram', config: { allow: ['555'] } })
    const models = [
      { provider: 'openrouter', model: 'deepseek/deepseek-v4.1-flash-1214', label: 'deepseek' },
      { provider: 'gemini', model: 'gemini-3.5-flash-lite', label: 'gemini' },
    ]
    const list = await handleTelegramMessage(dir, c, { chatId: '555', text: '/model' }, { listModels: async () => models })
    expect(list).toContain('1. deepseek/deepseek-v4.1-flash-1214')
    expect(list).toContain('2. gemini-3.5-flash-lite')
    const bad = await handleTelegramMessage(dir, c, { chatId: '555', text: '/model nope' }, { listModels: async () => models })
    expect(bad).toContain('not found')
    const picked = await handleTelegramMessage(dir, c, { chatId: '555', text: '/model 2' }, { listModels: async () => models })
    expect(picked).toContain('gemini-3.5-flash-lite')
    const seen: Array<{ provider?: string; model?: string }> = []
    await handleTelegramMessage(dir, c, { chatId: '555', text: 'hello' }, {
      listModels: async () => models,
      runAgent: async (_v, input) => {
        seen.push({ provider: input.provider, model: input.model })
        return { ok: true, chatId: 'k_new', text: 'hi' }
      },
    })
    expect(seen[0]).toEqual({ provider: 'gemini', model: 'gemini-3.5-flash-lite' })
  })
})
