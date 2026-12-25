import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { initVault } from '@/lib/vault/repo'
import { closeVaultService } from '@/lib/vault/service'
import { jobLogAbsPath, jobLogRelPath, registerJob, type JobRecord } from '@/lib/agent/jobs'
import { GET, POST } from './route'

let vaultDir: string
let prevVault: string | undefined

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-agent-jobs-'))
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

function seedJob(id: string, status: JobRecord['status'], pid: number): JobRecord {
  const job: JobRecord = {
    id,
    pid,
    command: 'echo dock-test',
    workdir: vaultDir,
    startedAt: new Date().toISOString(),
    ...(status === 'exited' ? { endedAt: new Date().toISOString() } : {}),
    exitCode: status === 'exited' ? 0 : null,
    status,
    logPath: jobLogRelPath(id),
  }
  registerJob(vaultDir, job)
  return job
}

describe('/api/agent/jobs', () => {
  it('lists jobs with their log tail and reconciles a dead running pid to exited', async () => {
    const job = seedJob('job-finished', 'exited', 999_991)
    await fs.mkdir(path.dirname(jobLogAbsPath(vaultDir, job)), { recursive: true })
    await fs.writeFile(jobLogAbsPath(vaultDir, job), 'line one\nline two\nDONE\n', 'utf8')
    // A "running" record whose pid is not alive is reconciled on read.
    seedJob('job-stale', 'running', 999_992)

    const res = await GET()
    expect(res.status).toBe(200)
    const data = (await res.json()) as {
      jobs: Array<{ id: string; status: string; exitCode: number | null; tail: string; command: string }>
    }
    const done = data.jobs.find((j) => j.id === 'job-finished')
    expect(done).toMatchObject({ status: 'exited', exitCode: 0, command: 'echo dock-test' })
    expect(done?.tail).toContain('line one')
    expect(done?.tail).toContain('DONE')
    const stale = data.jobs.find((j) => j.id === 'job-stale')
    expect(stale?.status).toBe('exited')
  })

  it('stops an unknown job cleanly and rejects bad requests', async () => {
    const unknown = await POST(new Request('http://localhost/api/agent/jobs', { method: 'POST', body: JSON.stringify({ id: 'nope', action: 'stop' }) }))
    expect(unknown.status).toBe(200)
    expect(await unknown.json()).toMatchObject({ stopped: false, id: 'nope' })

    const badAction = await POST(new Request('http://localhost/api/agent/jobs', { method: 'POST', body: JSON.stringify({ id: 'nope', action: 'boom' }) }))
    expect(badAction.status).toBe(400)

    const noId = await POST(new Request('http://localhost/api/agent/jobs', { method: 'POST', body: JSON.stringify({ action: 'stop' }) }))
    expect(noId.status).toBe(400)
  })
})
