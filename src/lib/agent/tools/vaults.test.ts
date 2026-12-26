import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { vaultAdminTools } from './vaults'
import { addVault, listVaults, setVaultTrusted } from '@/lib/vault/registry'
import { resetVaultTargetCache } from './vaultTarget'
import type { ApprovalDecision, ApprovalRequest, ToolContext } from '../engine'

let root: string
let storeFile: string
let activeDir: string
let prevVault: string | undefined
let prevConfigPath: string | undefined

const tools = vaultAdminTools()
function tool(name: string) {
  const t = tools.find((x) => x.name === name)
  if (!t) throw new Error(`missing tool ${name}`)
  return t
}

function parseError(text: string): string | null {
  try {
    const j = JSON.parse(text) as { error?: unknown }
    return typeof j.error === 'string' ? j.error : null
  } catch {
    return null
  }
}

function ctxWith(decision?: ApprovalDecision): { ctx: ToolContext; requests: ApprovalRequest[] } {
  const requests: ApprovalRequest[] = []
  const ctx: ToolContext = {
    vaultDir: activeDir,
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

async function makeVault(dir: string, yaml = 'version: 1\n'): Promise<void> {
  await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(path.join(dir, 'flowr.yaml'), yaml, 'utf8')
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-vault-admin-'))
  storeFile = path.join(root, 'store', 'flowr.json')
  activeDir = path.join(root, 'Active')
  prevVault = process.env.FLOWR_VAULT
  prevConfigPath = process.env.FLOWR_CONFIG_PATH
  process.env.FLOWR_CONFIG_PATH = storeFile
  process.env.FLOWR_VAULT = activeDir
  await makeVault(activeDir)
})

afterEach(async () => {
  await resetVaultTargetCache()
  if (prevVault === undefined) delete process.env.FLOWR_VAULT
  else process.env.FLOWR_VAULT = prevVault
  if (prevConfigPath === undefined) delete process.env.FLOWR_CONFIG_PATH
  else process.env.FLOWR_CONFIG_PATH = prevConfigPath
  await fs.rm(root, { recursive: true, force: true })
})

describe('vault_list', () => {
  it('lists the open vault and its agent access', async () => {
    const out = await tool('vault_list').execute({}, {})
    expect(out).toContain('Flowr vaults (1)')
    expect(out).toContain(activeDir)
    expect(out).toContain('(open now)')
    expect(out).toContain('agent access: asks first')
    setVaultTrusted(activeDir, true)
    const after = await tool('vault_list').execute({}, {})
    expect(after).toContain('agent access: allowed')
  })
})

describe('vault_inspect', () => {
  it('reports a plain folder as not a vault, with its content counts', async () => {
    const plain = path.join(root, 'Library')
    await fs.mkdir(path.join(plain, 'chapters'), { recursive: true })
    await fs.writeFile(path.join(plain, 'chapters', 'one.txt'), 'hello', 'utf8')
    const out = await tool('vault_inspect').execute({ path: plain }, {})
    expect(out).toContain('not a valid Flowr vault yet (not-a-vault)')
    expect(out).toContain('vault_add with repair: true')
    expect(out).toContain('Registered in Flowr: no')
    expect(out).toContain('Top-level entries: chapters')
  })

  it('reports a valid unregistered vault and a missing folder', async () => {
    const other = path.join(root, 'Other')
    await makeVault(other)
    await fs.mkdir(path.join(other, 'notes'), { recursive: true })
    await fs.writeFile(path.join(other, 'notes', 'a.md'), '# A', 'utf8')
    const out = await tool('vault_inspect').execute({ path: other }, {})
    expect(out).toContain('valid Flowr vault')
    expect(out).toContain('notes 1')
    const missing = await tool('vault_inspect').execute({ path: path.join(root, 'nope') }, {})
    expect(missing).toContain('no folder there')
  })
})

describe('vault_create', () => {
  it('needs an approval channel: without one nothing is created', async () => {
    const target = path.join(root, 'NewVault')
    const out = await tool('vault_create').execute({ path: target }, {})
    expect(parseError(out)).toMatch(/confirmation/)
    await expect(fs.access(target)).rejects.toThrow()
    expect(listVaults().vaults.map((v) => v.path)).not.toContain(target)
  })

  it('denied approval leaves nothing behind', async () => {
    const target = path.join(root, 'NewVault')
    const { ctx, requests } = ctxWith('deny')
    const out = await tool('vault_create').execute({ path: target }, ctx)
    expect(parseError(out)).toMatch(/did not approve/)
    expect(requests).toHaveLength(1)
    expect(requests[0].title).toContain(target)
    await expect(fs.access(target)).rejects.toThrow()
  })

  it('allow_once creates and registers the vault without switching, untrusted', async () => {
    const target = path.join(root, 'NewVault')
    const { ctx } = ctxWith('allow_once')
    const out = await tool('vault_create').execute({ path: target }, ctx)
    expect(out).toContain('Created vault "NewVault"')
    expect(out).toContain('stays closed')
    await expect(fs.access(path.join(target, 'flowr.yaml'))).resolves.toBeUndefined()
    await expect(fs.stat(path.join(target, 'notes'))).resolves.toBeTruthy()
    expect(process.env.FLOWR_VAULT).toBe(activeDir)
    const listed = listVaults().vaults.find((v) => v.path === target)
    expect(listed).toBeTruthy()
    expect(listed?.active).toBe(false)
    expect(listed?.agentAccess).toBe('ask')
  })

  it('allow_always also trusts the new vault', async () => {
    const target = path.join(root, 'Trusted')
    const { ctx } = ctxWith('allow_always')
    const out = await tool('vault_create').execute({ path: target }, ctx)
    expect(out).toContain('agent access: allowed')
    expect(listVaults().vaults.find((v) => v.path === target)?.agentAccess).toBe('allow')
    // trusted path: a second call on another path still asks
    const { ctx: ctx2, requests } = ctxWith('allow_once')
    await tool('vault_create').execute({ path: path.join(root, 'Second') }, ctx2)
    expect(requests).toHaveLength(1)
  })

  it('refuses a nested path, an existing vault and a non-empty folder', async () => {
    const nested = path.join(activeDir, 'Inner')
    expect(parseError(await tool('vault_create').execute({ path: nested }, ctxWith('allow_once').ctx))).toMatch(/overlaps/)
    const occupied = path.join(root, 'Occupied')
    await fs.mkdir(occupied)
    await fs.writeFile(path.join(occupied, 'file.txt'), 'x', 'utf8')
    expect(parseError(await tool('vault_create').execute({ path: occupied }, ctxWith('allow_once').ctx))).toMatch(/Cannot create a vault there/)
    expect(parseError(await tool('vault_create').execute({ path: activeDir }, ctxWith('allow_once').ctx))).toMatch(/already a Flowr vault/)
  })
})

describe('vault_add', () => {
  it('adds an existing valid vault after approval, without switching', async () => {
    const other = path.join(root, 'Other')
    await makeVault(other)
    const { ctx, requests } = ctxWith('allow_once')
    const out = await tool('vault_add').execute({ path: other }, ctx)
    expect(out).toContain('Added vault "Other"')
    expect(requests).toHaveLength(1)
    expect(requests[0].title).toContain('Add existing vault')
    expect(listVaults().vaults.some((v) => v.path === other && !v.active)).toBe(true)
    expect(process.env.FLOWR_VAULT).toBe(activeDir)
    // adding again is a no-op without another card
    const second = await tool('vault_add').execute({ path: other }, ctxWith('allow_once').ctx)
    expect(second).toContain('already a Flowr vault')
  })

  it('refuses a broken flowr.yaml without repair, then repairs it with repair: true', async () => {
    const broken = path.join(root, 'Broken')
    await makeVault(broken, 'version: 99\nvault: 3\n')
    await fs.mkdir(path.join(broken, 'notes'), { recursive: true })
    await fs.writeFile(path.join(broken, 'notes', 'keep-me.md'), '# Keep me', 'utf8')

    const refused = await tool('vault_add').execute({ path: broken }, ctxWith('allow_once').ctx)
    expect(parseError(refused)).toMatch(/repair: true/)
    expect(listVaults().vaults.some((v) => v.path === broken)).toBe(false)

    const { ctx, requests } = ctxWith('allow_once')
    const out = await tool('vault_add').execute({ path: broken, repair: true }, ctx)
    expect(requests).toHaveLength(1)
    expect(requests[0].title).toContain('Repair and add vault')
    expect(out).toContain('Added vault "Broken"')
    expect(out).toContain('rewrote flowr.yaml from defaults')
    expect(out).toContain('.flowr/backups/config/')
    expect(listVaults().vaults.some((v) => v.path === broken)).toBe(true)
    // the existing note survived and the config is now readable
    expect(await fs.readFile(path.join(broken, 'notes', 'keep-me.md'), 'utf8')).toBe('# Keep me')
    const yaml = await fs.readFile(path.join(broken, 'flowr.yaml'), 'utf8')
    expect(yaml).toContain('version: 1')
    // broken original was backed up
    const backups = await fs.readdir(path.join(broken, '.flowr', 'backups', 'config'), { recursive: true })
    expect(backups.some((f) => String(f).includes('flowr.yaml.broken'))).toBe(true)
  })

  it('repairs a content folder that has no flowr.yaml yet (notes kept)', async () => {
    const draft = path.join(root, 'Draft')
    await fs.mkdir(path.join(draft, 'notes'), { recursive: true })
    await fs.writeFile(path.join(draft, 'notes', 'idea.md'), '# Idea', 'utf8')
    const { ctx, requests } = ctxWith('allow_always')
    const out = await tool('vault_add').execute({ path: draft, repair: true }, ctx)
    expect(requests).toHaveLength(1)
    expect(out).toContain('created flowr.yaml with defaults')
    expect(out).toContain('agent access: allowed')
    expect(await fs.readFile(path.join(draft, 'notes', 'idea.md'), 'utf8')).toBe('# Idea')
    expect(listVaults().vaults.find((v) => v.path === draft)?.agentAccess).toBe('allow')
  })

  it('refuses a folder overlapping another vault', async () => {
    const nested = path.join(activeDir, 'Nested')
    await fs.mkdir(nested)
    await fs.writeFile(path.join(nested, 'flowr.yaml'), 'version: 1\n', 'utf8')
    const out = await tool('vault_add').execute({ path: nested }, ctxWith('allow_once').ctx)
    expect(parseError(out)).toMatch(/overlaps/)
  })
})

describe('vault_copy', () => {
  async function seedSource(): Promise<string> {
    const src = path.join(root, 'Source')
    await makeVault(src)
    await fs.mkdir(path.join(src, 'notes'), { recursive: true })
    await fs.writeFile(path.join(src, 'notes', 'a.md'), '# A', 'utf8')
    await fs.mkdir(path.join(src, 'memories'), { recursive: true })
    await fs.writeFile(path.join(src, 'memories', 'm.md'), '# M', 'utf8')
    await fs.mkdir(path.join(src, 'chats'), { recursive: true })
    await fs.writeFile(path.join(src, 'chats', 'c1.md'), '# Chat', 'utf8')
    await fs.mkdir(path.join(src, '.flowr', 'cache', 'web'), { recursive: true })
    await fs.writeFile(path.join(src, '.flowr', 'cache', 'web', 'x.json'), '{}', 'utf8')
    await fs.writeFile(path.join(src, '.flowr', 'index.sqlite'), 'x', 'utf8')
    await fs.mkdir(path.join(src, '.flowr', 'state', 'turns'), { recursive: true })
    await fs.writeFile(path.join(src, '.flowr', 'state', 'jobs.json'), '[]', 'utf8')
    await fs.mkdir(path.join(src, '.flowr', 'logs'), { recursive: true })
    await fs.writeFile(path.join(src, '.flowr', 'logs', 'shell.log'), 'x', 'utf8')
    await fs.writeFile(path.join(src, '.flowr', '.env'), 'OPENAI_API_KEY=placeholder', 'utf8')
    await fs.mkdir(path.join(src, '.git'), { recursive: true })
    await fs.writeFile(path.join(src, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8')
    addVault(src)
    return src
  }

  it('clones content and settings, leaving chats, caches, state, logs, index and .git out', async () => {
    const src = await seedSource()
    const dest = path.join(root, 'Clone')
    const { ctx, requests } = ctxWith('allow_once')
    const out = await tool('vault_copy').execute({ from: 'Source', to: dest }, ctx)
    expect(requests).toHaveLength(1)
    expect(requests[0].title).toContain('Copy vault "Source"')
    expect(requests[0].note).toContain('Chats are left out')
    expect(out).toContain('Copied vault "Source"')
    expect(out).toContain('Chats were left out')
    // copied
    expect(await fs.readFile(path.join(dest, 'notes', 'a.md'), 'utf8')).toBe('# A')
    expect(await fs.readFile(path.join(dest, 'memories', 'm.md'), 'utf8')).toBe('# M')
    expect(await fs.readFile(path.join(dest, '.flowr', '.env'), 'utf8')).toContain('OPENAI_API_KEY')
    expect(await fs.readFile(path.join(dest, 'flowr.yaml'), 'utf8')).toContain('version: 1')
    // excluded
    await expect(fs.access(path.join(dest, 'chats'))).rejects.toThrow()
    await expect(fs.access(path.join(dest, '.flowr', 'cache'))).rejects.toThrow()
    await expect(fs.access(path.join(dest, '.flowr', 'logs'))).rejects.toThrow()
    await expect(fs.access(path.join(dest, '.flowr', 'state'))).rejects.toThrow()
    await expect(fs.access(path.join(dest, '.flowr', 'index.sqlite'))).rejects.toThrow()
    await expect(fs.access(path.join(dest, '.git'))).rejects.toThrow()
    // registered, not active; source untouched
    const listed = listVaults().vaults.find((v) => v.path === dest)
    expect(listed).toBeTruthy()
    expect(listed?.active).toBe(false)
    expect(listed?.agentAccess).toBe('ask')
    expect(process.env.FLOWR_VAULT).toBe(activeDir)
    expect(await fs.readFile(path.join(src, 'chats', 'c1.md'), 'utf8')).toBe('# Chat')
  })

  it('includes chats only with chats: true, and trusts the copy on allow_always', async () => {
    const src = await seedSource()
    const dest = path.join(root, 'CloneChats')
    const out = await tool('vault_copy').execute({ from: src, to: dest, chats: true }, ctxWith('allow_always').ctx)
    expect(out).toContain('Chats were included')
    expect(out).toContain('agent access: allowed')
    expect(await fs.readFile(path.join(dest, 'chats', 'c1.md'), 'utf8')).toBe('# Chat')
    expect(listVaults().vaults.find((v) => v.path === dest)?.agentAccess).toBe('allow')
  })

  it('denied approval, unknown source, nested or occupied destination leave nothing behind', async () => {
    await seedSource()
    const denied = path.join(root, 'Denied')
    const out = await tool('vault_copy').execute({ from: 'Source', to: denied }, ctxWith('deny').ctx)
    expect(parseError(out)).toMatch(/did not approve/)
    await expect(fs.access(denied)).rejects.toThrow()
    const nested = path.join(activeDir, 'Inner')
    expect(parseError(await tool('vault_copy').execute({ from: 'Source', to: nested }, ctxWith('allow_once').ctx))).toMatch(/overlaps/)
    expect(parseError(await tool('vault_copy').execute({ from: 'Nope', to: path.join(root, 'X') }, ctxWith('allow_once').ctx))).toMatch(/Unknown source vault/)
    const occupied = path.join(root, 'Occupied')
    await fs.mkdir(occupied)
    await fs.writeFile(path.join(occupied, 'f.txt'), 'x', 'utf8')
    expect(parseError(await tool('vault_copy').execute({ from: 'Source', to: occupied }, ctxWith('allow_once').ctx))).toMatch(/Cannot copy the vault there/)
  })
})

describe('vault_import', () => {
  async function seedLibrary(): Promise<string> {
    const lib = path.join(root, 'Library')
    await fs.mkdir(path.join(lib, 'images'), { recursive: true })
    await fs.writeFile(path.join(lib, 'Welcome.md'), '# Welcome\n\nHello from the library.\n', 'utf8')
    await fs.writeFile(path.join(lib, 'images', 'logo.png'), Buffer.from([1, 2, 3]))
    return lib
  }

  it('creates a new vault from a library after approval and fills it', async () => {
    const lib = await seedLibrary()
    const dest = path.join(root, 'ImportedVault')
    const { ctx, requests } = ctxWith('allow_once')
    const out = await tool('vault_import').execute({ from: lib, to: dest }, ctx)
    expect(requests).toHaveLength(1)
    expect(requests[0].title).toContain('from library "Library"')
    expect(out).toContain('Imported "Library" into new vault "ImportedVault"')
    expect(out).toContain('1 note(s) created')
    expect(out).toContain('1 asset(s) copied')
    expect(await fs.readFile(path.join(dest, 'notes', 'welcome.md'), 'utf8')).toContain('Hello from the library.')
    expect(await fs.readFile(path.join(dest, 'assets', 'images', 'logo.png'))).toEqual(Buffer.from([1, 2, 3]))
    const listed = listVaults().vaults.find((v) => v.path === dest)
    expect(listed && listed.active === false).toBe(true)
    expect(process.env.FLOWR_VAULT).toBe(activeDir)
  })

  it('imports into an existing vault with `vault` (always allow trusts it)', async () => {
    const lib = await seedLibrary()
    const other = path.join(root, 'Other')
    await makeVault(other)
    addVault(other)
    const { ctx } = ctxWith('allow_always')
    const out = await tool('vault_import').execute({ from: lib, vault: 'Other' }, ctx)
    expect(out).toContain('into vault "Other"')
    expect(out).toContain('agent access: allowed')
    expect(await fs.readFile(path.join(other, 'notes', 'welcome.md'), 'utf8')).toContain('Hello from the library.')
    expect(listVaults().vaults.find((v) => v.path === other)?.agentAccess).toBe('allow')
  })

  it('needs an explicit destination, refuses a vault folder as source, and deny leaves nothing', async () => {
    const lib = await seedLibrary()
    expect(parseError(await tool('vault_import').execute({ from: lib }, ctxWith('allow_once').ctx))).toMatch(/`to` = absolute path for a NEW vault, or `vault`/)
    expect(parseError(await tool('vault_import').execute({ from: lib, to: path.join(root, 'A'), vault: 'Other' }, ctxWith('allow_once').ctx))).toMatch(/not both/)
    expect(parseError(await tool('vault_import').execute({ from: activeDir, to: path.join(root, 'B') }, ctxWith('allow_once').ctx))).toMatch(/already a Flowr vault/)
    expect(parseError(await tool('vault_import').execute({ from: lib, to: path.join(root, 'C') }, ctxWith().ctx))).toMatch(/confirmation/)
    const denied = path.join(root, 'D')
    const out = await tool('vault_import').execute({ from: lib, to: denied }, ctxWith('deny').ctx)
    expect(parseError(out)).toMatch(/did not approve/)
    await expect(fs.access(denied)).rejects.toThrow()
  })
})
