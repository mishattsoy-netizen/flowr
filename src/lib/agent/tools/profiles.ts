import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import {
  createProfile,
  findProfile,
  listProfiles,
  readProfile,
  setProfileArchived,
  updateProfile,
  type ProfileMeta,
} from '@/lib/profiles/store'
import { bool, errorResult, str, strArray } from './util'

function describeProfile(p: ProfileMeta): string {
  const bits = [`- **${p.slug}** — ${p.name}${p.status === 'archived' ? ' (archived)' : ''}${p.updated ? ` · updated ${p.updated.slice(0, 10)}` : ''}`]
  if (p.description) bits.push(`  ${p.description}`)
  if (p.tags.length) bits.push(`  tags: ${p.tags.join(', ')}`)
  return bits.join('\n')
}

/**
 * Profiles — per-topic context dossiers in profiles/<slug>/PROFILE.md.
 * Always available (no capability gate): every preset needs context about ongoing work.
 */
export function profileTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'list_profiles',
      description:
        'List the context profiles in the vault (profiles/<slug>/PROFILE.md): slug, name, description, tags, status and last update. Call this when the user mentions a project, client, hobby, school subject or business to see whether a profile exists before reading it.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      parallelSafe: true,
      async execute() {
        const all = listProfiles(repo.vaultDir, { includeArchived: true })
        if (!all.length) {
          return 'No profiles exist yet (profiles/<slug>/PROFILE.md). When the user starts talking about a project, business, hobby, school subject, freelance job or personal project that will come back, create a profile for it with create_profile.'
        }
        const active = all.filter((p) => p.status !== 'archived')
        const archived = all.filter((p) => p.status === 'archived')
        const parts = [`Profiles (profiles/<slug>/PROFILE.md) — ${active.length} active${archived.length ? `, ${archived.length} archived` : ''}:`]
        if (active.length) parts.push(active.map(describeProfile).join('\n'))
        if (archived.length) parts.push(`Archived:\n${archived.map(describeProfile).join('\n')}`)
        return parts.join('\n\n')
      },
    },
    {
      name: 'read_profile',
      description:
        'Read one context profile: its PROFILE.md dossier (what it is, current state, decisions, constraints, people/links, open questions, next steps). Read the matching profile BEFORE answering about an ongoing project/topic, then keep it current with update_profile.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Profile slug or display name from list_profiles, e.g. "flowr-local".' },
        },
        required: ['name'],
      },
      parallelSafe: true,
      async execute(args) {
        const name = str(args, 'name')
        if (!name) return errorResult('name is required — pass a profile slug or name from list_profiles.')
        const res = readProfile(repo.vaultDir, name)
        if (!res.ok) return errorResult(res.error)
        const p = res.profile
        const meta = [
          `status: ${p.status}`,
          p.updated ? `updated: ${p.updated}` : null,
          p.tags.length ? `tags: ${p.tags.join(', ')}` : null,
        ]
          .filter(Boolean)
          .join(' · ')
        return `# Profile: ${p.name} (${p.slug})\n${meta}${p.description ? `\n${p.description}` : ''}\n\n${p.body}`
      },
    },
    {
      name: 'create_profile',
      description:
        'Create a context profile for a recurring project or topic (profiles/<slug>/PROFILE.md). Do this proactively — without being asked — when the user starts talking about something that will come back: an app, business, hobby, school subject, freelance job or personal project, and shares durable context worth keeping. Do NOT create one for a one-off question, and never store secrets. The body is a concise dossier (not a chat log): what it is, current state, key decisions, constraints & preferences, people/links, open questions, next steps.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Display name, e.g. "Flowr Local" or "Trading journal".' },
          slug: { type: 'string', description: 'Optional lowercase slug (letters, digits, dashes). Defaults to a slug of the name.' },
          description: { type: 'string', description: 'One line: what this profile is about (used in the prompt index).' },
          tags: { type: 'array', items: { type: 'string' }, description: 'Optional tags, e.g. ["app", "coding"].' },
          body: { type: 'string', description: 'Markdown dossier body: Snapshot / Current state / Key decisions / Constraints & preferences / People & links / Open questions / Next steps. Keep it concise.' },
        },
        required: ['name', 'body'],
      },
      async execute(args) {
        const name = str(args, 'name')
        if (!name) return errorResult('name is required.')
        const body = str(args, 'body')
        if (!body) return errorResult('body is required — the dossier content.')
        const res = createProfile(repo.vaultDir, {
          name,
          slug: str(args, 'slug'),
          description: str(args, 'description') ?? '',
          tags: strArray(args, 'tags') ?? [],
          body,
        })
        if (!res.ok) return errorResult(res.error)
        const p = res.profile
        return `Created profile "${p.name}" at profiles/${p.slug}/PROFILE.md${p.description ? ` — ${p.description}` : ''}. Update it with update_profile whenever durable facts change; archive it with archive_profile when the topic is finished.`
      },
    },
    {
      name: 'update_profile',
      description:
        'Update an existing context profile (profiles/<slug>/PROFILE.md): pass a full replacement body and/or new name/description/tags. Use this when the user shares new durable facts about an ongoing project/topic — rewrite the dossier so it stays concise and current (update and merge, never append a log; drop stale lines). Never store secrets.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Profile slug or display name to update.' },
          new_name: { type: 'string', description: 'Optional new display name.' },
          description: { type: 'string', description: 'New one-line description.' },
          tags: { type: 'array', items: { type: 'string' }, description: 'New tags (replaces the list).' },
          body: { type: 'string', description: 'Full replacement dossier body (markdown).' },
        },
        required: ['name'],
      },
      async execute(args) {
        const name = str(args, 'name')
        if (!name) return errorResult('name is required — the profile to update.')
        const patch = {
          ...(typeof args.new_name === 'string' ? { name: args.new_name } : {}),
          ...(typeof args.description === 'string' ? { description: args.description } : {}),
          ...(Array.isArray(args.tags) ? { tags: (args.tags as unknown[]).filter((t): t is string => typeof t === 'string') } : {}),
          ...(typeof args.body === 'string' ? { body: args.body } : {}),
        }
        if (!Object.keys(patch).length) {
          return errorResult('Nothing to update — pass body and/or new_name, description, tags.')
        }
        const res = updateProfile(repo.vaultDir, name, patch)
        if (!res.ok) return errorResult(res.error)
        return `Updated profile "${res.profile.name}" (${res.profile.slug}) at profiles/${res.profile.slug}/PROFILE.md — ${res.profile.chars} chars.`
      },
    },
    {
      name: 'archive_profile',
      description:
        'Archive (or restore) a context profile. Archived profiles stay on disk under profiles/<slug>/ but are removed from the prompt index and normal lists — use this when a project is finished or stale. Pass restore: true to bring it back. Never delete profile files yourself.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Profile slug or display name.' },
          restore: { type: 'boolean', description: 'True to restore an archived profile instead of archiving it.' },
        },
        required: ['name'],
      },
      async execute(args) {
        const name = str(args, 'name')
        if (!name) return errorResult('name is required — the profile to archive or restore.')
        const restore = bool(args, 'restore') === true
        if (!findProfile(repo.vaultDir, name)) return errorResult(`Unknown profile "${name}".`)
        const res = setProfileArchived(repo.vaultDir, name, !restore)
        if (!res.ok) return errorResult(res.error)
        const p = res.profile
        return restore
          ? `Restored profile "${p.name}" (${p.slug}) — it is active again.`
          : `Archived profile "${p.name}" (${p.slug}) — kept at profiles/${p.slug}/PROFILE.md but no longer injected into the prompt.`
      },
    },
  ]
}
