import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { listConnectors, patchConnector, upsertConnector } from './store'
import { handleTelegramMessage } from './runtime'
import { buildSystemPrompt } from '@/lib/agent/prompt'

describe('Telegram command menu + surface context', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-tgcmd-'))
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('/help and unknown commands answer without running the agent', async () => {
    const c = upsertConnector(dir, { kind: 'telegram', name: 'Telegram', config: { allow: ['555'] } })
    let ran = 0
    const deps = { runAgent: async () => { ran++; return { ok: true, text: 'x' } } }
    const help = await handleTelegramMessage(dir, c, { chatId: '555', text: '/help' }, deps)
    expect(help).toContain('/new')
    expect(help).toContain('/temp')
    expect(help).toContain('/context')
    expect(help).toContain('/compress')
    const unknown = await handleTelegramMessage(dir, c, { chatId: '555', text: '/nope' }, deps)
    expect(unknown).toContain('Unknown command')
    expect(ran).toBe(0)
  })

  it('/new clears the chat mapping; /temp runs the next message as a temporary chat', async () => {
    const c = upsertConnector(dir, { kind: 'telegram', name: 'Telegram', config: { allow: ['555'] } })
    const seen: Array<{ chatId?: string; isTemp?: boolean; surface?: string; prompt: string }> = []
    const deps = {
      runAgent: async (_v: string, input: { prompt: string; chatId?: string; isTemp?: boolean; surface?: string }) => {
        seen.push({ chatId: input.chatId, isTemp: input.isTemp, surface: input.surface, prompt: input.prompt })
        return { ok: true, chatId: input.isTemp ? undefined : input.chatId ?? 'k_first', text: 'ok' }
      },
    }
    // first message creates/maps a chat; second message reuses the fresh mapping from disk
    await handleTelegramMessage(dir, c, { chatId: '555', text: 'hello' }, deps)
    await handleTelegramMessage(dir, c, { chatId: '555', text: 'again' }, deps)
    expect(seen[0].chatId).toBeUndefined()
    expect(seen[1].chatId).toBe('k_first')
    expect(seen[1].surface).toBe('telegram')
    expect(listConnectors(dir)[0].config.chatMap).toEqual({ '555': 'k_first' })

    const newReply = await handleTelegramMessage(dir, c, { chatId: '555', text: '/new' }, deps)
    expect(newReply).toContain('New chat started')
    expect(listConnectors(dir)[0].config.chatMap).toEqual({})

    const tempReply = await handleTelegramMessage(dir, c, { chatId: '555', text: '/temp' }, deps)
    expect(tempReply).toContain('temporary chat')
    await handleTelegramMessage(dir, c, { chatId: '555', text: 'secret note' }, deps)
    const last = seen[seen.length - 1]
    expect(last.isTemp).toBe(true)
    expect(last.chatId).toBeUndefined()
    expect(last.surface).toBe('telegram')
    // the temporary turn did not create a saved chat mapping
    expect(listConnectors(dir)[0].config.chatMap).toEqual({})
    // next normal message starts a fresh chat again
    await handleTelegramMessage(dir, c, { chatId: '555', text: 'normal again' }, deps)
    expect(seen[seen.length - 1].isTemp).toBeUndefined()
    expect(listConnectors(dir)[0].config.chatMap).toEqual({ '555': 'k_first' })
  })

  it('prompt adds phone-style guidance only for the Telegram surface', () => {
    const desktop = buildSystemPrompt({ toolNames: ['read_content'] })
    expect(desktop).not.toContain('Channel: Telegram')
    const phone = buildSystemPrompt({ toolNames: ['read_content'], surface: 'telegram' })
    expect(phone).toContain('## Channel: Telegram (phone)')
    expect(phone).toContain('compact')
    expect(phone).toContain('emojis')
  })

  it('keeps the chat channel when the connector is edited', () => {
    const c = upsertConnector(dir, { kind: 'telegram', name: 'Telegram', config: { allow: ['555'] } })
    patchConnector(dir, c.id, { config: { ...c.config, allow: ['555', '777'] } })
    expect(listConnectors(dir)[0].config.allow).toEqual(['555', '777'])
  })
})
