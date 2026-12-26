import * as fs from 'node:fs'
import * as path from 'node:path'
import { createHash } from 'node:crypto'

/**
 * Vault maintenance: deterministic audit + safe archiving.
 *
 * The audit only reads files and proposes candidates — nothing is changed until
 * archiveCategories() runs (after the user approves categories in the Home widget or on an
 * approval card). Archived files are MOVED into `.flowr/archive/<timestamp>/<original path>`,
 * never deleted, so undo = move them back.
 */

export type MaintenanceCategoryId =
  | 'empty_notes'
  | 'duplicate_notes'
  | 'stale_notes'
  | 'unused_assets'
  | 'old_chats'
  | 'old_tasks'

export interface MaintenanceItem {
  /** Vault-relative POSIX path. */
  path: string
  /** Human label (note title / file name). */
  title: string
  /** Why this item is a candidate. */
  reason: string
  /** Size in bytes when relevant. */
  bytes?: number
  /** For duplicates: the copy that is kept. */
  keepPath?: string
}

export interface MaintenanceCategory {
  id: MaintenanceCategoryId
  label: string
  description: string
  /** Total candidates (items may be capped for display). */
  count: number
  bytes: number
  /** Preview list (capped at PREVIEW_LIMIT). */
  items: MaintenanceItem[]
}

export interface MaintenanceAudit {
  generatedAt: string
  /** True when no candidates were found. */
  healthy: boolean
  totalItems: number
  totalBytes: number
  categories: MaintenanceCategory[]
}

export interface MaintenanceRun {
  at: string
  archivedTo: string
  moved: number
  categories: Array<{ id: MaintenanceCategoryId; label: string; moved: number; paths: string[] }>
}

export interface MaintenanceResult {
  ok: boolean
  run?: MaintenanceRun
  error?: string
}

export const STALE_NOTE_DAYS = 90
export const OLD_CHAT_DAYS = 180
export const OLD_TASK_DAYS = 90
export const UNUSED_ASSET_DAYS = 7
const PREVIEW_LIMIT = 40
const MAX_ITEMS = 500
const DAY_MS = 24 * 60 * 60 * 1000

const CATEGORY_ORDER: MaintenanceCategoryId[] = [
  'empty_notes',
  'duplicate_notes',
  'stale_notes',
  'unused_assets',
  'old_chats',
  'old_tasks',
]

const META: Record<MaintenanceCategoryId, { label: string; description: string }> = {
  empty_notes: { label: 'Empty notes', description: 'Notes with no content beyond frontmatter.' },
  duplicate_notes: { label: 'Duplicate notes', description: 'Exact copies — the newest one is kept, the others are archived.' },
  stale_notes: { label: 'Stale notes', description: 'Untouched for 90+ days and not linked from any other note.' },
  unused_assets: { label: 'Unused images & files', description: 'Files in assets/ not referenced by any note, canvas or chat and older than 7 days.' },
  old_chats: { label: 'Old chats', description: 'Chats older than 180 days that are not starred.' },
  old_tasks: { label: 'Finished old tasks', description: 'Completed tasks untouched for 90+ days.' },
}

function listFilesRel(vaultDir: string, relDir: string, filter?: (rel: string) => boolean): string[] {
  const out: string[] = []
  const walk = (rel: string) => {
    let entries: fs.Dirent[] = []
    try {
      entries = fs.readdirSync(path.join(vaultDir, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue
      const next = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) {
        if (e.name === 'node_modules') continue
        walk(next)
      } else if (e.isFile()) {
        if (!filter || filter(next)) out.push(next)
      }
    }
  }
  walk(relDir)
  return out.sort()
}

function splitFrontmatter(raw: string): { fm: Record<string, string>; body: string } {
  const text = raw.replace(/^\uFEFF/, '')
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!m) return { fm: {}, body: text }
  const fm: Record<string, string> = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (kv) fm[kv[1].toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, '')
  }
  return { fm, body: text.slice(m[0].length) }
}

function titleOf(rel: string, fm: Record<string, string>): string {
  if (fm.title) return fm.title
  const base = path.posix.basename(rel, path.posix.extname(rel))
  return base.replace(/[-_]+/g, ' ').trim() || base
}

function statMs(vaultDir: string, rel: string): number {
  try {
    return fs.statSync(path.join(vaultDir, rel)).mtimeMs
  } catch {
    return 0
  }
}

