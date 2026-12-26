import * as fs from 'node:fs'
import * as path from 'node:path'
import { parse as parseYaml } from 'yaml'

/**
 * Profiles — per-topic context dossiers ("design systems, but for context").
 *
 *   profiles/<slug>/PROFILE.md   frontmatter: name, description, tags, status, created, updated
 *                                body: the working dossier of one project / topic
 *
 * A profile is not a memory: memories are durable user-wide facts, a profile is the
 * living context of one recurring project, client, hobby, subject or business. The
 * prompt carries only a one-line index; the agent reads PROFILE.md on demand with
 * read_profile and keeps it current with update_profile.
 */

export type ProfileStatus = 'active' | 'archived'

export interface ProfileMeta {
  slug: string
  name: string
  description: string
  tags: string[]
  status: ProfileStatus
  created: string | null
  updated: string | null
  /** Vault-relative folder path: profiles/<slug>. */
  path: string
  /** Size of the PROFILE.md body in characters (context cost indicator). */
  chars: number
}

export interface ProfileDetail extends ProfileMeta {
  /** PROFILE.md body (the dossier). */
  body: string
}

export interface ProfileIndexEntry {
  slug: string
  name: string
  description: string
  updated: string | null
}

export const PROFILE_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,40}$/
export const PROFILE_NAME_MAX = 80
export const PROFILE_DESCRIPTION_MAX = 300
export const PROFILE_BODY_MAX = 20_000
export const PROFILE_TAGS_MAX = 8

export function profileRoot(vaultDir: string): string {
  return path.join(vaultDir, 'profiles')
}

export function validProfileSlug(slug: string): boolean {
  return PROFILE_SLUG_RE.test(slug)
}

/** Turn a display name into a slug ("Flowr Local app" → "flowr-local-app"). */
export function slugifyProfileName(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
  return base || 'profile'
}

interface ProfileFrontmatter {
  name?: string
  description?: string
  tags?: string[]
  status?: ProfileStatus
  created?: string | null
  updated?: string | null
}

function parseProfileMd(raw: string): { fm: ProfileFrontmatter; body: string } {
  const text = raw.replace(/^\uFEFF/, '')
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!m) return { fm: {}, body: text.trim() }
  let parsed: Record<string, unknown> = {}
  try {
    parsed = ((parseYaml(m[1]) ?? {}) as Record<string, unknown>) || {}
  } catch {
    parsed = {}
  }
  const fm: ProfileFrontmatter = {}
  if (typeof parsed.name === 'string') fm.name = parsed.name.trim()
  if (typeof parsed.description === 'string') fm.description = parsed.description.trim()
  if (Array.isArray(parsed.tags)) fm.tags = parsed.tags.filter((t): t is string => typeof t === 'string').map((t) => t.trim()).filter(Boolean)
  if (parsed.status === 'active' || parsed.status === 'archived') fm.status = parsed.status
  if (typeof parsed.created === 'string' && parsed.created.trim()) fm.created = parsed.created.trim()
  if (typeof parsed.updated === 'string' && parsed.updated.trim()) fm.updated = parsed.updated.trim()
  return { fm, body: text.slice(m[0].length).trim() }
}

function yamlScalar(value: string): string {
  return JSON.stringify(value)
}

function buildProfileMd(
  input: { name: string; description: string; tags: string[]; status: ProfileStatus; created: string | null; updated: string | null },
  body: string,
): string {
  const lines = [
    '---',
    `name: ${yamlScalar(input.name)}`,
    `description: ${yamlScalar(input.description)}`,
    ...(input.tags.length ? [`tags: [${input.tags.map((t) => yamlScalar(t)).join(', ')}]`] : []),
    `status: ${input.status}`,
    ...(input.created ? [`created: ${yamlScalar(input.created)}`] : []),
    ...(input.updated ? [`updated: ${yamlScalar(input.updated)}`] : []),
    '---',
    '',
    body.trim(),
    '',
  ]
  return lines.join('\n')
}

function readProfileDir(vaultDir: string, slug: string): { meta: ProfileMeta; body: string } | null {
  const abs = path.join(profileRoot(vaultDir), slug, 'PROFILE.md')
  let raw: string
  try {
    raw = fs.readFileSync(abs, 'utf8')
  } catch {
    return null
  }
  const { fm, body } = parseProfileMd(raw)
  const meta: ProfileMeta = {
    slug,
    name: fm.name || slug,
    description: fm.description ?? '',
    tags: fm.tags ?? [],
    status: fm.status ?? 'active',
    created: fm.created ?? null,
    updated: fm.updated ?? null,
    path: `profiles/${slug}`,
    chars: body.length,
  }
  return { meta, body }
}

