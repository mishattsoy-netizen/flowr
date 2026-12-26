import * as fs from 'node:fs'
import * as path from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'

/**
 * Design systems live in the vault: `design/<slug>/` (docs/agent-internals-scope.md §5A).
 *
 *   DESIGN.md    frontmatter: name, description, tags, source, default; body: the design rules
 *   tokens.json  machine-readable tokens (colors by role, fonts, type scale, spacing, radii, shadows, motion)
 *   tokens.css   optional CSS custom properties for HTML outputs
 *   preview.html optional one-file style tile
 *   assets/      optional fonts / logos
 *
 * Presence of the folder = installed. `flowr.yaml design.default` picks the default system, and
 * `design.seeded` remembers which library systems were already offered (same bookkeeping as skills).
 */

export type DesignSource = 'agent' | 'user' | 'bundled'

export interface DesignSystemMeta {
  slug: string
  name: string
  description: string
  tags: string[]
  source: DesignSource
  /** True when flowr.yaml design.default points at this slug. */
  isDefault: boolean
  /** Files inside the folder (POSIX paths relative to design/<slug>/). */
  files: string[]
  /** Vault-relative folder path: design/<slug>. */
  path: string
}

export interface DesignSystemDetail extends DesignSystemMeta {
  /** DESIGN.md body (the rules). */
  rules: string
  /** tokens.json text (null when missing). */
  tokensJson: string | null
}

export interface DesignConfig {
  default: string
  seeded: string[]
}

export const DESIGN_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,40}$/
export const DESIGN_NAME_MAX = 80
export const DESIGN_DESCRIPTION_MAX = 300
export const DESIGN_RULES_MAX = 40_000
export const DESIGN_TOKENS_MAX_BYTES = 80_000
export const DESIGN_PREVIEW_MAX_BYTES = 200_000
export const DESIGN_FILES_MAX_BYTES = 600_000
export const DESIGN_DEFAULT_SLUG = 'flowr'
/** Files a design system may ship (DESIGN.md + tokens.json are written by the tools). */
export const DESIGN_HEADER_FILES = ['DESIGN.md', 'tokens.json'] as const

export function designRoot(vaultDir: string): string {
  return path.join(vaultDir, 'design')
}

export function validDesignSlug(slug: string): boolean {
  return DESIGN_SLUG_RE.test(slug)
}

export function readDesignConfig(vaultDir: string): DesignConfig {
  try {
    const cfg = parseYaml(fs.readFileSync(path.join(vaultDir, 'flowr.yaml'), 'utf8')) as { design?: unknown } | null
    const d = cfg && typeof cfg === 'object' && cfg.design && typeof cfg.design === 'object' ? (cfg.design as Record<string, unknown>) : {}
    const def = typeof d.default === 'string' && d.default.trim() ? d.default.trim() : DESIGN_DEFAULT_SLUG
    const seeded = Array.isArray(d.seeded) ? d.seeded.filter((x): x is string => typeof x === 'string') : []
    return { default: def, seeded }
  } catch {
    return { default: DESIGN_DEFAULT_SLUG, seeded: [] }
  }
}

