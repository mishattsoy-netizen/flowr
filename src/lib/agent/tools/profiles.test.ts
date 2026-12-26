import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { closeVaultService } from '@/lib/vault/service'
import { initVault } from '@/lib/vault/repo'
import { profileTools } from './profiles'

let vaultDir: string
let prevVault: string | undefined

type Tool = ReturnType<typeof profileTools>[number]
const tool = (tools: Tool[], name: string) => {
  const t = tools.find((x) => x.name === name)
  if (!t) throw new Error(`missing tool ${name}`)
  return t
}

beforeEach(async () => {
  prevVault = process.env.FLOWR_VAULT
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-profiles-tools-'))
  process.env.FLOWR_VAULT = vaultDir
  await initVault(vaultDir)
})

afterEach(async () => {
  await closeVaultService()
  await fs.rm(vaultDir, { recursive: true, force: true })
  if (prevVault === undefined) delete process.env.FLOWR_VAULT
  else process.env.FLOWR_VAULT = prevVault
})

describe('profile tools', () => {
  it('creates, lists, reads, updates and archives a profile through the agent tools', async () => {
    const tools = profileTools({ vaultDir } as never)
    expect(tools.map((t) => t.name).sort()).toEqual([
      'archive_profile',
      'create_profile',
      'list_profiles',
      'read_profile',
      'update_profile',
    ])
    expect(await tool(tools, 'list_profiles').execute({}, {} as never)).toContain('No profiles exist yet')

    const created = await tool(tools, 'create_profile').execute(
      { name: 'Flowr Local', description: 'Vault app', body: '## Snapshot\nLocal-first app.' },
      {} as never,
    )
    expect(created).toContain('profiles/flowr-local/PROFILE.md')
    expect(await tool(tools, 'list_profiles').execute({}, {} as never)).toContain('flowr-local')

    const read = await tool(tools, 'read_profile').execute({ name: 'flowr-local' }, {} as never)
    expect(read).toContain('Local-first app.')

    const updated = await tool(tools, 'update_profile').execute(
      { name: 'flowr-local', body: '## Snapshot\nLocal-first app.\n## Next steps\nShip profiles.' },
      {} as never,
    )
    expect(updated).toContain('Updated profile')

    const archived = await tool(tools, 'archive_profile').execute({ name: 'flowr-local' }, {} as never)
    expect(archived).toContain('Archived profile')
    expect(await tool(tools, 'list_profiles').execute({}, {} as never)).toContain('Archived:')
    const restored = await tool(tools, 'archive_profile').execute({ name: 'flowr-local', restore: true }, {} as never)
    expect(restored).toContain('Restored profile')
  })

  it('reports an error for unknown profiles', async () => {
    const tools = profileTools({ vaultDir } as never)
    expect(await tool(tools, 'read_profile').execute({ name: 'nope' }, {} as never)).toMatch(/"error"/)
    expect(await tool(tools, 'update_profile').execute({ name: 'nope', body: 'x' }, {} as never)).toMatch(/"error"/)
  })
})
