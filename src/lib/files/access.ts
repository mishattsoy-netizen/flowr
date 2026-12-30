import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

/**
 * File access policy for viewers and file tools (Slice 5m.7).
 * Allowed roots: the vault + the user's home folder (flowr.yaml `files.roots` can add more later).
 * Everything is resolved through realpath so symlinks cannot escape the roots.
 */

export const FILE_TEXT_MAX_CHARS = 400_000
/** Files bigger than this are refused as text (binary / huge logs). */
export const FILE_TEXT_MAX_BYTES = 8 * 1024 * 1024

export type FileKind = 'image' | 'pdf' | 'html' | 'docx' | 'pptx' | 'audio' | 'video' | 'text' | 'unsupported'

const KIND_BY_EXT: Record<string, FileKind> = {}
function mapExt(kind: FileKind, exts: string[]): void {
  for (const e of exts) KIND_BY_EXT[e] = kind
}
mapExt('image', ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif', 'ico'])
mapExt('pdf', ['pdf'])
mapExt('docx', ['docx'])
mapExt('pptx', ['pptx'])
mapExt('html', ['html', 'htm'])
mapExt('audio', ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus'])
mapExt('video', ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'ogv'])
mapExt(
  'text',
  [
    'md', 'markdown', 'txt', 'text', 'json', 'jsonl', 'csv', 'tsv', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'log',
    'xml', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'py', 'rb', 'go', 'rs', 'java', 'c', 'h', 'cpp', 'hpp', 'cs', 'php',
    'sh', 'bash', 'zsh', 'ps1', 'sql', 'css', 'scss', 'less', 'vue', 'svelte', 'astro', 'gitignore', 'env', 'editorconfig',
  ],
)

export function classifyFile(absPath: string): FileKind {
  const base = path.basename(absPath).toLowerCase()
  const ext = base.includes('.') ? base.slice(base.lastIndexOf('.') + 1) : base
  return KIND_BY_EXT[ext] ?? 'unsupported'
}

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  bmp: 'image/bmp', avif: 'image/avif', ico: 'image/x-icon',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', aac: 'audio/aac', opus: 'audio/opus',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', m4v: 'video/mp4', ogv: 'video/ogg',
  json: 'application/json; charset=utf-8', md: 'text/markdown; charset=utf-8', txt: 'text/plain; charset=utf-8',
}

export function mimeFor(absPath: string): string {
  const base = path.basename(absPath).toLowerCase()
  const ext = base.includes('.') ? base.slice(base.lastIndexOf('.') + 1) : ''
  return MIME[ext] ?? (classifyFile(absPath) === 'text' ? 'text/plain; charset=utf-8' : 'application/octet-stream')
}

function realOrResolve(p: string): string {
  try {
    return fs.realpathSync(p)
  } catch {
    return path.resolve(p)
  }
}

