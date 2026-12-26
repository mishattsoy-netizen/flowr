import { describe, expect, it } from 'vitest'
import { selectMemories, renderMemoryLine, queryTerms, scoreMemory, buildDynamicTail, composeUserPrompt } from './context'
import type { MemoryRecord } from './types'
import type { MemoryFrontmatter } from '@/lib/vault/schemas'

const NOW = new Date('2026-12-21T12:00:00.000Z')

function mem(partial: Partial<MemoryFrontmatter> & { body?: string; title?: string }): MemoryRecord {
  const title = partial.title ?? 'Memory'
  const body = partial.body ?? ''
  const fm: MemoryFrontmatter = {
    id: partial.id ?? `m_${Math.random().toString(16).slice(2, 10)}`,
    title,
    group: partial.group ?? 'Preferences',
    tags: partial.tags ?? [],
    priority: partial.priority ?? 'normal',
    pinned: partial.pinned ?? false,
    scope: partial.scope ?? { type: 'global', id: null },
    lifecycle: partial.lifecycle ?? { temporary: false, active_from: null, active_until: null },
    status: partial.status ?? 'active',
    source: partial.source ?? { created_by: 'user', chat_id: null, note_paths: [] },
    links: partial.links ?? [],
    created: partial.created ?? NOW.toISOString(),
    updated: partial.updated ?? NOW.toISOString(),
    last_confirmed: partial.last_confirmed ?? null,
    last_used: partial.last_used ?? null,
    use_count: partial.use_count ?? 0,
  }
  return { ...fm, path: `memories/${fm.id}.md`, body, tokens: Math.ceil((title.length + body.length) / 4) }
}

const baseMemory = {
  budget_preset: 'default' as const,
  total_tokens: 2000,
  per_memory_tokens: 300,
  suggest_related: true,
}

describe('queryTerms / scoreMemory', () => {
  it('drops stop words and dedupes, keeping meaningful words in latin and cyrillic', () => {
    expect(queryTerms('What do you know about my design taste and design work?')).toEqual(['know', 'design', 'taste', 'work'])
    expect(queryTerms('расскажи про мой дизайн')).toEqual(['расскажи', 'дизайн'])
    expect(queryTerms('the and for')).toEqual([])
  })
  it('scores title > tags > body plus priority', () => {
    const m = mem({ title: 'Prefers dark mode', tags: ['design'], priority: 'normal', body: 'dark mode everywhere' })
    expect(scoreMemory(m, ['dark'])).toBeGreaterThan(scoreMemory(m, ['design']))
    expect(scoreMemory(m, ['design'])).toBeGreaterThan(scoreMemory(m, ['everywhere']))
    expect(scoreMemory(m, ['design'])).toBe(2)
    expect(scoreMemory(m, ['unknown'])).toBe(0)
  })
})

