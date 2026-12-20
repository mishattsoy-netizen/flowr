import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { buildSystemPrompt, collectSystemPrompt, AGENTS_MD_MAX_CHARS, PERSONALIZATION_MAX_CHARS } from './prompt'
import { createRepo, initVault, AGENTS_MD, type VaultRepo } from '@/lib/vault/repo'

const NOW = new Date(2026, 11, 20, 14, 5) // Sunday, December 20, 2026 14:05 local

describe('buildSystemPrompt — content', () => {
  it('starts with the identity and includes date, platform, vault', () => {
    const out = buildSystemPrompt({ now: NOW, platform: 'Windows', vaultName: 'Main', vaultRoot: 'C:/Users/misha/Flowr' })
    expect(out.startsWith('You are Flowr')).toBe(true)
    expect(out).toContain('Sunday, December 20, 2026 · 14:05')
    expect(out).toContain('Platform: Windows')
    expect(out).toContain('Vault: Main — C:/Users/misha/Flowr')
    expect(out).toContain('[CURRENT CONTEXT]')
  })

  it('omits the Vault line when neither name nor root is given', () => {
    const out = buildSystemPrompt({ now: NOW, platform: 'Linux', vaultName: undefined, vaultRoot: undefined })
    expect(out).not.toMatch(/^Vault:/m)
    expect(out).toContain('Platform: Linux')
  })

  it('includes AGENTS.md and omits the section when empty', () => {
    const withAgents = buildSystemPrompt({ now: NOW, platform: 'Linux', agentsMd: '## Layout\n- notes/**.md are notes' })
    expect(withAgents).toContain('## Vault guide (AGENTS.md)')
    expect(withAgents).toContain('notes/**.md are notes')
    const without = buildSystemPrompt({ now: NOW, platform: 'Linux', agentsMd: '   ' })
    expect(without).not.toContain('AGENTS.md')
  })

  it('caps AGENTS.md at 20k characters with a truncation marker', () => {
    const huge = `START-${'a'.repeat(AGENTS_MD_MAX_CHARS + 5000)}-END`
    const out = buildSystemPrompt({ now: NOW, platform: 'Linux', agentsMd: huge })
    expect(out).toContain('START-')
    expect(out).not.toContain('-END')
    expect(out).toContain('… [AGENTS.md truncated after 20,000 characters]')
    // nothing beyond the cap leaked in
    expect(out).not.toContain('a'.repeat(AGENTS_MD_MAX_CHARS + 10))
  })

  it('includes the brain section when provided and omits it when empty', () => {
    const withBrain = buildSystemPrompt({ now: NOW, platform: 'Linux', brainSection: '[BRAIN]\n- Owner: builds Flowr' })
    expect(withBrain).toContain('## Brain\n[BRAIN]\n- Owner: builds Flowr')
    expect(buildSystemPrompt({ now: NOW, platform: 'Linux', brainSection: '  ' })).not.toContain('## Brain')
    expect(buildSystemPrompt({ now: NOW, platform: 'Linux' })).not.toContain('## Brain')
  })

  it('includes personalization (about you + instructions) and caps them', () => {
    const out = buildSystemPrompt({
      now: NOW,
      platform: 'Linux',
      personalization: { aboutYou: 'Mikhail, 19, Pskov. Draws daily.', instructions: 'Answer in Russian when I write Russian.' },
    })
    expect(out).toContain('## User instructions')
    expect(out).toContain('About the user:\nMikhail, 19, Pskov. Draws daily.')
    expect(out).toContain('Standing instructions:\nAnswer in Russian when I write Russian.')
    expect(buildSystemPrompt({ now: NOW, platform: 'Linux', personalization: { instructions: '  ' } })).not.toContain('## User instructions')

    const long = buildSystemPrompt({
      now: NOW,
      platform: 'Linux',
      personalization: { instructions: 'i'.repeat(PERSONALIZATION_MAX_CHARS + 100) },
    })
    expect(long).toContain('… [Instructions truncated after 4,000 characters]')
  })

  it('lists skills as name — description, skipping entries without a description', () => {
    const out = buildSystemPrompt({
      now: NOW,
      platform: 'Linux',
      skills: [
        { name: 'deep-research', description: 'Plan queries, search, read sources and write a cited note.' },
        { name: 'broken', description: '   ' },
      ],
    })
    expect(out).toContain('## Skills')
    expect(out).toContain('- deep-research — Plan queries, search, read sources and write a cited note.')
    expect(out).not.toContain('broken')
    expect(buildSystemPrompt({ now: NOW, platform: 'Linux', skills: [] })).not.toContain('## Skills')
  })

  it('includes tool rules, and lists tool names only when given', () => {
    const plain = buildSystemPrompt({ now: NOW, platform: 'Linux' })
    expect(plain).toContain('## Tools')
    expect(plain).toContain('they run in parallel')
    expect(plain).not.toContain('Available tools right now')

    const withTools = buildSystemPrompt({ now: NOW, platform: 'Linux', toolNames: ['read_content', 'create_task', ' ', 'web_search'] })
    expect(withTools).toContain('Available tools right now: read_content, create_task, web_search')
  })

  it('keeps the section order: identity → context → AGENTS.md → brain → user instructions → skills → tools', () => {
    const out = buildSystemPrompt({
      now: NOW,
      platform: 'Linux',
      agentsMd: 'AGENTS-BODY',
      brainSection: 'BRAIN-BODY',
      personalization: { instructions: 'PERSO-BODY' },
      skills: [{ name: 'sk', description: 'SKILL-BODY' }],
      toolNames: ['t1'],
    })
    const order = [
      'You are Flowr',
      '[CURRENT CONTEXT]',
      'AGENTS-BODY',
      'BRAIN-BODY',
      'PERSO-BODY',
      'SKILL-BODY',
      '## Tools',
    ].map((needle) => out.indexOf(needle))
    expect(order.every((i) => i >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  it('never leaks placeholder text', () => {
    const out = buildSystemPrompt({ now: NOW, platform: 'Linux', agentsMd: 'x', brainSection: 'y' })
    expect(out).not.toMatch(/\b(undefined|null|TODO|NaN)\b/)
  })
})

describe('collectSystemPrompt — from a vault', () => {
  let vaultDir: string
  let repo: VaultRepo

  beforeEach(async () => {
    vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-prompt-'))
    await initVault(vaultDir)
    repo = createRepo(vaultDir, { debounceMs: 5 })
  })

  afterEach(async () => {
    await repo.close()
    await fs.rm(vaultDir, { recursive: true, force: true })
  })

  it('reads AGENTS.md, compiles the brain and includes both in the prompt', async () => {
    await repo.addBrainNode('main', {
      type: 'memory',
      label: 'Owner',
      content: 'Mikhail builds Flowr, lives in Pskov and paints.',
      priority: 1,
    })
    const out = await collectSystemPrompt({
      vaultDir,
      repo,
      vaultName: 'Test Vault',
      now: NOW,
      platform: 'Linux',
      toolNames: ['read_content'],
    })
    expect(out).toContain('## Vault guide (AGENTS.md)')
    expect(out).toContain('This folder is a Flowr workspace')
    expect(out).toContain(AGENTS_MD.split('\n')[0])
    expect(out).toContain('## Brain')
    expect(out).toContain('[BRAIN]')
    expect(out).toContain('Flowr')
    expect(out).toContain(`Vault: Test Vault — ${vaultDir}`)
    expect(out).toContain('Available tools right now: read_content')
  })

  it('tolerates a missing AGENTS.md and an empty brain', async () => {
    await fs.rm(path.join(vaultDir, 'AGENTS.md'))
    const out = await collectSystemPrompt({ vaultDir, repo, now: NOW, platform: 'Linux', brain: 'empty-brain' })
    expect(out).not.toContain('## Vault guide')
    expect(out).not.toContain('## Brain')
    expect(out.startsWith('You are Flowr')).toBe(true)
  })
})
