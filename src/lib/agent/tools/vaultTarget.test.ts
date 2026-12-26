import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { contentTools } from './content'
import { createFileTools } from './files'
import { resetVaultTargetCache } from './vaultTarget'
import { createRepo, type VaultRepo } from '@/lib/vault/repo'
import { addVault, isVaultTrusted, setVaultTrusted } from '@/lib/vault/registry'
import type { ApprovalDecision, ApprovalRequest, ToolContext } from '../engine'

let root: string
let storeFile: string
let activeDir: string
let trustedDir: string
let untrustedDir: string
let prevVault: string | undefined
let prevConfigPath: string | undefined
let repo: VaultRepo

const parseError = (text: string): string | null => {
  try {
    const j = JSON.parse(text) as { error?: unknown }
    return typeof j.error === 'string' ? j.error : null
  } catch {
    return null
  }
}

function ctxWith(decision?: ApprovalDecision, chatId?: string): { ctx: ToolContext; requests: ApprovalRequest[] } {
  const requests: ApprovalRequest[] = []
  const ctx: ToolContext = {
    vaultDir: activeDir,
    ...(chatId ? { chatId } : {}),
    ...(decision
      ? {
          requestApproval: async (req: ApprovalRequest) => {
            requests.push(req)
            return decision
          },
        }
      : {}),
  }
  return { ctx, requests }
}

function tools() {
  const all = [...contentTools(repo), ...createFileTools({ repo })]
  const find = (name: string) => {
    const t = all.find((x) => x.name === name)
    if (!t) throw new Error(`missing tool ${name}`)
    return t
  }
  return { find }
}

async function makeVault(dir: string, title: string, body: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(path.join(dir, 'flowr.yaml'), 'version: 1\n', 'utf8')
  const r = createRepo(dir, { watch: false, debounceMs: 1 })
  await r.createNote({ title, markdown: body })
  await r.close()
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-vault-target-'))
  storeFile = path.join(root, 'store', 'flowr.json')
  activeDir = path.join(root, 'Active')
  trustedDir = path.join(root, 'Trusted')
  untrustedDir = path.join(root, 'Untrusted')
  prevVault = process.env.FLOWR_VAULT
  prevConfigPath = process.env.FLOWR_CONFIG_PATH
  process.env.FLOWR_CONFIG_PATH = storeFile
  process.env.FLOWR_VAULT = activeDir
  await resetVaultTargetCache()
  await makeVault(activeDir, 'Alpha note', 'zebra apple')
  repo = createRepo(activeDir, { watch: false, debounceMs: 1 })
  await makeVault(trustedDir, 'Beta note', 'zebra banana')
  await makeVault(untrustedDir, 'Gamma note', 'zebra cherry')
  addVault(trustedDir)
  addVault(untrustedDir)
  setVaultTrusted(trustedDir, true)
})

afterEach(async () => {
  await resetVaultTargetCache()
  await repo.close().catch(() => {})
  if (prevVault === undefined) delete process.env.FLOWR_VAULT
  else process.env.FLOWR_VAULT = prevVault
  if (prevConfigPath === undefined) delete process.env.FLOWR_CONFIG_PATH
  else process.env.FLOWR_CONFIG_PATH = prevConfigPath
  await fs.rm(root, { recursive: true, force: true })
})

