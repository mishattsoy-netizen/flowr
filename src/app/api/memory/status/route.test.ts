import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { initVault } from '@/lib/vault/repo'
import { closeVaultService } from '@/lib/vault/service'
import { GET } from './route'

let vaultDir: string
let prevVault: string | undefined

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-memory-status-'))
  await initVault(vaultDir)
  prevVault = process.env.FLOWR_VAULT
  process.env.FLOWR_VAULT = vaultDir
})

afterEach(async () => {
  await closeVaultService()
  if (prevVault === undefined) delete process.env.FLOWR_VAULT
  else process.env.FLOWR_VAULT = prevVault
  await fs.rm(vaultDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

interface Breakdown {
  segments: {
    systemAndTools: number
    vaultGuide: number
    instructions: number
    skills: number
    memories: number
    dynamic: number
  }
}

async function getStatus(): Promise<Breakdown> {
  const res = await GET(new Request('http://localhost/api/memory/status?contextWindow=1000000'))
  expect(res.status).toBe(200)
  return (await res.json()) as Breakdown
}

describe('GET /api/memory/status — prompt breakdown', () => {
  it('counts the tool schemas and tool-gated system prompt in System & tools', async () => {
    const { segments } = await getStatus()
    // The tool JSON schemas alone are ~11k tokens with the default preset; the old breakdown only
    // counted the tool-less base prompt (~2.6k) so the segments never added up to the real prompt.
    expect(segments.systemAndTools).toBeGreaterThan(11_000)
    expect(segments.dynamic).toBeGreaterThan(0)
    for (const key of ['vaultGuide', 'instructions', 'skills', 'memories'] as const) {
      expect(segments[key]).toBeGreaterThanOrEqual(0)
    }
  })

  it('adds the vault guide (AGENTS.md) as its own segment sized from the file', async () => {
    const before = await getStatus()
    const guide = 'Vault guide line that is repeated for sizing. '.repeat(4000) // 200k chars, capped at 20k
    await fs.writeFile(path.join(vaultDir, 'AGENTS.md'), guide, 'utf8')
    const after = await getStatus()
    expect(after.segments.vaultGuide).toBeGreaterThan(4000)
    expect(after.segments.vaultGuide).toBeLessThanOrEqual(5000)
    expect(after.segments.systemAndTools).toBe(before.segments.systemAndTools)
  })
})
