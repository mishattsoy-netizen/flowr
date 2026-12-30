import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

export interface ProjectGitInfo {
  isRepo: boolean
  branch: string | null
  dirty: number
  repoRoot?: string
}

function runGit(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    try {
      execFile(
        'git',
        ['-C', cwd, ...args],
        { timeout: 6000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
        (err, stdout) => resolve(err ? '' : String(stdout)),
      )
    } catch {
      resolve('')
    }
  })
}

/**
 * Walk up from the project folder to the nearest `.git`, stopping at the home folder so a
 * stray repo above the user's home (or in a temp dir under it) never counts as the project.
 */
function findGitRoot(root: string): string | null {
  const home = path.resolve(os.homedir())
  const start = path.resolve(root)
  let dir = start
  for (;;) {
    if (dir === home && start !== home) return null
    if (fs.existsSync(path.join(dir, '.git'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/** Read branch + uncommitted change count for a local project folder. Best effort, read-only. */
export async function readProjectGit(root: string): Promise<ProjectGitInfo> {
  const trimmed = root.trim()
  if (!trimmed || !path.isAbsolute(trimmed)) return { isRepo: false, branch: null, dirty: 0 }
  let real: string
  try {
    real = fs.realpathSync(trimmed)
    if (!fs.statSync(real).isDirectory()) return { isRepo: false, branch: null, dirty: 0 }
  } catch {
    return { isRepo: false, branch: null, dirty: 0 }
  }

  const top = findGitRoot(real)
  if (!top) return { isRepo: false, branch: null, dirty: 0 }

  let branch = (await runGit(real, ['branch', '--show-current'])).trim()
  if (!branch) branch = (await runGit(real, ['rev-parse', '--short', 'HEAD'])).trim() || 'detached'

  const status = await runGit(real, ['status', '--porcelain=v1'])
  const dirty = status ? status.split(/\r?\n/).filter(Boolean).length : 0

  return { isRepo: true, branch: branch || null, dirty, repoRoot: path.resolve(top) }
}
