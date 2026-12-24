import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import type { Dirent } from 'node:fs'
import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { listSkills } from '@/lib/vault/skills'
import { checkSkillStructure } from '@/lib/skills/structure'
import { buildDeletePayload } from './content'
import { errorResult, str } from './util'

/** Linked skill files are returned up to this many characters. */
export const SKILL_FILE_MAX_CHARS = 20_000
/** SKILL.md body is returned up to this many characters. */
export const SKILL_BODY_MAX_CHARS = 40_000

/** Agent-authored skill limits (5m.5). */
export const SKILL_NAME_MAX_CHARS = 64
export const SKILL_DESCRIPTION_MAX_CHARS = 300
export const SKILL_WRITE_BODY_MAX_CHARS = 24_000
export const SKILL_EXTRA_FILE_MAX_CHARS = 40_000
export const SKILL_FOLDER_MAX_BYTES = 200 * 1024
export const SKILL_MAX_EXTRA_FILES = 20

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Resolve a path inside a skill folder; null when it escapes the folder. */
function safeSkillFile(skillDirAbs: string, rel: string): string | null {
  const clean = rel.replace(/\\/g, '/').replace(/^\.?\//, '').trim()
  if (!clean) return null
  const abs = path.resolve(skillDirAbs, clean)
  if (abs !== skillDirAbs && !abs.startsWith(skillDirAbs + path.sep)) return null
  return abs
}

/** Split a SKILL.md into its frontmatter block and body. */
function splitSkill(raw: string): { frontmatter: string; body: string } {
  const text = raw.replace(/^\uFEFF/, '')
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!m) return { frontmatter: '', body: text.trim() }
  return { frontmatter: m[1].trim(), body: text.slice(m[0].length).trim() }
}

/** Normalise + validate a skill slug (lowercase kebab-case, 1–64 chars); null when invalid. */
export function skillSlug(name: string | undefined): string | null {
  const slug = (name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!slug || slug.length > SKILL_NAME_MAX_CHARS || !SLUG_RE.test(slug)) return null
  return slug
}

/** Frontmatter scalar: plain when safe for YAML, JSON-quoted otherwise. */
function yamlScalar(value: string): string {
  const plain =
    value.length > 0 && !/^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(value) && !/:\s|\s#/.test(value) && !value.endsWith(':')
  return plain ? value : JSON.stringify(value)
}

function cleanDescription(raw: string | undefined): { description: string } | { error: string } {
  const d = (raw ?? '').replace(/\s+/g, ' ').trim()
  if (!d) {
    return { error: 'description is required — one sentence starting with "Use when …" that says when a task matches this skill.' }
  }
  if (d.length > SKILL_DESCRIPTION_MAX_CHARS) {
    return {
      error: `description is ${d.length} characters — the limit is ${SKILL_DESCRIPTION_MAX_CHARS} (it is shown in the Skills list every turn).`,
    }
  }
  if (!/^use when\b/i.test(d)) {
    return {
      error:
        'description must start with "Use when …" — e.g. "Use when reviewing a diff before merging". It is the line shown in every turn\'s Skills list.',
    }
  }
  if (d.includes(':')) {
    return {
      error: 'description must not contain a colon ":" — rephrase it, e.g. "Use when reviewing a diff before merging".',
    }
  }
  return { description: d }
}

const STRUCTURE_HINT =
  'read the writing-skills skill (read_skill("writing-skills")) for the template, then resend';

/** Validate a skill body against the Flowr skill structure; error text listing what is missing, or null. */
function structureError(body: string, where: 'body' | 'new body'): string | null {
  const missing = checkSkillStructure(body)
  if (!missing.length) return null
  return `The ${where} does not follow the Flowr skill structure (${STRUCTURE_HINT}). Missing: ${missing.join('; ')}.`
}

interface CleanFile {
  rel: string
  content: string
}