/** Write `design.default` / `design.seeded` into flowr.yaml (init-time & seeding helper). */
export function writeDesignConfig(vaultDir: string, patch: Partial<DesignConfig>): void {
  const file = path.join(vaultDir, 'flowr.yaml')
  let cfg: Record<string, unknown> = { version: 1 }
  try {
    const parsed = parseYaml(fs.readFileSync(file, 'utf8'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) cfg = parsed as Record<string, unknown>
  } catch {
    // start from defaults
  }
  const cur = cfg.design && typeof cfg.design === 'object' && !Array.isArray(cfg.design) ? (cfg.design as Record<string, unknown>) : {}
  cfg.design = { ...cur, ...patch }
  fs.mkdirSync(vaultDir, { recursive: true })
  fs.writeFileSync(file, stringifyYaml(cfg, { lineWidth: 0 }), 'utf8')
}

interface DesignFrontmatter {
  name?: string
  description?: string
  tags?: string[]
  source?: DesignSource
  defaultFlag?: boolean
  version?: number
}

function parseDesignMd(raw: string): { fm: DesignFrontmatter; body: string } {
  const text = raw.replace(/^\uFEFF/, '')
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!m) return { fm: {}, body: text.trim() }
  let parsed: Record<string, unknown> = {}
  try {
    parsed = ((parseYaml(m[1]) ?? {}) as Record<string, unknown>) || {}
  } catch {
    parsed = {}
  }
  const fm: DesignFrontmatter = {}
  if (typeof parsed.name === 'string') fm.name = parsed.name.trim()
  if (typeof parsed.description === 'string') fm.description = parsed.description.trim()
  if (Array.isArray(parsed.tags)) fm.tags = parsed.tags.filter((t): t is string => typeof t === 'string').map((t) => t.trim()).filter(Boolean)
  if (parsed.source === 'agent' || parsed.source === 'user' || parsed.source === 'bundled') fm.source = parsed.source
  if (parsed.default === true) fm.defaultFlag = true
  const v = Number(parsed.version)
  if (Number.isFinite(v) && v > 1) fm.version = v
  return { fm, body: text.slice(m[0].length).trim() }
}

function yamlScalar(value: string): string {
  return JSON.stringify(value)
}

function buildDesignMd(input: { name: string; description: string; tags: string[]; source: DesignSource; defaultFlag?: boolean; version?: number }, body: string): string {
  const lines = [
    '---',
    `name: ${yamlScalar(input.name)}`,
    `description: ${yamlScalar(input.description)}`,
    ...(input.tags.length ? [`tags: [${input.tags.map((t) => yamlScalar(t)).join(', ')}]`] : []),
    `source: ${input.source}`,
    ...(input.defaultFlag ? ['default: true'] : []),
    ...(input.version && input.version > 1 ? [`version: ${input.version}`] : []),
    '---',
    '',
    body.trim(),
    '',
  ]
  return lines.join('\n')
}

function listFolderFiles(vaultDir: string, slug: string): string[] {
  const root = path.join(designRoot(vaultDir), slug)
  const out: string[] = []
  const walk = (dir: string, rel: string) => {
    let entries: fs.Dirent[] = []
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue
      const nextRel = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(path.join(dir, e.name), nextRel)
      else if (e.isFile()) out.push(nextRel)
    }
  }
  walk(root, '')
  return out.sort((a, b) => a.localeCompare(b))
}

/** Every installed design system in the vault (default first, then by name). */
export function listDesignSystems(vaultDir: string): DesignSystemMeta[] {
  const root = designRoot(vaultDir)
  let entries: fs.Dirent[] = []
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return []
  }
  const def = readDesignConfig(vaultDir).default
  const out: DesignSystemMeta[] = []
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue
    const slug = e.name
    let raw: string
    try {
      raw = fs.readFileSync(path.join(root, slug, 'DESIGN.md'), 'utf8')
    } catch {
      continue
    }
    const { fm } = parseDesignMd(raw)
    out.push({
      slug,
      name: fm.name || slug,
      description: fm.description || '',
      tags: fm.tags ?? [],
      source: fm.source ?? 'user',
      isDefault: slug === def,
      files: listFolderFiles(vaultDir, slug),
      path: `design/${slug}`,
    })
  }
  return out.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name))
}

/** Compact index for the system prompt. */
export function designSystemsIndex(vaultDir: string): { name: string; description: string; isDefault: boolean }[] {
  return listDesignSystems(vaultDir).map((d) => ({ name: d.slug, description: d.description, isDefault: d.isDefault }))
}

/** Resolve a slug or display name to an installed design system. */
export function findDesignSystem(vaultDir: string, nameOrSlug: string): DesignSystemMeta | null {
  const wanted = nameOrSlug.trim().toLowerCase()
  if (!wanted) return null
  const all = listDesignSystems(vaultDir)
  return (
    all.find((d) => d.slug.toLowerCase() === wanted) ??
    all.find((d) => d.name.toLowerCase() === wanted) ??
    null
  )
}

