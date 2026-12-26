import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { maintenanceTools } from './maintenance'

let vaultDir: string
let repo: VaultRepo
const tool = (name: string) => maintenanceTools(repo).find((t) => t.name === name)!

beforeEach(async () => {
  vaultDir = await fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-maint-tools-'))
  await initVault(vaultDir)
  repo = createRepo(vaultDir, { debounceMs: 5 })
})
afterEach(async () => {
  await repo.close()
  fs.rmSync(vaultDir, { recursive: true, force: true })
})

describe('vault maintenance tools', () => {
  it('audits and reports a healthy vault', async () => {
    const out = await tool('vault_audit').execute({}, {} as never)
    expect(out).toContain('VAULT AUDIT — healthy')
  })

  it('tidies only after approval, archives files and rebuilds the index', async () => {
    fs.writeFileSync(path.join(vaultDir, 'notes', 'empty.md'), '---\ntitle: Empty\n---\n', 'utf8')
    const audit = await tool('vault_audit').execute({}, {} as never)
    expect(audit).toContain('empty_notes')
    expect(audit).toContain('1 item')

    const denied = await tool('vault_tidy').execute({ categories: ['empty_notes'] }, { requestApproval: async () => 'deny' } as never)
    expect(denied).toMatch(/"error"/)
    expect(fs.existsSync(path.join(vaultDir, 'notes', 'empty.md'))).toBe(true)

    const ok = await tool('vault_tidy').execute({ categories: ['empty_notes'] }, { requestApproval: async () => 'allow_once' } as never)
    expect(ok).toContain('Archived 1 item')
    expect(ok).toContain('.flowr/archive/')
    expect(fs.existsSync(path.join(vaultDir, 'notes', 'empty.md'))).toBe(false)
    const again = await tool('vault_audit').execute({}, {} as never)
    expect(again).toContain('Last tidy:')
  })
})