describe('selectMemories — core profile, retrieval, scopes, lifecycle, budget', () => {
  const pinned = mem({ id: 'm_00000001', title: 'Direct communication', body: 'Prefers short answers with no filler.', pinned: true })
  const core = mem({ id: 'm_00000002', title: 'Answers in English', body: 'Default language is English.', priority: 'core' })
  const pref = mem({ id: 'm_00000003', title: 'Design taste', body: 'Likes Swiss typography, restrained palettes and bold grids.' })
  const ws = mem({ id: 'm_00000004', title: 'Flowr work rule', body: 'In Flowr always run tests before commit.', scope: { type: 'top-folder', id: 'Flowr' } })
  const folder = mem({ id: 'm_00000005', title: 'Trading folder note', body: 'Trading journal uses risk first sizing.', scope: { type: 'subfolder', id: 'notes/Flowr/Trading' } })
  const archived = mem({ id: 'm_00000006', title: 'Old design rule', body: 'Design uses neon gradients.', status: 'archived' })
  const expired = mem({
    id: 'm_00000007',
    title: 'Temporary design deadline',
    body: 'Design review Friday.',
    lifecycle: { temporary: true, active_from: null, active_until: '2026-12-20T00:00:00.000Z' },
  })
  const future = mem({
    id: 'm_00000008',
    title: 'Future design plan',
    body: 'Design sprint next month.',
    lifecycle: { temporary: true, active_from: '2026-12-30T00:00:00.000Z', active_until: '2027-01-10T00:00:00.000Z' },
  })
  const all = [pinned, core, pref, ws, folder, archived, expired, future]

  it('always includes pinned/core memories in the core profile, ordered by strength', () => {
    const sel = selectMemories(all, { memory: baseMemory, contextWindow: 64000, now: NOW, query: '' })
    expect(sel.core.map((m) => m.id)).toEqual(['m_00000002', 'm_00000001'])
    expect(sel.retrieved).toEqual([])
    expect(sel.text).toContain('## Core profile')
    expect(sel.text).toContain('Direct communication')
    expect(sel.text).toContain('</memory_context>')
    expect(sel.tokens.total).toBeGreaterThan(0)
    expect(sel.tokens.core).toBe(sel.tokens.total)
  })

  it('returns an empty block (zero tokens) when nothing matches', () => {
    const sel = selectMemories([pinned].slice(0, 0), { memory: baseMemory, contextWindow: 64000, now: NOW, query: 'design' })
    expect(sel.text).toBe('')
    expect(sel.tokens.total).toBe(0)
  })

  it('retrieves globally relevant active memories, skipping archived/expired/future, and keeps core separate', () => {
    const sel = selectMemories(all, { memory: baseMemory, contextWindow: 64000, now: NOW, query: 'my design taste' })
    expect(sel.retrieved.map((m) => m.id)).toEqual(['m_00000003'])
    expect(sel.text).toContain('## Relevant memories')
    expect(sel.text).toContain('Swiss typography')
    expect(sel.text).not.toContain('neon gradients')
    expect(sel.text).not.toContain('Design review Friday')
    expect(sel.text).not.toContain('Design sprint next month')
    expect(sel.retrieved.map((m) => m.id)).not.toContain('m_00000001')
    expect(sel.core.map((m) => m.id)).toEqual(['m_00000002', 'm_00000001'])
  })

  it('skips on-demand retrieval when suggest_related is off but still includes the core profile', () => {
    const sel = selectMemories(all, {
      memory: { ...baseMemory, suggest_related: false },
      contextWindow: 64000,
      now: NOW,
      query: 'design taste',
    })
    expect(sel.retrieved).toEqual([])
    expect(sel.core.length).toBe(2)
  })

  it('respects top-folder and subfolder scopes', () => {
    const noCtx = selectMemories(all, { memory: baseMemory, contextWindow: 64000, now: NOW, query: 'flowr tests commit design' })
    expect(noCtx.retrieved.map((m) => m.id)).not.toContain('m_00000004')
    const withWs = selectMemories(all, {
      memory: baseMemory,
      contextWindow: 64000,
      now: NOW,
      query: 'flowr tests commit',
      topFolder: 'Flowr',
    })
    expect(withWs.retrieved.map((m) => m.id)).toContain('m_00000004')
    const withFolder = selectMemories(all, {
      memory: baseMemory,
      contextWindow: 64000,
      now: NOW,
      query: 'trading risk sizing',
      subfolder: 'notes/Flowr/Trading/sub',
    })
    expect(withFolder.retrieved.map((m) => m.id)).toContain('m_00000005')
    const wrongFolder = selectMemories(all, {
      memory: baseMemory,
      contextWindow: 64000,
      now: NOW,
      query: 'trading risk sizing',
      subfolder: 'notes/Other',
    })
    expect(wrongFolder.retrieved.map((m) => m.id)).not.toContain('m_00000005')
  })

  it('caps the core profile at 25% of the effective budget and clamps on small windows', () => {
    const bigCore = mem({ id: 'm_00000010', title: 'Long core', body: 'x'.repeat(1400), pinned: true })
    const smallCore = mem({ id: 'm_00000011', title: 'Short core', body: 'y'.repeat(260), pinned: true })
    // 8192 window → effective 3276, coreLimit 819; long core alone is ~350 tokens so both fit,
    // so use an 800-token budget where coreLimit is 200 and only the short one fits.
    const tight = selectMemories([bigCore, smallCore], {
      memory: { budget_preset: 'custom', total_tokens: 250, per_memory_tokens: 300, suggest_related: true },
      contextWindow: 8192,
      now: NOW,
    })
    expect(tight.budget.effective).toBe(250)
    expect(tight.budget.coreLimit).toBe(62)
    expect(tight.core).toEqual([])
    const medium = selectMemories([bigCore, smallCore], {
      memory: { budget_preset: 'custom', total_tokens: 500, per_memory_tokens: 300, suggest_related: true },
      contextWindow: 8192,
      now: NOW,
    })
    expect(medium.budget.coreLimit).toBe(125)
    expect(medium.core.map((m) => m.id)).toEqual(['m_00000011'])
    // Ultra on an 8k model clamps to 3276
    const clamped = selectMemories([smallCore], {
      memory: { budget_preset: 'ultra', total_tokens: 20000, per_memory_tokens: 1000, suggest_related: true },
      contextWindow: 8192,
      now: NOW,
    })
    expect(clamped.budget.effective).toBe(3276)
    expect(clamped.budget.clamped).toBe(true)
  })

  it('stops packing retrieved memories when the remaining budget is exhausted', () => {
    const one = mem({ id: 'm_00000021', title: 'Alpha design 1', body: 'design '.repeat(70) })
    const two = mem({ id: 'm_00000022', title: 'Alpha design 2', body: 'design '.repeat(70) })
    const sel = selectMemories([one, two], {
      memory: { budget_preset: 'custom', total_tokens: 250, per_memory_tokens: 300, suggest_related: true },
      contextWindow: 64000,
      now: NOW,
      query: 'design',
    })
    expect(sel.retrieved.length).toBe(1)
    expect(sel.tokens.total).toBeLessThanOrEqual(sel.budget.effective + 20)
  })

  it('renderMemoryLine flattens whitespace and includes tags', () => {
    const m = mem({ title: 'Tone', body: 'line one\n\nline two', tags: ['style', 'writing'] })
    expect(renderMemoryLine(m)).toBe('- Tone [style, writing]: line one line two')
  })
})

describe('dynamic tail', () => {
  it('buildDynamicTail includes both blocks in order', () => {
    const tail = buildDynamicTail({ now: NOW, memoryText: '<memory_context>\n- x\n</memory_context>' })
    expect(tail.indexOf('<current_context>')).toBe(0)
    expect(tail.indexOf('<memory_context>')).toBeGreaterThan(tail.indexOf('</current_context>'))
    expect(composeUserPrompt('hi', tail)).toContain('hi')
  })
})