/** All profiles in the vault: active first, then most recently updated, then by name. */
export function listProfiles(vaultDir: string, opts: { includeArchived?: boolean } = {}): ProfileMeta[] {
  const includeArchived = opts.includeArchived !== false
  const root = profileRoot(vaultDir)
  let entries: fs.Dirent[] = []
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return []
  }
  const out: ProfileMeta[] = []
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.') || !validProfileSlug(e.name)) continue
    const got = readProfileDir(vaultDir, e.name)
    if (!got) continue
    if (!includeArchived && got.meta.status === 'archived') continue
    out.push(got.meta)
  }
  return out.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1
    const ua = a.updated ?? a.created ?? ''
    const ub = b.updated ?? b.created ?? ''
    if (ua !== ub) return ua < ub ? 1 : -1
    return a.name.localeCompare(b.name)
  })
}

/** Compact index for the system prompt (active profiles only, description clipped). */
export function profilesIndex(vaultDir: string, descriptionMax = 160): ProfileIndexEntry[] {
  return listProfiles(vaultDir, { includeArchived: false }).map((p) => ({
    slug: p.slug,
    name: p.name,
    description:
      p.description.length > descriptionMax ? `${p.description.slice(0, descriptionMax).trimEnd()}…` : p.description,
    updated: p.updated,
  }))
}

/** Find by slug, then by case-insensitive slug, then by name. */
export function findProfile(vaultDir: string, nameOrSlug: string): ProfileMeta | null {
  const want = nameOrSlug.trim()
  if (!want) return null
  const all = listProfiles(vaultDir, { includeArchived: true })
  const lower = want.toLowerCase()
  return (
    all.find((p) => p.slug === want) ??
    all.find((p) => p.slug.toLowerCase() === lower) ??
    all.find((p) => p.name.toLowerCase() === lower) ??
    null
  )
}

export function readProfile(
  vaultDir: string,
  nameOrSlug: string,
): { ok: true; profile: ProfileDetail } | { ok: false; error: string } {
  const meta = findProfile(vaultDir, nameOrSlug)
  if (!meta) {
    const names = listProfiles(vaultDir).map((p) => p.slug)
    return {
      ok: false,
      error: names.length
        ? `Unknown profile "${nameOrSlug}". Profiles in the vault: ${names.join(', ')}.`
        : `Unknown profile "${nameOrSlug}". No profiles exist yet — create one with create_profile.`,
    }
  }
  const got = readProfileDir(vaultDir, meta.slug)
  if (!got) return { ok: false, error: `Profile "${meta.slug}" has no readable PROFILE.md.` }
  return { ok: true, profile: { ...got.meta, body: got.body } }
}

export interface ProfileInput {
  slug?: string
  name: string
  description?: string
  tags?: string[]
  body: string
}

export function createProfile(
  vaultDir: string,
  input: ProfileInput,
): { ok: true; profile: ProfileMeta } | { ok: false; error: string } {
  const name = (input.name ?? '').trim()
  if (!name || name.length > PROFILE_NAME_MAX) return { ok: false, error: `name is required (max ${PROFILE_NAME_MAX} chars).` }
  const slug = (input.slug ? input.slug.trim().toLowerCase() : slugifyProfileName(name))
  if (!validProfileSlug(slug)) {
    return { ok: false, error: 'slug must be lowercase letters, digits and dashes (max 41 chars), e.g. "flowr-local".' }
  }
  if (findProfile(vaultDir, slug)) {
    return {
      ok: false,
      error: `A profile with slug "${slug}" already exists. Use update_profile to change it, or pick a different slug/name.`,
    }
  }
  const description = (input.description ?? '').trim()
  if (description.length > PROFILE_DESCRIPTION_MAX) {
    return { ok: false, error: `description is too long (max ${PROFILE_DESCRIPTION_MAX} chars).` }
  }
  const body = (input.body ?? '').trim()
  if (!body) {
    return { ok: false, error: 'body is required — the PROFILE.md dossier (what it is, current state, decisions, constraints, people/links, open questions, next steps).' }
  }
  if (body.length > PROFILE_BODY_MAX) {
    return { ok: false, error: `body is too long (${body.length} chars, limit ${PROFILE_BODY_MAX}). Keep the dossier concise and current.` }
  }
  const tags = (input.tags ?? []).map((t) => t.trim()).filter(Boolean).slice(0, PROFILE_TAGS_MAX)
  const now = new Date().toISOString()
  const dirAbs = path.join(profileRoot(vaultDir), slug)
  try {
    fs.mkdirSync(dirAbs, { recursive: true })
    fs.writeFileSync(
      path.join(dirAbs, 'PROFILE.md'),
      buildProfileMd({ name, description, tags, status: 'active', created: now, updated: now }, body),
      'utf8',
    )
  } catch (err) {
    return { ok: false, error: `Could not write profiles/${slug}/PROFILE.md: ${err instanceof Error ? err.message : String(err)}` }
  }
  const got = readProfileDir(vaultDir, slug)
  return { ok: true, profile: got!.meta }
}

