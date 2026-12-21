import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createRepo, initVault, type VaultRepo } from '@/lib/vault/repo'
import { migrateBrainToMemories } from './migration'
import { applyMemoryOp, approvePendingProposal, discardPendingProposal, normalizeProposal } from './service'
import { addPendingProposals, readActivity, readPending, writeJsonFile, MEMORY_PENDING_REL } from './store'
import { fitMemoryBody, looksLikeSecret } from './validate'
import { serializeMd } from '@/lib/vault/frontmatter'
import { BrainNodeFrontmatter } from '@/lib/vault/schemas'

describe('memory repo + lifecycle', () => {
  let vaultDir: string
  let repo: VaultRepo

  beforeEach(async () => {
    vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-memory-'))
    await initVault(vaultDir)
    repo = createRepo(vaultDir, { debounceMs: 5 })
  })
  afterEach(async () => {
    await repo.close()
    await fs.rm(vaultDir, { recursive: true, force: true })
  })

  it('creates plain markdown memories under memories/ and enforces unique titles', async () => {
    const m = await repo.createMemory({ title: 'Prefers short answers', body: 'No filler.', group: 'Preferences', tags: ['Style', 'tone'] })
    expect(m.id).toMatch(/^m_[0-9a-f]{8}$/)
    expect(m.path).toMatch(/^memories\/prefers-short-answers\.md$/)
    expect(m.tags).toEqual(['style', 'tone'])
    const raw = await fs.readFile(path.join(vaultDir, m.path), 'utf8')
    expect(raw).toContain('title: Prefers short answers')
    expect(raw).toContain('No filler.')
    await expect(repo.createMemory({ title: 'prefers short answers', body: 'dup' })).rejects.toThrow(/already exists/)
  })

  it('updates fields, renames the file when the title changes and archives/restores', async () => {
    const m = await repo.createMemory({ title: 'Design taste', body: 'Swiss type', group: 'Design', tags: [] })
    const updated = await repo.updateMemory(m.id, { title: 'Design taste v2', body: 'Swiss type and bold grids', priority: 'high' })
    expect(updated.id).toBe(m.id)
    expect(updated.title).toBe('Design taste v2')
    expect(updated.priority).toBe('high')
    expect(updated.path).toBe('memories/design-taste-v2.md')
    const files = (await fs.readdir(path.join(vaultDir, 'memories'))).filter((f) => f.endsWith('.md'))
    expect(files).toEqual(['design-taste-v2.md'])
    const archived = await repo.updateMemory(m.id, { status: 'archived' })
    expect(archived.status).toBe('archived')
    expect((await repo.listMemories()).find((x) => x.id === m.id)?.status).toBe('archived')
    await repo.deleteMemory(m.id)
    expect(await repo.getMemory(m.id)).toBeNull()
  })

  it('lists default + custom groups and persists custom ones', async () => {
    expect((await repo.listGroups()).map((g) => g.name)).toContain('Design')
    await repo.saveGroups([{ name: 'Trading' }])
    const groups = await repo.listGroups()
    expect(groups.map((g) => g.name)).toContain('Trading')
    await repo.saveGroups([{ name: 'Trading' }, { name: 'Travel' }])
    expect((await repo.listGroups()).map((g) => g.name)).toEqual(expect.arrayContaining(['Trading', 'Travel']))
  })

  it('requires an end date for temporary memories, and keeps it on plain edits', async () => {
    await expect(
      repo.createMemory({ title: 'Trip', body: 'Going away.', lifecycle: { temporary: true, active_from: null, active_until: null } }),
    ).rejects.toThrow(/end date/)
    const until = '2099-01-10T23:59:59.999Z'
    const m = await repo.createMemory({ title: 'Trip', body: 'Going away.', lifecycle: { temporary: true, active_from: null, active_until: until } })
    expect(m.lifecycle.temporary).toBe(true)
    expect(m.lifecycle.active_until).toBe(until)
    const edited = await repo.updateMemory(m.id, { title: 'Trip plans', body: 'Going away for two weeks.' })
    expect(edited.lifecycle.temporary).toBe(true)
    expect(edited.lifecycle.active_until).toBe(until)
    await expect(
      repo.updateMemory(m.id, { lifecycle: { temporary: true, active_from: null, active_until: null } }),
    ).rejects.toThrow(/end date/)
  })

  it('adds and removes groups, moves memories to Other and can restore a removed default', async () => {
    const travel = await repo.addGroup('Travel')
    expect(travel.map((g) => g.name)).toContain('Travel')
    const custom = await repo.createMemory({ title: 'Airport bus', body: 'Takes line 12.', group: 'Travel' })
    const design = await repo.createMemory({ title: 'Swiss grids', body: 'Loves strict grids.', group: 'Design' })
    const removedCustom = await repo.removeGroup('Travel')
    expect(removedCustom.moved).toBe(1)
    expect(removedCustom.groups.map((g) => g.name)).not.toContain('Travel')
    expect((await repo.getMemory(custom.id))?.group).toBe('Other')
    const removedDefault = await repo.removeGroup('design')
    expect(removedDefault.groups.map((g) => g.name)).not.toContain('Design')
    expect((await repo.getMemory(design.id))?.group).toBe('Other')
    await expect(repo.removeGroup('Other')).rejects.toThrow(/fallback/)
    const restored = await repo.addGroup('Design')
    expect(restored.map((g) => g.name)).toContain('Design')
  })
})

