import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readProjectGit } from './gitStatus'

const dirs: string[] = []
function tmpRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-git-status-'))
  dirs.push(dir)
  const git = (args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
  git(['init'])
  git(['config', 'user.email', 'test@example.com'])
  git(['config', 'user.name', 'Test'])
  git(['config', 'commit.gpgsign', 'false'])
  fs.writeFileSync(path.join(dir, 'README.md'), 'hello\n')
  git(['add', '.'])
  git(['commit', '-m', 'init'])
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('readProjectGit', () => {
  it('reads branch and dirty count for a git repo; ignores non-repos and relative paths', async () => {
    const dir = tmpRepo()
    const clean = await readProjectGit(dir)
    expect(clean.isRepo).toBe(true)
    expect(clean.branch).toBeTruthy()
    expect(clean.dirty).toBe(0)
    expect(clean.repoRoot).toBeTruthy()

    fs.writeFileSync(path.join(dir, 'dirty.txt'), 'new file\n')
    fs.appendFileSync(path.join(dir, 'README.md'), 'changed\n')
    const dirty = await readProjectGit(dir)
    expect(dirty.dirty).toBe(2)

    const plainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-not-git-'))
    dirs.push(plainDir)
    expect(await readProjectGit(plainDir)).toEqual({ isRepo: false, branch: null, dirty: 0 })
    expect(await readProjectGit('relative/path')).toEqual({ isRepo: false, branch: null, dirty: 0 })
    expect(await readProjectGit(path.join(plainDir, 'missing'))).toEqual({ isRepo: false, branch: null, dirty: 0 })
  })
})