export interface ProfileUpdatePatch {
  name?: string
  description?: string
  tags?: string[]
  body?: string
  status?: ProfileStatus
}

export function updateProfile(
  vaultDir: string,
  nameOrSlug: string,
  patch: ProfileUpdatePatch,
): { ok: true; profile: ProfileMeta } | { ok: false; error: string } {
  const meta = findProfile(vaultDir, nameOrSlug)
  if (!meta) return { ok: false, error: `Unknown profile "${nameOrSlug}".` }
  const got = readProfileDir(vaultDir, meta.slug)
  if (!got) return { ok: false, error: `Profile "${meta.slug}" has no readable PROFILE.md.` }
  const nextName = patch.name !== undefined ? patch.name.trim() : meta.name
  if (!nextName || nextName.length > PROFILE_NAME_MAX) return { ok: false, error: `name is required (max ${PROFILE_NAME_MAX} chars).` }
  const nextDesc = patch.description !== undefined ? patch.description.trim() : meta.description
  if (nextDesc.length > PROFILE_DESCRIPTION_MAX) {
    return { ok: false, error: `description is too long (max ${PROFILE_DESCRIPTION_MAX} chars).` }
  }
  const nextTags = patch.tags !== undefined ? patch.tags.map((t) => t.trim()).filter(Boolean).slice(0, PROFILE_TAGS_MAX) : meta.tags
  const nextBody = patch.body !== undefined ? patch.body.trim() : got.body
  if (!nextBody) return { ok: false, error: 'body cannot be empty — a profile needs its dossier.' }
  if (nextBody.length > PROFILE_BODY_MAX) {
    return { ok: false, error: `body is too long (${nextBody.length} chars, limit ${PROFILE_BODY_MAX}).` }
  }
  const nextStatus: ProfileStatus = patch.status ?? meta.status
  const now = new Date().toISOString()
  try {
    fs.writeFileSync(
      path.join(profileRoot(vaultDir), meta.slug, 'PROFILE.md'),
      buildProfileMd(
        { name: nextName, description: nextDesc, tags: nextTags, status: nextStatus, created: meta.created, updated: now },
        nextBody,
      ),
      'utf8',
    )
  } catch (err) {
    return { ok: false, error: `Could not update profiles/${meta.slug}/PROFILE.md: ${err instanceof Error ? err.message : String(err)}` }
  }
  return { ok: true, profile: readProfileDir(vaultDir, meta.slug)!.meta }
}

/** Archive or restore a profile (it stays on disk; archived profiles are not injected into the prompt). */
export function setProfileArchived(
  vaultDir: string,
  nameOrSlug: string,
  archived: boolean,
): { ok: true; profile: ProfileMeta } | { ok: false; error: string } {
  return updateProfile(vaultDir, nameOrSlug, { status: archived ? 'archived' : 'active' })
}

/** Delete a profile folder (UI action; the agent archives instead). */
export function deleteProfile(vaultDir: string, slug: string): { ok: true; slug: string } | { ok: false; error: string } {
  const meta = findProfile(vaultDir, slug)
  if (!meta) return { ok: false, error: `Unknown profile "${slug}".` }
  const abs = path.join(profileRoot(vaultDir), meta.slug)
  const root = path.resolve(profileRoot(vaultDir))
  const resolved = path.resolve(abs)
  if (!resolved.startsWith(root + path.sep)) return { ok: false, error: 'Invalid profile path.' }
  try {
    fs.rmSync(resolved, { recursive: true, force: true })
  } catch (err) {
    return { ok: false, error: `Could not remove profiles/${meta.slug}/: ${err instanceof Error ? err.message : String(err)}` }
  }
  return { ok: true, slug: meta.slug }
}