describe('brain → memories migration (pre-existing input)', () => {
  let vaultDir: string
  let repo: VaultRepo
  beforeEach(async () => {
    vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-migrate-'))
    await initVault(vaultDir)
    repo = createRepo(vaultDir, { debounceMs: 5 })
  })
  afterEach(async () => {
    await repo.close()
    await fs.rm(vaultDir, { recursive: true, force: true })
  })

  it('migrates brain/main memory nodes once, backs up the old folder and retires entity nodes', async () => {
    await repo.addBrainNode('main', {
      type: 'memory',
      label: 'Owner profile',
      content: 'Mikhail lives in Pskov, builds Flowr and paints.',
      priority: 2,
      pinned: true,
      tag_name: 'personal',
    })
    await repo.addBrainNode('main', { type: 'entity', label: 'Some note', ref: 'n_12345678', content: 'note ref' })
    const oldFm = BrainNodeFrontmatter.parse({
      id: 'b_99999999',
      type: 'memory',
      label: 'Old address',
      priority: 0,
      pinned: false,
      enabled: true,
      position: null,
      links: [],
      active_from: null,
      active_until: '2020-01-01T00:00:00.000Z',
      created_by: 'user',
      created: '2020-01-01T00:00:00.000Z',
      updated: '2020-01-01T00:00:00.000Z',
    })
    await fs.mkdir(path.join(vaultDir, 'brain', 'main'), { recursive: true })
    await fs.writeFile(path.join(vaultDir, 'brain', 'main', 'old-address.md'), serializeMd(oldFm, 'Lives in Prague.'))

    const first = await migrateBrainToMemories(repo, vaultDir, new Date('2026-12-21T00:00:00.000Z'))
    expect(first.skipped).toBe(false)
    expect(first.migrated).toBe(2)
    const memories = await repo.listMemories()
    expect(memories.map((m) => m.title).sort()).toEqual(['Old address', 'Owner profile'])
    const owner = memories.find((m) => m.title === 'Owner profile')!
    expect(owner.priority).toBe('high')
    expect(owner.pinned).toBe(true)
    expect(owner.group).toBe('Other')
    expect(owner.tags).toEqual(['personal'])
    expect(owner.body).toContain('Mikhail lives in Pskov')
    expect(owner.source.created_by).toBe('user')
    const old = memories.find((m) => m.title === 'Old address')!
    expect(old.lifecycle.temporary).toBe(true)
    expect(old.lifecycle.active_until).toBe('2020-01-01T00:00:00.000Z')

    // backup exists with the old brain folder; marker makes the second run a no-op
    const backup = path.join(vaultDir, '.flowr', 'backups', 'brain-pre-memory-2026-12-21')
    expect((await fs.readdir(backup)).length).toBeGreaterThan(0)
    const second = await migrateBrainToMemories(repo, vaultDir)
    expect(second.skipped).toBe(true)
    expect(second.migrated).toBe(0)
    expect(await repo.listMemories()).toHaveLength(2)
  })

  it('writes the migration marker even when the vault has no old brain folder', async () => {
    await fs.rm(path.join(vaultDir, 'brain'), { recursive: true, force: true })
    const res = await migrateBrainToMemories(repo, vaultDir)
    expect(res).toEqual({ migrated: 0, skipped: false })
    const marker = JSON.parse(await fs.readFile(path.join(vaultDir, '.flowr/cache/memory-migrated.json'), 'utf8'))
    expect(marker.migrated).toBe(0)
  })
})

