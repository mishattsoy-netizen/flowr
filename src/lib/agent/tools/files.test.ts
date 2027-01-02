import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { ApprovalRequest, ToolContext, ToolDef } from '../engine'
import { createFileTools, FILE_TOOL_LIST_MAX, FILE_TOOL_READ_MAX_CHARS, FILE_TOOL_WRITE_MAX_BYTES } from './files'
import { resolveDirTarget, resolveWriteTarget, rootsFromConfig } from '@/lib/files/access'
import { readEditSnapshot } from '@/lib/files/editSnapshots'

let base: string
let vaultDir: string
let extraDir: string
let tools: ToolDef[]

function tool(name: string): ToolDef {
  const t = tools.find((x) => x.name === name)
  if (!t) throw new Error(`missing tool: ${name}`)
  return t
}

function call(name: string, args: Record<string, unknown> = {}, ctx: Partial<ToolContext> = {}): Promise<string> {
  return tool(name).execute(args, { vaultDir, ...ctx })
}

function isError(text: string): boolean {
  try {
    const v = JSON.parse(text) as { error?: unknown }
    return typeof v.error === 'string'
  } catch {
    return false
  }
}

function errorOf(text: string): string {
  return (JSON.parse(text) as { error: string }).error
}

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-filetools-'))
  vaultDir = path.join(base, 'vault')
  extraDir = path.join(base, 'extra')
  fs.mkdirSync(path.join(vaultDir, 'assets'), { recursive: true })
  fs.mkdirSync(path.join(extraDir, 'project'), { recursive: true })
  const fakeRepo = { vaultDir, getConfig: async () => ({ files: { roots: [extraDir] } }) }
  tools = createFileTools({ repo: fakeRepo as never })
})

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true })
})

describe('tool metadata', () => {
  it('exposes the five tools in order with capability app and right parallelSafe flags', () => {
    expect(tools.map((t) => t.name)).toEqual(['read_file', 'write_file', 'edit_file', 'list_files', 'search_files'])
    expect(tools.every((t) => t.capability === 'app')).toBe(true)
    expect(tool('read_file').parallelSafe).toBe(true)
    expect(tool('list_files').parallelSafe).toBe(true)
    expect(tool('search_files').parallelSafe).toBe(true)
    expect(tool('write_file').parallelSafe).toBeFalsy()
    expect(tool('edit_file').parallelSafe).toBeFalsy()
    for (const t of tools) expect(t.description.length).toBeGreaterThan(20)
  })
})

