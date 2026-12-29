import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { docFromFile, kindForPath } from '@/lib/vault/index'
import { pageTools, MAX_WIDGET_CHARS, validatePageDesign, checkScriptSyntax, validateWidgetFrame } from '@/lib/agent/tools/pages'
import { pageKitDocument, PAGE_KITS, getPageKit } from '@/lib/pages/pageKit'

describe('interactive pages repo + tools (5g)', () => {
  let dir: string
  let repo: VaultRepo
  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-pages-'))
    await initVault(dir)
    repo = createRepo(dir, { debounceMs: 5 })
  })
  afterEach(async () => {
    await repo.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('creates, indexes, reads, updates and deletes a .page.html page', async () => {
    const page = await repo.createPage({ title: 'Budget Tracker', code: '<div id="app"><h1>Budget</h1></div><script>document.title="x"</script>' })
    expect(page.id).toMatch(/^p_[0-9a-f]{8}$/)
    expect(page.path).toBe('notes/budget-tracker.page.html')
    expect(page.code).toContain('<meta name="flowr-id"')
    expect(page.code).toContain('<meta name="flowr-title" content="Budget Tracker">')
    // indexed for tree/sidebar + searchable
    const tree = await repo.listTree()
    expect(tree.some((e) => e.kind === 'page' && e.id === page.id && e.title === 'Budget Tracker')).toBe(true)
    expect((await repo.listPages()).map((p) => p.id)).toContain(page.id)
    const docs = (await repo.search('Budget')).map((r) => r.id)
    expect(docs).toContain(page.id)

    // edits (find/replace) — preferred path
    const edited = await repo.updatePage(page.id, { edits: [{ find: '<h1>Budget</h1>', replace: '<h1>Budget 2027</h1>' }] })
    expect(edited.code).toContain('Budget 2027')
    expect(edited.version).not.toBe(page.version)
    // a stale edit find is rejected
    await expect(repo.updatePage(page.id, { edits: [{ find: 'NOPE', replace: 'x' }] })).rejects.toThrow(/not found/)

    // full rewrite requires baseVersion + matching current version
    await expect(repo.updatePage(page.id, { code: '<p>new</p>' })).rejects.toThrow(/baseVersion/)
    await expect(repo.updatePage(page.id, { code: '<p>new</p>', baseVersion: page.version })).rejects.toThrow(/changed since/)
    const rewritten = await repo.updatePage(page.id, { code: '<p>fresh</p>', baseVersion: edited.version })
    expect(rewritten.code).toContain('<p>fresh</p>')

    // rename moves the file and updates meta/title
    const renamed = await repo.updatePage(page.id, { title: 'Spending Tracker' })
    expect(renamed.path).toBe('notes/spending-tracker.page.html')
    expect(renamed.title).toBe('Spending Tracker')
    expect(fs.existsSync(path.join(dir, 'notes/budget-tracker.page.html'))).toBe(false)

    // delete via the shared entity path (delete_vault_items confirm uses it)
    await repo.deleteEntity(page.id)
    expect((await repo.listPages()).some((p) => p.id === page.id)).toBe(false)
  })

  it('rejects empty titles/code and oversized pages', async () => {
    await expect(repo.createPage({ title: '', code: '<p>x</p>' })).rejects.toThrow(/title/)
    await expect(repo.createPage({ title: 'X', code: '  ' })).rejects.toThrow(/code/)
    await expect(repo.createPage({ title: 'Huge', code: `<p>${'x'.repeat(520_000)}</p>` })).rejects.toThrow(/too large/)
  })

  it('render_widget validates code + size and the page tools round-trip', async () => {
    const tools = pageTools(repo)
    const tool = (name: string) => tools.find((t) => t.name === name)!
    const rw = tool('render_widget')
    expect(await rw.execute({ title: 'chart', widget_code: '<svg viewBox="0 0 10 10"></svg>' }, {})).toContain('rendered')
    expect(await rw.execute({ title: 'x', widget_code: '   ' }, {})).toMatch(/widget_code is required/)
    expect(await rw.execute({ title: 'x', widget_code: `<svg>${'x'.repeat(MAX_WIDGET_CHARS)}</svg>` }, {})).toMatch(/too large/)
    expect(await rw.execute({ title: 'x', widget_code: 'plain text' }, {})).toMatch(/SVG starting with <svg/)

    const pageCode = pageKitDocument('flowr', { title: 'Habit Grid' }) as string
    const created = (await tool('create_page').execute({ title: 'Habit Grid', code: pageCode }, {})) as string
    expect(created).toContain('Created page "Habit Grid"')
    const id = /id: (p_[0-9a-f]{8})/.exec(created)?.[1] ?? ''
    expect((await tool('list_pages').execute({}, {})).toString()).toContain('Habit Grid')
    const read = (await tool('read_page').execute({ id }, {})) as string
    expect(read).toContain('First step')
    const version = /Version: ([0-9a-f]+)/.exec(read)?.[1] ?? ''
    const updated = (await tool('update_page').execute({ id, edits: [{ find: 'First step', replace: 'First step ✓' }] }, {})) as string
    expect(updated).toContain('Updated page')
    expect((await tool('read_page').execute({ id }, {})).toString()).toContain('First step ✓')
    // Edits must pass the same design gate as create_page/full rewrites — a follow-up cannot slip off-brand CSS in.
    const offBrand = (await tool('update_page').execute({ id, edits: [{ find: 'h1.display {', replace: 'h1.display { text-transform: uppercase;' }] }, {})) as string
    expect(offBrand).toMatch(/ALL-CAPS/)
    expect(await tool('read_page').execute({ id }, {})).not.toContain('text-transform: uppercase')
    const swappedFont = (await tool('update_page').execute({ id, edits: [{ find: '--f-serif:', replace: '--f-serif: Inter, system-ui; --old-serif:' }] }, {})) as string
    expect(swappedFont).toMatch(/Crimson Text headings for --f-serif/)
    const purpleBlue = (await tool('update_page').execute({ id, edits: [{ find: '--f-blue: #2A78D6;', replace: '--f-blue: #7C3AED;' }] }, {})) as string
    expect(purpleBlue).toMatch(/--f-blue: #2A78D6/)
    expect(await tool('read_page').execute({ id }, {})).toContain('--f-blue: #2A78D6;')
    const rewriteCode = (pageKitDocument('flowr', { title: 'Habit Grid' }) as string).replace('A page with room to', 'A page with space to')
    const rewrite = (await tool('update_page').execute({ id, code: rewriteCode, base_version: version }, {})) as string
    expect(rewrite).toMatch(/changed since|Updated page/)
    const thin = (await tool('create_page').execute({ title: 'Bad', code: '<div>hi</div>' }, {})) as string
    expect(thin).toMatch(/too thin|design-system styling/)
    const child = (await tool('render_widget').execute({ title: 'bad_js', widget_code: '<div>x</div><script>const a = `oops\\`;</script>' }, {})) as string
    expect(child).toMatch(/syntax error/i)
    expect(validatePageDesign(pageKitDocument('paper') as string)).toBeNull()
    expect(checkScriptSyntax('<script>function ok(){ return 1 }</script>')).toBeNull()
    expect(validatePageDesign('<html><head><style>body{background:#fff}</style></head><body>' + '<p>hi</p>'.repeat(500) + '</body></html>')).toMatch(/light|styling|responsive/)
    for (const kit of PAGE_KITS) {
      expect(getPageKit(kit.id)?.id).toBe(kit.id)
      expect(kit.starter.length).toBeGreaterThan(4000)
      expect(kit.starter).toContain('@media')
      expect(kit.starter).toContain('data-theme="dark"')
      if (kit.id === 'flowr') expect(validatePageDesign(kit.starter)).toBeNull()
    }
    const flowrStarter = pageKitDocument('flowr') as string
    expect(validatePageDesign(flowrStarter)).toBeNull()
    const translucentPill = flowrStarter.replace(
      /\.chip\[aria-pressed="true"\][^{]*\{[^}]*\}/,
      '.chip[aria-pressed="true"] { background: var(--f-blue-soft); color: var(--f-ink); box-shadow: inset 0 0 0 1px var(--f-blue); }',
    )
    expect(validatePageDesign(translucentPill)).toMatch(/solid Flowr brand-blue fill/)
    // Framed widgets sit in the host card; a root card inside them creates a double frame.
    expect(validateWidgetFrame('<div class="card">x</div><style>.card{background:var(--fr-surface);border:1px solid var(--fr-rule-10);border-radius:12px;padding:12px}</style>', 'framed')).toMatch(/second outer card/)
    expect(validateWidgetFrame('<div class="w">x</div><style>.w{display:grid;gap:8px}</style>', 'framed')).toBeNull()
    expect(validateWidgetFrame('<div class="card">x</div><style>.card{background:var(--fr-surface);border:1px solid var(--fr-rule-10);border-radius:12px;padding:12px}</style>', 'bare')).toBeNull()
    expect(validatePageDesign(flowrStarter.replace('h1.display {', 'h1.display { font-style: italic;'))).toMatch(/Headings must not be italic/)
    expect(validatePageDesign(flowrStarter.replace('#2A78D6', '#6aa4ff'))).toMatch(/non-Flowr blue/)
    expect(validatePageDesign(flowrStarter.replace('--f-blue: #2A78D6;', '--f-blue: #3a7bff;'))).toMatch(/non-Flowr blue/)
    // body <em> italics are still allowed (Flowr typography)
    expect(validatePageDesign(flowrStarter)).toBeNull()
    expect(getPageKit('glass')?.id).toBe('aurora')
  })
})