/** Default allowed roots: the vault and the user's home directory (existing, real paths). */
export function defaultRoots(vaultDir: string): string[] {
  const roots: string[] = []
  for (const r of [vaultDir, os.homedir()]) {
    if (!r) continue
    const real = realOrResolve(r)
    if (!roots.includes(real)) roots.push(real)
  }
  return roots
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

export interface ResolvedFile {
  /** Real absolute path (symlinks resolved). */
  abs: string
  /** Vault-relative path (forward slashes) when the file is inside the vault. */
  rel: string | null
  inVault: boolean
  size: number
}

export type ResolveResult = { ok: true; file: ResolvedFile } | { ok: false; error: string }

/**
 * Resolve a user/agent-supplied path (vault-relative or absolute) to a real file inside the allowed
 * roots. Directories, missing files and paths outside the roots are rejected with a clear message.
 */
export function resolveFileTarget(
  vaultDir: string,
  rawPath: string,
  opts: { roots?: string[]; baseDir?: string } = {},
): ResolveResult {
  const raw = (rawPath ?? '').trim().replace(/^["']|["']$/g, '')
  if (!raw) return { ok: false, error: 'path is required' }
  const candidate = path.isAbsolute(raw) ? raw : path.join(opts.baseDir ?? vaultDir, raw)
  let abs: string
  try {
    abs = fs.realpathSync(candidate)
  } catch {
    return { ok: false, error: `File not found: ${raw}` }
  }
  let stat: fs.Stats
  try {
    stat = fs.statSync(abs)
  } catch {
    return { ok: false, error: `File not found: ${raw}` }
  }
  if (!stat.isFile()) return { ok: false, error: `Not a file: ${raw}` }

  const roots = opts.roots ? opts.roots.map(realOrResolve) : defaultRoots(vaultDir)
  const vaultReal = realOrResolve(vaultDir)
  if (isInside(vaultReal, abs)) {
    return {
      ok: true,
      file: { abs, rel: path.relative(vaultReal, abs).split(path.sep).join('/'), inVault: true, size: stat.size },
    }
  }
  if (roots.some((r) => isInside(r, abs))) {
    return { ok: true, file: { abs, rel: null, inVault: false, size: stat.size } }
  }
  return { ok: false, error: `Path is outside the vault and your home folder: ${raw}` }
}

export interface TextReadResult {
  text: string
  truncated: boolean
  binary: boolean
}

/** Read a text file with caps; detects binary content (NUL bytes) and refuses huge files gracefully. */
export function readTextFile(abs: string, maxChars = FILE_TEXT_MAX_CHARS): TextReadResult {
  let fd: number | null = null
  try {
    fd = fs.openSync(abs, 'r')
    const size = fs.fstatSync(fd).size
    if (size > FILE_TEXT_MAX_BYTES) {
      return { text: '', truncated: true, binary: false }
    }
    const buf = Buffer.allocUnsafe(Math.min(size, Math.max(maxChars * 4, 4096)))
    const read = fs.readSync(fd, buf, 0, buf.length, 0)
    const slice = buf.subarray(0, read)
    for (let i = 0; i < Math.min(slice.length, 8192); i++) {
      if (slice[i] === 0) return { text: '', truncated: false, binary: true }
    }
    const raw = slice.toString('utf8')
    const text = raw.length > maxChars ? raw.slice(0, maxChars) : raw
    return { text, truncated: raw.length > maxChars || size > read, binary: false }
  } catch {
    return { text: '', truncated: false, binary: false }
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd)
      } catch {
        /* ignore */
      }
    }
  }
}

/** Short human display path: vault-relative inside the vault, absolute for external files. */
export function displayPath(file: ResolvedFile): string {
  return file.inVault && file.rel ? file.rel : file.abs
}

function expandHome(raw: string): string {
  if (raw === '~') return os.homedir()
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return path.join(os.homedir(), raw.slice(2))
  return raw
}

/**
 * Allowed roots for the file tools: the vault + home (defaultRoots) plus every configured extra root
 * (`files.roots` in flowr.yaml) that exists on disk. Realpath-resolved and deduped; missing or
 * non-directory entries are ignored so a stale config entry cannot break the tools.
 */
export function rootsFromConfig(vaultDir: string, extra: string[] = []): string[] {
  const roots = defaultRoots(vaultDir)
  for (const entry of extra) {
    const raw = (entry ?? '').trim()
    if (!raw) continue
    const candidate = path.isAbsolute(raw) || raw.startsWith('~') ? expandHome(raw) : path.resolve(vaultDir, raw)
    let real: string
    try {
      real = fs.realpathSync(candidate)
      if (!fs.statSync(real).isDirectory()) continue
    } catch {
      continue
    }
    if (!roots.includes(real)) roots.push(real)
  }
  return roots
}

/** True when `abs` (must already be realpath-resolved) is one of the roots or lives under one. */
export function isInsideRoot(roots: string[], abs: string): boolean {
  return roots.some((r) => isInside(realOrResolve(r), abs))
}

export interface ResolvedWriteTarget {
  /** Real absolute path of the target file (its parent chain is symlink-resolved). */
  abs: string
  /** Vault-relative path (forward slashes) when the target is inside the vault. */
  rel: string | null
  inVault: boolean
}

export type ResolveWriteResult = { ok: true; abs: string; inVault: boolean; rel: string | null } | { ok: false; error: string }

const PROTECTED_SEGMENTS = new Set(['.git', '.flowr'])

/**
 * Resolve a path that is about to be written (the file may not exist yet). The nearest existing
 * ancestor is realpath-resolved and must be inside the vault or one of the allowed roots; the
 * remaining segments are appended to it. Rejects traversal out of the roots, NUL bytes, `.git` /
 * `.flowr` inside the vault, existing directories, and paths whose parent is a file.
 */