describe('read_file', () => {
  it('reads a vault-relative text file and starts with the resolved path', async () => {
    fs.writeFileSync(path.join(vaultDir, 'assets', 'notes.txt'), 'hello vault')
    const out = await call('read_file', { path: 'assets/notes.txt' })
    expect(out.startsWith('assets/notes.txt')).toBe(true)
    expect(out).toContain('hello vault')
    expect(isError(out)).toBe(false)
  })

  it('reads html and absolute files under an allowed extra root', async () => {
    fs.writeFileSync(path.join(vaultDir, 'assets', 'page.html'), '<h1>Hi</h1>')
    expect(await call('read_file', { path: 'assets/page.html' })).toContain('<h1>Hi</h1>')

    const abs = path.join(extraDir, 'project', 'index.ts')
    fs.writeFileSync(abs, 'export const x = 1\n')
    const out = await call('read_file', { path: abs })
    expect(out.startsWith(abs)).toBe(true)
    expect(out).toContain('export const x = 1')
  })

  it('vaultOnly restrict file tools to the vault (Chat mode)', async () => {
    fs.writeFileSync(path.join(vaultDir, 'assets', 'inside.txt'), 'inside vault')
    const abs = path.join(extraDir, 'project', 'index.ts')
    fs.writeFileSync(abs, 'export const x = 1\n')
    expect(await call('read_file', { path: 'assets/inside.txt' }, { vaultOnly: true })).toContain('inside vault')
    const blocked = await call('read_file', { path: abs }, { vaultOnly: true })
    expect(isError(blocked)).toBe(true)
    expect(errorOf(blocked)).toContain('outside the vault and allowed folders')
    expect(isError(await call('list_files', { path: extraDir }, { vaultOnly: true }))).toBe(true)
  })

  it('truncates at the read cap and appends a marker', async () => {
    fs.writeFileSync(path.join(vaultDir, 'assets', 'big.txt'), 'a'.repeat(FILE_TOOL_READ_MAX_CHARS + 5000))
    const out = await call('read_file', { path: 'assets/big.txt' })
    expect(out).toContain('truncated at 40000 characters')
    expect(out.length).toBeLessThan(FILE_TOOL_READ_MAX_CHARS + 300)
    expect(out.length).toBeGreaterThan(FILE_TOOL_READ_MAX_CHARS)
  })

  it('reads a line range when offset/limit are given', async () => {
    const lines = Array.from({ length: 300 }, (_, i) => `line ${i + 1}`)
    fs.writeFileSync(path.join(vaultDir, 'assets', 'lines.txt'), lines.join('\n'))
    const slice = await call('read_file', { path: 'assets/lines.txt', offset: 120, limit: 3 })
    expect(slice).toContain('line 120\nline 121\nline 122')
    expect(slice).not.toContain('line 119')
    expect(slice).not.toContain('line 123')
    expect(slice).toContain('lines 120–122 of 300')
    const fromOffset = await call('read_file', { path: 'assets/lines.txt', offset: 299 })
    expect(fromOffset).toContain('line 299\nline 300')
    expect(fromOffset).toContain('of 300')
    expect(errorOf(await call('read_file', { path: 'assets/lines.txt', offset: 500 }))).toContain('past the end')
  })

  it('reports missing files, directories and binary/media kinds as errors', async () => {
    fs.writeFileSync(path.join(vaultDir, 'assets', 'pic.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]))
    fs.writeFileSync(path.join(vaultDir, 'assets', 'blob.txt'), Buffer.from([1, 2, 0, 3]))

    expect(isError(await call('read_file', { path: 'assets/nope.txt' }))).toBe(true)
    expect(errorOf(await call('read_file', { path: 'assets/nope.txt' }))).toContain('File not found')
    expect(errorOf(await call('read_file', { path: 'assets' }))).toContain('Not a file')
    const png = await call('read_file', { path: 'assets/pic.png' })
    expect(isError(png)).toBe(true)
    expect(errorOf(png)).toContain('not a text file')
    expect(errorOf(png)).toContain('viewer')
    const bin = await call('read_file', { path: 'assets/blob.txt' })
    expect(isError(bin)).toBe(true)
    expect(errorOf(bin)).toContain('binary')
    expect(isError(await call('read_file', {}))).toBe(true)
  })
})

describe('write_file', () => {
  it('creates a new file (with parent folders) and returns a flowr:file pill', async () => {
    const out = await call('write_file', { path: 'assets/documents/q3/report.html', content: '<h1>Q3</h1>' })
    expect(out).toContain('Wrote assets/documents/q3/report.html')
    expect(out).toContain('11 bytes')
    expect(out).toContain('[report.html](flowr:file/assets/documents/q3/report.html)')
    expect(fs.readFileSync(path.join(vaultDir, 'assets', 'documents', 'q3', 'report.html'), 'utf8')).toBe('<h1>Q3</h1>')
  })

  it('allows an empty string content', async () => {
    const out = await call('write_file', { path: 'assets/empty.txt', content: '' })
    expect(out).toContain('Wrote assets/empty.txt (0 bytes).')
    expect(fs.readFileSync(path.join(vaultDir, 'assets', 'empty.txt'), 'utf8')).toBe('')
  })

  it('requires overwrite: true for an existing file and reports Updated when passed', async () => {
    await call('write_file', { path: 'assets/doc.txt', content: 'v1' })
    const guarded = await call('write_file', { path: 'assets/doc.txt', content: 'v2' })
    expect(isError(guarded)).toBe(true)
    expect(errorOf(guarded)).toContain('already exists — pass overwrite: true')
    expect(fs.readFileSync(path.join(vaultDir, 'assets', 'doc.txt'), 'utf8')).toBe('v1')

    const updated = await call('write_file', { path: 'assets/doc.txt', content: 'v2', overwrite: true })
    expect(updated).toContain('Updated assets/doc.txt (2 bytes).')
    expect(updated).toContain('[doc.txt](flowr:file/assets/doc.txt)')
    expect(fs.readFileSync(path.join(vaultDir, 'assets', 'doc.txt'), 'utf8')).toBe('v2')
  })

  it('enforces the 200 KB cap and rejects an empty/missing content', async () => {
    const big = 'x'.repeat(FILE_TOOL_WRITE_MAX_BYTES + 1)
    const err = await call('write_file', { path: 'assets/big.txt', content: big })
    expect(isError(err)).toBe(true)
    expect(errorOf(err)).toContain(String(FILE_TOOL_WRITE_MAX_BYTES))
    expect(fs.existsSync(path.join(vaultDir, 'assets', 'big.txt'))).toBe(false)
    // exactly at the cap is fine
    const ok = await call('write_file', { path: 'assets/max.txt', content: 'y'.repeat(FILE_TOOL_WRITE_MAX_BYTES) })
    expect(ok).toContain('Wrote assets/max.txt')

    expect(isError(await call('write_file', { path: 'assets/x.txt' }))).toBe(true) // no content
    expect(isError(await call('write_file', { content: 'x' }))).toBe(true) // no path
  })

  it('refuses to overwrite an existing non-text file', async () => {
    fs.writeFileSync(path.join(vaultDir, 'assets', 'pic.png'), Buffer.from([1, 2, 3]))
    const err = await call('write_file', { path: 'assets/pic.png', content: 'nope', overwrite: true })
    expect(isError(err)).toBe(true)
    expect(errorOf(err)).toContain('not a text file')
  })

  it('writes inside the vault without asking for approval', async () => {
    const spy = vi.fn(async () => 'deny' as const)
    const out = await call('write_file', { path: 'assets/nv.txt', content: 'ok' }, { requestApproval: spy })
    expect(out).toContain('Wrote assets/nv.txt')
    expect(spy).not.toHaveBeenCalled()
  })

  it('asks for approval before writing outside the vault (allow_once / allow_always)', async () => {
    const abs = path.join(extraDir, 'project', 'out.txt')
    const allow = vi.fn(async (_req: ApprovalRequest) => 'allow_once' as const)
    const out = await call('write_file', { path: abs, content: 'hi' }, { requestApproval: allow })
    expect(allow).toHaveBeenCalledTimes(1)
    const req = allow.mock.calls[0][0]
    expect(req.prefix).toBe('write_file')
    expect(req.title).toBe('Write this file outside the vault?')
    expect(req.note).toBe('This file is outside your vault folder.')
    expect(req.allowAlways).toBe(false)
    expect(req.command).toBe(abs)
    expect(req.description).toBe(`Write the file ${abs}`)
    expect(req.id.length).toBeGreaterThan(10)
    expect(out).toContain(`Wrote ${abs}`)
    expect(out).toContain(`[out.txt](flowr:file/${abs.split(path.sep).join('/')})`)
    expect(fs.readFileSync(abs, 'utf8')).toBe('hi')

    const withDesc = vi.fn(async (_req: ApprovalRequest) => 'allow_always' as const)
    const out2 = await call(
      'write_file',
      { path: abs, content: 'hi2', overwrite: true, description: 'Saves the export next to the project.' },
      { requestApproval: withDesc },
    )
    expect(withDesc.mock.calls[0][0].description).toBe('Saves the export next to the project.')
    expect(out2).toContain(`Updated ${abs}`)
    expect(fs.readFileSync(abs, 'utf8')).toBe('hi2')
  })

  it('returns an error when the user denies, the call is aborted, or there is no approval channel', async () => {
    const abs = path.join(extraDir, 'project', 'denied.txt')
    const denied = await call('write_file', { path: abs, content: 'x' }, { requestApproval: async () => 'deny' })
    expect(isError(denied)).toBe(true)
    expect(errorOf(denied)).toBe(`User denied writing ${abs}.`)
    expect(fs.existsSync(abs)).toBe(false)

    const aborted = await call(
      'write_file',
      { path: abs, content: 'x' },
      { requestApproval: async () => 'allow_once', signal: AbortSignal.abort() },
    )
    expect(isError(aborted)).toBe(true)
    expect(errorOf(aborted)).toContain('User denied writing')
    expect(fs.existsSync(abs)).toBe(false)

    const noChannel = await call('write_file', { path: abs, content: 'x' })
    expect(isError(noChannel)).toBe(true)
    expect(errorOf(noChannel)).toContain('needs approval')
    expect(errorOf(noChannel)).toContain('no approval channel')
    expect(fs.existsSync(abs)).toBe(false)
  })
})

describe('edit_file', () => {
  it('replaces a unique substring and returns count + pill', async () => {
    fs.writeFileSync(path.join(vaultDir, 'assets', 'edit.txt'), 'one two one')
    const out = await call('edit_file', { path: 'assets/edit.txt', old: 'two', new: '2' })
    expect(out).toContain('Replaced 1 occurrence in assets/edit.txt.')
    expect(out).toContain('[edit.txt](flowr:file/assets/edit.txt)')
    expect(fs.readFileSync(path.join(vaultDir, 'assets', 'edit.txt'), 'utf8')).toBe('one 2 one')
  })

  it('does not treat the replacement as a regex or interpret $ patterns', async () => {
    fs.writeFileSync(path.join(vaultDir, 'assets', 'dollar.txt'), 'price: X')
    await call('edit_file', { path: 'assets/dollar.txt', old: 'X', new: '$& $1 a.b' })
    expect(fs.readFileSync(path.join(vaultDir, 'assets', 'dollar.txt'), 'utf8')).toBe('price: $& $1 a.b')
    const err = await call('edit_file', { path: 'assets/dollar.txt', old: 'a\\.b', new: 'c' })
    expect(isError(err)).toBe(true) // literal "a\.b" is not in the file
  })

  it('requires all: true when the old text occurs more than once', async () => {
    fs.writeFileSync(path.join(vaultDir, 'assets', 'multi.txt'), 'one two one')
    const err = await call('edit_file', { path: 'assets/multi.txt', old: 'one', new: 'X' })
    expect(isError(err)).toBe(true)
    expect(errorOf(err)).toContain('appears 2 times')
    expect(errorOf(err)).toContain('all: true')
    expect(fs.readFileSync(path.join(vaultDir, 'assets', 'multi.txt'), 'utf8')).toBe('one two one')

    const out = await call('edit_file', { path: 'assets/multi.txt', old: 'one', new: 'X', all: true })
    expect(out).toContain('Replaced 2 occurrences in assets/multi.txt.')
    expect(fs.readFileSync(path.join(vaultDir, 'assets', 'multi.txt'), 'utf8')).toBe('X two X')
  })

  it('reports not found, empty old, missing files and non-text files', async () => {
    fs.writeFileSync(path.join(vaultDir, 'assets', 'e.txt'), 'abc')
    const nf = await call('edit_file', { path: 'assets/e.txt', old: 'zzz', new: 'q' })
    expect(isError(nf)).toBe(true)
    expect(errorOf(nf)).toContain('old text not found')
    expect(isError(await call('edit_file', { path: 'assets/e.txt', old: '', new: 'q' }))).toBe(true)
    expect(isError(await call('edit_file', { path: 'assets/missing.txt', old: 'a', new: 'b' }))).toBe(true)
    expect(isError(await call('edit_file', { path: 'assets/e.txt', old: 'a' }))).toBe(true) // missing new
    fs.writeFileSync(path.join(vaultDir, 'assets', 'p.png'), Buffer.from([1, 2, 3]))
    const png = await call('edit_file', { path: 'assets/p.png', old: 'a', new: 'b' })
    expect(isError(png)).toBe(true)
    expect(errorOf(png)).toContain('not a text file')
  })

  it('asks approval for files outside the vault and honours deny', async () => {
    const abs = path.join(extraDir, 'project', 'code.ts')
    fs.writeFileSync(abs, 'const a = 1\n')
    const spy = vi.fn(async (_req: ApprovalRequest) => 'allow_once' as const)
    const out = await call('edit_file', { path: abs, old: '1', new: '2' }, { requestApproval: spy })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy.mock.calls[0][0].prefix).toBe('edit_file')
    expect(spy.mock.calls[0][0].title).toBe('Edit this file outside the vault?')
    expect(spy.mock.calls[0][0].allowAlways).toBe(false)
    expect(out).toContain(`Replaced 1 occurrence in ${abs}.`)
    expect(fs.readFileSync(abs, 'utf8')).toBe('const a = 2\n')

    const denied = await call('edit_file', { path: abs, old: '2', new: '3' }, { requestApproval: async () => 'deny' })
    expect(isError(denied)).toBe(true)
    expect(errorOf(denied)).toBe(`User denied writing ${abs}.`)
    expect(fs.readFileSync(abs, 'utf8')).toBe('const a = 2\n')

    const noChannel = await call('edit_file', { path: abs, old: '2', new: '3' })
    expect(isError(noChannel)).toBe(true)
    expect(errorOf(noChannel)).toContain('no approval channel')
  })
})

describe('list_files', () => {
  beforeEach(() => {
    fs.writeFileSync(path.join(vaultDir, 'a.txt'), 'a')
    fs.mkdirSync(path.join(vaultDir, 'docs', 'sub', 'deeper'), { recursive: true })
    fs.writeFileSync(path.join(vaultDir, 'docs', 'b.md'), 'b')
    fs.writeFileSync(path.join(vaultDir, 'docs', 'sub', 'c.txt'), 'c')
    fs.writeFileSync(path.join(vaultDir, 'docs', 'sub', 'deeper', 'd.txt'), 'd')
    fs.mkdirSync(path.join(vaultDir, '.flowr', 'state'), { recursive: true })
    fs.writeFileSync(path.join(vaultDir, '.flowr', 'state', 'x.json'), '{}')
    fs.mkdirSync(path.join(vaultDir, '.git'), { recursive: true })
    fs.writeFileSync(path.join(vaultDir, '.git', 'config'), '[core]')
    fs.mkdirSync(path.join(vaultDir, 'node_modules', 'pkg'), { recursive: true })
    fs.writeFileSync(path.join(vaultDir, 'node_modules', 'pkg', 'index.js'), '')
  })

  it('lists the vault root with default depth 2, relative forward-slash paths sorted', async () => {
    const out = await call('list_files', {})
    expect(out).toBe(['a.txt', 'docs/b.md'].join('\n'))
  })

  it('honours depth (1..4) and skips .flowr/.git/node_modules at any level', async () => {
    expect(await call('list_files', { depth: 1 })).toBe('a.txt')
    expect(await call('list_files', { depth: 3 })).toBe(['a.txt', 'docs/b.md', 'docs/sub/c.txt'].join('\n'))
    const deep = await call('list_files', { depth: 4 })
    expect(deep.split('\n')).toEqual(['a.txt', 'docs/b.md', 'docs/sub/c.txt', 'docs/sub/deeper/d.txt'])
    expect(deep).not.toContain('.flowr')
    expect(deep).not.toContain('.git')
    expect(deep).not.toContain('node_modules')
    // out-of-range depth is clamped rather than rejected
    expect(await call('list_files', { depth: 0 })).toBe('a.txt')
    expect(await call('list_files', { depth: 99 })).toBe(deep)
  })

  it('lists a subfolder relative to that folder and an absolute folder under an allowed root', async () => {
    expect(await call('list_files', { path: 'docs', depth: 1 })).toBe('b.md')
    expect(await call('list_files', { path: 'docs/sub' })).toBe('c.txt\ndeeper/d.txt')

    fs.writeFileSync(path.join(extraDir, 'project', 'main.py'), 'print(1)')
    fs.mkdirSync(path.join(extraDir, 'project', 'lib'), { recursive: true })
    fs.writeFileSync(path.join(extraDir, 'project', 'lib', 'util.py'), '')
    const absOut = await call('list_files', { path: extraDir })
    expect(absOut).toBe('project/main.py')
    expect(await call('list_files', { path: extraDir, depth: 3 })).toBe(['project/lib/util.py', 'project/main.py'].join('\n'))
  })

  it('returns "No files in <path>." for an empty folder', async () => {
    fs.mkdirSync(path.join(vaultDir, 'empty'), { recursive: true })
    expect(await call('list_files', { path: 'empty' })).toBe('No files in empty.')
  })

  it(`caps the listing at ${FILE_TOOL_LIST_MAX} files and notes how many were hidden`, async () => {
    fs.mkdirSync(path.join(vaultDir, 'many'), { recursive: true })
    for (let i = 0; i < 25; i++) fs.writeFileSync(path.join(vaultDir, 'many', `f${String(i).padStart(2, '0')}.txt`), '')
    const out = await call('list_files', { path: 'many' })
    const lines = out.split('\n')
    expect(lines).toHaveLength(FILE_TOOL_LIST_MAX + 1)
    expect(lines[0]).toBe('f00.txt')
    expect(lines[FILE_TOOL_LIST_MAX - 1]).toBe('f19.txt')
    expect(lines[FILE_TOOL_LIST_MAX]).toBe('… 5 more not shown')
  })

  it('rejects missing folders, files and paths outside the roots', async () => {
    expect(isError(await call('list_files', { path: 'nope' }))).toBe(true)
    const notDir = await call('list_files', { path: 'a.txt' })
    expect(isError(notDir)).toBe(true)
    expect(errorOf(notDir)).toContain('Not a folder')
    expect(isError(await call('list_files', { path: 'C:/Windows' }))).toBe(true)
    expect(isError(await call('list_files', { path: '../../../../../../../../' }))).toBe(true)
  })
})

describe('path escape rejection', () => {
  it('rejects relative traversal and absolute paths outside the roots at the access layer', () => {
    const roots = [extraDir] // vault is always allowed; home is excluded for this check
    const up = resolveWriteTarget(vaultDir, '../outside.txt', { roots })
    expect(up.ok).toBe(false)
    if (!up.ok) expect(up.error).toContain('outside the vault')

    const absOutside = path.join(base, 'elsewhere.txt')
    const ab = resolveWriteTarget(vaultDir, absOutside, { roots })
    expect(ab.ok).toBe(false)

    // writing inside the extra root (even in folders that do not exist yet) is allowed
    const ok = resolveWriteTarget(vaultDir, path.join(extraDir, 'new', 'deep', 'file.txt'), { roots })
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.inVault).toBe(false)
      expect(ok.rel).toBeNull()
      expect(ok.abs).toBe(path.join(fs.realpathSync(extraDir), 'new', 'deep', 'file.txt'))
    }
    const inVault = resolveWriteTarget(vaultDir, 'assets/new/dir/file.txt', { roots })
    expect(inVault).toMatchObject({ ok: true, inVault: true, rel: 'assets/new/dir/file.txt' })
  })

  it('rejects .git/.flowr inside the vault, NUL bytes, directories and empty paths', () => {
    const roots = [extraDir]
    fs.writeFileSync(path.join(vaultDir, 'assets', 'notes.txt'), 'x')
    expect(resolveWriteTarget(vaultDir, '.flowr/state/x.json', { roots }).ok).toBe(false)
    expect(resolveWriteTarget(vaultDir, '.git/hooks/pre-commit', { roots }).ok).toBe(false)
    expect(resolveWriteTarget(vaultDir, 'assets/a\0b.txt', { roots }).ok).toBe(false)
    expect(resolveWriteTarget(vaultDir, 'assets', { roots }).ok).toBe(false)
    expect(resolveWriteTarget(vaultDir, '', { roots }).ok).toBe(false)
    expect(resolveWriteTarget(vaultDir, 'assets/notes.txt/child.txt', { roots }).ok).toBe(false)
  })

  it('rejects a symlink inside the vault that points outside the roots', () => {
    const link = path.join(vaultDir, 'assets', 'escape')
    try {
      fs.symlinkSync(base, link, 'dir')
    } catch {
      return // symlinks may need privileges on Windows
    }
    const r = resolveWriteTarget(vaultDir, 'assets/escape/evil.txt', { roots: [extraDir] })
    expect(r.ok).toBe(false)
  })

  it('resolveDirTarget resolves the vault root when path is omitted', () => {
    const r = resolveDirTarget(vaultDir, undefined, { roots: [extraDir] })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.dir.inVault).toBe(true)
      expect(r.dir.rel).toBe('')
    }
    expect(resolveDirTarget(vaultDir, 'C:/Windows', { roots: [extraDir] }).ok).toBe(false)
  })

  it('rootsFromConfig adds existing extra roots, dedupes, and ignores missing ones', () => {
    const roots = rootsFromConfig(vaultDir, [extraDir, extraDir, path.join(base, 'does-not-exist'), ''])
    expect(roots).toContain(fs.realpathSync(vaultDir))
    expect(roots).toContain(fs.realpathSync(extraDir))
    expect(roots.filter((r) => r === fs.realpathSync(extraDir))).toHaveLength(1)
    expect(roots.some((r) => r.includes('does-not-exist'))).toBe(false)
  })

  it('write_file refuses traversal out of the roots and protected folders', async () => {
    const up = await call('write_file', { path: '../../../../../../../../flowr-escape.txt', content: 'x' })
    expect(isError(up)).toBe(true)
    expect(errorOf(up)).toContain('outside the vault')
    // An absolute path outside the vault and home: Windows-style on Windows, POSIX root elsewhere.
    const escapeAbs = process.platform === 'win32' ? 'C:/Windows/flowr-escape.txt' : '/flowr-escape.txt'
    const abs = await call('write_file', { path: escapeAbs, content: 'x' })
    expect(isError(abs)).toBe(true)
    for (const p of ['.flowr/state/evil.json', '.git/hooks/evil', 'assets']) {
      expect(isError(await call('write_file', { path: p, content: 'x' }))).toBe(true)
    }
  })

  it('read_file refuses absolute paths outside the roots', async () => {
    // On Windows C:/Windows/win.ini exists but is outside home+vault; elsewhere it simply does not resolve.
    expect(isError(await call('read_file', { path: 'C:/Windows/win.ini' }))).toBe(true)
    expect(isError(await call('read_file', { path: '../../../../../../../../Windows/win.ini' }))).toBe(true)
  })
})

