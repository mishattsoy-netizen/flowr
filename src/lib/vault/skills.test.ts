import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { initVault } from '@/lib/vault/repo'
import { listEnabledSkills, listSkills, readSkillsDisabled } from './skills'

let vaultDir: string

async function writeSkill(dir: string, body: string): Promise<void> {
  const abs = path.join(vaultDir, 'skills', dir)
  await fs.mkdir(abs, { recursive: true })
  await fs.writeFile(path.join(abs, 'SKILL.md'), body, 'utf8')
}

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-skills-store-'))
  await initVault(vaultDir)
})

afterEach(async () => {
  await fs.rm(vaultDir, { recursive: true, force: true })
})

describe('listSkills', () => {
  it('returns metadata for the seeded skill and user skills (source, bundle, files)', async () => {
    await writeSkill('alpha', '---\nname: alpha\ndescription: Use when alpha.\nsource: bundled\nbundle: coding\n---\nBody\n')
    await fs.mkdir(path.join(vaultDir, 'skills', 'alpha', 'templates'), { recursive: true })
    await fs.writeFile(path.join(vaultDir, 'skills', 'alpha', 'templates', 'page.html'), '<p>x</p>', 'utf8')
    await writeSkill('beta', '---\nname: beta\ndescription: Plain user skill.\n---\nBody\n')

    const skills = listSkills(vaultDir)
    const alpha = skills.find((s) => s.name === 'alpha')
    expect(alpha).toMatchObject({
      name: 'alpha',
      description: 'Use when alpha.',
      dir: 'alpha',
      path: 'skills/alpha/SKILL.md',
      source: 'bundled',
      bundle: 'coding',
      enabled: true,
    })
    expect(alpha?.files).toEqual(['templates/page.html'])

    const beta = skills.find((s) => s.name === 'beta')
    expect(beta?.source).toBe('user')
    expect(beta?.bundle).toBeNull()
    expect(skills.some((s) => s.name === 'deep-research')).toBe(true)
    expect(skills.map((s) => s.name)).toEqual([...skills.map((s) => s.name)].sort((a, b) => a.localeCompare(b)))
  })

  it('honours flowr.yaml skills.disabled by name or folder (hidden from the prompt list only)', async () => {
    await writeSkill('gamma', '---\nname: gamma\ndescription: Use when gamma.\n---\nBody\n')
    await fs.writeFile(path.join(vaultDir, 'flowr.yaml'), 'version: 1\nskills:\n  disabled:\n    - gamma\n', 'utf8')

    expect(readSkillsDisabled(vaultDir)).toEqual(['gamma'])
    expect(listSkills(vaultDir).find((s) => s.name === 'gamma')?.enabled).toBe(false)
    expect(listEnabledSkills(vaultDir).some((s) => s.name === 'gamma')).toBe(false)
    expect(listEnabledSkills(vaultDir).some((s) => s.name === 'deep-research')).toBe(true)
  })

  it('falls back to the folder name when frontmatter is missing', async () => {
    await writeSkill('plain-skill', 'No frontmatter at all.\n')
    const s = listSkills(vaultDir).find((x) => x.dir === 'plain-skill')
    expect(s?.name).toBe('plain-skill')
    expect(s?.description).toBe('')
  })
})
