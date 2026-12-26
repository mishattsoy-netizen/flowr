import * as fs from 'node:fs'
import * as path from 'node:path'
import type { VaultRepo } from '@/lib/vault/repo'
import { slugify } from '@/lib/vault/schemas'
import { convertMarkdown, type ConvertFrom } from './convert'
import { extractDocumentText } from '@/lib/vault/documentExtract'

/**
 * Deterministic content-library import (slice 3 of docs/vault-agent-scope.md).
 *
 * A library is an ordinary folder of files. Markdown / text / HTML / docx / xlsx / pptx / epub /
 * csv / tsv become notes under notes/<same folders>; images and every other file are copied
 * into assets/<same folders>. Hidden entries, node_modules and symlinks are skipped. The source
 * folder is only read. Existing target files are never overwritten (a numeric suffix is added).
 */

export const MAX_IMPORT_FILES = 400
export const MAX_IMPORT_BYTES = 250 * 1024 * 1024
export const MAX_IMPORT_NOTE_CHARS = 190_000
const MAX_DEPTH = 8

export type ImportNoteFormat = 'markdown' | 'text' | 'html' | 'docx' | 'xlsx' | 'pptx' | 'epub' | 'csv' | 'tsv'

const NOTE_FORMATS: Record<string, ImportNoteFormat> = {
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.txt': 'text',
  '.text': 'text',
  '.html': 'html',
  '.htm': 'html',
  '.docx': 'docx',
  '.xlsx': 'xlsx',
  '.pptx': 'pptx',
  '.epub': 'epub',
  '.csv': 'csv',
  '.tsv': 'tsv',
}
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif', '.bmp', '.ico'])
const SKIP_DIRS = new Set(['node_modules', '__macosx'])
const SKIP_FILES = new Set(['thumbs.db', 'desktop.ini', '.ds_store'])

export interface ImportEntry {
  /** Path relative to the library root, forward slashes. */
  rel: string
  abs: string
  kind: 'note' | 'asset'
  /** Note format for kind 'note'; 'image' or 'file' for assets. */
  format: ImportNoteFormat | 'image' | 'file'
  size: number
}

export interface ImportPlan {
  sourceDir: string
  entries: ImportEntry[]
  notes: number
  assets: number
  images: number
  bytes: number
  byFormat: Record<string, number>
  skipped: Array<{ rel: string; reason: string }>
}

/** Read-only scan of a content library: what would be converted, what copied, what skipped. */
export function planLibraryImport(sourceDir: string): { ok: true; plan: ImportPlan } | { ok: false; error: string } {
  const root = path.resolve(sourceDir)
  let stat: fs.Stats
  try {
    stat = fs.statSync(root)
  } catch {
    return { ok: false, error: `There is no folder at ${root}.` }
  }
  if (!stat.isDirectory()) return { ok: false, error: `${root} is a file, not a folder — pass the content library folder.` }
  if (fs.existsSync(path.join(root, 'flowr.yaml'))) {
    return {
      ok: false,
      error: `${root} is already a Flowr vault — use vault_add (with repair: true if needed) or vault_copy instead of importing it as a library.`,
    }
  }
  const entries: ImportEntry[] = []
  const skipped: ImportPlan['skipped'] = []
  const walk = (dir: string, relDir: string, depth: number): void => {
    if (depth > MAX_DEPTH) {
      skipped.push({ rel: relDir || '.', reason: 'folder nested too deep' })
      return
    }
    let dirents: fs.Dirent[]
    try {
      dirents = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      skipped.push({ rel: relDir || '.', reason: 'unreadable' })
      return
    }
    dirents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const e of dirents) {
      const rel = relDir ? `${relDir}/${e.name}` : e.name
      if (e.isSymbolicLink()) {
        skipped.push({ rel, reason: 'symlink — not followed' })
        continue
      }
      if (e.name.startsWith('.')) {
        skipped.push({ rel, reason: 'hidden' })
        continue
      }
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name.toLowerCase())) {
          skipped.push({ rel, reason: 'system folder' })
          continue
        }
        walk(path.join(dir, e.name), rel, depth + 1)
        continue
      }
      if (!e.isFile()) continue
      if (SKIP_FILES.has(e.name.toLowerCase())) {
        skipped.push({ rel, reason: 'system file' })
        continue
      }
      const abs = path.join(dir, e.name)
      let size = 0
      try {
        size = fs.statSync(abs).size
      } catch {
        skipped.push({ rel, reason: 'unreadable' })
        continue
      }
      const ext = path.extname(e.name).toLowerCase()
      const fmt = NOTE_FORMATS[ext]
      entries.push(
        fmt
          ? { rel, abs, kind: 'note', format: fmt, size }
          : { rel, abs, kind: 'asset', format: IMAGE_EXT.has(ext) ? 'image' : 'file', size },
      )
    }
  }
  walk(root, '', 0)
  if (!entries.length) {
    return {
      ok: false,
      error: `No importable files found in ${root}${skipped.length ? ` (${skipped.length} hidden/system entries skipped)` : ''}.`,
    }
  }
  if (entries.length > MAX_IMPORT_FILES) {
    return {
      ok: false,
      error: `The library has ${entries.length} files — the importer handles up to ${MAX_IMPORT_FILES} per run. Import a subfolder, or split the library into batches.`,
    }
  }
  const bytes = entries.reduce((n, e) => n + e.size, 0)
  if (bytes > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      error: `The library is ${Math.round(bytes / (1024 * 1024))} MB — the importer handles up to ${Math.round(MAX_IMPORT_BYTES / (1024 * 1024))} MB per run. Split it into subfolders.`,
    }
  }
  const byFormat: Record<string, number> = {}
  for (const e of entries) byFormat[e.format] = (byFormat[e.format] ?? 0) + 1
  return {
    ok: true,
    plan: {
      sourceDir: root,
      entries,
      notes: entries.filter((e) => e.kind === 'note').length,
      assets: entries.filter((e) => e.kind === 'asset').length,
      images: entries.filter((e) => e.format === 'image').length,
      bytes,
      byFormat,
      skipped,
    },
  }
}

