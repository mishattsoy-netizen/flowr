import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const spawnMock = vi.fn((..._args: unknown[]) => ({ on: vi.fn(), unref: vi.fn() }))
vi.mock('node:child_process', () => ({ spawn: (...args: unknown[]) => spawnMock(...args) }))

import { POST } from './route'

const dirs: string[] = []
function tmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-ws-action-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  spawnMock.mockClear()
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function req(body: unknown): Request {
  return new Request('http://localhost/api/workspace/actions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('POST /api/workspace/actions', () => {
  it('rejects bad actions, relative paths and missing folders without launching anything', async () => {
    expect((await POST(req({ root: tmpDir(), action: 'nope' }))).status).toBe(400)
    expect((await POST(req({ root: 'relative/path', action: 'open-folder' }))).status).toBe(400)
    expect((await POST(req({ root: path.join(os.tmpdir(), 'flowr-missing-folder-xyz'), action: 'open-folder' }))).status).toBe(404)
    expect(spawnMock).not.toHaveBeenCalled()
  })

  it('launches the platform folder opener for open-folder', async () => {
    const dir = tmpDir()
    const res = await POST(req({ root: dir, action: 'open-folder' }))
    expect(res.status).toBe(200)
    expect(spawnMock).toHaveBeenCalledTimes(1)
    const [command, args] = spawnMock.mock.calls[0] as unknown as [string, string[]]
    if (process.platform === 'win32') {
      expect(command).toBe('explorer.exe')
      expect(args).toEqual([fs.realpathSync(dir)])
    } else if (process.platform === 'darwin') {
      expect(command).toBe('open')
      expect(args).toEqual([fs.realpathSync(dir)])
    } else {
      expect(command).toBe('xdg-open')
      expect(args).toEqual([fs.realpathSync(dir)])
    }
  })

  it('launches a terminal at the folder for open-terminal', async () => {
    const dir = tmpDir()
    const res = await POST(req({ root: dir, action: 'open-terminal' }))
    expect(res.status).toBe(200)
    expect(spawnMock).toHaveBeenCalledTimes(1)
    const [command, args] = spawnMock.mock.calls[0] as unknown as [string, string[]]
    if (process.platform === 'win32') {
      expect(command).toBe('cmd.exe')
      expect(args.join(' ')).toContain(fs.realpathSync(dir))
    } else if (process.platform === 'darwin') {
      expect(command).toBe('open')
      expect(args).toEqual(['-a', 'Terminal', fs.realpathSync(dir)])
    } else {
      expect(args).toContain(fs.realpathSync(dir))
    }
  })
})
