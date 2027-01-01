import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { closeVaultService } from '@/lib/vault/service'
import { initVault } from '@/lib/vault/repo'
import * as route from './route'

let vaultDir: string
let prevVault: string | undefined

const call = (ref: string) =>
  route.GET(new Request(`http://localhost/api/ai/chat/tool-detail?ref=${encodeURIComponent(ref)}`))

beforeEach(async () => {
  prevVault = process.env.FLOWR_VAULT
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-tool-detail-'))
  process.env.FLOWR_VAULT = vaultDir
  await initVault(vaultDir)
})

afterEach(async () => {
  await closeVaultService()
  await fs.rm(vaultDir, { recursive: true, force: true })
  if (prevVault === undefined) delete process.env.FLOWR_VAULT
  else process.env.FLOWR_VAULT = prevVault
})

describe('GET /api/ai/chat/tool-detail', () => {
  it('returns the full output behind a tool-details ref', async () => {
    const rel = '.flowr/cache/tool-details/k_abc/1234-0.txt'
    await fs.mkdir(path.join(vaultDir, '.flowr/cache/tool-details/k_abc'), { recursive: true })
    await fs.writeFile(path.join(vaultDir, rel), 'FULL OUTPUT', 'utf8')
    const res = await call(rel)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ detail: 'FULL OUTPUT' })
  })

  it('rejects missing, traversal or foreign refs', async () => {
    expect((await call('')).status).toBe(400)
    expect((await call('.flowr/cache/tool-details/../index.sqlite')).status).toBe(400)
    expect((await call('notes/a.md')).status).toBe(400)
    expect((await call('.flowr/cache/tool-details/k_x/missing.txt')).status).toBe(404)
  })
})
