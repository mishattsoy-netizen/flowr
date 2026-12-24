import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { ToolRegistry } from '../registry'
import { registerBuiltinTools } from './index'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'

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
