import { randomUUID } from 'node:crypto'
import type { ApprovalRequest, ToolContext, ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import {
  createDesignSystem,
  findDesignSystem,
  listDesignSystems,
  readDesignSystem,
  updateDesignSystem,
  type DesignSystemMeta,
} from '@/lib/design/store'
import { listLibraryDesignSystems } from '@/lib/design/library'
import { errorResult, str } from './util'

const DESIGN_FILE_MAX_CHARS = 40_000

function describeSystem(d: DesignSystemMeta): string {
  const bits = [`- **${d.slug}** — ${d.name}${d.isDefault ? ' (default)' : ''} · source: ${d.source}`]
  if (d.description) bits.push(`  ${d.description}`)
  bits.push(`  files: ${d.files.join(', ') || 'DESIGN.md'}`)
  return bits.join('\n')
}

function sourceWord(source: DesignSystemMeta['source']): string {
  return source === 'bundled' ? 'shipped with Flowr' : source === 'user' ? 'user-owned' : 'agent-created'
}

export function designTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'list_design_systems',
      description:
        'List the design systems installed in the vault (design/<slug>/): slug, name, default flag, source and files. Call this before any visual deliverable (document, PDF, slide, poster, social image, page, dashboard, mockup) to pick which system to follow.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      capability: 'app',
      parallelSafe: true,
      async execute() {
        const all = listDesignSystems(repo.vaultDir)
        if (!all.length) {
          const lib = listLibraryDesignSystems()
          return `No design systems are installed in design/. ${
            lib.length ? `Shipped in the library: ${lib.map((l) => l.slug).join(', ')} — install via Plugins → Design.` : ''
          }`.trim()
        }
        return `Design systems (design/<slug>/):\n${all.map(describeSystem).join('\n')}`
      },
    },
    {
      name: 'read_design_system',
      description:
        'Read a design system: its DESIGN.md rules and tokens.json by default. Pass "file" to read one file from design/<slug>/ (e.g. "tokens.css", "preview.html", "assets/logo.svg"). Read the system before designing anything so the output matches it.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Design system slug (or display name) from list_design_systems, e.g. "editorial".' },
          file: { type: 'string', description: 'Optional file inside design/<slug>/ (e.g. "tokens.css", "preview.html").' },
        },
        required: ['name'],
      },
      capability: 'app',
      parallelSafe: true,
      async execute(args) {
        const wanted = str(args, 'name')
        if (!wanted) return errorResult('name is required — pass a slug from list_design_systems.')
        const res = readDesignSystem(repo.vaultDir, wanted, str(args, 'file') || undefined)
        if (!res.ok) return errorResult(res.error)
        const d = res.system
        if (res.fileContent !== undefined) {
          const clipped =
            res.fileContent.length > DESIGN_FILE_MAX_CHARS
              ? `${res.fileContent.slice(0, DESIGN_FILE_MAX_CHARS)}\n… [truncated after ${DESIGN_FILE_MAX_CHARS} characters]`
              : res.fileContent
          return `# ${d.name} (${d.slug}) — ${str(args, 'file')}\n\n${clipped}`
        }
        const header = `# Design system: ${d.name} (${d.slug})${d.isDefault ? ' — default' : ''}\nsource: ${d.source} · files: ${d.files.join(', ')}`
        const tokens = res.tokensJson ? `## tokens.json\n\`\`\`json\n${res.tokensJson.trim()}\n\`\`\`` : '## tokens.json\n(missing)'
        return `${header}\n\n## DESIGN.md\n${res.rules}\n\n${tokens}`
      },
    },
    {
      name: 'create_design_system',
      description:
        'Create a new design system in the vault at design/<slug>/ (DESIGN.md rules + tokens.json + optional preview.html). Use it for a brand or style the user owns or that you derived from a reference (palette by role, type pairing, spacing, mood). Any free slug is allowed; the user can also edit the files directly in the vault.',
      parameters: {
        type: 'object',
        properties: {
          slug: { type: 'string', description: 'Lowercase letters, digits and dashes, e.g. "noir-print".' },
          name: { type: 'string', description: 'Display name, e.g. "Noir Print".' },
          description: { type: 'string', description: 'One-line description of the look (max 300 chars).' },
          tags: { type: 'array', items: { type: 'string' }, description: 'Optional tags (e.g. ["print", "brand"]).' },
          tokens: {
            type: 'object',
            description:
              'Machine-readable tokens by role: colors (named roles, incl. dark), fonts, type_scale, spacing, radii, shadows, motion. Never raw one-off hexes without a role name.',
          },
          rules: {
            type: 'string',
            description:
              'DESIGN.md body: identity, palette roles, typography pairing, layout & grid, component recipes, do / don\'t, voice.',
          },
          preview_html: {
            type: 'string',
            description: 'Optional self-contained one-file style tile (colors, type, button, card, table) shown in Plugins → Design.',
          },
        },
        required: ['slug', 'name', 'description', 'tokens', 'rules'],
      },
      capability: 'app',
      async execute(args) {
        const slug = str(args, 'slug')
        if (!slug) return errorResult('slug is required.')
        const res = createDesignSystem(repo.vaultDir, {
          slug,
          name: str(args, 'name') || undefined,
          description: str(args, 'description') || undefined,
          tags: Array.isArray(args.tags) ? (args.tags as unknown[]).filter((t): t is string => typeof t === 'string') : undefined,
          tokens: args.tokens,
          rules: str(args, 'rules') ?? '',
          ...(typeof args.preview_html === 'string' ? { preview_html: args.preview_html } : {}),
        })
        if (!res.ok) return errorResult(res.error)
        return `Created design system "${res.meta.name}" (${res.meta.slug}) at design/${res.meta.slug}/ — files: ${res.meta.files.join(', ')}. Read it with read_design_system before using it; the user can review it in Plugins → Design.`
      },
    },
    {
      name: 'update_design_system',
      description:
        'Update an existing design system (name, description, tags, tokens, rules, preview_html). Systems the agent created (source: agent) are updated directly; user-owned systems ask the user for approval in a card first; shipped systems (editorial, flowr) are refused — save a copy under a new slug with create_design_system instead.',
      parameters: {
        type: 'object',
        properties: {
          slug: { type: 'string', description: 'Slug of the design system to update.' },
          name: { type: 'string', description: 'New display name.' },
          description: { type: 'string', description: 'New one-line description.' },
          tags: { type: 'array', items: { type: 'string' }, description: 'New tags.' },
          tokens: { type: 'object', description: 'Full replacement tokens.json object.' },
          rules: { type: 'string', description: 'Full replacement DESIGN.md body.' },
          preview_html: { type: 'string', description: 'Full replacement preview.html.' },
        },
        required: ['slug'],
      },
      capability: 'app',
      async execute(args, ctx: ToolContext) {
        const slug = str(args, 'slug')
        if (!slug) return errorResult('slug is required — the design system to update.')
        const meta = findDesignSystem(repo.vaultDir, slug)
        if (!meta) return errorResult(`Unknown design system "${slug}".`)
        const isShipped = meta.source === 'bundled' || listLibraryDesignSystems().some((l) => l.slug === meta.slug)
        if (isShipped) {
          return errorResult(
            `Design system "${meta.slug}" is shipped with Flowr (${sourceWord('bundled')}) — it cannot be changed directly. Save a copy under a new slug with create_design_system (read_design_system "${meta.slug}" first to copy its tokens and rules).`,
          )
        }
        const patch = {
          ...(typeof args.name === 'string' ? { name: args.name } : {}),
          ...(typeof args.description === 'string' ? { description: args.description } : {}),
          ...(Array.isArray(args.tags) ? { tags: (args.tags as unknown[]).filter((t): t is string => typeof t === 'string') } : {}),
          ...(args.tokens !== undefined ? { tokens: args.tokens } : {}),
          ...(typeof args.rules === 'string' ? { rules: args.rules } : {}),
          ...(typeof args.preview_html === 'string' ? { preview_html: args.preview_html } : {}),
        }
        if (meta.source === 'user') {
          // User-owned system: the change goes through an approval card first.
          if (typeof ctx.requestApproval !== 'function') {
            return errorResult(
              `Design system "${meta.slug}" is user-owned and updating it needs the user's approval, but no approval channel is available here — nothing was changed.`,
            )
          }
          const fields = Object.keys(patch)
          if (!fields.length) return errorResult('Nothing to update — pass name, description, tags, tokens, rules and/or preview_html.')
          const req: ApprovalRequest = {
            id: `design_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
            command: `update design/${meta.slug}/ (${fields.join(', ')})`,
            prefix: `design/${meta.slug}`,
            title: `Update design system “${meta.name}”?`,
            note: `Flowr will overwrite ${fields.join(', ')} in design/${meta.slug}/ (the user owns this system).`,
            description: `Update user-owned design system ${meta.slug}`,
          }
          const decision = await ctx.requestApproval(req)
          if (decision !== 'allow_once' && decision !== 'allow_always') {
            return errorResult(`The user did not approve updating design/${meta.slug}/ — nothing was changed.`)
          }
        }
        const res = updateDesignSystem(repo.vaultDir, meta.slug, patch)
        if (!res.ok) return errorResult(res.error)
        return `Updated design system "${res.meta.name}" (${res.meta.slug}) at design/${res.meta.slug}/ — files: ${res.meta.files.join(', ')}.`
      },
    },
    {
      name: 'delete_design_system',
      description:
        'Ask the user to confirm removing a design system from design/<slug>/. This only prepares the in-chat delete confirmation card — NEVER delete design files yourself and never use run_command to remove them. After calling this tool, END YOUR TURN immediately with one short sentence and wait.',
      parameters: {
        type: 'object',
        properties: {
          slug: { type: 'string', description: 'Slug of the design system to remove.' },
        },
        required: ['slug'],
      },
      capability: 'app',
      async execute(args) {
        const slug = str(args, 'slug')
        if (!slug) return errorResult('slug is required — the design system to remove.')
        const meta = findDesignSystem(repo.vaultDir, slug)
        if (!meta) return errorResult(`Unknown design system "${slug}".`)
        return JSON.stringify({
          confirmation: 'delete',
          id: `del_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
          at: Date.now(),
          items: [{ kind: 'design', id: meta.slug, title: meta.name, path: meta.path }],
          missing: [],
        })
      },
    },
  ]
}
