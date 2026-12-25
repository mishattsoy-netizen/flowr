import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  classifyFile,
  defaultRoots,
  displayPath,
  mimeFor,
  readTextFile,
  resolveFileTarget,
} from './access'

let base: string
let vault: string
let home: string
let outside: string

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-files-'))
  vault = path.join(base, 'vault')
  home = path.join(base, 'home')
  outside = path.join(base, 'outside')
  fs.mkdirSync(path.join(vault, 'assets', 'documents', 'q3'), { recursive: true })
  fs.mkdirSync(path.join(home, 'projects', 'app'), { recursive: true })
  fs.mkdirSync(outside, { recursive: true })
  fs.writeFileSync(path.join(vault, 'assets', 'documents', 'q3', 'report.pdf'), '%PDF-1.4 test')
  fs.writeFileSync(path.join(vault, 'assets', 'documents', 'q3', 'page.html'), '<h1>Hello</h1>')
  fs.writeFileSync(path.join(vault, 'assets', 'notes.txt'), 'hello vault')
  fs.writeFileSync(path.join(home, 'projects', 'app', 'index.ts'), 'export const x = 1\n')
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'nope')
  // a symlink inside the vault that points outside must be refused
  try {
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(vault, 'link.txt'))
  } catch {
    /* symlink may be unavailable on Windows without privileges */
  }
})

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true })
})

describe('file access policy', () => {
  it('resolves vault-relative and absolute paths inside the vault', () => {
    const rel = resolveFileTarget(vault, 'assets/documents/q3/report.pdf', { roots: [vault, home] })
    expect(rel.ok).toBe(true)
    if (rel.ok) {
      expect(rel.file.inVault).toBe(true)
      expect(rel.file.rel).toBe('assets/documents/q3/report.pdf')
      expect(displayPath(rel.file)).toBe('assets/documents/q3/report.pdf')
      expect(rel.file.size).toBeGreaterThan(0)
    }
    const abs = resolveFileTarget(vault, path.join(vault, 'assets', 'notes.txt'), { roots: [vault, home] })
    expect(abs.ok).toBe(true)
    if (abs.ok) expect(abs.file.rel).toBe('assets/notes.txt')
  })

  it('allows absolute files under the home root and reports them as external', () => {
    const r = resolveFileTarget(vault, path.join(home, 'projects', 'app', 'index.ts'), { roots: [vault, home] })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.file.inVault).toBe(false)
      expect(r.file.rel).toBeNull()
      expect(displayPath(r.file)).toBe(path.join(home, 'projects', 'app', 'index.ts'))
    }
  })

  it('rejects files outside the allowed roots', () => {
    const r = resolveFileTarget(vault, path.join(outside, 'secret.txt'), { roots: [vault, home] })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('outside the vault and your home folder')
  })

  it('rejects a symlink escaping the vault', () => {
    const link = path.join(vault, 'link.txt')
    if (!fs.existsSync(link)) return // symlink not permitted on this machine
    const r = resolveFileTarget(vault, 'link.txt', { roots: [vault] })
    expect(r.ok).toBe(false)
  })

  it('rejects missing files, directories and empty paths', () => {
    expect(resolveFileTarget(vault, '', { roots: [vault] })).toEqual({ ok: false, error: 'path is required' })
    const missing = resolveFileTarget(vault, 'notes/nope.md', { roots: [vault] })
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.error).toContain('File not found')
    const dir = resolveFileTarget(vault, 'assets', { roots: [vault] })
    expect(dir.ok).toBe(false)
    if (!dir.ok) expect(dir.error).toContain('Not a file')
  })

  it('default roots include the vault and home', () => {
    const roots = defaultRoots(vault)
    expect(roots).toContain(fs.realpathSync(vault))
    expect(roots).toContain(fs.realpathSync(os.homedir()))
  })

  it('classifies files by extension and picks mime types', () => {
    expect(classifyFile('a/b/pic.PNG')).toBe('image')
    expect(classifyFile('report.pdf')).toBe('pdf')
    expect(classifyFile('page.html')).toBe('html')
    expect(classifyFile('clip.mp4')).toBe('video')
    expect(classifyFile('song.mp3')).toBe('audio')
    expect(classifyFile('src/app.tsx')).toBe('text')
    expect(classifyFile('README.md')).toBe('text')
    expect(classifyFile('brief.docx')).toBe('docx')
    expect(classifyFile('deck.pptx')).toBe('pptx')
    expect(classifyFile('archive.zip')).toBe('unsupported')
    expect(mimeFor('report.pdf')).toBe('application/pdf')
    expect(mimeFor('pic.png')).toBe('image/png')
    expect(mimeFor('notes.xyz')).toBe('application/octet-stream')
  })

  it('reads text files with truncation and binary detection', () => {
    const text = readTextFile(path.join(vault, 'assets', 'notes.txt'))
    expect(text).toEqual({ text: 'hello vault', truncated: false, binary: false })
    const cut = readTextFile(path.join(vault, 'assets', 'notes.txt'), 5)
    expect(cut.text).toBe('hello')
    expect(cut.truncated).toBe(true)
    const bin = path.join(base, 'bin.dat')
    fs.writeFileSync(bin, Buffer.from([1, 2, 0, 3, 4]))
    expect(readTextFile(bin)).toEqual({ text: '', truncated: false, binary: true })
  })
})
