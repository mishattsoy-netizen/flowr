import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  buildWorkspaceSnapshot,
  clearWorkspaceCache,
  findProjectRoot,
  formatWorkspaceSnapshot,
  getWorkspaceBlockCached,
} from './workspaceContext'
import { shellContractText, shellIdentity, shellKind } from './shell/spawn'

let base: string
let vaultDir: string
let projectDir: string

beforeEach(async () => {
  clearWorkspaceCache()
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-workspace-'))
  vaultDir = path.join(base, 'vault')
  projectDir = path.join(base, 'project')
  await fs.mkdir(vaultDir, { recursive: true })
  await fs.mkdir(path.join(projectDir, 'src'), { recursive: true })
  await fs.writeFile(
    path.join(projectDir, 'package.json'),
    JSON.stringify({ name: 'demo', scripts: { test: 'vitest run', build: 'tsc -p tsconfig.json', lint: 'eslint .' } }),
  )
  await fs.writeFile(path.join(projectDir, 'package-lock.json'), '{}')
  await fs.writeFile(path.join(projectDir, 'AGENTS.md'), 'Use small edits.\n')
  await fs.writeFile(path.join(projectDir, 'README.md'), '# Demo project\n')
  await fs.writeFile(path.join(projectDir, 'src', 'index.ts'), 'export const x = 1\n')
})

afterEach(async () => {
  await fs.rm(base, { recursive: true, force: true })
})

describe('shell contract', () => {
  it('uses PowerShell unconditionally on Windows and POSIX sh elsewhere', () => {
    expect(shellKind('win32')).toBe('powershell')
    expect(shellIdentity('win32')).toContain('powershell.exe')
    expect(shellIdentity('win32')).not.toMatch(/cmd/i)
    expect(shellKind('darwin')).toBe('posix')
    expect(shellIdentity('darwin')).toContain('/bin/sh')
    const win = shellContractText('win32')
    expect(win).toContain('PowerShell syntax')
    expect(win).toContain('Do NOT use cmd.exe or bash idioms')
    expect(win).toContain('&&')
    const posix = shellContractText('linux')
    expect(posix).toContain('POSIX sh')
  })
})

describe('workspace snapshot', () => {
  it('detects manifests, verify commands and context files', async () => {
    const snap = await buildWorkspaceSnapshot({ projectRoot: projectDir, vaultDir })
    expect(snap.projectAssigned).toBe(true)
    expect(snap.root).toBe(path.resolve(projectDir))
    expect(snap.packageManager).toBe('npm')
    expect(snap.manifests).toEqual(expect.arrayContaining(['package.json', 'package-lock.json']))
    expect(snap.verifyCommands).toEqual(expect.arrayContaining(['npm test', 'npm run lint', 'npm run build']))
    expect(snap.contextFiles.map((f) => f.name)).toEqual(expect.arrayContaining(['AGENTS.md', 'README.md']))
    const block = formatWorkspaceSnapshot(snap)
    expect(block).toContain('## Workspace snapshot')
    expect(block).toContain(`Project root: ${path.resolve(projectDir)}`)
    expect(block).toContain('Vault root:')
    expect(block).toContain('Home:')
    expect(block).toContain('Allowed roots:')
    expect(block).toContain('Use small edits.')
    expect(block).toContain('package manager: npm')
    expect(block).toContain('Verify commands:')
    expect(block).toMatch(/Git: not a git repository/)
    expect(block).toMatch(/OS: (Windows|macOS|Linux) · Shell: /)
  })

  it('handles unassigned and missing project roots explicitly', async () => {
    const unassigned = await buildWorkspaceSnapshot({ projectRoot: null, vaultDir })
    expect(unassigned.projectAssigned).toBe(false)
    const unassignedText = formatWorkspaceSnapshot(unassigned)
    expect(unassignedText).toContain('none assigned (Unsorted)')
    expect(unassignedText).toContain(`Vault root: ${path.resolve(vaultDir)}`)

    const missing = await buildWorkspaceSnapshot({ projectRoot: path.join(base, 'nope'), vaultDir })
    expect(missing.missing).toBe(true)
    expect(formatWorkspaceSnapshot(missing)).toContain('DOES NOT EXIST')
  })

  it('finds the nearest project root from a nested folder', async () => {
    const nested = path.join(projectDir, 'src', 'deep')
    await fs.mkdir(nested, { recursive: true })
    expect(await findProjectRoot(nested)).toBe(await fs.realpath(projectDir).catch(() => path.resolve(projectDir)))
  })

  it('keeps the workspace block stable per chat for prompt caching', async () => {
    const first = await getWorkspaceBlockCached('chat-1', { projectRoot: projectDir, vaultDir })
    await fs.writeFile(path.join(projectDir, 'README.md'), '# Changed after first turn\n')
    const second = await getWorkspaceBlockCached('chat-1', { projectRoot: projectDir, vaultDir })
    expect(second).toBe(first)
    clearWorkspaceCache()
    const fresh = await getWorkspaceBlockCached('chat-1', { projectRoot: projectDir, vaultDir })
    expect(fresh).toContain('# Changed after first turn')
  })
})
