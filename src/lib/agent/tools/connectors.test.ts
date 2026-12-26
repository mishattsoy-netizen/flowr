import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { upsertConnector } from '@/lib/connectors/store'
import { connectorTools } from './connectors'

describe('connector agent tools', () => {
  let dir: string
  let repo: VaultRepo
  const tool = (name: string) => connectorTools(repo).find((t) => t.name === name)!

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-ctools-'))
    await initVault(dir)
    repo = createRepo(dir, { debounceMs: 5 })
  })
  afterEach(async () => {
    await repo.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('telegram_send validates connector, allowlist and text', async () => {
    const send = tool('telegram_send')
    expect(await send.execute({ text: 'hi' }, {})).toContain('No enabled Telegram connector')
    expect(await send.execute({ text: '  ' }, {})).toContain('text is required')
    const tg = upsertConnector(dir, { kind: 'telegram', name: 'Telegram', config: { allow: [] } })
    expect(await send.execute({ text: 'hi' }, {})).toContain('no chat id is allowlisted')
    upsertConnector(dir, { id: tg.id, kind: 'telegram', name: 'Telegram', config: { allow: ['555'] } })
    // allowlist enforced for explicit chat ids
    const blocked = await send.execute({ text: 'hi', chat_id: '999' }, {})
    expect(blocked).toContain('not allowlisted')
    expect(blocked).toContain('555')
  })

  it('telegram_send_file validates path, connector and file existence', async () => {
    const sendFile = tool('telegram_send_file')
    expect(await sendFile.execute({ path: 'assets/x.pdf' }, {})).toContain('No enabled Telegram connector')
    expect(await sendFile.execute({}, {})).toContain('path is required')
    expect(await sendFile.execute({ path: '../escape.txt' }, {})).toContain('vault-relative path')
    upsertConnector(dir, { kind: 'telegram', name: 'Telegram', config: { allow: ['555'] } })
    expect(await sendFile.execute({ path: 'assets/missing.pdf' }, {})).toContain('File not found')
    expect(await sendFile.execute({ path: 'assets/x.pdf', chat_id: '999' }, {})).toContain('not allowlisted')
  })

  it('connector_fetch lists sources and reports unknown ids + fetch errors', async () => {
    const fetchTool = tool('connector_fetch')
    expect(await fetchTool.execute({ id: 'x' }, {})).toContain('No web connectors configured')
    upsertConnector(dir, { kind: 'http-json', name: 'News', config: { url: 'http://127.0.0.1:9/news', ttlMin: 1 } })
    upsertConnector(dir, { kind: 'http-json', name: 'Prices', config: { url: 'http://127.0.0.1:9/prices', ttlMin: 1 } })
    const unknown = await fetchTool.execute({ id: 'nope' }, {})
    expect(unknown).toContain('Unknown connector')
    expect(unknown).toContain('News')
    expect(unknown).toContain('Prices')
    // single source resolves by name; unreachable host returns a clean error
    const failed = await fetchTool.execute({ id: 'news' }, {})
    expect(failed).toMatch(/Connector News failed/)
  })
})
