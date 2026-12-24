import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { listSkills } from '@/lib/vault/skills'
import {
  cleanDescription,
  cleanFiles,
  findSkill,
  folderBytes,
  sourceWord,
  structureError,
  writeAgentSkill,
  yamlScalar,
  SKILL_WRITE_BODY_MAX_CHARS,
  SKILL_FOLDER_MAX_BYTES,
} from '@/lib/skills/agent'
import { buildDeletePayload } from './content'
import { errorResult, str } from './util'

/** Linked skill files are returned up to this many characters. */
export const SKILL_FILE_MAX_CHARS = 20_000
/** SKILL.md body is returned up to this many characters. */
export const SKILL_BODY_MAX_CHARS = 40_000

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
          description: { type: 'string', description: 'One sentence starting with "Use when …" saying when a task matches this skill (300 characters max, no colon).' },
          body: { type: 'string', description: 'The skill instructions in Markdown: title, When to Use, numbered process, Rules, Common rationalizations table, Red flags.' },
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
        const res = await writeAgentSkill(repo.vaultDir, {
          name: args.name,
          description: args.description,
          body: args.body,
          files: args.files,
        })
        if (!res.ok) return errorResult(res.error)
        const extra = res.files.length ? ` Extra files: ${res.files.join(', ')}.` : ''
        return `Created skill "${res.slug}" (source: agent) at skills/${res.slug}/SKILL.md.${extra} It appears in the Skills list from the next turn; the user can review, disable or remove it in Plugins → Skills.`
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
          description: { type: 'string', description: 'New one-sentence "Use when …" description (300 characters max, no colon).' },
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
