import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  createProfile,
  deleteProfile,
  findProfile,
  listProfiles,
  profilesIndex,
  readProfile,
  setProfileArchived,
  slugifyProfileName,
  updateProfile,
} from './store'

let dir: string

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-profiles-'))
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('profiles store', () => {
  it('slugifies names and creates profiles/<slug>/PROFILE.md with frontmatter', () => {
    expect(slugifyProfileName('Flowr Local app')).toBe('flowr-local-app')
    expect(slugifyProfileName('Maturita 2027 — ŠKOLA 2000')).toBe('maturita-2027-skola-2000')
    const res = createProfile(dir, {
      name: 'Flowr Local',
      description: 'Electron + Next.js vault app',
      tags: ['app', 'coding'],
      body: '## Snapshot\nLocal-first knowledge app.',
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.profile.slug).toBe('flowr-local')
    expect(res.profile.status).toBe('active')
    expect(res.profile.updated).toBeTruthy()
    const md = fs.readFileSync(path.join(dir, 'profiles', 'flowr-local', 'PROFILE.md'), 'utf8')
    expect(md).toMatch(/^---\nname: "Flowr Local"\n/)
    expect(md).toContain('status: active')
    expect(md).toContain('## Snapshot')
  })

  it('lists active first, indexes only active profiles, and reads by slug or name', () => {
    createProfile(dir, { name: 'Old Project', description: 'done', body: 'body' })
    createProfile(dir, { name: 'Trading Journal', description: 'SaaS idea', body: 'body' })
    const archived = setProfileArchived(dir, 'old-project', true)
    expect(archived.ok).toBe(true)
    const all = listProfiles(dir)
    expect(all.map((p) => p.slug)).toEqual(['trading-journal', 'old-project'])
    expect(listProfiles(dir, { includeArchived: false }).map((p) => p.slug)).toEqual(['trading-journal'])
    expect(profilesIndex(dir)).toEqual([
      expect.objectContaining({ slug: 'trading-journal', name: 'Trading Journal', description: 'SaaS idea' }),
    ])
    const got = readProfile(dir, 'Trading Journal')
    expect(got.ok).toBe(true)
    if (got.ok) expect(got.profile.body).toBe('body')
    expect(findProfile(dir, 'OLD-project')?.slug).toBe('old-project')
  })

  it('updates in place, preserves created, refreshes updated and rewrites body', () => {
    createProfile(dir, { name: 'Flowr Local', description: 'v1', body: 'old body' })
    const before = readProfile(dir, 'flowr-local')
    expect(before.ok).toBe(true)
    const upd = updateProfile(dir, 'flowr-local', { description: 'v2', body: 'new body', tags: ['app'] })
    expect(upd.ok).toBe(true)
    if (!upd.ok || !before.ok) return
    expect(upd.profile.description).toBe('v2')
    expect(upd.profile.created).toBe(before.profile.created)
    expect(upd.profile.tags).toEqual(['app'])
    const after = readProfile(dir, 'flowr-local')
    expect(after.ok && after.profile.body).toBe('new body')
  })

  it('rejects duplicates, empty bodies, bad slugs and oversized input', () => {
    createProfile(dir, { name: 'Flowr Local', body: 'x' })
    const dup = createProfile(dir, { name: 'Flowr Local', body: 'x' })
    expect(dup.ok).toBe(false)
    expect(!dup.ok && dup.error).toMatch(/already exists/)
    expect(createProfile(dir, { name: 'No body', body: '   ' }).ok).toBe(false)
    expect(createProfile(dir, { name: 'Bad slug', slug: '../escape', body: 'x' }).ok).toBe(false)
    expect(createProfile(dir, { name: 'Huge', body: 'x'.repeat(20_001) }).ok).toBe(false)
  })

  it('archives/restores and deletes only inside profiles/', () => {
    createProfile(dir, { name: 'Temp', body: 'x' })
    const restored = setProfileArchived(dir, 'temp', false)
    expect(restored.ok && restored.profile.status).toBe('active')
    expect(deleteProfile(dir, 'temp').ok).toBe(true)
    expect(listProfiles(dir)).toHaveLength(0)
    expect(deleteProfile(dir, 'nope').ok).toBe(false)
  })
})
