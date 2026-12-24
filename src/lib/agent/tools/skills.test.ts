import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { ToolRegistry } from '../registry'
import { registerBuiltinTools } from './index'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { listSkills } from '@/lib/vault/skills'

let vaultDir: string
let repo: VaultRepo
let reg: ToolRegistry

async function call(name: string, args: Record<string, unknown> = {}): Promise<string> {
  const tool = reg.get(name)
  if (!tool) throw new Error(`not registered: ${name}`)
  return tool.execute(args, { vaultDir })
}

async function writeSkill(dir: string, body: string): Promise<void> {
  const abs = path.join(vaultDir, 'skills', dir)
  await fs.mkdir(abs, { recursive: true })
  await fs.writeFile(path.join(abs, 'SKILL.md'), body, 'utf8')
}

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-skills-'))
  await initVault(vaultDir)
  repo = createRepo(vaultDir, { debounceMs: 5 })
  reg = new ToolRegistry()
  registerBuiltinTools(reg, { repo })
  await writeSkill(
    'my-skill',
    '---\nname: my-skill\ndescription: Use when testing the skill reader.\nsource: user\nbundle: coding\nallowed-tools: run_command\n---\n\n# My skill\n\nStep one: read this.\n',
  )
  await fs.mkdir(path.join(vaultDir, 'skills', 'my-skill', 'references'), { recursive: true })
  await fs.writeFile(path.join(vaultDir, 'skills', 'my-skill', 'references', 'style.md'), 'Style notes body', 'utf8')
  await writeSkill('other-skill', '---\nname: other-skill\ndescription: Disabled skill.\n---\n\nOther body\n')
})

afterEach(async () => {
  await repo.close()
  await fs.rm(vaultDir, { recursive: true, force: true })
})

describe('read_skill tool', () => {
  it('returns metadata, body and the list of linked files', async () => {
    const out = await call('read_skill', { name: 'my-skill' })
    expect(out).toContain('## Skill: my-skill')
    expect(out).toContain('Use when testing the skill reader.')
    expect(out).toContain('source: user')
    expect(out).toContain('bundle: coding')
    expect(out).toContain('allowed-tools: run_command')
    expect(out).toContain('Step one: read this.')
    expect(out).toContain('- references/style.md')
    // frontmatter is summarised, not dumped line by line
    expect(out).not.toContain('description: Use when')
  })

  it('reads a linked file and rejects paths outside the skill folder', async () => {
    const file = await call('read_skill', { name: 'my-skill', file: 'references/style.md' })
    expect(file).toContain('Style notes body')
    const escape = await call('read_skill', { name: 'my-skill', file: '../other-skill/SKILL.md' })
    expect(escape).toContain('not a valid file path')
    const missing = await call('read_skill', { name: 'my-skill', file: 'references/nope.md' })
    expect(missing).toContain('was not found')
    expect(missing).toContain('references/style.md')
  })

  it('reports unknown and disabled skills with helpful text', async () => {
    const unknown = await call('read_skill', { name: 'no-such-skill' })
    expect(unknown).toContain('Unknown skill')
    expect(unknown).toContain('deep-research')
    await repo.updateConfig({ skills: { disabled: ['other-skill'] } })
    const disabled = await call('read_skill', { name: 'other-skill' })
    expect(disabled).toContain('is disabled')
  })

  it('reads the seeded deep-research skill', async () => {
    const out = await call('read_skill', { name: 'deep-research' })
    expect(out).toContain('## Skill: deep-research')
    expect(out).toContain('## Sources')
  })
})

