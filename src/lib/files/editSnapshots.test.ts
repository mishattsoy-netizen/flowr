import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { editSnapshotPath, readEditSnapshot, saveEditSnapshot } from './editSnapshots'

let vaultDir: string

beforeEach(() => {
  vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-snap-'))
})

afterEach(() => {
  fs.rmSync(vaultDir, { recursive: true, force: true })
})

describe('edit snapshots (pre-edit content for diff tabs)', () => {
  it('saves and reads the content before an edit, keyed by display path', () => {
    expect(readEditSnapshot(vaultDir, 'assets/a.txt')).toBeNull()
    saveEditSnapshot(vaultDir, 'assets/a.txt', 'old\n', { created: false })
    const snap = readEditSnapshot(vaultDir, 'assets/a.txt')
    expect(snap).toMatchObject({ path: 'assets/a.txt', before: 'old\n', created: false })
    expect(snap?.at).toBeGreaterThan(0)
    expect(fs.existsSync(editSnapshotPath(vaultDir, 'assets/a.txt'))).toBe(true)
  })

  it('the latest edit wins for the same file; different files are independent', () => {
    saveEditSnapshot(vaultDir, 'assets/a.txt', 'v1\n')
    saveEditSnapshot(vaultDir, 'assets/b.txt', 'other\n')
    saveEditSnapshot(vaultDir, 'assets/a.txt', 'v2\n', { created: false })
    expect(readEditSnapshot(vaultDir, 'assets/a.txt')?.before).toBe('v2\n')
    expect(readEditSnapshot(vaultDir, 'assets/b.txt')?.before).toBe('other\n')
  })

  it('treats / and \\ paths as the same file', () => {
    saveEditSnapshot(vaultDir, 'assets/sub/x.txt', 'before\n')
    expect(readEditSnapshot(vaultDir, 'assets/sub/x.txt')?.before).toBe('before\n')
    expect(readEditSnapshot(vaultDir, 'assets\\sub\\x.txt')?.before).toBe('before\n')
  })
})
