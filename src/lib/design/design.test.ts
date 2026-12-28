import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs, existsSync } from 'node:fs'
import * as nodeFs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { ToolRegistry } from '@/lib/agent/registry'
import { registerBuiltinTools } from '@/lib/agent/tools/index'
import { buildSystemPrompt } from '@/lib/agent/prompt'
import { randomUUID } from 'node:crypto'
import {
  createDesignSystem,
  deleteDesignSystem,
  designSystemsIndex,
  findDesignSystem,
  listDesignSystems,
  readDesignConfig,
  readDesignSystem,
  setDefaultDesignSystem,
  updateDesignSystem,
  writeDesignConfig,
} from './store'
import { installDesignSystemFromLibrary, listLibraryDesignSystems, seedBundledDesignSystems } from './library'

let vaultDir: string
let repo: VaultRepo
let reg: ToolRegistry

async function call(name: string, args: Record<string, unknown> = {}, ctx: Record<string, unknown> = {}): Promise<string> {
  const tool = reg.get(name)
  if (!tool) throw new Error(`tool not registered: ${name}`)
  return tool.execute(args, { vaultDir, ...ctx })
}

const VALID_TOKENS = { colors: { ink: '#111111', paper: '#f5f0e6', accent: '#cc3925' }, fonts: { display: 'Georgia, serif' } }
const VALID_RULES = '# Test system\n\n## Palette roles\n- ink …\n\n## Typography\nSerif display.'

beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-design-'))
  await initVault(vaultDir)
  repo = createRepo(vaultDir, { debounceMs: 5 })
  reg = new ToolRegistry()
  registerBuiltinTools(reg, { repo })
})

