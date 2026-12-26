import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { setEnvKey, clearEnvKey } from '@/lib/vault/env'
import { upsertConnector } from './store'
import { handleTelegramMessage, processTelegramMessage, handleTelegramCallback, formatForTelegram, telegramSendFile } from './runtime'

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

  it('telegramSendFile uploads photos via sendPhoto and other files via sendDocument', async () => {
    const calls: Array<{ url: string; form: FormData }> = []
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), form: init?.body as FormData })
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }) as unknown as typeof fetch
    const deps = { fetchImpl, telegramApiBase: 'https://tg.test' }
    const pdf = await telegramSendFile(dir, '555', { bytes: Buffer.from('%PDF-1.4 test'), filename: 'report.pdf', mime: 'application/pdf', caption: 'Your [Report](flowr:file/assets/report.pdf)' }, deps)
    expect(pdf.ok).toBe(true)
    expect(pdf.method).toBe('sendDocument')
    expect(calls[0].url).toContain('/bot123:abc/sendDocument')
    expect(calls[0].form.get('chat_id')).toBe('555')
    expect(calls[0].form.get('caption')).toBe('Your Report')
    expect(calls[0].form.get('document')).toBeTruthy()
    const png = await telegramSendFile(dir, '555', { bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]), filename: 'shot.png', mime: 'image/png' }, deps)
    expect(png.ok).toBe(true)
    expect(png.method).toBe('sendPhoto')
    expect(calls[1].url).toContain('/sendPhoto')
    expect(calls[1].form.get('photo')).toBeTruthy()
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

  it('strips Flowr pill links for Telegram and handles callback model selection', async () => {
    expect(formatForTelegram('Saved [Aceternity UI](flowr:note/aceternity-ui.md) and **bold**')).toBe('Saved Aceternity UI and bold')
    expect(formatForTelegram('[Report](flowr:file/docs/report.pdf)')).toBe('Report')
    expect(formatForTelegram('I saved ([[Meltkit Backgrounds]](flowr:file/notes/meltkit-backgrounds.md)) and `code`.')).toBe('I saved Meltkit Backgrounds and code.')
    const c = upsertConnector(dir, { kind: 'telegram', name: 'Telegram', config: { allow: ['555'] } })
    const models = [
      { provider: 'openrouter', model: 'deepseek/deepseek-v4.1-flash-1214', label: 'deepseek', favorite: true },
      { provider: 'gemini', model: 'gemini-3.5-flash-lite', label: 'gemini' },
    ]
    const deps = { listModels: async () => models }
    const root = await processTelegramMessage(dir, c, { chatId: '555', text: '/model' }, deps)
    const kb = root?.keyboard ?? []
    // provider button → provider model list with Back/Next nav
    const provBtn = kb.flat().find((b) => b.callback_data === 'm:p:0')
    expect(provBtn).toBeTruthy()
    const step2 = await handleTelegramCallback(dir, c, { chatId: '555', messageId: 42, data: 'm:p:0' }, deps)
    expect(step2.text).toContain('openrouter')
    expect(step2.editMessageId).toBe(42)
    const modelBtns = (step2.keyboard ?? []).flat()
    expect(modelBtns.some((b) => b.text.startsWith('⭐ deepseek/'))).toBe(true)
    expect(modelBtns.some((b) => b.callback_data === 'm:root' && b.text.includes('Back'))).toBe(true)
    // model click → confirmation with model id, provider and context size
    const picked = await handleTelegramCallback(dir, c, { chatId: '555', messageId: 42, data: 'm:s:0:0' }, deps)
    expect(picked.text).toContain('Model selected')
    expect(picked.text).toContain('deepseek/deepseek-v4.1-flash-1214')
    expect(picked.text).toContain('openrouter')
    expect(picked.text).toContain('Context window:')
    expect(picked.keyboard).toBeUndefined()
    // non-allowlisted chat callbacks are refused
    const denied = await handleTelegramCallback(dir, c, { chatId: '999', messageId: 42, data: 'm:p:0' }, deps)
    expect(denied.text).toBe('Not allowed.')
    // /stop without a chat says nothing is running
    const stop = await handleTelegramMessage(dir, c, { chatId: '555', text: '/stop' }, deps)
    expect(stop).toContain('Nothing is running')
  })

  it('/model lists models and applies the chosen one to the next new chat', async () => {
    const c = upsertConnector(dir, { kind: 'telegram', name: 'Telegram', config: { allow: ['555'] } })
    const models = [
      { provider: 'openrouter', model: 'deepseek/deepseek-v4.1-flash-1214', label: 'deepseek' },
      { provider: 'gemini', model: 'gemini-3.5-flash-lite', label: 'gemini' },
    ]
    const list = await processTelegramMessage(dir, c, { chatId: '555', text: '/model' }, { listModels: async () => models })
    expect(list?.text).toContain('Choose a provider')
    const buttons = (list?.keyboard ?? []).flat().map((b) => b.text)
    expect(buttons.some((t) => t.includes('openrouter (1)'))).toBe(true)
    expect(buttons.some((t) => t.includes('gemini (1)'))).toBe(true)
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
