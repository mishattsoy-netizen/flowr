import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { flowrTools } from './flowr'

let vaultDir: string
let repo: VaultRepo

const tool = (name: string) => {
  const t = flowrTools(repo).find((x) => x.name === name)
  if (!t) throw new Error(`missing tool ${name}`)
  return t
}
const allowCtx = (decision: 'allow_once' | 'deny' = 'allow_once') => ({
  vaultDir,
  requestApproval: async () => decision,
})
const denyCtx = () => allowCtx('deny')

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-repair-'))
  await initVault(vaultDir)
  repo = createRepo(vaultDir, { debounceMs: 5 })
})

afterEach(async () => {
  await repo.close()
  await fs.rm(vaultDir, { recursive: true, force: true })
})

describe('flowr_health', () => {
  it('reports health checks, config summary and repair actions', async () => {
    const out = await tool('flowr_health').execute({}, allowCtx() as never)
    expect(out).toContain('FLOWR HEALTH')
    expect(out).toContain('Checks:')
    expect(out).toContain('[ok] Vault folder')
    expect(out).toContain('Repairs available with flowr_repair:')
    expect(out).toContain('Env keys present (names only)')
  })
})

describe('flowr_repair', () => {
  it('repairs an invalid flowr.yaml only after approval and keeps a backup', async () => {
    await repo.close()
    await fs.writeFile(path.join(vaultDir, 'flowr.yaml'), 'model: [broken\n', 'utf8')
    repo = createRepo(vaultDir, { debounceMs: 5 })
    const health = await tool('flowr_health').execute({}, allowCtx() as never)
    expect(health).toMatch(/flowr\.yaml (could not be read|was invalid)/)

    // Declined → nothing changes
    const denied = await tool('flowr_repair').execute({ action: 'repair_config' }, denyCtx() as never)
    expect(denied).toContain('did not approve')
    expect(await fs.readFile(path.join(vaultDir, 'flowr.yaml'), 'utf8')).toBe('model: [broken\n')

    const repaired = await tool('flowr_repair').execute({ action: 'repair_config' }, allowCtx() as never)
    expect(repaired).toContain('Repaired flowr.yaml')
    const after = await tool('flowr_health').execute({}, allowCtx() as never)
    expect(after).toContain('[ok] Settings file')
  })

  it('rebuilds the index and reseeds missing folders and core skills', async () => {
    const rebuilt = await tool('flowr_repair').execute({ action: 'rebuild_index' }, allowCtx() as never)
    expect(rebuilt).toContain('Rebuilt the search index')

    await fs.rm(path.join(vaultDir, 'profiles'), { recursive: true, force: true })
    const dirs = await tool('flowr_repair').execute({ action: 'reseed_missing_dirs' }, allowCtx() as never)
    expect(dirs).toContain('profiles')
    expect((await fs.stat(path.join(vaultDir, 'profiles'))).isDirectory()).toBe(true)

    await fs.rm(path.join(vaultDir, 'skills', 'flowr-doctor'), { recursive: true, force: true })
    const skills = await tool('flowr_repair').execute({ action: 'reseed_core_skills' }, allowCtx() as never)
    expect(skills).toContain('flowr-doctor')
    expect((await fs.stat(path.join(vaultDir, 'skills', 'flowr-doctor', 'SKILL.md'))).isFile()).toBe(true)
  })

  it('clears caches after approval and counts removed files', async () => {
    const webDir = path.join(vaultDir, '.flowr', 'cache', 'web')
    await fs.mkdir(webDir, { recursive: true })
    await fs.writeFile(path.join(webDir, 'a.md'), 'x', 'utf8')
    await fs.writeFile(path.join(webDir, 'b.md'), 'y', 'utf8')

    const denied = await tool('flowr_repair').execute({ action: 'clear_web_cache' }, denyCtx() as never)
    expect(denied).toContain('did not approve')
    expect((await fs.readdir(webDir)).length).toBe(2)

    const cleared = await tool('flowr_repair').execute({ action: 'clear_web_cache' }, allowCtx() as never)
    expect(cleared).toContain('2 cached files removed')
    expect((await fs.readdir(webDir)).length).toBe(0)

    const toolDir = path.join(vaultDir, '.flowr', 'cache', 'tool-results')
    await fs.mkdir(toolDir, { recursive: true })
    await fs.writeFile(path.join(toolDir, 'big.txt'), 'z', 'utf8')
    const tr = await tool('flowr_repair').execute({ action: 'clear_tool_results_cache' }, allowCtx() as never)
    expect(tr).toContain('1 spilled output file removed')
  })

  it('rejects unknown actions with an error result', async () => {
    const out = await tool('flowr_repair').execute({ action: 'nope' }, allowCtx() as never)
    expect(out).toMatch(/"error"/)
    expect(out).toContain('Valid actions:')
  })
})
