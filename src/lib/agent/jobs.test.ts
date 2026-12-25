import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcess } from 'node:child_process'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  MAX_FINISHED_JOBS,
  getJob,
  jobLogAbsPath,
  jobLogRelPath,
  jobsStatePath,
  listJobs,
  markJobExited,
  readJobs,
  registerJob,
  startBackgroundJob,
  stopJob,
  type JobRecord,
} from './jobs'
import { readTrackedProcesses, trackProcess } from './processRegistry'

async function waitFor<T>(fn: () => T | Promise<T>, ok: (v: T) => boolean, attempts = 100, delayMs = 50): Promise<T> {
  let last = await fn()
  for (let i = 0; i < attempts && !ok(last); i++) {
    await new Promise((r) => setTimeout(r, delayMs))
    last = await fn()
  }
  return last
}

function makeJob(id: string, overrides: Partial<JobRecord> = {}): JobRecord {
  return {
    id,
    pid: 1000,
    command: `echo ${id}`,
    workdir: '/vault',
    startedAt: '2026-01-01T00:00:00.000Z',
    exitCode: null,
    status: 'running',
    logPath: jobLogRelPath(id),
    ...overrides,
  }
}

interface FakeChild extends ChildProcess {
  stdout: PassThrough
  stderr: PassThrough
}

function makeFakeChild(pid = 424242): FakeChild {
  const child = new EventEmitter() as unknown as FakeChild
  Object.assign(child, { pid, stdout: new PassThrough(), stderr: new PassThrough() })
  return child
}

const node = (js: string) => `node -e "${js.replace(/"/g, '\\"')}"`