afterEach(async () => {
  await repo.close()
  await fs.rm(vaultDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

describe('design library + seeding (5q.2)', () => {
  const LIB_SLUGS = ['flowr', 'dev-dark', 'friendly-classic', 'ledger', 'liquid-premium', 'slate-modern', 'trading-terminal']
  const LIB_SORTED = [...LIB_SLUGS].sort()
  it('ships seven systems — flowr (default) + slate-modern, friendly-classic, liquid-premium, dev-dark, ledger, trading-terminal — with all four files each', () => {
    const lib = listLibraryDesignSystems()
    expect(lib.map((l) => l.slug)).toEqual(LIB_SLUGS)
    expect(lib.find((l) => l.slug === 'flowr')?.default).toBe(true)
    expect(lib.filter((l) => l.default)).toHaveLength(1)
    for (const slug of LIB_SLUGS) {
      const dir = path.join(process.cwd(), 'src', 'lib', 'design', 'library', slug)
      for (const f of ['DESIGN.md', 'tokens.json', 'tokens.css', 'preview.html']) {
        expect(existsSync(path.join(dir, f))).toBe(true)
      }
    }
    expect(existsSync(path.join(process.cwd(), 'src', 'lib', 'design', 'library', 'editorial'))).toBe(false)
    const css = nodeFs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'design', 'library', 'flowr', 'tokens.css'), 'utf8')
    expect(css).toContain("@font-face { font-family: 'Crimson Text'")
    expect(css).toContain("@font-face { font-family: 'DM Sans'")
    expect(css).toContain("@font-face { font-family: 'DM Mono'")
    expect(existsSync(path.join(process.cwd(), 'src', 'lib', 'design', 'library', 'flowr', 'assets', 'fonts', 'crimsontext-400-latin.woff2'))).toBe(true)
    expect(existsSync(path.join(process.cwd(), 'src', 'lib', 'design', 'library', 'flowr', 'assets', 'fonts', 'crimsontext-600-latin-ext.woff2'))).toBe(true)
    expect(existsSync(path.join(process.cwd(), 'src', 'lib', 'design', 'library', 'flowr', 'assets', 'fonts', 'dmsans-400-latin.woff2'))).toBe(true)
    expect(existsSync(path.join(process.cwd(), 'src', 'lib', 'design', 'library', 'flowr', 'assets', 'fonts', 'dmmono-400-latin.woff2'))).toBe(true)
  })

  it('initVault seeds all seven shipped systems, records design.seeded and keeps flowr as default', () => {
    const installed = listDesignSystems(vaultDir)
    expect(installed.map((d) => d.slug)).toEqual(LIB_SLUGS)
    expect(installed[0].slug).toBe('flowr')
    expect(installed[0].isDefault).toBe(true)
    expect(installed[0].source).toBe('bundled')
    const cfg = readDesignConfig(vaultDir)
    expect(cfg.default).toBe('flowr')
    expect([...cfg.seeded].sort()).toEqual(LIB_SORTED)
    expect(existsSync(path.join(vaultDir, 'design', 'flowr', 'assets', 'fonts', 'crimsontext-400-latin.woff2'))).toBe(true)
  })

  it('migrates an old editorial default to flowr and deletes the retired editorial folder if untouched', async () => {
    // Simulate an older vault: editorial installed + default + seeded, flowr absent.
    writeDesignConfig(vaultDir, { default: 'editorial', seeded: ['editorial'] })
    for (const slug of LIB_SLUGS) {
      await fs.rm(path.join(vaultDir, 'design', slug), { recursive: true, force: true })
    }
    await fs.rm(path.join(vaultDir, 'design', 'editorial'), { recursive: true, force: true })
    const edDir = path.join(vaultDir, 'design', 'editorial')
    await fs.mkdir(edDir, { recursive: true })
    await fs.writeFile(
      path.join(edDir, 'DESIGN.md'),
      ['---', 'name: "Editorial"', 'description: "Warm paper editorial look"', 'source: bundled', '---', '', '# Editorial', ''].join('\n'),
      'utf8',
    )
    const newly = seedBundledDesignSystems(vaultDir)
    expect(newly).toContain('flowr')
    expect([...newly].sort()).toEqual(LIB_SORTED)
    const cfg = readDesignConfig(vaultDir)
    expect(cfg.default).toBe('flowr')
    expect(findDesignSystem(vaultDir, 'editorial')).toBeNull()
    expect(findDesignSystem(vaultDir, 'flowr')).not.toBeNull()
  })

  it('refreshes an untouched old bundled copy when the library ships a newer version, but never a user-owned one', async () => {
    // Simulate an old vault copy of flowr (source: bundled, version 1) and a user-owned copy.
    const fDir = path.join(vaultDir, 'design', 'flowr')
    const oldMd = await fs.readFile(path.join(fDir, 'DESIGN.md'), 'utf8')
    await fs.writeFile(path.join(fDir, 'DESIGN.md'), oldMd.replace(/^version: \d+\r?\n/m, 'version: 1\n'), 'utf8')
    await fs.rm(path.join(fDir, 'preview.html'))
    expect(listDesignSystems(vaultDir).find((d) => d.slug === 'flowr')).toBeTruthy()
    const added = installDesignSystemFromLibrary(vaultDir, 'flowr')
    expect(added.ok).toBe(false)
    seedBundledDesignSystems(vaultDir)
    const upgraded = await fs.readFile(path.join(fDir, 'DESIGN.md'), 'utf8')
    const libVersion = listLibraryDesignSystems().find((l) => l.slug === 'flowr')?.version ?? 1
    expect(libVersion).toBeGreaterThan(1)
    expect(upgraded).toContain(`version: ${libVersion}`)
    expect(existsSync(path.join(fDir, 'preview.html'))).toBe(true)
    // A user-owned copy with an old version number is left alone.
    const uDir = path.join(vaultDir, 'design', 'flows-own')
    await fs.mkdir(uDir, { recursive: true })
    await fs.writeFile(
      path.join(uDir, 'DESIGN.md'),
      ['---', 'name: "Mine"', 'description: "x"', 'source: user', 'version: 1', '---', '', '# Mine', ''].join('\n'),
      'utf8',
    )
    seedBundledDesignSystems(vaultDir)
    expect(await fs.readFile(path.join(uDir, 'DESIGN.md'), 'utf8')).toContain('# Mine')
  })

  it('never re-adds a removed shipped system and never overwrites an existing folder', async () => {
    const del = deleteDesignSystem(vaultDir, 'flowr')
    expect(del.ok).toBe(true)
    expect(findDesignSystem(vaultDir, 'flowr')).toBeNull()
    // Re-running the seed does not bring it back (it is in design.seeded).
    expect(seedBundledDesignSystems(vaultDir)).toEqual([])
    expect(findDesignSystem(vaultDir, 'flowr')).toBeNull()
    // Adding from the library explicitly works again.
    const added = installDesignSystemFromLibrary(vaultDir, 'flowr')
    expect(added.ok).toBe(true)
    expect(findDesignSystem(vaultDir, 'flowr')).not.toBeNull()
    // A user edit survives re-seeding.
    const edited = updateDesignSystem(vaultDir, 'flowr', { description: 'My edited flowr' })
    expect(edited.ok).toBe(true)
    seedBundledDesignSystems(vaultDir)
    expect(findDesignSystem(vaultDir, 'flowr')?.description).toBe('My edited flowr')
  })

  it('deleting the default system falls back to the next installed one', async () => {
    createDesignSystem(vaultDir, { slug: 'studio', name: 'Studio', tokens: VALID_TOKENS, rules: VALID_RULES })
    expect(setDefaultDesignSystem(vaultDir, 'studio').ok).toBe(true)
    expect(readDesignConfig(vaultDir).default).toBe('studio')
    deleteDesignSystem(vaultDir, 'studio')
    // Falls back to another installed system (first alphabetically after the default is gone)
    expect(LIB_SLUGS).toContain(readDesignConfig(vaultDir).default)
    expect(readDesignConfig(vaultDir).default).not.toBe('studio')
  })
})

describe('design store (5q.1)', () => {
  it('lists installed systems with default first and reads DESIGN.md + tokens.json', () => {
    const list = listDesignSystems(vaultDir)
    expect(list[0].slug).toBe('flowr')
    const read = readDesignSystem(vaultDir, 'flowr')
    expect(read.ok).toBe(true)
    if (read.ok) {
      expect(read.rules).toContain('## Palette roles')
      expect(read.tokensJson).toContain('"brand"')
      expect(read.system.files).toEqual(expect.arrayContaining(['DESIGN.md', 'tokens.json', 'tokens.css', 'preview.html']))
    }
    const file = readDesignSystem(vaultDir, 'flowr', 'preview.html')
    expect(file.ok && file.fileContent).toContain('<!doctype html>')
    const escape = readDesignSystem(vaultDir, 'flowr', '../other-system/DESIGN.md')
    expect(escape.ok).toBe(false)
  })

  it('creates a new agent-owned system (any slug) and validates inputs', () => {
    const created = createDesignSystem(vaultDir, {
      slug: 'noir-print',
      name: 'Noir Print',
      description: 'High-contrast mono print look.',
      tokens: VALID_TOKENS,
      rules: VALID_RULES,
      preview_html: '<!doctype html><p>tile</p>',
    })
    expect(created.ok).toBe(true)
    if (created.ok) {
      expect(created.meta.source).toBe('agent')
      expect(created.meta.files).toEqual(expect.arrayContaining(['DESIGN.md', 'tokens.json', 'preview.html']))
    }
    expect(createDesignSystem(vaultDir, { slug: 'noir-print', name: 'Dup', tokens: VALID_TOKENS, rules: VALID_RULES }).ok).toBe(false)
    expect(createDesignSystem(vaultDir, { slug: 'Bad Slug', name: 'X', tokens: VALID_TOKENS, rules: VALID_RULES }).ok).toBe(false)
    expect(createDesignSystem(vaultDir, { slug: 'empty-tokens', name: 'X', tokens: [], rules: VALID_RULES }).ok).toBe(false)
    expect(createDesignSystem(vaultDir, { slug: 'no-rules', name: 'X', tokens: VALID_TOKENS, rules: '  ' }).ok).toBe(false)
  })

  it('updates and deletes existing systems; writeDesignConfig round-trips', async () => {
    createDesignSystem(vaultDir, { slug: 'noir-print', name: 'Noir', tokens: VALID_TOKENS, rules: VALID_RULES })
    const up = updateDesignSystem(vaultDir, 'noir-print', { description: 'Changed', tokens: { colors: { ink: '#222' } } })
    expect(up.ok).toBe(true)
    const read = readDesignSystem(vaultDir, 'noir-print')
    expect(read.ok && read.system.description).toBe('Changed')
    expect(read.ok && read.tokensJson).toContain('"ink": "#222"')
    writeDesignConfig(vaultDir, { default: 'noir-print' })
    expect(readDesignConfig(vaultDir).default).toBe('noir-print')
    expect(deleteDesignSystem(vaultDir, 'noir-print').ok).toBe(true)
    expect(findDesignSystem(vaultDir, 'noir-print')).toBeNull()
  })

  it('adds a ## Design systems section to the system prompt with the default marker', () => {
    const out = buildSystemPrompt({
      platform: 'Linux',
      designSystems: designSystemsIndex(vaultDir),
      toolNames: ['list_design_systems', 'read_design_system'],
    })
    expect(out).toContain('## Design systems')
    expect(out).toMatch(/- flowr \(default\) — /)
    expect(out).toContain('Design: every visual deliverable')
  })
})

describe('design tools (5q.1)', () => {
  it('list_design_systems / read_design_system expose installed systems', async () => {
    const list = await call('list_design_systems')
    expect(list).toContain('flowr')
    expect(list).toContain('(default)')
    const read = await call('read_design_system', { name: 'flowr' })
    expect(read).toContain('# Design system: Flowr')
    expect(read).toContain('tokens.json')
    const css = await call('read_design_system', { name: 'flowr', file: 'tokens.css' })
    expect(css).toContain('--fr-brand')
  })

  it('create_design_system writes the folder; update refuses shipped systems and asks approval for user-owned ones', async () => {
    const created = await call('create_design_system', {
      slug: 'studio',
      name: 'Studio',
      description: 'Studio look',
      tokens: VALID_TOKENS,
      rules: VALID_RULES,
    })
    expect(created).toContain('Created design system "Studio" (studio)')
    expect(existsSync(path.join(vaultDir, 'design', 'studio', 'DESIGN.md'))).toBe(true)
    // Agent-owned → direct update
    const upd = await call('update_design_system', { slug: 'studio', description: 'Studio v2' })
    expect(upd).toContain('Updated design system')
    expect(findDesignSystem(vaultDir, 'studio')?.description).toBe('Studio v2')
    // Shipped → refused with the "save a copy" hint
    const shipped = await call('update_design_system', { slug: 'flowr', description: 'nope' })
    expect(shipped).toContain('Save a copy under a new slug')
    expect(findDesignSystem(vaultDir, 'flowr')?.description).not.toBe('nope')
    // User-owned → approval card; denied leaves it untouched, approved applies
    const dir = path.join(vaultDir, 'design', 'user-sys')
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(
      path.join(dir, 'DESIGN.md'),
      '---\nname: "User Sys"\ndescription: "Mine"\nsource: user\n---\n\n# User rules\n',
      'utf8',
    )
    await fs.writeFile(path.join(dir, 'tokens.json'), '{}\n', 'utf8')
    const denied = await call('update_design_system', { slug: 'user-sys', description: 'x' }, { requestApproval: async () => 'deny' })
    expect(denied).toContain('did not approve')
    expect(findDesignSystem(vaultDir, 'user-sys')?.description).toBe('Mine')
    let asked = ''
    const allowed = await call(
      'update_design_system',
      { slug: 'user-sys', description: 'Approved edit' },
      {
        requestApproval: async (req: { title?: string }) => {
          asked = req.title ?? ''
          return 'allow_once'
        },
      },
    )
    expect(asked).toContain('Update design system')
    expect(allowed).toContain('Updated design system')
    expect(findDesignSystem(vaultDir, 'user-sys')?.description).toBe('Approved edit')
  })

  it('delete_design_system only returns a confirmation payload', async () => {
    const out = await call('delete_design_system', { slug: 'flowr' })
    const payload = JSON.parse(out) as { confirmation: string; items: Array<{ kind: string; id: string; path: string }> }
    expect(payload.confirmation).toBe('delete')
    expect(payload.items[0]).toMatchObject({ kind: 'design', id: 'flowr', path: 'design/flowr' })
    expect(findDesignSystem(vaultDir, 'flowr')).not.toBeNull()
  })

  it('rejects bad slugs and unknown names with a clear error', async () => {
    const bad = await call('create_design_system', { slug: 'Nope!', name: 'X', tokens: VALID_TOKENS, rules: VALID_RULES })
    expect(bad).toContain('error')
    const unknown = await call('read_design_system', { name: 'missing-one' })
    expect(unknown).toContain('Unknown design system')
    expect(randomUUID().length).toBeGreaterThan(0)
  })
})
