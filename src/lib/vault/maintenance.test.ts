import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { archiveCategories, auditVault, readLastMaintenance } from './maintenance'

const DAY = 24 * 60 * 60 * 1000
let dir: string

function write(rel: string, content: string, ageDays = 0) {
  const abs = path.join(dir, rel)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, content, 'utf8')
  if (ageDays > 0) {
    const t = new Date(Date.now() - ageDays * DAY)
    fs.utimesSync(abs, t, t)
  }
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-maint-'))
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

function seedVault() {
  // empty note
  write('notes/Empty note.md', '---\ntitle: Empty note\n---\n\n', 1)
  // duplicates (same body, different mtime → newer kept)
  const dupBody = '## Notes\n\nThis is a duplicated paragraph with plenty of characters for hashing.'
  write('notes/plan-a.md', dupBody, 20)
  write('notes/plan-b.md', dupBody, 10)
  // stale unlinked note
  write('notes/old-idea.md', 'A private thought nobody links to.', 120)
  // old but linked note (referenced from a fresh note) → not stale
  write('notes/linked-old.md', 'Still relevant old project.', 120)
  write('notes/index.md', 'See /linked-old for the old project.', 2)
  // assets: unused old, used old, new
  write('assets/unused.png', 'PNGDATA', 30)
  write('assets/used.png', 'PNGDATA2', 30)
  write('notes/uses-image.md', '![pic](../assets/used.png)', 3)
  write('assets/fresh.png', 'PNGDATA3', 0)
  // chats: old unstarred + starred old
  write('chats/old-chat.md', '---\ntitle: Old chat\n---\nhello', 200)
  write('chats/starred.md', '---\ntitle: Starred\nfavorite: true\n---\nhello', 200)
  // tasks: old done + old open
  write('tasks/done-old.md', '---\ntitle: Done old\nstatus: done\n---\n', 100)
  write('tasks/open-old.md', '---\ntitle: Open old\nstatus: todo\n---\n', 100)
}

describe('vault maintenance audit', () => {
  it('reports a healthy vault when there is nothing to tidy', () => {
    const a = auditVault(dir)
    expect(a.healthy).toBe(true)
    expect(a.totalItems).toBe(0)
  })

  it('finds each category with the right candidates and exclusions', () => {
    seedVault()
    const a = auditVault(dir)
    expect(a.healthy).toBe(false)
    const cat = (id: string) => a.categories.find((c) => c.id === id)!
    expect(cat('empty_notes').items.map((i) => i.path)).toEqual(['notes/Empty note.md'])
    expect(cat('duplicate_notes').items.map((i) => i.path)).toEqual(['notes/plan-a.md'])
    expect(cat('duplicate_notes').items[0].keepPath).toBe('notes/plan-b.md')
    expect(cat('stale_notes').items.map((i) => i.path)).toEqual(['notes/old-idea.md'])
    expect(cat('unused_assets').items.map((i) => i.path)).toEqual(['assets/unused.png'])
    expect(cat('old_chats').items.map((i) => i.path)).toEqual(['chats/old-chat.md'])
    expect(cat('old_tasks').items.map((i) => i.path)).toEqual(['tasks/done-old.md'])
  })
})

describe('vault maintenance archive', () => {
  it('moves selected categories to .flowr/archive/<timestamp>/ and logs the run', () => {
    seedVault()
    const res = archiveCategories(dir, ['empty_notes', 'unused_assets', 'duplicate_notes'])
    expect(res.ok).toBe(true)
    const run = res.run!
    expect(run.moved).toBe(3)
    expect(run.archivedTo).toMatch(/^\.flowr\/archive\/\d{8}-\d{6}$/)
    expect(fs.existsSync(path.join(dir, 'notes/Empty note.md'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'assets/unused.png'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'notes/plan-a.md'))).toBe(false)
    // kept / untouched files stay
    expect(fs.existsSync(path.join(dir, 'notes/plan-b.md'))).toBe(true)
    expect(fs.existsSync(path.join(dir, 'assets/used.png'))).toBe(true)
    // archived copies exist and nothing was deleted
    expect(fs.existsSync(path.join(dir, run.archivedTo, 'notes/Empty note.md'))).toBe(true)
    expect(fs.existsSync(path.join(dir, run.archivedTo, 'assets/unused.png'))).toBe(true)
    expect(fs.existsSync(path.join(dir, run.archivedTo, 'notes/plan-a.md'))).toBe(true)
    expect(readLastMaintenance(dir)?.moved).toBe(3)

    const again = auditVault(dir)
    expect(again.categories.find((c) => c.id === 'empty_notes')?.count).toBe(0)
    expect(again.categories.find((c) => c.id === 'unused_assets')?.count).toBe(0)
    expect(again.categories.find((c) => c.id === 'duplicate_notes')?.count).toBe(0)
    expect(again.categories.find((c) => c.id === 'stale_notes')?.count).toBe(1)
  })

  it('rejects an empty category selection', () => {
    expect(archiveCategories(dir, []).ok).toBe(false)
  })
})
