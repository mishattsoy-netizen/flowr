import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  commandServesPort,
  jobsForPort,
  jobLogTail,
  parseLocalUrl,
  probeUrl,
  readRememberedServers,
  rememberServer,
} from './status'
import { jobLogRelPath, type JobRecord } from '@/lib/agent/jobs'

let vaultDir: string
beforeEach(() => {
  vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-servers-'))
})
afterEach(() => {
  fs.rmSync(vaultDir, { recursive: true, force: true })
})

describe('parseLocalUrl', () => {
  it('accepts localhost, loopback, LAN and .local hosts', () => {
    expect(parseLocalUrl('http://localhost:5173/app')).toEqual({ host: 'localhost', port: 5173, origin: 'http://localhost:5173' })
    expect(parseLocalUrl('http://127.0.0.1:3200/')).toMatchObject({ port: 3200 })
    expect(parseLocalUrl('http://192.168.1.40:8080')).toMatchObject({ port: 8080 })
    expect(parseLocalUrl('https://my-mac.local/')).toMatchObject({ port: 443 })
    expect(parseLocalUrl('http://localhost/')).toMatchObject({ port: 80 })
  })

  it('rejects public hosts and non-http schemes', () => {
    expect(parseLocalUrl('https://example.com/app')).toBeNull()
    expect(parseLocalUrl('file:///C:/x.html')).toBeNull()
    expect(parseLocalUrl('not a url')).toBeNull()
  })
})

describe('commandServesPort', () => {
  it('matches explicit port flags in dev-server commands', () => {
    expect(commandServesPort('npm run dev -- --port 5173', 5173)).toBe(true)
    expect(commandServesPort('vite --port=5173', 5173)).toBe(true)
    expect(commandServesPort('serve -p 4321 dist', 4321)).toBe(true)
    expect(commandServesPort('python -m http.server 8000', 8000)).toBe(true)
    expect(commandServesPort('next dev -p 3001', 3001)).toBe(true)
    expect(commandServesPort('PORT=4000 node server.js', 4000)).toBe(true)
  })

  it('uses framework defaults only when no explicit port is given', () => {
    expect(commandServesPort('vite', 5173)).toBe(true)
    expect(commandServesPort('vite --host', 5173)).toBe(true)
    expect(commandServesPort('next dev', 3000)).toBe(true)
    expect(commandServesPort('vite --port 6000', 5173)).toBe(false)
    expect(commandServesPort('next dev -p 3001', 3000)).toBe(false)
    expect(commandServesPort('echo hello', 5173)).toBe(false)
  })

  it('does not match another port that shares a prefix', () => {
    expect(commandServesPort('vite --port 51730', 5173)).toBe(false)
  })
})

function job(partial: Partial<JobRecord>): JobRecord {
  return {
    id: 'j1',
    pid: 123,
    command: 'vite',
    workdir: vaultDir,
    startedAt: new Date().toISOString(),
    exitCode: null,
    status: 'running',
    logPath: jobLogRelPath('j1'),
    ...partial,
  }
}

describe('jobsForPort', () => {
  it('returns only the jobs whose command serves the port', () => {
    const jobs = [
      job({ id: 'a', command: 'npm run dev -- --port 5173' }),
      job({ id: 'b', command: 'next dev -p 3000' }),
      job({ id: 'c', command: 'node scripts/build.js' }),
    ]
    expect(jobsForPort(jobs, 5173).map((j) => j.id)).toEqual(['a'])
    expect(jobsForPort(jobs, 3000).map((j) => j.id)).toEqual(['b'])
    expect(jobsForPort(jobs, 9999)).toEqual([])
  })
})

describe('remembered servers', () => {
  it('round-trips commands per port in .flowr/state/servers.json', () => {
    expect(readRememberedServers(vaultDir)).toEqual({})
    rememberServer(vaultDir, 5173, { command: 'npm run dev -- --port 5173', workdir: 'C:/proj' })
    rememberServer(vaultDir, 8000, { command: 'python -m http.server 8000', workdir: 'C:/site' })
    const all = readRememberedServers(vaultDir)
    expect(all['5173'].command).toBe('npm run dev -- --port 5173')
    expect(all['8000'].workdir).toBe('C:/site')
    expect(fs.existsSync(path.join(vaultDir, '.flowr', 'state', 'servers.json'))).toBe(true)
  })
})

describe('jobLogTail', () => {
  it('returns the last lines of a job log', () => {
    const j = job({ id: 'log1', logPath: jobLogRelPath('log1') })
    const abs = path.join(vaultDir, '.flowr', 'logs', 'jobs', 'log1.log')
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, Array.from({ length: 60 }, (_, i) => `line ${i + 1}`).join('\n'))
    const tail = jobLogTail(vaultDir, j, 5)
    expect(tail.split('\n')).toEqual(['line 56', 'line 57', 'line 58', 'line 59', 'line 60'])
  })
})

describe('probeUrl', () => {
  it('reports a closed local port as unreachable with a reason', async () => {
    const res = await probeUrl('http://127.0.0.1:1/', 1200)
    expect(res.reachable).toBe(false)
    expect(res.error).toBeTruthy()
  })
})