/** Resolve a file inside a design system folder; null when it escapes the folder. */
export function safeDesignFile(slugDirAbs: string, rel: string): string | null {
  const clean = rel.replace(/\\/g, '/').replace(/^\.?\//, '').trim()
  if (!clean) return null
  const abs = path.resolve(slugDirAbs, clean)
  if (abs !== slugDirAbs && !abs.startsWith(slugDirAbs + path.sep)) return null
  return abs
}

/** Read one design system: DESIGN.md body + tokens.json (or one file inside the folder). */
export function readDesignSystem(
  vaultDir: string,
  nameOrSlug: string,
  file?: string,
): { ok: true; system: DesignSystemMeta; rules: string; tokensJson: string | null; fileContent?: string } | { ok: false; error: string } {
  const meta = findDesignSystem(vaultDir, nameOrSlug)
  if (!meta) {
    const names = listDesignSystems(vaultDir).map((d) => d.slug)
    return {
      ok: false,
      error: names.length ? `Unknown design system "${nameOrSlug}". Installed: ${names.join(', ')}.` : `Unknown design system "${nameOrSlug}". No design systems are installed.`,
    }
  }
  const dirAbs = path.join(designRoot(vaultDir), meta.slug)
  let raw: string
  try {
    raw = fs.readFileSync(path.join(dirAbs, 'DESIGN.md'), 'utf8')
  } catch {
    return { ok: false, error: `Design system "${meta.slug}" has no readable DESIGN.md.` }
  }
  const { body } = parseDesignMd(raw)
  const wantedFile = (file ?? '').trim()
  if (wantedFile) {
    const abs = safeDesignFile(dirAbs, wantedFile)
    if (!abs) return { ok: false, error: `"${file}" is not a valid file inside design/${meta.slug}/.` }
    let content: string
    try {
      content = fs.readFileSync(abs, 'utf8')
    } catch {
      return {
        ok: false,
        error: `File "${wantedFile}" was not found in design/${meta.slug}/. Files: ${meta.files.length ? meta.files.join(', ') : 'none'}`,
      }
    }
    if (content.includes('\u0000')) return { ok: false, error: `"${wantedFile}" is a binary file and cannot be read as text.` }
    return { ok: true, system: meta, rules: body, tokensJson: null, fileContent: content }
  }
  let tokensJson: string | null = null
  try {
    tokensJson = fs.readFileSync(path.join(dirAbs, 'tokens.json'), 'utf8')
  } catch {
    tokensJson = null
  }
  return { ok: true, system: meta, rules: body, tokensJson }
}

export interface DesignInput {
  slug: string
  name?: string
  description?: string
  tags?: string[]
  tokens: unknown
  rules: string
  preview_html?: string
}

function validateTokens(tokens: unknown): { ok: true; json: string } | { ok: false; error: string } {
  if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) {
    return { ok: false, error: 'tokens must be a JSON object (e.g. { colors: { … }, fonts: { … }, type_scale: […], spacing: […], radii: { … }, shadows: { … }, motion: { … } }).' }
  }
  let json: string
  try {
    json = JSON.stringify(tokens, null, 2) + '\n'
  } catch {
    return { ok: false, error: 'tokens is not valid JSON.' }
  }
  if (Buffer.byteLength(json, 'utf8') > DESIGN_TOKENS_MAX_BYTES) {
    return { ok: false, error: `tokens is too large (limit ${DESIGN_TOKENS_MAX_BYTES} bytes). Keep roles and scales, not raw assets.` }
  }
  return { ok: true, json }
}

function validatePreview(html: string | undefined): { ok: true; html: string | null } | { ok: false; error: string } {
  if (html === undefined) return { ok: true, html: null }
  if (typeof html !== 'string') return { ok: false, error: 'preview_html must be an HTML string.' }
  if (Buffer.byteLength(html, 'utf8') > DESIGN_PREVIEW_MAX_BYTES) {
    return { ok: false, error: `preview_html is too large (limit ${DESIGN_PREVIEW_MAX_BYTES} bytes).` }
  }
  return { ok: true, html }
}