describe('Flowr-managed tool boundary (create_content vs write_file)', () => {
  it('write_file refuses Flowr-managed locations and points at the vault tool', async () => {
    const cases: Array<[string, string]> = [
      ['notes/a.md', 'create_content'],
      ['tasks/t.md', 'create_task'],
      ['chats/c.md', 'chat'],
      ['memories/m.md', 'create_memory'],
      ['canvases/board.excalidraw', 'canvas'],
      ['brain/x.json', 'brain_'],
      ['flowr.yaml', 'Settings'],
      ['skills/tdd/SKILL.md', 'create_skill'],
    ]
    for (const [p, needle] of cases) {
      const out = await call('write_file', { path: p, content: 'x' })
      expect(isError(out), p).toBe(true)
      expect(errorOf(out), p).toContain(needle)
    }
    expect(isError(await call('write_file', { path: '.flowr/state/x.json', content: 'x' }))).toBe(true)
    // nothing was created on disk
    expect(fs.existsSync(path.join(vaultDir, 'notes'))).toBe(false)
  })

  it('edit_file refuses a Flowr-managed note and leaves it untouched', async () => {
    fs.mkdirSync(path.join(vaultDir, 'notes'), { recursive: true })
    fs.writeFileSync(path.join(vaultDir, 'notes', 'a.md'), 'hello')
    const out = await call('edit_file', { path: 'notes/a.md', old: 'hello', new: 'bye' })
    expect(isError(out)).toBe(true)
    expect(errorOf(out)).toContain('create_content')
    expect(fs.readFileSync(path.join(vaultDir, 'notes', 'a.md'), 'utf8')).toBe('hello')
  })

  it('still allows plain files: assets, documents, other vault folders and skill reference files', async () => {
    expect(isError(await call('write_file', { path: 'assets/report.html', content: '<p>x</p>' }))).toBe(false)
    expect(isError(await call('write_file', { path: 'documents/brief.txt', content: 'ok' }))).toBe(false)
    expect(isError(await call('write_file', { path: 'skills/tdd/references/guide.md', content: 'ref' }))).toBe(false)
  })
})