/** Naive RFC-4180-ish delimited parser, capped at 201 rows. */
function parseDelimited(text: string, delim: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === delim) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      cell = ''
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
      if (rows.length >= 201) return rows
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    if (row.length > 1 || row[0] !== '') rows.push(row)
  }
  return rows.slice(0, 201)
}

/** CSV / TSV → a Markdown table (first row = header, max 20 columns and 200 data rows). */
export function csvToMarkdown(text: string, delim: string): string {
  const rows = parseDelimited(text.replace(/^\uFEFF/, ''), delim)
  if (!rows.length) return ''
  const width = Math.min(20, Math.max(...rows.slice(0, 60).map((r) => r.length)))
  const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cell(cells[i] ?? '')).join(' | ')} |`
  const out = [line(rows[0]), `| ${Array.from({ length: width }, () => '---').join(' | ')} |`]
  for (const r of rows.slice(1)) out.push(line(r))
  return out.join('\n')
}

function firstHeading(md: string): string | undefined {
  for (const line of md.split('\n')) {
    const m = /^#{1,3}\s+(.+?)\s*#*\s*$/.exec(line.trim())
    if (m && m[1].trim()) return m[1].trim()
  }
  return undefined
}

function frontTitle(raw: string): string | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)
  if (!m) return undefined
  const t = /^\s*title\s*:\s*["']?(.+?)["']?\s*$/m.exec(m[1])
  return t?.[1]?.trim() || undefined
}

function htmlTitle(raw: string): string | undefined {
  const t = /<title[^>]*>([^<]+)<\/title>/i.exec(raw) ?? /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(raw)
  return t ? t[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() || undefined : undefined
}

function stem(rel: string): string {
  return path.posix.basename(rel).replace(/\.[^.]+$/, '')
}

function uniqueRel(vaultDir: string, rel: string): string {
  const exists = (r: string) => fs.existsSync(path.join(vaultDir, ...r.split('/')))
  if (!exists(rel)) return rel
  const ext = path.posix.extname(rel)
  const base = rel.slice(0, rel.length - ext.length)
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base}-${n}${ext}`
    if (!exists(candidate)) return candidate
  }
  return `${base}-${Date.now()}${ext}`
}

/** Rewrite relative image/file links in imported markdown to the copied asset paths. */
function rewriteLinks(md: string, sourceRel: string, assetByRel: Map<string, string>): string {
  const srcDir = path.posix.dirname(sourceRel)
  return md.replace(/(!?)\[([^\]]*)\]\(([^)\s]+)([^)]*)\)/g, (all, bang: string, label: string, url: string) => {
    const u = url.trim()
    if (!u || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(u) || u.startsWith('#') || u.startsWith('/')) return all
    let target = u
    try {
      target = decodeURIComponent(u)
    } catch {
      /* keep raw */
    }
    target = target.split('#')[0].replace(/^\.\//, '')
    if (!target) return all
    const candidates = [
      path.posix.normalize(path.posix.join(srcDir === '.' ? '' : srcDir, target)),
      path.posix.normalize(target),
    ]
    const hit = candidates
      .map((c) => assetByRel.get(c.toLowerCase()) ?? assetByRel.get(path.posix.basename(c).toLowerCase()))
      .find(Boolean)
    if (!hit) return all
    return bang === '!' ? `![${label}](${hit})` : `[${label}](flowr:file/${hit})`
  })
}

export interface ImportResult {
  notes: Array<{ from: string; path: string; title: string; chars: number }>
  assets: Array<{ from: string; path: string }>
  skipped: Array<{ rel: string; reason: string }>
  truncated: string[]
}