export function resolveWriteTarget(
  vaultDir: string,
  rawPath: string,
  opts: { roots?: string[]; baseDir?: string } = {},
): ResolveWriteResult {
  const raw = (rawPath ?? '').trim().replace(/^["']|["']$/g, '')
  if (!raw) return { ok: false, error: 'path is required' }
  if (raw.includes('\0')) return { ok: false, error: 'Path contains invalid characters.' }
  const candidate = path.isAbsolute(raw) ? raw : path.join(opts.baseDir ?? vaultDir, raw)
  let cur = path.resolve(candidate)
  const rest: string[] = []
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur)
    if (parent === cur) return { ok: false, error: `Path is outside the vault and your allowed folders: ${raw}` }
    rest.unshift(path.basename(cur))
    cur = parent
  }
  let realAncestor: string
  let ancStat: fs.Stats
  try {
    realAncestor = fs.realpathSync(cur)
    ancStat = fs.statSync(realAncestor)
  } catch {
    return { ok: false, error: `Cannot access ${raw}.` }
  }
  if (rest.length && !ancStat.isDirectory()) return { ok: false, error: `Not a directory: ${raw}` }
  const abs = rest.length ? path.join(realAncestor, ...rest) : realAncestor

  try {
    const st = fs.statSync(abs)
    if (st.isDirectory()) return { ok: false, error: `Is a directory, not a file: ${raw}` }
  } catch {
    /* does not exist yet */
  }

  const roots = opts.roots ? opts.roots.map(realOrResolve) : defaultRoots(vaultDir)
  const vaultReal = realOrResolve(vaultDir)
  if (isInside(vaultReal, abs)) {
    const rel = path.relative(vaultReal, abs).split(path.sep).join('/')
    if (rel.split('/').some((seg) => PROTECTED_SEGMENTS.has(seg))) {
      return { ok: false, error: `Cannot write inside .flowr or .git: ${raw}` }
    }
    return { ok: true, abs, inVault: true, rel }
  }
  if (roots.some((r) => isInside(r, abs))) {
    return { ok: true, abs, inVault: false, rel: null }
  }
  return { ok: false, error: `Path is outside the vault and your allowed folders: ${raw}` }
}

export interface ResolvedDir {
  /** Real absolute path of the directory. */
  abs: string
  inVault: boolean
  /** Vault-relative path ('' for the vault root itself); null when outside the vault. */
  rel: string | null
}

export type ResolveDirResult = { ok: true; dir: ResolvedDir } | { ok: false; error: string }

/** Resolve a directory to list: omitted/empty means the vault root; must exist and be a directory. */
export function resolveDirTarget(
  vaultDir: string,
  rawPath: string | undefined,
  opts: { roots?: string[]; baseDir?: string } = {},
): ResolveDirResult {
  const raw = (rawPath ?? '').trim().replace(/^["']|["']$/g, '')
  const base = opts.baseDir ?? vaultDir
  const candidate = raw ? (path.isAbsolute(raw) ? raw : path.join(base, raw)) : base
  let abs: string
  let stat: fs.Stats
  try {
    abs = fs.realpathSync(candidate)
    stat = fs.statSync(abs)
  } catch {
    return { ok: false, error: `Folder not found: ${raw || vaultDir}` }
  }
  if (!stat.isDirectory()) return { ok: false, error: `Not a folder: ${raw}` }
  const roots = opts.roots ? opts.roots.map(realOrResolve) : defaultRoots(vaultDir)
  const vaultReal = realOrResolve(vaultDir)
  if (isInside(vaultReal, abs)) {
    return { ok: true, dir: { abs, inVault: true, rel: path.relative(vaultReal, abs).split(path.sep).join('/') } }
  }
  if (roots.some((r) => isInside(r, abs))) return { ok: true, dir: { abs, inVault: false, rel: null } }
  return { ok: false, error: `Path is outside the vault and your allowed folders: ${raw}` }
}

/** Kinds the file tools never treat as text: media/PDF are for the viewer and attachment tools. */
export const NON_TEXT_KINDS: readonly FileKind[] = ['image', 'pdf', 'docx', 'pptx', 'audio', 'video']

/** True for files the file tools may read/edit as text (text and html; html counts as editable text). */
export function isTextFilePath(abs: string): boolean {
  const kind = classifyFile(abs)
  return kind === 'text' || kind === 'html'
}