describe('Code workspace paths, search_files and secret guards', () => {
  it('resolves relative paths against workspaceRoot and treats the project root as trusted', async () => {
    const project = path.join(extraDir, 'project')
    const ctx = { workspaceRoot: project, extraRoots: [extraDir] }
    const written = await call('write_file', { path: 'src/new.ts', content: 'export const ok = true\n' }, ctx)
    expect(written).toContain('Wrote')
    expect(fs.existsSync(path.join(project, 'src', 'new.ts'))).toBe(true)
    const read = await call('read_file', { path: 'src/new.ts' }, ctx)
    expect(read).toContain('export const ok = true')
    const edited = await call('edit_file', { path: 'src/new.ts', old: 'true', new: 'false' }, ctx)
    expect(edited).toContain('Replaced 1 occurrence')
    expect(fs.readFileSync(path.join(project, 'src', 'new.ts'), 'utf8')).toContain('ok = false')
  })

  it('blocks reading, writing, editing and searching secret files', async () => {
    const project = path.join(extraDir, 'project')
    const ctx = { workspaceRoot: project, extraRoots: [extraDir] }
    fs.writeFileSync(path.join(project, '.env'), 'API_KEY=supersecret\n')
    expect(errorOf(await call('read_file', { path: '.env' }, ctx))).toMatch(/never read secret files/i)
    expect(errorOf(await call('write_file', { path: '.env', content: 'X=1', overwrite: true }, ctx))).toMatch(/never write secret files/i)
    expect(errorOf(await call('edit_file', { path: '.env', old: 'supersecret', new: 'x' }, ctx))).toMatch(/never edit secret files/i)
    await call('write_file', { path: 'readme.md', content: 'supersecret is mentioned here\n' }, ctx)
    const search = await call('search_files', { pattern: 'supersecret' }, ctx)
    expect(search).toContain('readme.md:1')
    expect(search).not.toContain('.env')
  })

  it('search_files finds content snippets and file-name matches', async () => {
    const project = path.join(extraDir, 'project')
    const ctx = { workspaceRoot: project, extraRoots: [extraDir] }
    await call('write_file', { path: 'src/alpha.ts', content: 'const needle = 1\nconst other = 2\n' }, ctx)
    await call('write_file', { path: 'needle-helper.ts', content: 'export const x = 1\n' }, ctx)
    const content = await call('search_files', { pattern: 'needle' }, ctx)
    expect(content).toContain('src/alpha.ts:1')
    expect(content).toContain('needle-helper.ts (file name match)')
    const none = await call('search_files', { pattern: 'nothing_here_xyz' }, ctx)
    expect(none).toContain('No matches')
    const bad = await call('search_files', { pattern: '([' }, ctx)
    expect(errorOf(bad)).toContain('Invalid pattern')
  })

  it('search_files accepts a single file path, not only a folder', async () => {
    const project = path.join(extraDir, 'project')
    const ctx = { workspaceRoot: project, extraRoots: [extraDir] }
    await call('write_file', { path: 'src/beta.ts', content: 'const branch = 1\nconst other = 2\n' }, ctx)
    await call('write_file', { path: 'src/gamma.ts', content: 'const branch = 3\n' }, ctx)
    const one = await call('search_files', { pattern: 'branch', path: 'src/beta.ts' }, ctx)
    expect(one).toContain('src/beta.ts:1')
    expect(one).not.toContain('gamma')
    // Secret files stay blocked when addressed directly, and a missing path still errors.
    fs.writeFileSync(path.join(project, '.env'), 'K=1\n')
    expect(errorOf(await call('search_files', { pattern: 'K', path: '.env' }, ctx))).toContain('secret')
    expect(isError(await call('search_files', { pattern: 'x', path: 'src/nope.ts' }, ctx))).toBe(true)
  })
})

describe('pre-edit snapshots for diff tabs (5m.8c)', () => {
  it('write_file records an empty before for a new file and the previous content on overwrite', async () => {
    await call('write_file', { path: 'assets/snap-a.txt', content: 'one\ntwo\n' })
    expect(readEditSnapshot(vaultDir, 'assets/snap-a.txt')).toMatchObject({ before: '', created: true })
    await call('write_file', { path: 'assets/snap-a.txt', content: 'one\nTWO\n', overwrite: true })
    expect(readEditSnapshot(vaultDir, 'assets/snap-a.txt')).toMatchObject({ before: 'one\ntwo\n', created: false })
  })

  it('edit_file records the content before the replacement', async () => {
    await call('write_file', { path: 'assets/snap-b.txt', content: 'alpha\nbeta\n' })
    await call('edit_file', { path: 'assets/snap-b.txt', old: 'beta', new: 'gamma' })
    const snap = readEditSnapshot(vaultDir, 'assets/snap-b.txt')
    expect(snap?.before).toBe('alpha\nbeta\n')
    expect(snap?.created).toBe(false)
  })
})
