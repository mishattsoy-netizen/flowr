import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { createVaultWriter } from '@/lib/vault/writer'
import { listBackups, restoreBackup } from '@/lib/vault/backups'
import { readReliabilityState, clearReliabilityKey } from '@/lib/vault/reliabilityState'
import { checkVaultHealth } from '@/lib/health'
import { readTrackedProcesses, trackProcess, cleanupOrphanProcesses } from '@/lib/agent/processRegistry'
import { clearReviewQueue, readReviewQueue, resetReviewAttempts, scheduleMemoryReview } from '@/lib/agent/memoryReview'
import type { VaultService } from '@/lib/vault/service'

const dirs: string[] = []
const repos: VaultRepo[] = []
async function tmpVault(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-rel-'))
  dirs.push(dir)
  await initVault(dir)
  return dir
}
async function makeRepo(dir: string, opts: { debounceMs?: number } = {}): Promise<VaultRepo> {
  const repo = createRepo(dir, { debounceMs: opts.debounceMs ?? 2 })
  repos.push(repo)
  return repo
}
function svc(dir: string, repo: VaultRepo): VaultService {
  return { vaultDir: dir, repo, subscribe: () => () => {}, emit: () => {}, close: async () => {} }
}

afterEach(async () => {
  for (const r of repos.splice(0)) await r.close().catch(() => {})
  for (const d of dirs.splice(0)) await fs.rm(d, { recursive: true, force: true })
})

describe('vault reliability — config recovery, safe mode, health', () => {
  it('invalid flowr.yaml falls back to defaults, snapshots the broken file and reports a repair fix', async () => {
    const dir = await tmpVault()
    await fs.writeFile(path.join(dir, 'flowr.yaml'), 'model: [broken: yaml', 'utf8')
    const repo = await makeRepo(dir)
    const cfg = await repo.getConfig()
    expect(cfg.version).toBe(1)
    const state = readReliabilityState(dir)
    expect(state.configIssue?.message).toBeTruthy()
    expect(state.configIssue?.backup).toContain('.flowr/backups/config/')
    const report = await checkVaultHealth(svc(dir, repo), { probeProvider: false })
    const configCheck = report.checks.find((c) => c.id === 'config')!
    expect(configCheck.status).toBe('warn')
    expect(configCheck.fix).toMatchObject({ id: 'repair_config' })
    // Updating config repairs the file and clears the warning.
    const fixed = await repo.updateConfig({})
    expect(fixed.model.provider).toBeTruthy()
    expect(readReliabilityState(dir).configIssue).toBeUndefined()
    expect((await checkVaultHealth(svc(dir, repo), { probeProvider: false })).checks.find((c) => c.id === 'config')?.status).toBe('ok')
  })

  it('corrupt index is quarantined and rebuilt in safe mode', async () => {
    const dir = await tmpVault()
    const first = await makeRepo(dir)
    expect(first.docCount()).toBeGreaterThanOrEqual(0)
    await first.close()
    repos.pop()
    await fs.writeFile(path.join(dir, '.flowr', 'index.sqlite'), 'not a sqlite database at all', 'utf8')
    for (const f of ['index.sqlite-wal', 'index.sqlite-shm']) await fs.rm(path.join(dir, '.flowr', f), { force: true })
    const repo = await makeRepo(dir)
    expect(repo.docCount()).toBeGreaterThanOrEqual(0)
    const files = await fs.readdir(path.join(dir, '.flowr'))
    expect(files.some((f) => f.startsWith('index.sqlite.corrupt-'))).toBe(true)
    expect(readReliabilityState(dir).safeMode?.reason).toBeTruthy()
    const report = await checkVaultHealth(svc(dir, repo), { probeProvider: false })
    expect(report.safeMode).toBe(true)
    expect(report.checks.find((c) => c.id === 'index')).toMatchObject({ status: 'warn', fix: { id: 'rebuild_index' } })
    clearReliabilityKey(dir, 'safeMode')
  })
})

describe('vault reliability — backups and snapshots', () => {
  it('writer snapshots a file before deleting it and restoreBackup brings it back', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-bak-'))
    dirs.push(dir)
    const writer = createVaultWriter(dir, { debounceMs: 1 })
    await writer.write('notes/idea.md', 'original idea')
    await writer.remove('notes/idea.md')
    await writer.close()
    expect(await fs.readdir(path.join(dir, 'notes')).catch(() => [])).not.toContain('idea.md')
    const backups = await listBackups(dir)
    const deleted = backups.find((b) => b.category === 'deleted' && b.target === 'notes/idea.md')
    expect(deleted).toBeTruthy()
    const restored = await restoreBackup(dir, deleted!.id)
    expect(restored.restored).toBe('notes/idea.md')
    expect(await fs.readFile(path.join(dir, 'notes/idea.md'), 'utf8')).toBe('original idea')
  })

  it('writer snapshots flowr.yaml before overwriting config', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-cfg-'))
    dirs.push(dir)
    const writer = createVaultWriter(dir, { debounceMs: 1 })
    await writer.write('flowr.yaml', 'version: 1\n')
    await writer.write('flowr.yaml', 'version: 1\n# changed\n')
    await writer.close()
    const backups = await listBackups(dir)
    expect(backups.some((b) => b.category === 'config' && b.target === 'flowr.yaml')).toBe(true)
  })
})

describe('vault reliability — orphan shell processes and memory queue', () => {
  it('tracks child pids, detects orphans and kills/clears them', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-proc-'))
    dirs.push(dir)
    trackProcess(dir, { pid: 111, command: 'sleep 99', startedAt: new Date().toISOString() })
    trackProcess(dir, { pid: 222, command: 'echo old', startedAt: new Date().toISOString() })
    expect(readTrackedProcesses(dir)).toHaveLength(2)
    const result = cleanupOrphanProcesses(dir, {
      kill: true,
      alive: (pid) => pid === 111,
      killPid: () => true,
    })
    expect(result.alive).toEqual([111])
    expect(result.killed).toEqual([111])
    expect(readTrackedProcesses(dir)).toEqual([])
  })

  it('failed review jobs stay retryable until reset/clear is requested', async () => {
    const dir = await tmpVault()
    const repo = await makeRepo(dir)
    const deps = {
      createModel: () => ({
        label: 'fake',
        async chat() {
          throw new Error('review model down')
        },
      }),
      readEnv: () => ({}),
      now: () => new Date('2026-12-21T10:00:00.000Z'),
    }
    await scheduleMemoryReview({
      repo,
      vaultDir: dir,
      chatId: 'k_1',
      userText: 'Remember that I like tea',
      assistantText: 'Noted.',
      cfg: await repo.getConfig(),
      ...deps,
    })
    for (let i = 0; i < 30; i++) {
      if ((await readReviewQueue(dir)).jobs[0]?.attempts) break
      await new Promise((r) => setTimeout(r, 20))
    }
    expect((await readReviewQueue(dir)).jobs[0]).toMatchObject({ attempts: 1, lastError: 'review model down' })
    await resetReviewAttempts(dir)
    expect((await readReviewQueue(dir)).jobs[0].attempts).toBeUndefined()
    await clearReviewQueue(dir)
    expect((await readReviewQueue(dir)).jobs).toEqual([])
  })
})