describe('memory service — proposals, approvals, safety', () => {
  let vaultDir: string
  let repo: VaultRepo
  beforeEach(async () => {
    vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-memory-service-'))
    await initVault(vaultDir)
    repo = createRepo(vaultDir, { debounceMs: 5 })
  })
  afterEach(async () => {
    await repo.close()
    await fs.rm(vaultDir, { recursive: true, force: true })
  })

  it('detects obvious secrets and fits bodies to the per-memory token limit', () => {
    expect(looksLikeSecret('my key sk-or-v1-1234567890abcdefghijklmnop')).toBe(true)
    expect(looksLikeSecret('AIzaSyA1234567890abcdefghijklmnopqrstu')).toBe(true)
    expect(looksLikeSecret('Misha prefers short answers')).toBe(false)
    const fitted = fitMemoryBody('word '.repeat(400), 100)
    expect(Math.ceil(fitted.length / 4)).toBeLessThanOrEqual(102)
    expect(fitted.endsWith('…')).toBe(true)
  })

  it('normalizes model ops, rejects secrets/unknown ops and computes temporary expiry', () => {
    const ok = normalizeProposal(
      { op: 'create', title: 'Prefers English', body: 'Replies in English by default.', group: 'Preferences', ttl_days: 10, reason: 'stated' },
      { chatId: 'k_1', perMemoryTokens: 300 },
    )
    expect(ok).toMatchObject({ op: 'create', title: 'Prefers English', group: 'Preferences', chat_id: 'k_1', reason: 'stated' })
    expect(ok?.lifecycle.temporary).toBe(true)
    expect(Date.parse(ok!.lifecycle.active_until!)).toBeGreaterThan(Date.now())
    expect(normalizeProposal({ op: 'nope', title: 'x' }, { perMemoryTokens: 300 })).toBeNull()
    expect(normalizeProposal({ op: 'create', title: 'Key', body: 'sk-or-v1-1234567890abcdefghijklmnop' }, { perMemoryTokens: 300 })).toBeNull()
    expect(normalizeProposal({ op: 'update', title: 'No target' }, { perMemoryTokens: 300 })).toBeNull()
    expect(normalizeProposal({ op: 'forget', target_id: 'm_12345678', title: 'Old fact' }, { perMemoryTokens: 300 })).not.toBeNull()
    expect(
      normalizeProposal({ op: 'create', title: 'No end date', body: 'Temporary without a date.', lifecycle: { temporary: true } }, { perMemoryTokens: 300 }),
    ).toBeNull()
  })

  it('creates/updates/forgets directly and refuses secrets', async () => {
    const created = await applyMemoryOp(repo, 300, 'create', { title: 'Likes oil painting', body: 'Paints daily.', group: 'Design', tags: ['art'] }, { created_by: 'agent', chat_id: 'k_1' })
    expect(created.action).toBe('created')
    expect(created.memory?.source.created_by).toBe('agent')
    const until = '2099-02-02T23:59:59.999Z'
    const temp = await repo.createMemory({ title: 'Conference', body: 'In Berlin next month.', lifecycle: { temporary: true, active_from: null, active_until: until } })
    const rewritten = await applyMemoryOp(repo, 300, 'update', { title: 'Conference trip', body: 'In Berlin, two days.', target_id: temp.id }, { created_by: 'agent' })
    expect(rewritten.memory?.lifecycle.temporary).toBe(true)
    expect(rewritten.memory?.lifecycle.active_until).toBe(until)
    await repo.deleteMemory(temp.id)
    const updated = await applyMemoryOp(repo, 300, 'update', { title: 'Likes oil painting', body: 'Paints daily, studies classical oil.', target_id: created.memory!.id }, { created_by: 'user' })
    expect(updated.action).toBe('updated')
    expect(updated.memory?.body).toContain('classical oil')
    await expect(applyMemoryOp(repo, 300, 'create', { title: 'Bad', body: 'password: mysecretpassword123' }, { created_by: 'user' })).rejects.toThrow(/secret/)
    const forgot = await applyMemoryOp(repo, 300, 'forget', { title: 'anything', target_id: created.memory!.id }, { created_by: 'user' })
    expect(forgot.action).toBe('forgotten')
    expect(await repo.listMemories()).toHaveLength(0)
  })

  it('pending approve applies (with edits), discard removes + logs activity, and survives reload', async () => {
    const p1 = normalizeProposal({ op: 'create', title: 'Works in Pskov', body: 'Lives in Pskov.', group: 'Personal', reason: 'user said so' }, { chatId: 'k_9', perMemoryTokens: 300 })!
    const p2 = normalizeProposal({ op: 'create', title: 'Noisy', body: 'Nothing useful.', group: 'Other' }, { perMemoryTokens: 300 })!
    await addPendingProposals(vaultDir, [p1, p2])
    const pendingDisk = JSON.parse(await fs.readFile(path.join(vaultDir, MEMORY_PENDING_REL), 'utf8'))
    expect(pendingDisk.proposals).toHaveLength(2)

    const approved = await approvePendingProposal(repo, vaultDir, 300, p1.id, { body: 'Lives in Pskov, Russia.', group: 'Personal' })
    expect(approved.action).toBe('created')
    expect(approved.memory?.body).toBe('Lives in Pskov, Russia.')
    expect((await readPending(vaultDir)).proposals.map((p) => p.id)).toEqual([p2.id])

    const discarded = await discardPendingProposal(repo, vaultDir, p2.id)
    expect(discarded.title).toBe('Noisy')
    expect((await readPending(vaultDir)).proposals).toEqual([])
    expect((await repo.listMemories()).map((m) => m.title)).toEqual(['Works in Pskov'])
    const activity = await readActivity(vaultDir)
    expect(activity.map((a) => a.action)).toEqual(expect.arrayContaining(['created', 'discarded']))
    const raw = await fs.readFile(path.join(vaultDir, '.flowr/logs/memory.jsonl'), 'utf8')
    expect(raw.split('\n').filter(Boolean).length).toBeGreaterThanOrEqual(2)
  })

  it('serializes concurrent JSON writes without leaving temp files or corrupting the file', async () => {
    const rel = '.flowr/cache/memory/qa-concurrent.json'
    await Promise.all(Array.from({ length: 12 }, (_, i) => writeJsonFile(vaultDir, rel, { i })))
    const abs = path.join(vaultDir, rel)
    const parsed = JSON.parse(await fs.readFile(abs, 'utf8')) as { i: number }
    expect(typeof parsed.i).toBe('number')
    const leftovers = (await fs.readdir(path.dirname(abs))).filter((f) => f.includes('.tmp-'))
    expect(leftovers).toEqual([])
  })
})
