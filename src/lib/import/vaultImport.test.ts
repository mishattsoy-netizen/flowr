import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { planLibraryImport, runLibraryImport, csvToMarkdown } from './vaultImport'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { resetVaultTargetCache } from '@/lib/agent/tools/vaultTarget'

let root: string
let libDir: string
let vaultDir: string
let repo: VaultRepo

async function put(rel: string, content: string | Buffer): Promise<void> {
  const abs = path.join(libDir, ...rel.split('/'))
  await fs.mkdir(path.dirname(abs), { recursive: true })
  await fs.writeFile(abs, content)
}

async function seedLibrary(): Promise<void> {
  await put(
    'Guide.md',
    `---\ntitle: Field Guide\ntags: [guide, field]\n---\n# Field Guide\n\nSee [[Chapter 2]] for more. Tagged #nature.\n\n![diagram](images/flow.png)\n`,
  )
  await put('chapter 2.md', '# Chapter Two\n\nBack to [[Guide]] and ![pic](images/flow.png).\n')
  await put(
    'pages/about.html',
    '<html><head><title>About Us</title></head><body><h1>About</h1><p>Hello <b>world</b></p><img src="images/flow.png" alt="flow"></body></html>',
  )
  await put('notes/readme.txt', 'Some plain text\nline two\n')
  await put('data/table.csv', 'name,role\nAda,Engineer\nBob,Designer\n')
  await put('images/flow.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]))
  await put('empty.bin', Buffer.from('binary'))
  await put('.hidden.md', '# Secret')
  await put('node_modules/dep/readme.md', '# Dep')
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-import-'))
  libDir = path.join(root, 'Library')
  vaultDir = path.join(root, 'Vault')
  await fs.mkdir(libDir, { recursive: true })
  await initVault(vaultDir)
  repo = createRepo(vaultDir, { watch: false, debounceMs: 1 })
})

afterEach(async () => {
  await resetVaultTargetCache()
  await repo.close().catch(() => {})
  await fs.rm(root, { recursive: true, force: true })
})

describe('planLibraryImport', () => {
  it('classifies files into notes and assets and skips hidden / system entries', async () => {
    await seedLibrary()
    const res = planLibraryImport(libDir)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const { plan } = res
    expect(plan.notes).toBe(5)
    expect(plan.assets).toBe(2)
    expect(plan.images).toBe(1)
    expect(plan.entries.map((e) => e.rel).sort()).toEqual(
      ['Guide.md', 'chapter 2.md', 'data/table.csv', 'empty.bin', 'images/flow.png', 'notes/readme.txt', 'pages/about.html'].sort(),
    )
    const skippedRels = plan.skipped.map((s) => s.rel)
    expect(skippedRels).toContain('.hidden.md')
    expect(skippedRels).toContain('node_modules')
    expect(plan.byFormat.markdown).toBe(2)
    expect(plan.byFormat.image).toBe(1)
  })

  it('refuses a missing folder and a folder that is already a Flowr vault', async () => {
    const missing = planLibraryImport(path.join(root, 'nope'))
    expect(missing.ok).toBe(false)
    const vault = planLibraryImport(vaultDir)
    expect(vault.ok).toBe(false)
    if (!vault.ok) expect(vault.error).toMatch(/already a Flowr vault/)
  })
})

describe('runLibraryImport', () => {
  it('converts notes with folders, links, images and tables; copies assets', async () => {
    await seedLibrary()
    const planned = planLibraryImport(libDir)
    expect(planned.ok).toBe(true)
    if (!planned.ok) return
    const result = await runLibraryImport(planned.plan, { repo, vaultDir })

    expect(result.assets.map((a) => a.path).sort()).toEqual(['assets/empty.bin', 'assets/images/flow.png'])
    expect(await fs.readFile(path.join(vaultDir, 'assets', 'images', 'flow.png'))).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]))

    const byFrom = new Map(result.notes.map((n) => [n.from, n]))
    // markdown: frontmatter title/tags, wiki link → flowr:note, relative image → assets path
    const guide = byFrom.get('Guide.md')
    expect(guide?.path).toBe('notes/field-guide.md')
    const guideRaw = await fs.readFile(path.join(vaultDir, 'notes', 'field-guide.md'), 'utf8')
    expect(guideRaw).toContain('Field Guide')
    expect(guideRaw).not.toContain('tags: [guide, field]')
    expect(guideRaw).toMatch(/tags:(.|\n)*guide/)
    expect(guideRaw).toContain('[Chapter 2](flowr:note/notes/chapter-two.md)')
    expect(guideRaw).toContain('![diagram](assets/images/flow.png)')
    // the other note links back by its wiki title / basename
    const chapter = byFrom.get('chapter 2.md')
    expect(chapter?.path).toBe('notes/chapter-two.md')
    const chapterRaw = await fs.readFile(path.join(vaultDir, 'notes', 'chapter-two.md'), 'utf8')
    expect(chapterRaw).toContain('(flowr:note/notes/field-guide.md)')
    expect(chapterRaw).toContain('![pic](assets/images/flow.png)')
    // html → markdown note under the same folder
    const about = byFrom.get('pages/about.html')
    expect(about?.path.startsWith('notes/pages/')).toBe(true)
    const aboutRaw = await fs.readFile(path.join(vaultDir, ...(about?.path ?? '').split('/')), 'utf8')
    expect(aboutRaw).toContain('Hello')
    expect(aboutRaw).toContain('**world**')
    expect(aboutRaw).toContain('assets/images/flow.png')
    // txt → note under notes/, csv → markdown table note under the same folder
    expect(byFrom.get('notes/readme.txt')?.path.startsWith('notes/notes/')).toBe(true)
    const table = byFrom.get('data/table.csv')
    expect(table?.path).toBe('notes/data/table.md')
    const tableRaw = await fs.readFile(path.join(vaultDir, 'notes', 'data', 'table.md'), 'utf8')
    expect(tableRaw).toContain('| name | role |')
    expect(tableRaw).toContain('| Ada | Engineer |')
    expect(result.skipped.map((s) => s.rel)).toEqual(expect.arrayContaining(['.hidden.md', 'node_modules']))
    // imported notes are searchable through the vault index
    expect(repo.search('Chapter Two').length).toBeGreaterThan(0)
  })

  it('a second import never overwrites the first (numeric suffixes)', async () => {
    await seedLibrary()
    const planned = planLibraryImport(libDir)
    if (!planned.ok) throw new Error(planned.error)
    const first = await runLibraryImport(planned.plan, { repo, vaultDir })
    const second = await runLibraryImport(planned.plan, { repo, vaultDir })
    const firstGuide = first.notes.find((n) => n.from === 'Guide.md')?.path
    const secondGuide = second.notes.find((n) => n.from === 'Guide.md')?.path
    expect(secondGuide).not.toBe(firstGuide)
    expect(secondGuide).toMatch(/-2\.md$/)
    const firstAsset = first.assets.find((a) => a.from === 'images/flow.png')?.path
    const secondAsset = second.assets.find((a) => a.from === 'images/flow.png')?.path
    expect(secondAsset).not.toBe(firstAsset)
    expect(secondAsset).toMatch(/-2\.png$/)
  })
})

describe('csvToMarkdown', () => {
  it('escapes pipes and quotes in cells', () => {
    const md = csvToMarkdown('a,b\n"x|y","q""z"\n1,2\n', ',')
    expect(md).toContain('| x\\|y | q"z |')
    expect(md).toContain('| 1 | 2 |')
  })
})