function cleanFiles(raw: unknown): { files: CleanFile[] } | { error: string } {
  if (raw === undefined || raw === null) return { files: [] }
  if (!Array.isArray(raw)) return { error: 'files must be an array of {path, content} objects.' }
  if (raw.length > SKILL_MAX_EXTRA_FILES) {
    return { error: `Too many files — at most ${SKILL_MAX_EXTRA_FILES} per call.` }
  }
  const out: CleanFile[] = []
  for (const item of raw) {
    const f = item as { path?: unknown; content?: unknown } | null
    if (!f || typeof f !== 'object') return { error: 'Each file must be {path, content}.' }
    const p = typeof f.path === 'string' ? f.path : ''
    const c = typeof f.content === 'string' ? f.content : ''
    const rel = p.replace(/\\/g, '/').replace(/^\.?\/+/, '').trim()
    if (!rel) return { error: 'Every file needs a relative path, e.g. "references/checklist.md".' }
    const segs = rel.split('/')
    if (rel.startsWith('/') || /^[a-zA-Z]:/.test(rel) || segs.some((s) => s === '' || s === '.' || s === '..')) {
      return { error: `"${p}" is not a safe path inside the skill folder.` }
    }
    if (segs.some((s) => s.startsWith('.'))) {
      return { error: `"${p}" — hidden files and folders are not allowed inside a skill.` }
    }
    if (rel.toLowerCase() === 'skill.md') {
      return { error: 'Put the main instructions in "body" — do not pass SKILL.md inside files.' }
    }
    if (c.includes('\u0000')) return { error: `"${p}" looks binary — extra files must be plain text.` }
    if (c.length > SKILL_EXTRA_FILE_MAX_CHARS) {
      return { error: `"${p}" is ${c.length} characters — each extra file is limited to ${SKILL_EXTRA_FILE_MAX_CHARS}.` }
    }
    if (out.some((x) => x.rel.toLowerCase() === rel.toLowerCase())) {
      return { error: `Duplicate file path "${rel}".` }
    }
    out.push({ rel, content: c })
  }
  return { files: out }
}

function buildSkillMd(slug: string, description: string, body: string): string {
  return ['---', `name: ${slug}`, `description: ${yamlScalar(description)}`, 'source: agent', '---', '', body.trim(), ''].join(
    '\n',
  )
}