/** Execute a plan against a vault (repo bound to vaultDir). Assets first, then notes. */
export async function runLibraryImport(plan: ImportPlan, target: { repo: VaultRepo; vaultDir: string }): Promise<ImportResult> {
  const { repo, vaultDir } = target
  const result: ImportResult = { notes: [], assets: [], skipped: [...plan.skipped], truncated: [] }
  const assetByRel = new Map<string, string>()

  // Phase 1 — assets (images + every other non-note file) → assets/<same folders>.
  for (const e of plan.entries.filter((x) => x.kind === 'asset')) {
    try {
      const destRel = uniqueRel(vaultDir, `assets/${e.rel}`)
      const destAbs = path.join(vaultDir, ...destRel.split('/'))
      fs.mkdirSync(path.dirname(destAbs), { recursive: true })
      fs.copyFileSync(e.abs, destAbs)
      result.assets.push({ from: e.rel, path: destRel })
      assetByRel.set(e.rel.toLowerCase(), destRel)
      const base = path.posix.basename(e.rel).toLowerCase()
      if (!assetByRel.has(base)) assetByRel.set(base, destRel)
    } catch (err) {
      result.skipped.push({ rel: e.rel, reason: `could not copy (${err instanceof Error ? err.message : String(err)})` })
    }
  }

  // Phase 2 — notes. Pre-map each note file to its expected vault path so wiki links inside the
  // library resolve to flowr:note/... links (slugify is deterministic; collisions get -2 and the
  // map is refreshed with the real path after each note is created).
  const noteEntries = plan.entries.filter((x) => x.kind === 'note')
  const noteMap = new Map<string, string>()
  const estimated: Array<{ entry: ImportEntry; title: string }> = []
  for (const e of noteEntries) {
    let title = stem(e.rel)
    try {
      if (e.format === 'markdown' || e.format === 'text') {
        const head = fs.readFileSync(e.abs, 'utf8').slice(0, 6000)
        title = frontTitle(head) ?? firstHeading(head) ?? title
      } else if (e.format === 'html') {
        title = htmlTitle(fs.readFileSync(e.abs, 'utf8').slice(0, 20_000)) ?? title
      }
    } catch {
      /* keep the file stem as the title */
    }
    estimated.push({ entry: e, title })
    const dir = path.posix.dirname(e.rel)
    const parent = dir === '.' || dir === '' ? 'notes' : `notes/${dir}`
    const estPath = `${parent}/${slugify(title)}.md`
    for (const k of [stem(e.rel), e.rel.replace(/\.[^.]+$/, ''), title]) {
      const key = k.toLowerCase()
      if (key && !noteMap.has(key)) noteMap.set(key, estPath)
    }
  }
  const resolveNote = (t: string) => noteMap.get(t.trim().toLowerCase()) ?? null
  const resolveAsset = (t: string) =>
    assetByRel.get(path.posix.basename(t.trim()).toLowerCase()) ?? assetByRel.get(t.trim().toLowerCase()) ?? null

  for (const { entry: e, title: estTitle } of estimated) {
    try {
      const fmt = e.format as ImportNoteFormat
      let raw: string
      if (fmt === 'docx' || fmt === 'xlsx' || fmt === 'pptx' || fmt === 'epub') {
        const ex = await extractDocumentText(fs.readFileSync(e.abs), path.basename(e.rel))
        if (!ex.text.trim()) {
          result.skipped.push({ rel: e.rel, reason: ex.notice ? `no text extracted — ${ex.notice}` : 'no text could be extracted' })
          continue
        }
        raw = ex.text
      } else {
        raw = fs.readFileSync(e.abs, 'utf8')
      }
      let text: string
      let from: ConvertFrom
      if (fmt === 'markdown') {
        text = raw
        from = 'obsidian'
      } else if (fmt === 'html') {
        text = raw
        from = 'html'
      } else if (fmt === 'csv') {
        text = csvToMarkdown(raw, ',')
        from = 'plain'
      } else if (fmt === 'tsv') {
        text = csvToMarkdown(raw, '\t')
        from = 'plain'
      } else {
        text = raw
        from = 'plain'
      }
      const conv = convertMarkdown(text, { from, resolveNote, resolveAsset })
      let md = rewriteLinks(conv.markdown, e.rel, assetByRel)
      if (md.length > MAX_IMPORT_NOTE_CHARS) {
        md = `${md.slice(0, MAX_IMPORT_NOTE_CHARS)}\n\n… [truncated at import — the source file is larger than ${MAX_IMPORT_NOTE_CHARS.toLocaleString()} characters]\n`
        result.truncated.push(e.rel)
      }
      const title = conv.title?.trim() || firstHeading(md) || estTitle || stem(e.rel)
      const dir = path.posix.dirname(e.rel)
      const parentPath = dir === '.' || dir === '' ? 'notes' : `notes/${dir}`
      const entity = await repo.createNote({
        title,
        parentPath,
        tags: conv.tags.length ? conv.tags : undefined,
        markdown: md,
      })
      result.notes.push({ from: e.rel, path: entity.path, title, chars: md.length })
      const realNoExt = entity.path.replace(/\.md$/, '')
      for (const k of [stem(e.rel), e.rel.replace(/\.[^.]+$/, ''), title, realNoExt, entity.path]) {
        const key = k.toLowerCase()
        if (key) noteMap.set(key, entity.path)
      }
    } catch (err) {
      result.skipped.push({ rel: e.rel, reason: `could not import (${err instanceof Error ? err.message : String(err)})` })
    }
  }
  return result
}