describe('create_skill / update_skill / delete_skill', () => {
  it('create_skill writes an agent-owned skill with frontmatter and extra files', async () => {
    const res = await call('create_skill', {
      name: 'Weekly Portfolio Review',
      description: 'Use when the user wants a weekly review of their portfolio holdings.',
      body: '# Weekly portfolio review\n\n1. List holdings\n2. Compare notes',
      files: [{ path: 'references/checklist.md', content: 'Check allocations and fees.' }],
    })
    expect(res).toContain('Created skill "weekly-portfolio-review"')
    const md = await fs.readFile(path.join(vaultDir, 'skills', 'weekly-portfolio-review', 'SKILL.md'), 'utf8')
    expect(md).toContain('name: weekly-portfolio-review')
    expect(md).toContain('description: Use when the user wants a weekly review of their portfolio holdings.')
    expect(md).toContain('source: agent')
    const s = listSkills(vaultDir).find((x) => x.name === 'weekly-portfolio-review')
    expect(s?.source).toBe('agent')
    expect(s?.enabled).toBe(true)
    expect(s?.files).toEqual(['references/checklist.md'])
    expect(await fs.readFile(path.join(vaultDir, 'skills', 'weekly-portfolio-review', 'references', 'checklist.md'), 'utf8')).toBe(
      'Check allocations and fees.',
    )
    const read = await call('read_skill', { name: 'weekly-portfolio-review' })
    expect(read).toContain('Compare notes')
    expect(read).toContain('- references/checklist.md')
  })

  it('create_skill validates name, description, body, files and duplicates', async () => {
    const bad = async (args: Record<string, unknown>, needle: string) => {
      const res = await call('create_skill', args)
      expect(res, JSON.stringify(args).slice(0, 80)).toContain(needle)
    }
    await bad({ name: 'Bad Name!', description: 'Use when x.', body: 'x' }, 'kebab-case')
    await bad({ name: 'x'.repeat(65), description: 'Use when x.', body: 'x' }, 'kebab-case')
    await bad({ name: 'fine-name', description: '', body: 'x' }, 'description is required')
    await bad({ name: 'fine-name', description: 'x'.repeat(301), body: 'x' }, 'limit is 300')
    await bad({ name: 'fine-name', description: 'Use when x.', body: '' }, 'body is required')
    await bad({ name: 'fine-name', description: 'Use when x.', body: 'x'.repeat(24_001) }, 'limit is 24000')
    await bad(
      { name: 'fine-name', description: 'Use when x.', body: 'x', files: [{ path: '../escape.md', content: 'x' }] },
      'safe path',
    )
    await bad(
      { name: 'fine-name', description: 'Use when x.', body: 'x', files: [{ path: '.hidden/x.md', content: 'x' }] },
      'hidden files',
    )
    await bad({ name: 'fine-name', description: 'Use when x.', body: 'x', files: [{ path: 'SKILL.md', content: 'x' }] }, 'body')
    await bad({ name: 'my-skill', description: 'Use when x.', body: 'x' }, 'already exists')
    await bad({ name: 'my-skill', description: 'Use when x.', body: 'x' }, 'Ask the user to edit it')
    // nothing was written for the rejected attempts
    await expect(fs.access(path.join(vaultDir, 'skills', 'fine-name'))).rejects.toThrow()
  })

  it('update_skill changes only agent-owned skills and keeps the frontmatter', async () => {
    await call('create_skill', { name: 'agent-notes', description: 'Use when agent tests run.', body: 'old step' })

    const user = await call('update_skill', { name: 'my-skill', body: 'hacked' })
    expect(user).toContain('owned by the user')
    expect(user).toContain('source: agent')
    expect(await fs.readFile(path.join(vaultDir, 'skills', 'my-skill', 'SKILL.md'), 'utf8')).not.toContain('hacked')

    const bundled = await call('update_skill', { name: 'deep-research', body: 'hacked' })
    expect(bundled).toContain('bundled with Flowr')

    const up = await call('update_skill', {
      name: 'agent-notes',
      description: 'Use when updated.',
      body: 'new step',
      files: [{ path: 'references/tips.md', content: 'Tip' }],
    })
    expect(up).toContain('Updated skill "agent-notes"')
    const md = await fs.readFile(path.join(vaultDir, 'skills', 'agent-notes', 'SKILL.md'), 'utf8')
    expect(md).toContain('name: agent-notes')
    expect(md).toContain('source: agent')
    expect(md).toContain('description: Use when updated.')
    expect(md).toContain('new step')
    expect(md).not.toContain('old step')
    expect(await fs.readFile(path.join(vaultDir, 'skills', 'agent-notes', 'references', 'tips.md'), 'utf8')).toBe('Tip')

    expect(await call('update_skill', { name: 'agent-notes' })).toContain('Nothing to update')
    expect(await call('update_skill', { name: 'ghost', body: 'x' })).toContain('Unknown skill')
    expect(await call('update_skill', { name: 'agent-notes', description: 'x'.repeat(301) })).toContain('limit is 300')
  })

  it('delete_skill returns a delete confirmation payload for agent skills only', async () => {
    await call('create_skill', { name: 'temp-skill', description: 'Use when temp.', body: 'step' })
    const payload = JSON.parse(await call('delete_skill', { name: 'temp-skill' })) as {
      confirmation: string
      items: Array<{ kind: string; id: string; title: string; path: string }>
    }
    expect(payload.confirmation).toBe('delete')
    expect(payload.items).toEqual([
      { kind: 'skill', id: 'temp-skill', title: 'temp-skill', path: 'skills/temp-skill/SKILL.md' },
    ])
    // nothing is deleted by the tool itself — the user confirms in the card
    expect(listSkills(vaultDir).some((s) => s.name === 'temp-skill')).toBe(true)

    expect(await call('delete_skill', { name: 'my-skill' })).toContain('cannot be removed with delete_skill')
    expect(await call('delete_skill', { name: 'deep-research' })).toContain('bundled with Flowr')
    expect(await call('delete_skill', { name: 'ghost' })).toContain('Unknown skill')
  })

  it('caps the skill folder at 200 KB', async () => {
    const big = 'x'.repeat(40_000)
    const files = Array.from({ length: 6 }, (_, i) => ({ path: `references/part-${i}.md`, content: big }))
    const res = await call('create_skill', { name: 'too-big', description: 'Use when big.', body: 'b', files })
    expect(res).toContain('204800')
    await expect(fs.access(path.join(vaultDir, 'skills', 'too-big'))).rejects.toThrow()
  })
})