describe('content tools — vault target', () => {
  it('reads from a trusted vault without an approval card', async () => {
    const { find } = tools()
    const list = await find('list_content').execute({ vault: 'Trusted' }, ctxWith().ctx)
    expect(list).toContain('Vault "Trusted"')
    expect(list).toContain('Beta note')
    expect(list).not.toContain('Alpha note')
    const read = await find('read_content').execute({ path: 'notes/beta-note.md', vault: 'Trusted' }, ctxWith().ctx)
    expect(read).toContain('zebra banana')
  })

  it('leaves the open vault untouched when no vault is passed', async () => {
    const { find } = tools()
    const list = await find('list_content').execute({}, ctxWith().ctx)
    expect(list).toContain('Alpha note')
    expect(list).not.toContain('Beta note')
  })

  it('refuses an untrusted vault without an approval channel, and on deny', async () => {
    const { find } = tools()
    const noChannel = await find('list_content').execute({ vault: 'Untrusted' }, ctxWith().ctx)
    expect(parseError(noChannel)).toMatch(/needs the user's confirmation/)
    const { ctx, requests } = ctxWith('deny', 'chat-1')
    const denied = await find('list_content').execute({ vault: 'Untrusted' }, ctx)
    expect(parseError(denied)).toMatch(/did not approve/)
    expect(requests).toHaveLength(1)
    expect(requests[0].title).toContain('Untrusted')
    expect(isVaultTrusted(untrustedDir)).toBe(false)
  })

  it('allow_once grants that vault for the rest of the chat only; allow_always trusts it', async () => {
    const { find } = tools()
    // allow_once in chat-1: first call asks, later calls in the same chat reuse the grant
    const first = ctxWith('allow_once', 'chat-1')
    const list = await find('list_content').execute({ vault: 'Untrusted' }, first.ctx)
    expect(first.requests).toHaveLength(1)
    expect(list).toContain('Gamma note')
    const second = ctxWith('allow_once', 'chat-1')
    const read = await find('read_content').execute({ path: 'notes/gamma-note.md', vault: 'Untrusted' }, second.ctx)
    expect(second.requests).toHaveLength(0)
    expect(read).toContain('zebra cherry')
    // a different chat asks again
    const otherChat = ctxWith('deny', 'chat-2')
    expect(parseError(await find('list_content').execute({ vault: 'Untrusted' }, otherChat.ctx))).toMatch(/did not approve/)
    expect(otherChat.requests).toHaveLength(1)
    // allow_always makes the vault trusted for everyone
    const always = ctxWith('allow_always', 'chat-3')
    await find('list_content').execute({ vault: 'Untrusted' }, always.ctx)
    expect(isVaultTrusted(untrustedDir)).toBe(true)
    const later = ctxWith('deny', 'chat-4')
    const after = await find('list_content').execute({ vault: 'Untrusted' }, later.ctx)
    expect(later.requests).toHaveLength(0)
    expect(after).toContain('Gamma note')
  })

  it('creates a note inside another vault and leaves the open vault alone', async () => {
    const { find } = tools()
    const out = await find('create_content').execute(
      { title: 'Imported note', content: '# Imported\n\nbody', vault: 'Trusted' },
      ctxWith('allow_once', 'chat-1').ctx,
    )
    expect(out).toContain('Created note "Imported note"')
    expect(out).toContain('in vault "Trusted"')
    const written = await fs.readFile(path.join(trustedDir, 'notes', 'imported-note.md'), 'utf8')
    expect(written).toContain('# Imported')
    await expect(fs.access(path.join(activeDir, 'notes', 'imported-note.md'))).rejects.toThrow()
  })

  it('search_content with vault "*" searches the open vault plus trusted vaults and skips untrusted ones', async () => {
    const { find } = tools()
    const out = await find('search_content').execute({ query: 'zebra', vault: '*' }, ctxWith().ctx)
    expect(out).toContain('Searched vaults: Active, Trusted')
    expect(out).toContain('[Active]')
    expect(out).toContain('[Trusted]')
    expect(out).not.toContain('Gamma note')
    expect(out).toContain('Skipped vaults: Untrusted (not trusted')
  })

  it('rejects unknown vault names and keeps the path guard on the target vault', async () => {
    const { find } = tools()
    const unknown = await find('list_content').execute({ vault: 'Nope' }, ctxWith().ctx)
    expect(parseError(unknown)).toMatch(/Unknown vault "Nope"/)
    expect(parseError(unknown)).toContain('Trusted')
    const escape = await find('read_content').execute({ path: '../Active/notes/alpha-note.md', vault: 'Trusted' }, ctxWith().ctx)
    expect(parseError(escape)).toMatch(/not a readable vault path/)
  })
})

describe('file tools — vault target', () => {
  it('writes and reads a file in a trusted vault', async () => {
    const { find } = tools()
    const wrote = await find('write_file').execute({ path: 'assets/hello.txt', content: 'hello other vault', vault: 'Trusted' }, ctxWith().ctx)
    expect(wrote).toContain('Wrote assets/hello.txt')
    expect(await fs.readFile(path.join(trustedDir, 'assets', 'hello.txt'), 'utf8')).toBe('hello other vault')
    await expect(fs.access(path.join(activeDir, 'assets', 'hello.txt'))).rejects.toThrow()
    const read = await find('read_file').execute({ path: 'assets/hello.txt', vault: 'Trusted' }, ctxWith().ctx)
    expect(read).toContain('hello other vault')
  })

  it('asks before writing into an untrusted vault', async () => {
    const { find } = tools()
    const { ctx, requests } = ctxWith('deny', 'chat-9')
    const out = await find('write_file').execute({ path: 'assets/x.txt', content: 'x', vault: 'Untrusted' }, ctx)
    expect(parseError(out)).toMatch(/did not approve/)
    expect(requests).toHaveLength(1)
    await expect(fs.access(path.join(untrustedDir, 'assets', 'x.txt'))).rejects.toThrow()
  })
})