async function folderBytes(dirAbs: string): Promise<number> {
  let total = 0
  let entries: Dirent[] = []
  try {
    entries = await fs.readdir(dirAbs, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const e of entries) {
    const abs = path.join(dirAbs, e.name)
    if (e.isDirectory()) total += await folderBytes(abs)
    else if (e.isFile()) {
      try {
        total += (await fs.stat(abs)).size
      } catch {
        /* vanished — ignore */
      }
    }
  }
  return total
}

function findSkill(vaultDir: string, wanted: string | undefined) {
  const key = (wanted ?? '').trim().toLowerCase()
  if (!key) return undefined
  return listSkills(vaultDir).find((s) => s.name.toLowerCase() === key || s.dir.toLowerCase() === key)
}

function sourceWord(source: 'bundled' | 'user' | 'agent'): string {
  return source === 'bundled' ? 'bundled with Flowr' : source === 'agent' ? 'created by Flowr' : 'owned by the user'
}

const SKILL_IO_TIMEOUT_MS = 20_000

/**
 * Skills tools: `read_skill` (the read half of the skills loop) plus the write half —
 * `create_skill` / `update_skill` / `delete_skill` — which only touch skills whose
 * frontmatter says `source: agent` (skills the agent wrote itself).
 */
export function createSkillTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'read_skill',
      description:
        'Read a skill from the Skills list: its full instructions (SKILL.md body), metadata and the extra files it ships. Call it when a task matches a skill description, before following that skill. Pass "file" to read one of the listed files (e.g. "references/style.md").',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Skill name from the Skills list, e.g. "deep-research".' },
          file: { type: 'string', description: 'Optional file inside the skill folder, as listed by a previous read_skill call.' },
        },
        required: ['name'],
      },
      capability: 'skills',
      parallelSafe: true,
      async execute(args) {
        const vaultDir = repo.vaultDir
        const wanted = str(args, 'name')
        if (!wanted) return errorResult('name is required — pass the skill name from the Skills list.')
        const skills = listSkills(vaultDir)
        const key = wanted.toLowerCase()
        const skill = skills.find((s) => s.name.toLowerCase() === key || s.dir.toLowerCase() === key)
        if (!skill) {
          const names = skills.filter((s) => s.enabled).map((s) => s.name)
          return errorResult(
            names.length
              ? `Unknown skill "${wanted}". Available skills: ${names.join(', ')}.`
              : `Unknown skill "${wanted}". No skills are installed.`,
          )
        }
        if (!skill.enabled) {
          return errorResult(`Skill "${skill.name}" is disabled — enable it in Plugins → Skills before using it.`)
        }
        const dirAbs = path.join(vaultDir, 'skills', skill.dir)
        const file = str(args, 'file')
        if (file) {
          const abs = safeSkillFile(dirAbs, file)
          if (!abs) return errorResult(`"${file}" is not a valid file path inside the skill folder.`)
          let raw: string
          try {
            raw = await fs.readFile(abs, 'utf8')
          } catch {
            return errorResult(
              `File "${file}" was not found in skill "${skill.name}". Files: ${skill.files.length ? skill.files.join(', ') : 'none'}`,
            )
          }
          if (raw.includes('\u0000')) return errorResult(`"${file}" is a binary file and cannot be read as text.`)
          const clipped =
            raw.length > SKILL_FILE_MAX_CHARS
              ? `${raw.slice(0, SKILL_FILE_MAX_CHARS)}\n… [truncated after ${SKILL_FILE_MAX_CHARS} characters]`
              : raw
          return `# ${skill.name} — ${file}\n\n${clipped.trim()}`
        }
        let raw: string
        try {
          raw = await fs.readFile(path.join(dirAbs, 'SKILL.md'), 'utf8')
        } catch {
          return errorResult(`Skill "${skill.name}" has no readable SKILL.md.`)
        }
        const { frontmatter, body } = splitSkill(raw)
        const header: string[] = [`## Skill: ${skill.name}`]
        if (skill.description) header.push(skill.description)
        const metaLines = [`source: ${skill.source}`]
        if (skill.bundle) metaLines.push(`bundle: ${skill.bundle}`)
        // Keep the advisory frontmatter the author wrote (allowed-tools, version, when_to_use, …).
        for (const line of frontmatter.split(/\r?\n/)) {
          const t = line.trim()
          if (!t || /^(name|description|source|bundle)\s*:/.test(t)) continue
          metaLines.push(t)
        }
        header.push(metaLines.join('\n'))
        const bodyOut = body.length > SKILL_BODY_MAX_CHARS ? `${body.slice(0, SKILL_BODY_MAX_CHARS)}\n… [truncated]` : body
        const filesBlock = skill.files.length
          ? skill.files.map((f) => `- ${f}`).join('\n')
          : 'none'
        return [...header, '', bodyOut, '', 'Files (read one with read_skill(name, file)):', filesBlock].join('\n')
      },
    },
    {
      name: 'create_skill',
      description:
        'Create a new skill in the vault (skills/<name>/SKILL.md, source: agent) so a workflow the user will repeat becomes a reusable playbook. Use it when a multi-step procedure was worked out and is likely to repeat, or when the user asks to remember how to do something — read the writing-skills skill first and follow its template. The body MUST follow the Flowr skill structure — a "# " title, at least 3 "## " sections including "## When to Use", a "## Rules" or "## The Iron Law" section, a "## Common rationalizations" section (table: Excuse | Reality), a "## Red flags" section, and a numbered process with 3+ steps (at least 1,000 characters, under 24,000); a body missing any of these is rejected with the list of what is missing — fix and resend the full body, never strip the skill down. Facts and preferences belong in memory, not skills; never create a skill for a one-off task. The name is a lowercase kebab-case slug; description starts with "Use when …" and is shown in every turn\'s Skills list. After creating, the skill is listed from the next turn and the user can review, disable or remove it in Plugins → Skills.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Lowercase kebab-case slug, e.g. "weekly-portfolio-review" (a–z, 0–9, single dashes, max 64).' },
          description: { type: 'string', description: 'One sentence starting with "Use when …" saying when a task matches this skill (max 300 characters).' },
          body: { type: 'string', description: 'The skill instructions in Markdown: when to use, numbered steps, rules, pitfalls, red flags.' },
          files: {
            type: 'array',
            description: 'Optional extra text files inside the skill folder (e.g. references/checklist.md, templates/report.md).',
            items: {
              type: 'object',
              properties: {
                path: { type: 'string', description: 'Relative path inside the skill folder, e.g. "references/checklist.md".' },
                content: { type: 'string', description: 'Full text of the file.' },
              },
              required: ['path', 'content'],
            },
          },
        },
        required: ['name', 'description', 'body'],
      },
      capability: 'skills',
      timeoutMs: SKILL_IO_TIMEOUT_MS,
      async execute(args) {
        const vaultDir = repo.vaultDir
        const slug = skillSlug(str(args, 'name'))
        if (!slug) {
          return errorResult(
            'name must be a lowercase kebab-case slug — letters a–z and digits 0–9 joined by single dashes, max 64 characters (e.g. "weekly-portfolio-review").',
          )
        }
        const descRes = cleanDescription(str(args, 'description'))
        if ('error' in descRes) return errorResult(descRes.error)
        const body = (typeof args.body === 'string' ? args.body : '').trim()
        if (!body) return errorResult('body is required — the step-by-step instructions the agent will follow.')
        if (body.length > SKILL_WRITE_BODY_MAX_CHARS) {
          return errorResult(
            `body is ${body.length} characters — the limit is ${SKILL_WRITE_BODY_MAX_CHARS}. Keep the skill short and move long details into files.`,
          )
        }
        const structErr = structureError(body, 'body')
        if (structErr) return errorResult(structErr)
        const filesRes = cleanFiles(args.files)
        if ('error' in filesRes) return errorResult(filesRes.error)

        const clash = findSkill(vaultDir, slug)
        if (clash) {
          return errorResult(
            `A skill named "${clash.name}" already exists (${sourceWord(clash.source)}). ${
              clash.source === 'agent'
                ? 'Use update_skill to change it.'
                : 'Ask the user to edit it, or pick a different name.'
            }`,
          )
        }
        const dirAbs = path.join(vaultDir, 'skills', slug)
        try {
          await fs.access(dirAbs)
          return errorResult(`Folder skills/${slug} already exists — pick a different name.`)
        } catch {
          /* free — good */
        }
        const md = buildSkillMd(slug, descRes.description, body)
        const total =
          Buffer.byteLength(md, 'utf8') + filesRes.files.reduce((n, f) => n + Buffer.byteLength(f.content, 'utf8'), 0)
        if (total > SKILL_FOLDER_MAX_BYTES) {
          return errorResult(`The skill is ${total} bytes — a skill folder is limited to ${SKILL_FOLDER_MAX_BYTES} bytes.`)
        }
        try {
          await fs.mkdir(dirAbs, { recursive: true })
          await fs.writeFile(path.join(dirAbs, 'SKILL.md'), md, 'utf8')
          for (const f of filesRes.files) {
            const abs = path.join(dirAbs, ...f.rel.split('/'))
            await fs.mkdir(path.dirname(abs), { recursive: true })
            await fs.writeFile(abs, f.content, 'utf8')
          }
        } catch (err) {
          await fs.rm(dirAbs, { recursive: true, force: true }).catch(() => {})
          return errorResult(`Could not write the skill: ${err instanceof Error ? err.message : String(err)}`)
        }
        const extra = filesRes.files.length ? ` Extra files: ${filesRes.files.map((f) => f.rel).join(', ')}.` : ''
        return `Created skill "${slug}" (source: agent) at skills/${slug}/SKILL.md.${extra} It appears in the Skills list from the next turn; the user can review, disable or remove it in Plugins → Skills.`
      },
    },
    {
      name: 'update_skill',
      description:
        'Update a skill that Flowr created (source: agent): pass a new body, description and/or extra files. Only agent-owned skills can be changed — for a bundled or user-owned skill, tell the user to edit it in Plugins → Skills (or the SKILL.md file) instead. Frontmatter you do not pass is kept. A new body must keep the Flowr skill structure that create_skill requires (title, "## When to Use", "## Rules" or "## The Iron Law", "## Common rationalizations", "## Red flags", a numbered process of 3+ steps, at least 1,000 characters) — read the writing-skills skill first; a body missing any of these is rejected with the list of what is missing.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Skill name from the Skills list (must be one Flowr created).' },
          description: { type: 'string', description: 'New one-sentence "Use when …" description (max 300 characters).' },
          body: { type: 'string', description: 'New full instructions in Markdown (replaces the current body).' },
          files: {
            type: 'array',
            description: 'Files to add or overwrite inside the skill folder.',
            items: {
              type: 'object',
              properties: {
                path: { type: 'string', description: 'Relative path inside the skill folder, e.g. "references/checklist.md".' },
                content: { type: 'string', description: 'Full text of the file.' },
              },
              required: ['path', 'content'],
            },
          },
        },
        required: ['name'],
      },
      capability: 'skills',
      timeoutMs: SKILL_IO_TIMEOUT_MS,
      async execute(args) {
        const vaultDir = repo.vaultDir
        const wanted = str(args, 'name')
        if (!wanted) return errorResult('name is required — the skill to update.')
        const skill = findSkill(vaultDir, wanted)
        if (!skill) return errorResult(`Unknown skill "${wanted}".`)
        if (skill.source !== 'agent') {
          return errorResult(
            `Skill "${skill.name}" is ${sourceWord(skill.source)} — ask the user to edit it themselves (Plugins → Skills or skills/${skill.dir}/SKILL.md). Only skills Flowr created (source: agent) can be changed with update_skill.`,
          )
        }
        const hasBody = typeof args.body === 'string'
        const hasDesc = typeof args.description === 'string'
        const filesRes = cleanFiles(args.files)
        if ('error' in filesRes) return errorResult(filesRes.error)
        const files = filesRes.files
        if (!hasBody && !hasDesc && files.length === 0) {
          return errorResult('Nothing to update — pass body, description and/or files.')
        }
        let nextDesc: string | undefined
        if (hasDesc) {
          const descRes = cleanDescription(args.description as string)
          if ('error' in descRes) return errorResult(descRes.error)
          nextDesc = descRes.description
        }
        let nextBody: string | undefined
        if (hasBody) {
          nextBody = (args.body as string).trim()
          if (!nextBody) return errorResult('body cannot be empty — pass the full new instructions.')
          if (nextBody.length > SKILL_WRITE_BODY_MAX_CHARS) {
            return errorResult(
              `body is ${nextBody.length} characters — the limit is ${SKILL_WRITE_BODY_MAX_CHARS}. Keep the skill short and move long details into files.`,
            )
          }
          const structErr = structureError(nextBody, 'new body')
          if (structErr) return errorResult(structErr)
        }

        const dirAbs = path.join(vaultDir, 'skills', skill.dir)
        const mdPath = path.join(dirAbs, 'SKILL.md')
        let raw: string
        try {
          raw = await fs.readFile(mdPath, 'utf8')
        } catch {
          return errorResult(`Skill "${skill.name}" has no readable SKILL.md.`)
        }
        const { frontmatter, body: oldBody } = splitSkill(raw)
        const fmLines = frontmatter ? frontmatter.split(/\r?\n/) : [`name: ${skill.dir}`, 'source: agent']
        let nextFm = fmLines
        if (nextDesc !== undefined) {
          let replaced = false
          nextFm = fmLines.map((line) => {
            if (/^description\s*:/.test(line)) {
              replaced = true
              return `description: ${yamlScalar(nextDesc)}`
            }
            return line
          })
          if (!replaced) nextFm = [...nextFm, `description: ${yamlScalar(nextDesc)}`]
        }
        const md = ['---', ...nextFm, '---', '', nextBody !== undefined ? nextBody : oldBody, ''].join('\n')

        const existingBytes = await folderBytes(dirAbs)
        const delta = Buffer.byteLength(md, 'utf8') - Buffer.byteLength(raw, 'utf8')
        const addedBytes = files.reduce((n, f) => n + Buffer.byteLength(f.content, 'utf8'), 0)
        if (existingBytes + Math.max(delta, 0) + addedBytes > SKILL_FOLDER_MAX_BYTES) {
          return errorResult(`That would grow the skill folder past the ${SKILL_FOLDER_MAX_BYTES}-byte limit.`)
        }
        try {
          await fs.writeFile(mdPath, md, 'utf8')
          for (const f of files) {
            const abs = path.join(dirAbs, ...f.rel.split('/'))
            await fs.mkdir(path.dirname(abs), { recursive: true })
            await fs.writeFile(abs, f.content, 'utf8')
          }
        } catch (err) {
          return errorResult(`Could not update the skill: ${err instanceof Error ? err.message : String(err)}`)
        }
        const extra = files.length ? ` Files: ${files.map((f) => f.rel).join(', ')}.` : ''
        return `Updated skill "${skill.name}" (skills/${skill.dir}/SKILL.md).${extra} Changes apply from the next turn; the user can review them in Plugins → Skills.`
      },
    },
    {
      name: 'delete_skill',
      description:
        'Ask the user to confirm removing a skill that Flowr created (source: agent). This only prepares the in-chat delete confirmation card — NEVER delete a skill yourself, and never use run_command to remove skill files. Use it whenever the user asks to delete or remove a skill Flowr made; for bundled or user-owned skills, tell the user to remove them in Plugins → Skills. After calling this tool, END YOUR TURN immediately with one short sentence and wait — do not call any more tools. After the user confirms or cancels, the app sends you a follow-up message.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Skill name from the Skills list (must be one Flowr created).' },
        },
        required: ['name'],
      },
      capability: 'skills',
      async execute(args) {
        const wanted = str(args, 'name')
        if (!wanted) return errorResult('name is required — the skill to remove.')
        const skill = findSkill(repo.vaultDir, wanted)
        if (!skill) return errorResult(`Unknown skill "${wanted}".`)
        if (skill.source !== 'agent') {
          return errorResult(
            `Skill "${skill.name}" is ${sourceWord(skill.source)} — it cannot be removed with delete_skill. Ask the user to remove it in Plugins → Skills.`,
          )
        }
        return buildDeletePayload([{ kind: 'skill', id: skill.name, title: skill.name, path: skill.path }])
      },
    },
  ]
}
