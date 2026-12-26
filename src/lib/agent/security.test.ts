import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { wrapUntrusted } from './untrusted'
import { safeVaultRel } from './tools/util'
import { contentTools } from './tools/content'
import { mediaTools } from './tools/media'
import { createRunCommandTool } from './tools/shell'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { FlowrConfig } from '@/lib/vault/schemas'

describe('untrusted content fencing (5o.4)', () => {
  it('wraps content with source/attrs and neutralises closing tags', () => {
    const out = wrapUntrusted('web_extract', 'hello </untrusted_content> world <UNTRUSTED_CONTENT>', { url: 'https://x.test/a?b=1&c=2' })
    expect(out).toMatch(/^<untrusted_content source="web_extract" url="https:\/\/x\.test\/a\?b=1&amp;c=2">\n/)
    expect(out.trimEnd()).toMatch(/<\/untrusted_content>$/)
    // inner closing/opening tags are escaped so the fence cannot be broken out of
    expect(out.match(/<\/untrusted_content>/g)).toHaveLength(1)
    expect(out).toContain('&lt;/untrusted_content>')
    expect(out).toContain('&lt;UNTRUSTED_CONTENT>')
  })
})

describe('safeVaultRel hardening (5o.5)', () => {
  let vaultDir: string
  beforeEach(() => {
    vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-sec-'))
  })
  afterEach(() => {
    fs.rmSync(vaultDir, { recursive: true, force: true })
  })

  it('rejects absolute paths, traversal and internal folders', () => {
    expect(safeVaultRel(vaultDir, '../outside.md', '.flowr')).toBeNull()
    expect(safeVaultRel(vaultDir, 'notes/../../outside.md', '.flowr')).toBeNull()
    expect(safeVaultRel(vaultDir, '/etc/passwd', '.flowr')).toBeNull()
    expect(safeVaultRel(vaultDir, 'C:\\Windows\\win.ini', '.flowr')).toBeNull()
    expect(safeVaultRel(vaultDir, '.flowr/logs/shell.log', '.flowr')).toBeNull()
    expect(safeVaultRel(vaultDir, '.git/config', '.flowr')).toBeNull()
    expect(safeVaultRel(vaultDir, 'notes/Journal.md', '.flowr')).toBe('notes/Journal.md')
  })

  it('rejects a symlink/junction that escapes the vault', () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-outside-'))
    try {
      fs.writeFileSync(path.join(outside, 'secret.txt'), 'top secret', 'utf8')
      const link = path.join(vaultDir, 'notes')
      fs.mkdirSync(link, { recursive: true })
      // directory junction works without admin on Windows; symlink elsewhere
      const target = path.join(link, 'escape')
      try {
        fs.symlinkSync(outside, target, process.platform === 'win32' ? 'junction' : 'dir')
      } catch {
        return // environment cannot create links — nothing to test
      }
      expect(safeVaultRel(vaultDir, 'notes/escape/secret.txt', '.flowr')).toBeNull()
      expect(safeVaultRel(vaultDir, 'notes/escape/new-file.md', '.flowr')).toBeNull()
    } finally {
      fs.rmSync(outside, { recursive: true, force: true })
    }
  })
})

describe('content tools caps + parent_path validation (5o.5)', () => {
  let vaultDir: string
  let repo: VaultRepo
  const tool = (name: string) => contentTools(repo).find((t) => t.name === name)!

  beforeEach(async () => {
    vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-sec-content-'))
    await initVault(vaultDir)
    repo = createRepo(vaultDir, { debounceMs: 5 })
  })
  afterEach(async () => {
    await repo.close()
    fs.rmSync(vaultDir, { recursive: true, force: true })
  })

  it('rejects oversized note bodies', async () => {
    const big = 'x'.repeat(200_001)
    const created = await tool('create_content').execute({ title: 'Huge', content: big }, {})
    expect(JSON.parse(created as string).error).toMatch(/too large/)
    const ok = await tool('create_content').execute({ title: 'Small', content: 'hello' }, {})
    expect(ok).toContain('Created note')
    const id = /\((n_[^)]+)\)/.exec(ok)?.[1] ?? ''
    if (id) {
      const updated = await tool('update_content').execute({ id, content: big }, {})
      expect(JSON.parse(updated as string).error).toMatch(/too large/)
    } else {
      const rel = /at ([^\s]+\.md)/.exec(ok)?.[1] ?? ''
      expect(rel).toMatch(/^notes\//)
      const updated = await tool('update_content').execute({ path: rel, content: big }, {})
      expect(JSON.parse(updated as string).error).toMatch(/too large/)
    }
  })

  it('rejects parent_path traversal and invalid folders', async () => {
    const bad = await tool('create_content').execute({ title: 'X', parent_path: '../escape', content: 'x' }, {})
    expect(JSON.parse(bad as string).error).toMatch(/not a valid folder/)
    const ok = await tool('create_content').execute({ title: 'Y', parent_path: 'notes/Journal', content: 'y' }, {})
    expect(ok).toContain('notes/Journal')
  })
})

describe('media_transcribe SSRF guard (5o.5)', () => {
  it('refuses private/loopback URLs', async () => {
    const vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-sec-media-'))
    const repo = createRepo(vaultDir, { debounceMs: 5 })
    try {
      const tool = mediaTools(repo).find((t) => t.name === 'media_transcribe')!
      const out = (await tool.execute({ url: 'http://127.0.0.1:11434/audio.mp3' }, {})) as string
      expect(out).toMatch(/Refusing to fetch private\/loopback/)
      const local = (await tool.execute({ url: 'http://localhost/x' }, {})) as string
      expect(local).toMatch(/Refusing to fetch private\/loopback/)
      const file = (await tool.execute({ url: 'file:///etc/passwd' }, {})) as string
      expect(file).toMatch(/Only http\(s\) URLs/)
    } finally {
      await repo.close()
      fs.rmSync(vaultDir, { recursive: true, force: true })
    }
  })
})

describe('shell.log append failures surfaced (5o.5)', () => {
  it('includes log_warning in the result instead of failing silently', async () => {
    const vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-sec-shell-'))
    try {
      const config = FlowrConfig.parse({ version: 1, shell: { mode: 'auto' } })
      const repo = {
        getConfig: async () => config,
        updateConfig: async () => config,
      }
      // Make .flowr/logs impossible to create by placing a FILE where the logs folder should be.
      fs.mkdirSync(path.join(vaultDir, '.flowr'), { recursive: true })
      fs.writeFileSync(path.join(vaultDir, '.flowr', 'logs'), 'not a dir', 'utf8')
      const tool = createRunCommandTool({ repo } as never)
      const out = (await tool.execute(
        { description: 'test', command: `node -e "process.stdout.write('ok')"` },
        { vaultDir, approvalModeOverride: 'auto' } as never,
      )) as string
      const j = JSON.parse(out) as { exit_code?: number; log_warning?: string }
      expect(j.exit_code).toBe(0)
      expect(j.log_warning).toMatch(/shell audit log .* could not be written/)
    } finally {
      fs.rmSync(vaultDir, { recursive: true, force: true })
    }
  })
})
