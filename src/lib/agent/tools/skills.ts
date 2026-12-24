import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { listSkills } from '@/lib/vault/skills'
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

/**
 * `read_skill` — the read half of the skills loop (the Skills index in the system
 * prompt lists name + description; this returns the full playbook on demand).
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
  ]
}
