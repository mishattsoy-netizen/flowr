import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { listSkills } from '@/lib/vault/skills'
import {
  DEFAULT_SEED_BUNDLES,
  installBundle,
  installSkill,
  libraryRoot,
  listLibrary,
  listLibraryBundles,
  removeSkill,
  seedBundledSkills,
  setSkillEnabled,
} from './install'
import { checkSkillStructure } from './structure'

const CORE = ['deep-research', 'document-office', 'document-pdf', 'flowr-doctor', 'flowr-guide', 'flowr-notes', 'import-to-note', 'profile-keeper', 'study-plan', 'vault-curator', 'vault-manager', 'weekly-review']
const DESIGN = [
  'design-audit',
  'design-brief',
  'design-curator',
  'design-dashboard',
  'design-diagram',
  'design-document',
  'design-foundations',
  'design-graphics',
  'design-pages',
  'design-slides',
  'design-system-builder',
  'design-web',
  'design-workflow',
  'interactive-pages',
]
const CODING = [
  'architecture',
  'brainstorming',
  'code-review',
  'coding-workflow',
  'dispatching-parallel-agents',
  'executing-plans',
  'finishing-a-branch',
  'git-commits',
  'receiving-code-review',
  'simplify-code',
  'subagent-driven-development',
  'systematic-debugging',
  'tdd',
  'verification',
  'writing-plans',
  'writing-skills',
]
const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b))

let vaultDir: string
let repo: VaultRepo

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-library-'))
  await initVault(vaultDir)
  repo = createRepo(vaultDir, { debounceMs: 5 })
})

afterEach(async () => {
  await repo.close()
  await fs.rm(vaultDir, { recursive: true, force: true })
})