describe('background job registry', () => {
  let vaultDir: string
  beforeEach(async () => {
    vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-jobs-'))
  })
  afterEach(async () => {
    await fs.rm(vaultDir, { recursive: true, force: true })
  })

  it('registerJob persists to .flowr/state/jobs.json and listJobs returns running first, then newest', () => {
    registerJob(vaultDir, makeJob('old', { status: 'exited', exitCode: 0, startedAt: '2026-01-01T00:00:00.000Z' }))
    registerJob(vaultDir, makeJob('new', { status: 'stopped', startedAt: '2026-01-03T00:00:00.000Z' }))
    registerJob(vaultDir, makeJob('live', { status: 'running', pid: 777, startedAt: '2026-01-02T00:00:00.000Z' }))
    expect(fsSync.existsSync(jobsStatePath(vaultDir))).toBe(true)
    expect(jobsStatePath(vaultDir)).toBe(path.join(vaultDir, '.flowr', 'state', 'jobs.json'))

    const listed = listJobs(vaultDir, { alive: () => true })
    expect(listed.map((j) => j.id)).toEqual(['live', 'new', 'old'])
    expect(getJob(vaultDir, 'new', { alive: () => true })?.status).toBe('stopped')
    expect(getJob(vaultDir, 'missing', { alive: () => true })).toBeUndefined()
  })

  it('listJobs reconciles stale running records whose pid is dead (exited, exitCode null, endedAt set, untracked)', () => {
    registerJob(vaultDir, makeJob('dead', { pid: 9999 }))
    trackProcess(vaultDir, { pid: 9999, command: 'echo dead', startedAt: '2026-01-01T00:00:00.000Z' })
    const now = Date.UTC(2026, 5, 1, 12, 0, 0)
    const listed = listJobs(vaultDir, { alive: () => false, now: () => now })
    expect(listed[0]).toMatchObject({ id: 'dead', status: 'exited', exitCode: null, endedAt: new Date(now).toISOString() })
    expect(readJobs(vaultDir)[0].status).toBe('exited')
    expect(readTrackedProcesses(vaultDir)).toHaveLength(0)
    // a live pid stays running
    registerJob(vaultDir, makeJob('alive', { pid: 8888 }))
    expect(listJobs(vaultDir, { alive: () => true }).find((j) => j.id === 'alive')?.status).toBe('running')
  })

  it('markJobExited sets exit code + endedAt for running jobs and preserves stopped/killed status', () => {
    registerJob(vaultDir, makeJob('a'))
    const exited = markJobExited(vaultDir, 'a', 0)
    expect(exited).toMatchObject({ status: 'exited', exitCode: 0 })
    expect(typeof exited?.endedAt).toBe('string')

    registerJob(vaultDir, makeJob('b'))
    stopJob(vaultDir, 'b', { alive: () => true, killPid: () => true })
    const after = markJobExited(vaultDir, 'b', 1)
    expect(after).toMatchObject({ status: 'stopped', exitCode: 1 })
    expect(markJobExited(vaultDir, 'nope', 0)).toBeUndefined()
  })

  it('stopJob kills the tree, marks stopped, and reports unknown / not-running jobs', () => {
    registerJob(vaultDir, makeJob('run', { pid: 5555 }))
    let killedPid = -1
    const stopped = stopJob(vaultDir, 'run', {
      alive: () => true,
      killPid: (pid) => {
        killedPid = pid
        return true
      },
    })
    expect(stopped.ok).toBe(true)
    expect(killedPid).toBe(5555)
    expect(stopped.job).toMatchObject({ id: 'run', status: 'stopped' })
    expect(typeof stopped.job?.endedAt).toBe('string')
    expect(readJobs(vaultDir).find((j) => j.id === 'run')?.status).toBe('stopped')

    const again = stopJob(vaultDir, 'run', { alive: () => true, killPid: () => true })
    expect(again).toMatchObject({ ok: false, error: 'not running' })
    expect(stopJob(vaultDir, 'ghost')).toMatchObject({ ok: false, error: 'unknown job' })

    // Running record whose pid is already gone → not running, becomes exited.
    registerJob(vaultDir, makeJob('stale', { pid: 6666 }))
    expect(stopJob(vaultDir, 'stale', { alive: () => false })).toMatchObject({ ok: false, error: 'not running' })
    expect(readJobs(vaultDir).find((j) => j.id === 'stale')).toMatchObject({ status: 'exited', exitCode: null })

    // A kill that fails while the pid is still alive → error, still running.
    registerJob(vaultDir, makeJob('stuck', { pid: 7777 }))
    expect(stopJob(vaultDir, 'stuck', { alive: () => true, killPid: () => false })).toMatchObject({
      ok: false,
      error: 'could not stop the process',
    })
    expect(readJobs(vaultDir).find((j) => j.id === 'stuck')?.status).toBe('running')
  })

  it('caps finished jobs to the last 20 while keeping every running job', () => {
    for (let i = 0; i < MAX_FINISHED_JOBS + 5; i++) {
      registerJob(vaultDir, makeJob(`done-${i}`, { status: 'exited', exitCode: 0, startedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() }))
    }
    registerJob(vaultDir, makeJob('live', { status: 'running' }))
    const stored = readJobs(vaultDir)
    expect(stored.filter((j) => j.status === 'running')).toHaveLength(1)
    expect(stored.filter((j) => j.status !== 'running')).toHaveLength(MAX_FINISHED_JOBS)
    const ids = stored.map((j) => j.id)
    expect(ids).toContain('live')
    expect(ids).toContain(`done-${MAX_FINISHED_JOBS + 4}`)
    expect(ids).not.toContain('done-0')
  })

  it('startBackgroundJob pipes stdout+stderr to the log, tracks then untracks the pid and records exit', async () => {
    const id = 'fake-job-1'
    const child = makeFakeChild(424242)
    const exits: JobRecord[] = []
    const res = startBackgroundJob(vaultDir, {
      id,
      command: 'echo fake',
      cwd: vaultDir,
      chatId: 'chat-1',
      spawnChild: () => child,
      onExit: (job) => exits.push(job),
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.job).toMatchObject({ id, pid: 424242, status: 'running', command: 'echo fake', workdir: vaultDir, chatId: 'chat-1', exitCode: null })
    expect(res.job.logPath).toBe(`.flowr/logs/jobs/${id}.log`)
    expect(jobLogAbsPath(vaultDir, res.job)).toBe(path.join(vaultDir, '.flowr', 'logs', 'jobs', `${id}.log`))
    expect(readTrackedProcesses(vaultDir).some((p) => p.pid === 424242)).toBe(true)
    expect(getJob(vaultDir, id, { alive: () => true })?.status).toBe('running')

    child.stdout.write('fake-out-')
    child.stderr.write('fake-err')
    child.emit('close', 0)

    const final = await waitFor(() => readJobs(vaultDir).find((j) => j.id === id), (j) => !!j && j.status === 'exited')
    expect(final).toMatchObject({ status: 'exited', exitCode: 0 })
    expect(typeof final?.endedAt).toBe('string')
    expect(readTrackedProcesses(vaultDir).some((p) => p.pid === 424242)).toBe(false)
    const log = await waitFor(
      () => fs.readFile(path.join(vaultDir, '.flowr', 'logs', 'jobs', `${id}.log`), 'utf8'),
      (t) => t.includes('fake-out-') && t.includes('fake-err'),
    )
    expect(log).toContain('fake-out-')
    expect(log).toContain('fake-err')
    expect(exits).toHaveLength(1)
    expect(exits[0]).toMatchObject({ id, status: 'exited', exitCode: 0 })
  })

  it('stopJob kills the live child and a later close event keeps the stopped status', async () => {
    const id = 'fake-job-2'
    const child = makeFakeChild(424243)
    startBackgroundJob(vaultDir, { id, command: 'sleep', cwd: vaultDir, spawnChild: () => child })
    let killed = -1
    const res = stopJob(vaultDir, id, {
      alive: () => true,
      killPid: (pid) => {
        killed = pid
        return true
      },
    })
    expect(res.ok).toBe(true)
    expect(killed).toBe(424243)
    child.emit('close', null)
    await new Promise((r) => setTimeout(r, 50))
    expect(readJobs(vaultDir).find((j) => j.id === id)).toMatchObject({ status: 'stopped' })
  })

  it('startBackgroundJob reports a clear error when the log directory cannot be created', async () => {
    const file = path.join(vaultDir, 'not-a-dir')
    await fs.writeFile(file, 'x', 'utf8')
    const res = startBackgroundJob(file, { command: 'echo nope', cwd: vaultDir })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/log file/i)
  })

  it('runs a real background command and records its exit code', async () => {
    const res = startBackgroundJob(vaultDir, { command: node("process.stdout.write('real-bg')"), cwd: vaultDir })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const job = await waitFor(() => listJobs(vaultDir).find((j) => j.id === res.job.id), (j) => !!j && j.exitCode !== null)
    expect(job?.status).toBe('exited')
    expect(job?.exitCode).toBe(0)
    const log = await waitFor(
      () => fs.readFile(path.join(vaultDir, '.flowr', 'logs', 'jobs', `${res.job.id}.log`), 'utf8'),
      (t) => t.includes('real-bg'),
    )
    expect(log).toContain('real-bg')
    expect(readTrackedProcesses(vaultDir)).toHaveLength(0)
  }, 15_000)
})