function sizeOf(vaultDir: string, rel: string): number {
  try {
    return fs.statSync(path.join(vaultDir, rel)).size
  } catch {
    return 0
  }
}

function isArchivedNote(fm: Record<string, string>): boolean {
  return fm.archived === 'true' || fm.archive === 'true' || fm.tags?.includes('archived') === true
}

function isFavorite(fm: Record<string, string>): boolean {
  return fm.favorite === 'true' || fm.starred === 'true'
}

function isDoneTask(fm: Record<string, string>): boolean {
  const s = (fm.status ?? fm.done ?? '').toLowerCase()
  return s === 'done' || s === 'completed' || s === 'complete' || fm.done === 'true'
}

/** Body text with markdown noise stripped — used to detect effectively-empty notes. */
function meaningfulBody(body: string): string {
  return body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/[#>*_`~\-|:>[\]()\s]/g, '')
    .trim()
}

/** Truly empty = no text and no embedded image (image-only notes still carry content). */
function isEmptyNoteBody(body: string): boolean {
  const trimmed = body.trim()
  if (!trimmed) return true
  // Long bodies are never empty; skipping regexes here also avoids catastrophic backtracking on huge notes.
  if (trimmed.length > 8000) return false
  const cleaned = trimmed.replace(/<!--[\s\S]*?-->/g, '').trim()
  if (!cleaned) return true
  if (cleaned.includes('![') && cleaned.includes('](')) return false
  return meaningfulBody(cleaned).length === 0
}

function hashBody(body: string): string {
  const norm = body.replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim().toLowerCase()
  return createHash('sha256').update(norm).digest('hex')
}

function readTextSafe(vaultDir: string, rel: string): string {
  try {
    return fs.readFileSync(path.join(vaultDir, rel), 'utf8')
  } catch {
    return ''
  }
}

/** Collect all vault text that may reference an asset (notes, canvases, chats, tasks). */
function referenceCorpus(vaultDir: string): string[] {
  const files = [
    ...listFilesRel(vaultDir, 'notes', (r) => r.endsWith('.md')),
    ...listFilesRel(vaultDir, 'canvases', (r) => r.endsWith('.md')),
    ...listFilesRel(vaultDir, 'chats', (r) => r.endsWith('.md')),
    ...listFilesRel(vaultDir, 'tasks', (r) => r.endsWith('.md')),
  ]
  const chunks: string[] = []
  for (const f of files) chunks.push(readTextSafe(vaultDir, f))
  return chunks
}

/** Deterministic vault audit — read-only, cheap, never throws on a missing folder. */
export function auditVault(vaultDir: string, now: number = Date.now(), previewLimit: number = PREVIEW_LIMIT): MaintenanceAudit {
  const notes = listFilesRel(vaultDir, 'notes', (r) => r.endsWith('.md'))
  const noteTexts = new Map<string, { fm: Record<string, string>; body: string; raw: string }>()
  for (const rel of notes) {
    const raw = readTextSafe(vaultDir, rel)
    const { fm, body } = splitFrontmatter(raw)
    noteTexts.set(rel, { fm, body, raw })
  }

  // ---- empty notes ----
  const emptyItems: MaintenanceItem[] = []
  for (const [rel, n] of noteTexts) {
    if (isArchivedNote(n.fm)) continue
    if (isEmptyNoteBody(n.body) && Object.keys(n.fm).length <= 4) {
      emptyItems.push({ path: rel, title: titleOf(rel, n.fm), reason: 'no content' })
      if (emptyItems.length >= MAX_ITEMS) break
    }
  }

  // ---- duplicate notes (same normalized body, non-empty) ----
  const byHash = new Map<string, string[]>()
  for (const [rel, n] of noteTexts) {
    if (isArchivedNote(n.fm)) continue
    const norm = n.body.replace(/\s+/g, ' ').trim()
    if (norm.length < 20) continue // tiny notes are caught as empty/stubs instead
    const h = hashBody(n.body)
    const arr = byHash.get(h) ?? []
    arr.push(rel)
    byHash.set(h, arr)
  }
  const duplicateItems: MaintenanceItem[] = []
  for (const group of byHash.values()) {
    if (group.length < 2) continue
    const sorted = [...group].sort((a, b) => statMs(vaultDir, b) - statMs(vaultDir, a) || a.localeCompare(b))
    const keep = sorted[0]
    for (const dup of sorted.slice(1)) {
      duplicateItems.push({
        path: dup,
        title: titleOf(dup, noteTexts.get(dup)?.fm ?? {}),
        reason: `same content as ${keep}`,
        keepPath: keep,
      })
      if (duplicateItems.length >= MAX_ITEMS) break
    }
    if (duplicateItems.length >= MAX_ITEMS) break
  }

  // ---- stale notes: 90+ days old, no inbound mention from any other note ----
  const staleItems: MaintenanceItem[] = []
  const cutoffStale = now - STALE_NOTE_DAYS * DAY_MS
  const allText = [...noteTexts.values()].map((n) => n.raw.toLowerCase())
  for (const [rel, n] of noteTexts) {
    if (isArchivedNote(n.fm)) continue
    if (statMs(vaultDir, rel) >= cutoffStale) continue
    if (isEmptyNoteBody(n.body)) continue // empty notes are their own category
    const stem = path.posix.basename(rel, '.md').toLowerCase()
    const title = titleOf(rel, n.fm).toLowerCase()
    const needleA = `/${stem}`
    const needleB = `${stem}.md`
    const needleC = `[[${stem}`
    const needleD = title.length >= 4 ? `[[${title}` : null
    let referenced = false
    for (const raw of allText) {
      // crude "is this the same file?" check: compare against every other note's raw text
      if (raw === n.raw.toLowerCase()) continue
      if (raw.includes(needleA) || raw.includes(needleB) || raw.includes(needleC) || (needleD && raw.includes(needleD))) {
        referenced = true
        break
      }
    }
    if (referenced) continue
    const days = Math.max(1, Math.floor((now - statMs(vaultDir, rel)) / DAY_MS))
    staleItems.push({ path: rel, title: titleOf(rel, n.fm), reason: `untouched ${days} days, not linked` })
    if (staleItems.length >= MAX_ITEMS) break
  }

  // ---- unused assets (outside assets/chat, older than 7 days, unreferenced anywhere) ----
  const corpus = referenceCorpus(vaultDir).join('\n').toLowerCase()
  const assetFiles = listFilesRel(vaultDir, 'assets', (r) => !r.startsWith('assets/chat/'))
  const cutoffAsset = now - UNUSED_ASSET_DAYS * DAY_MS
  const unusedAssets: MaintenanceItem[] = []
  for (const rel of assetFiles) {
    if (rel.endsWith('.md')) continue
    if (statMs(vaultDir, rel) >= cutoffAsset) continue
    const base = path.posix.basename(rel).toLowerCase()
    if (corpus.includes(rel.toLowerCase()) || corpus.includes(base)) continue
    unusedAssets.push({ path: rel, title: base, reason: 'not referenced', bytes: sizeOf(vaultDir, rel) })
  }

  // ---- old chats (180+ days, not starred) ----
  const chatFiles = listFilesRel(vaultDir, 'chats', (r) => r.endsWith('.md'))
  const cutoffChat = now - OLD_CHAT_DAYS * DAY_MS
  const oldChats: MaintenanceItem[] = []
  for (const rel of chatFiles) {
    if (statMs(vaultDir, rel) >= cutoffChat) continue
    const { fm } = splitFrontmatter(readTextSafe(vaultDir, rel))
    if (isFavorite(fm)) continue
    const days = Math.floor((now - statMs(vaultDir, rel)) / DAY_MS)
    oldChats.push({ path: rel, title: titleOf(rel, fm), reason: `last active ${days} days ago` })
    if (oldChats.length >= MAX_ITEMS) break
  }

  // ---- old completed tasks ----
  const taskFiles = listFilesRel(vaultDir, 'tasks', (r) => r.endsWith('.md'))
  const cutoffTask = now - OLD_TASK_DAYS * DAY_MS
  const oldTasks: MaintenanceItem[] = []
  for (const rel of taskFiles) {
    if (statMs(vaultDir, rel) >= cutoffTask) continue
    const { fm } = splitFrontmatter(readTextSafe(vaultDir, rel))
    if (!isDoneTask(fm)) continue
    const days = Math.floor((now - statMs(vaultDir, rel)) / DAY_MS)
    oldTasks.push({ path: rel, title: titleOf(rel, fm), reason: `done, untouched ${days} days` })
    if (oldTasks.length >= MAX_ITEMS) break
  }

  const categoryOf = (id: MaintenanceCategoryId, items: MaintenanceItem[]): MaintenanceCategory => ({
    id,
    label: META[id].label,
    description: META[id].description,
    count: items.length,
    bytes: items.reduce((n, it) => n + (it.bytes ?? 0), 0),
    items: items.slice(0, previewLimit),
  })

  const categories = CATEGORY_ORDER.map((id) =>
    categoryOf(id, {
      empty_notes: emptyItems,
      duplicate_notes: duplicateItems,
      stale_notes: staleItems,
      unused_assets: unusedAssets,
      old_chats: oldChats,
      old_tasks: oldTasks,
    }[id]),
  )
  const totalItems = categories.reduce((n, c) => n + c.count, 0)
  const totalBytes = categories.reduce((n, c) => n + c.bytes, 0)
  return { generatedAt: new Date(now).toISOString(), healthy: totalItems === 0, totalItems, totalBytes, categories }
}

function safeArchiveMove(vaultDir: string, rel: string, stamp: string): boolean {
  const root = path.resolve(vaultDir)
  const src = path.resolve(vaultDir, rel)
  if (!src.startsWith(root + path.sep)) return false
  if (!fs.existsSync(src) || !fs.statSync(src).isFile()) return false
  if (rel === 'flowr.yaml' || rel === 'AGENTS.md' || rel.startsWith('.flowr/')) return false
  const dest = path.resolve(vaultDir, '.flowr', 'archive', stamp, rel)
  if (!dest.startsWith(root + path.sep)) return false
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  try {
    fs.renameSync(src, dest)
  } catch {
    // cross-device fallback
    fs.copyFileSync(src, dest)
    fs.unlinkSync(src)
  }
  return true
}

function stampFor(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

/**
 * Archive every candidate in the selected categories into `.flowr/archive/<timestamp>/`.
 * Re-runs the audit first so the moved set matches what the user just approved (plus any new
 * candidates in the same categories). Returns the run record; caller rebuilds the index.
 */
export function archiveCategories(vaultDir: string, categories: MaintenanceCategoryId[]): MaintenanceResult {
  const wanted = CATEGORY_ORDER.filter((id) => categories.includes(id))
  if (!wanted.length) return { ok: false, error: 'Pick at least one category to tidy.' }
  const audit = auditVault(vaultDir)
  const now = new Date()
  const stamp = stampFor(now)
  const results: MaintenanceRun['categories'] = []
  let moved = 0
  for (const id of wanted) {
    const cat = audit.categories.find((c) => c.id === id)
    if (!cat || cat.count === 0) {
      results.push({ id, label: META[id].label, moved: 0, paths: [] })
      continue
    }
    // Recompute the full candidate list for the category (the audit preview is capped).
    const full = fullCategoryItems(vaultDir, id)
    const movedPaths: string[] = []
    for (const item of full) {
      if (safeArchiveMove(vaultDir, item.path, stamp)) {
        movedPaths.push(item.path)
        moved += 1
      }
    }
    results.push({ id, label: META[id].label, moved: movedPaths.length, paths: movedPaths.slice(0, PREVIEW_LIMIT) })
  }
  const run: MaintenanceRun = {
    at: now.toISOString(),
    archivedTo: `.flowr/archive/${stamp}`,
    moved,
    categories: results,
  }
  appendMaintenanceLog(vaultDir, run)
  return { ok: true, run }
}

/** Full candidate list for one category (uncapped preview), recomputed from disk at tidy time. */
function fullCategoryItems(vaultDir: string, id: MaintenanceCategoryId): MaintenanceItem[] {
  const all = auditVault(vaultDir, Date.now(), MAX_ITEMS)
  return all.categories.find((c) => c.id === id)?.items ?? []
}

function maintenanceLogPath(vaultDir: string): string {
  return path.join(vaultDir, '.flowr', 'logs', 'maintenance.jsonl')
}

function appendMaintenanceLog(vaultDir: string, run: MaintenanceRun): void {
  try {
    const file = maintenanceLogPath(vaultDir)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.appendFileSync(file, JSON.stringify(run) + '\n', 'utf8')
  } catch {
    /* logging is best-effort */
  }
}

/** Last maintenance run recorded in `.flowr/logs/maintenance.jsonl` (or null). */
export function readLastMaintenance(vaultDir: string): MaintenanceRun | null {
  try {
    const lines = fs
      .readFileSync(maintenanceLogPath(vaultDir), 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
    if (!lines.length) return null
    return JSON.parse(lines[lines.length - 1]) as MaintenanceRun
  } catch {
    return null
  }
}