/** Create a new design system (`design/<slug>/`) owned by the agent. Any free slug is allowed. */
export function createDesignSystem(
  vaultDir: string,
  input: DesignInput,
): { ok: true; meta: DesignSystemMeta } | { ok: false; error: string } {
  const slug = input.slug.trim().toLowerCase()
  if (!validDesignSlug(slug)) {
    return { ok: false, error: 'slug must be lowercase letters, digits and dashes (max 41 chars), e.g. "noir-print".' }
  }
  if (findDesignSystem(vaultDir, slug)) {
    return { ok: false, error: `A design system with slug "${slug}" already exists. Use update_design_system to change it, or pick a new slug.` }
  }
  const name = (input.name ?? slug).trim()
  if (!name || name.length > DESIGN_NAME_MAX) return { ok: false, error: `name is required (max ${DESIGN_NAME_MAX} chars).` }
  const description = (input.description ?? '').trim()
  if (description.length > DESIGN_DESCRIPTION_MAX) return { ok: false, error: `description is too long (max ${DESIGN_DESCRIPTION_MAX} chars).` }
  const rules = (input.rules ?? '').trim()
  if (!rules) return { ok: false, error: 'rules is required — the DESIGN.md body: identity, palette roles, typography pairing, layout/grid, component recipes, do/don\'t, voice.' }
  if (rules.length > DESIGN_RULES_MAX) return { ok: false, error: `rules is too long (${rules.length} chars, limit ${DESIGN_RULES_MAX}). Keep it a concise system document.` }
  const tokens = validateTokens(input.tokens)
  if (!tokens.ok) return { ok: false, error: tokens.error }
  const preview = validatePreview(input.preview_html)
  if (!preview.ok) return { ok: false, error: preview.error }

  const dirAbs = path.join(designRoot(vaultDir), slug)
  const tags = (input.tags ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 12)
  try {
    fs.mkdirSync(dirAbs, { recursive: true })
    fs.writeFileSync(
      path.join(dirAbs, 'DESIGN.md'),
      buildDesignMd({ name, description, tags, source: 'agent' }, rules),
      'utf8',
    )
    fs.writeFileSync(path.join(dirAbs, 'tokens.json'), tokens.json, 'utf8')
    if (preview.html !== null) fs.writeFileSync(path.join(dirAbs, 'preview.html'), preview.html, 'utf8')
  } catch (err) {
    return { ok: false, error: `Could not create the design system: ${err instanceof Error ? err.message : String(err)}` }
  }
  const meta = listDesignSystems(vaultDir).find((d) => d.slug === slug)
  if (!meta) return { ok: false, error: 'The design system was written but could not be read back.' }
  return { ok: true, meta }
}

export interface DesignUpdatePatch {
  name?: string
  description?: string
  tags?: string[]
  tokens?: unknown
  rules?: string
  preview_html?: string
}