describe('bundled skills library', () => {
  it('ships the core and coding bundles with valid frontmatter', async () => {
    const lib = listLibrary()
    expect(lib.map((s) => s.name)).toEqual(sorted([...CORE, ...CODING, ...DESIGN]))
    const bundles = listLibraryBundles()
    expect(bundles.find((b) => b.bundle === 'core')?.skills.map((s) => s.name)).toEqual(sorted(CORE))
    expect(bundles.find((b) => b.bundle === 'design')?.skills.map((s) => s.name)).toEqual(sorted(DESIGN))
    expect(bundles.find((b) => b.bundle === 'coding')?.skills.map((s) => s.name)).toEqual(sorted(CODING))
    for (const s of lib) {
      expect(s.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(s.dir === s.name || s.dir === `design/${s.name}`).toBe(true)
      expect(s.description.startsWith('Use when')).toBe(true)
      expect(s.description.length).toBeLessThanOrEqual(300)
      expect(s.description).not.toContain(':')
      const raw = await fs.readFile(path.join(libraryRoot(), s.dir, 'SKILL.md'), 'utf8')
      expect(raw).toMatch(/^---\nname: /)
      expect(raw).toContain('source: bundled')
      expect(raw.length).toBeGreaterThan(600)
      for (const banned of ['Claude', 'Hermes', 'Cursor', 'brain_add_node']) {
        expect(raw, `${s.name} mentions ${banned}`).not.toContain(banned)
      }
      // every bundled skill (core + coding) must meet the same structural bar create_skill enforces
      const body = raw.replace(/^---\n[\s\S]*?\n---\n/, '')
      expect(checkSkillStructure(body), `${s.name} structure`).toEqual([])
    }
  })

  it('design-foundations ships 100 numbered golden rules and a 60+ red-flag list', async () => {
    const raw = await fs.readFile(path.join(libraryRoot(), 'design', 'design-foundations', 'SKILL.md'), 'utf8')
    const body = raw.replace(/^---\n[\s\S]*?\n---\n/, '')
    const rulesSection = body.slice(body.indexOf('## Golden rules'), body.indexOf('## Red flags'))
    const nums = [...rulesSection.matchAll(/^(\d+)\.\s+\S/gm)].map((m) => Number(m[1]))
    expect(nums.length).toBe(100)
    expect(Math.min(...nums)).toBe(1)
    expect(Math.max(...nums)).toBe(100)
    const flagsSection = body.slice(body.indexOf('## Red flags'), body.indexOf('## Common rationalizations'))
    const flags = flagsSection.split('\n').filter((l) => l.startsWith('- '))
    expect(flags.length).toBeGreaterThanOrEqual(60)
  })

  it('initVault seeds every default-bundle skill into skills/ and records them in flowr.yaml', async () => {
    const installed = listSkills(vaultDir)
    expect(installed.map((s) => s.name)).toEqual(sorted([...CORE, ...CODING, ...DESIGN]))
    expect(installed.every((s) => s.enabled && s.source === 'bundled')).toBe(true)
    const cfg = await repo.getConfig()
    expect(sorted(cfg.skills.seeded)).toEqual(sorted([...CORE, ...CODING, ...DESIGN]))
    // instSubdirs: installed design skills land flat under skills/<name>
    expect(DEFAULT_SEED_BUNDLES).toEqual(['core', 'coding', 'design'])
  })

  it('re-seeding is idempotent and never overwrites a user-edited skill or re-adds a removed one', async () => {
    const edited = path.join(vaultDir, 'skills', 'flowr-notes', 'SKILL.md')
    await fs.writeFile(edited, 'my own notes skill\n', 'utf8')
    expect(seedBundledSkills(vaultDir)).toEqual([])
    expect(await fs.readFile(edited, 'utf8')).toBe('my own notes skill\n')

    const removed = await removeSkill(repo, 'tdd')
    expect(removed.ok).toBe(true)
    expect(listSkills(vaultDir).some((s) => s.name === 'tdd')).toBe(false)
    expect(seedBundledSkills(vaultDir)).toEqual([])
    expect(listSkills(vaultDir).some((s) => s.name === 'tdd')).toBe(false)
  })

  it('refreshes an untouched older bundled copy when the library moves on, and protects a user edit by hash', async () => {
    const stateFile = path.join(vaultDir, '.flowr', 'cache', 'skills-state.json')
    await fs.rm(stateFile, { force: true })
    const tddMd = path.join(vaultDir, 'skills', 'tdd', 'SKILL.md')
    const oldV1 =
      '---\nname: tdd\ndescription: Old description\nbundle: coding\nsource: bundled\nversion: 1\n---\n\n# Old TDD\n\nOld bundled body.\n'
    await fs.writeFile(tddMd, oldV1, 'utf8')

    // vault from before hash tracking: source: bundled + older version → refreshed once
    expect(seedBundledSkills(vaultDir)).toEqual([])
    const refreshed = await fs.readFile(tddMd, 'utf8')
    expect(refreshed).not.toContain('Old bundled body.')
    expect(refreshed).toContain('version: 2')

    // the hash is now recorded: a later edit by the user is never overwritten
    await fs.writeFile(tddMd, `${refreshed}\nmy own tweak\n`, 'utf8')
    expect(seedBundledSkills(vaultDir)).toEqual([])
    expect(await fs.readFile(tddMd, 'utf8')).toContain('my own tweak')

    // a bundled folder the user took ownership of (source: user) is left alone even without a hash
    const owned = (await fs.readFile(tddMd, 'utf8')).replace('source: bundled', 'source: user')
    await fs.writeFile(tddMd, owned, 'utf8')
    await fs.rm(stateFile, { force: true })
    seedBundledSkills(vaultDir)
    expect(await fs.readFile(tddMd, 'utf8')).toContain('source: user')
  })

  it('applies the version bump rule — bundled wins over an older copy, a newer vault copy is kept', async () => {
    const tddMd = path.join(vaultDir, 'skills', 'tdd', 'SKILL.md')
    const lib = await fs.readFile(tddMd, 'utf8')

    // Older frontmatter version with a local tweak (hash differs) → the bundled copy replaces it
    const stale = lib.replace(/^version:.*$/m, 'version: 1') + '\nlocal tweak\n'
    await fs.writeFile(tddMd, stale, 'utf8')
    seedBundledSkills(vaultDir)
    expect(await fs.readFile(tddMd, 'utf8')).toBe(lib)

    // A vault copy the user bumped past the library version is kept, untouched or not
    const newer = lib.replace(/^version:.*$/m, 'version: 99') + '\nnewer local version\n'
    await fs.writeFile(tddMd, newer, 'utf8')
    seedBundledSkills(vaultDir)
    expect(await fs.readFile(tddMd, 'utf8')).toBe(newer)
  })

  it('installSkill / installBundle add missing library skills back; unknown names fail cleanly', async () => {
    await removeSkill(repo, 'tdd')
    const one = await installSkill(repo, 'tdd')
    expect(one.ok).toBe(true)
    expect(one.installed).toEqual(['tdd'])
    expect(listSkills(vaultDir).some((s) => s.name === 'tdd')).toBe(true)
    expect((await installSkill(repo, 'nope')).ok).toBe(false)

    const dir = path.join(vaultDir, 'skills')
    for (const s of CODING) await fs.rm(path.join(dir, s), { recursive: true, force: true })
    const bundle = await installBundle(repo, 'coding')
    expect(bundle.ok).toBe(true)
    expect(sorted(bundle.installed ?? [])).toEqual(sorted(CODING))
    expect((await installBundle(repo, 'nope')).ok).toBe(false)
  })

  it('setSkillEnabled hides a skill from the prompt list without removing it', async () => {
    await setSkillEnabled(repo, 'deep-research', false)
    expect(listSkills(vaultDir).find((s) => s.name === 'deep-research')?.enabled).toBe(false)
    expect((await repo.getConfig()).skills.disabled).toEqual(['deep-research'])
    await setSkillEnabled(repo, 'deep-research', true)
    expect((await repo.getConfig()).skills.disabled).toEqual([])
  })
})
