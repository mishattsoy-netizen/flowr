import * as fs from 'node:fs'
import * as path from 'node:path'
import { parse as parseYaml } from 'yaml'
import { designRoot, readDesignConfig, writeDesignConfig, findDesignSystem, DESIGN_SLUG_RE } from './store'

/**
 * Shipped (bundled) design systems library: `src/lib/design/library/<slug>/`.
 * Installed copies live in the vault under `design/<slug>/` and are plain user files afterwards.
 * `flowr.yaml design.seeded` records which library slugs were already offered once, so a removed
 * system is never re-added automatically (same bookkeeping as skills).
 */

export interface LibraryDesignSystem {
  slug: string
  name: string
  description: string
  tags: string[]
  /** True for the default shipped system (flowr — the note-editor look). */
  default: boolean
}

export function designLibraryRoot(): string {
  return path.join(process.cwd(), 'src', 'lib', 'design', 'library')
}

function readFrontmatter(designMd: string): Record<string, unknown> {
  try {
    const raw = fs.readFileSync(designMd, 'utf8').replace(/^\uFEFF/, '')
    const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)
    if (!m) return {}
    return ((parseYaml(m[1]) ?? {}) as Record<string, unknown>) || {}
  } catch {
    return {}
  }
}

/** Bundled design systems available in the app library (sorted by name). */
export function listLibraryDesignSystems(root: string = designLibraryRoot()): LibraryDesignSystem[] {
  const out: LibraryDesignSystem[] = []
  let dirs: fs.Dirent[] = []
  try {
    dirs = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return out
  }
  for (const d of dirs) {
    if (!d.isDirectory() || d.name.startsWith('.') || !DESIGN_SLUG_RE.test(d.name)) continue
    const designMd = path.join(root, d.name, 'DESIGN.md')
    if (!fs.existsSync(designMd)) continue
    const fm = readFrontmatter(designMd)
    out.push({
      slug: d.name,
      name: typeof fm.name === 'string' && fm.name.trim() ? fm.name.trim() : d.name,
      description: typeof fm.description === 'string' ? fm.description.trim() : '',
      tags: Array.isArray(fm.tags) ? fm.tags.filter((t): t is string => typeof t === 'string') : [],
      default: fm.default === true,
    })
  }
  return out.sort((a, b) => Number(b.default) - Number(a.default) || a.name.localeCompare(b.name))
}

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true })
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue
    const s = path.join(src, e.name)
    const d = path.join(dest, e.name)
    if (e.isDirectory()) copyDir(s, d)
    else if (e.isFile()) fs.copyFileSync(s, d)
  }
}

/** Copy one library design system into the vault (no-op with an error message when it exists). */
export function installDesignSystemFromLibrary(
  vaultDir: string,
  slug: string,
  root: string = designLibraryRoot(),
): { ok: true; slug: string; installed: boolean } | { ok: false; error: string } {
  const lib = listLibraryDesignSystems(root).find((d) => d.slug === slug)
  if (!lib) return { ok: false, error: `Unknown library design system "${slug}".` }
  const existing = findDesignSystem(vaultDir, lib.slug)
  if (existing) return { ok: false, error: `Design system "${lib.slug}" is already installed (design/${existing.slug}/).` }
  try {
    copyDir(path.join(root, lib.slug), path.join(designRoot(vaultDir), lib.slug))
  } catch (err) {
    return { ok: false, error: `Could not install design/${lib.slug}/: ${err instanceof Error ? err.message : String(err)}` }
  }
  const cfg = readDesignConfig(vaultDir)
  if (!cfg.seeded.includes(lib.slug)) writeDesignConfig(vaultDir, { seeded: [...cfg.seeded, lib.slug] })
  return { ok: true, slug: lib.slug, installed: true }
}

/**
 * Seed the shipped design systems into the vault (init + vault-open migration). Slugs already in
 * `design.seeded` are skipped — a removed system stays removed — and existing folders are never
 * overwritten. Returns the slugs newly installed.
 */
export function seedBundledDesignSystems(vaultDir: string, root: string = designLibraryRoot()): string[] {
  const library = listLibraryDesignSystems(root)
  if (!library.length) return []
  const cfg = readDesignConfig(vaultDir)
  const seeded = [...cfg.seeded]
  const seededSet = new Set(seeded)
  const newly: string[] = []
  for (const lib of library) {
    const dirAbs = path.join(designRoot(vaultDir), lib.slug)
    const exists = fs.existsSync(path.join(dirAbs, 'DESIGN.md'))
    if (exists) {
      if (!seededSet.has(lib.slug)) {
        seeded.push(lib.slug)
        seededSet.add(lib.slug)
      }
      continue
    }
    if (seededSet.has(lib.slug)) continue // removed by the user — never re-add
    try {
      copyDir(path.join(root, lib.slug), dirAbs)
      seeded.push(lib.slug)
      seededSet.add(lib.slug)
      newly.push(lib.slug)
    } catch {
      // best effort — a failed seed is retried on the next vault open
    }
  }
  const seededChanged = seeded.length !== cfg.seeded.length || seeded.some((s, i) => s !== cfg.seeded[i])
  // Ensure the default points at an installed system; install the shipped default if none exist.
  // Migration: vaults created before 2026-12-26 point at the retired `editorial` default — move
  // them to the shipped default (flowr, the note-editor look) and drop the untouched bundled
  // editorial folder (source: bundled).
  let def = cfg.default
  const shippedDefault = library.find((l) => l.default)?.slug
  if (def === 'editorial' && shippedDefault && shippedDefault !== 'editorial') {
    def = shippedDefault
    const retiredDir = path.join(designRoot(vaultDir), 'editorial')
    const retiredMd = path.join(retiredDir, 'DESIGN.md')
    try {
      if (fs.existsSync(retiredMd)) {
        const fm = readFrontmatter(retiredMd)
        if (fm.source === 'bundled') fs.rmSync(retiredDir, { recursive: true, force: true })
      }
    } catch {
      // best effort — a locked folder is left in place
    }
  }
  if (!findDesignSystem(vaultDir, def)) {
    const installed = library.find((l) => fs.existsSync(path.join(designRoot(vaultDir), l.slug, 'DESIGN.md')))
    if (installed && !findDesignSystem(vaultDir, def)) def = installed.slug
  }
  if (seededChanged || def !== cfg.default) {
    writeDesignConfig(vaultDir, { seeded, ...(def !== cfg.default ? { default: def } : {}) })
  }
  return newly
}