/** Update an existing design system in place (the tool layer decides who is allowed to). */
export function updateDesignSystem(
  vaultDir: string,
  slug: string,
  patch: DesignUpdatePatch,
): { ok: true; meta: DesignSystemMeta } | { ok: false; error: string } {
  const meta = findDesignSystem(vaultDir, slug)
  if (!meta) return { ok: false, error: `Unknown design system "${slug}".` }
  const dirAbs = path.join(designRoot(vaultDir), meta.slug)
  const mdPath = path.join(dirAbs, 'DESIGN.md')
  let raw: string
  try {
    raw = fs.readFileSync(mdPath, 'utf8')
  } catch {
    return { ok: false, error: `Design system "${meta.slug}" has no readable DESIGN.md.` }
  }
  const { fm, body } = parseDesignMd(raw)
  const nextName = patch.name !== undefined ? patch.name.trim() : fm.name || meta.name
  if (!nextName || nextName.length > DESIGN_NAME_MAX) return { ok: false, error: `name is required (max ${DESIGN_NAME_MAX} chars).` }
  const nextDesc = patch.description !== undefined ? patch.description.trim() : (fm.description ?? meta.description)
  if (nextDesc.length > DESIGN_DESCRIPTION_MAX) return { ok: false, error: `description is too long (max ${DESIGN_DESCRIPTION_MAX} chars).` }
  const nextTags = patch.tags !== undefined ? patch.tags.map((t) => t.trim()).filter(Boolean).slice(0, 12) : (fm.tags ?? meta.tags)
  const nextRules = patch.rules !== undefined ? patch.rules.trim() : body
  if (!nextRules) return { ok: false, error: 'rules cannot be empty.' }
  if (nextRules.length > DESIGN_RULES_MAX) return { ok: false, error: `rules is too long (${nextRules.length} chars, limit ${DESIGN_RULES_MAX}).` }
  let tokensJson: string | undefined
  if (patch.tokens !== undefined) {
    const t = validateTokens(patch.tokens)
    if (!t.ok) return { ok: false, error: t.error }
    tokensJson = t.json
  }
  const preview = validatePreview(patch.preview_html)
  if (!preview.ok) return { ok: false, error: preview.error }
  if (
    patch.name === undefined &&
    patch.description === undefined &&
    patch.tags === undefined &&
    patch.tokens === undefined &&
    patch.rules === undefined &&
    patch.preview_html === undefined
  ) {
    return { ok: false, error: 'Nothing to update — pass name, description, tags, tokens, rules and/or preview_html.' }
  }
  try {
    fs.writeFileSync(
      mdPath,
      buildDesignMd(
        {
          name: nextName,
          description: nextDesc,
          tags: nextTags,
          source: fm.source ?? meta.source,
          ...(fm.defaultFlag ? { defaultFlag: true } : {}),
          ...(fm.version && fm.version > 1 ? { version: fm.version } : {}),
        },
        nextRules,
      ),
      'utf8',
    )
    if (tokensJson !== undefined) fs.writeFileSync(path.join(dirAbs, 'tokens.json'), tokensJson, 'utf8')
    if (preview.html !== null) fs.writeFileSync(path.join(dirAbs, 'preview.html'), preview.html, 'utf8')
  } catch (err) {
    return { ok: false, error: `Could not update the design system: ${err instanceof Error ? err.message : String(err)}` }
  }
  const next = listDesignSystems(vaultDir).find((d) => d.slug === meta.slug)
  return next ? { ok: true, meta: next } : { ok: false, error: 'The update was written but could not be read back.' }
}

/** Remove a design system folder (used by the delete confirmation flow). */
export function deleteDesignSystem(vaultDir: string, slug: string): { ok: true; slug: string } | { ok: false; error: string } {
  const meta = findDesignSystem(vaultDir, slug)
  if (!meta) return { ok: false, error: `Unknown design system "${slug}".` }
  try {
    fs.rmSync(path.join(designRoot(vaultDir), meta.slug), { recursive: true, force: true })
  } catch (err) {
    return { ok: false, error: `Could not remove design/${meta.slug}/: ${err instanceof Error ? err.message : String(err)}` }
  }
  // If it was the default, fall back to the first remaining system (or the shipped default).
  const cfg = readDesignConfig(vaultDir)
  if (cfg.default === meta.slug) {
    const rest = listDesignSystems(vaultDir)
    writeDesignConfig(vaultDir, { default: rest[0]?.slug ?? DESIGN_DEFAULT_SLUG })
  }
  return { ok: true, slug: meta.slug }
}

/** Set the vault default design system (`flowr.yaml design.default`). */
export function setDefaultDesignSystem(vaultDir: string, slug: string): { ok: true; slug: string } | { ok: false; error: string } {
  const meta = findDesignSystem(vaultDir, slug)
  if (!meta) return { ok: false, error: `Unknown design system "${slug}".` }
  writeDesignConfig(vaultDir, { default: meta.slug })
  return { ok: true, slug: meta.slug }
}

/** Total size guard for a design system folder. */
export function designFolderBytes(vaultDir: string, slug: string): number {
  const root = path.join(designRoot(vaultDir), slug)
  let total = 0
  const walk = (dir: string) => {
    let entries: fs.Dirent[] = []
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const abs = path.join(dir, e.name)
      if (e.isDirectory()) walk(abs)
      else if (e.isFile()) {
        try {
          total += fs.statSync(abs).size
        } catch {
          /* ignore */
        }
      }
    }
  }
  walk(root)
  return total
}
