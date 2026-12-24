import { describe, expect, it } from 'vitest'
import {
  activeFilterCount,
  defaultModelPickerFilters,
  filterModelEntries,
  formatPricing,
  pageNumbers,
  sortModelEntries,
  type ModelPickerEntry,
} from './modelPickerView'

const entry = (
  provider: ModelPickerEntry['provider'],
  model: string,
  meta: Partial<NonNullable<ModelPickerEntry['meta']>> = {},
  extra: Partial<ModelPickerEntry> = {},
): ModelPickerEntry => ({
  key: `${provider}:${model}`,
  provider,
  model,
  meta: {
    input: ['text'],
    output: ['text'],
    tools: true,
    reasoning: false,
    chat: true,
    ...meta,
  },
  ...extra,
})

describe('modelPickerView filters', () => {
  const items: ModelPickerEntry[] = [
    entry('ollama', 'llama3', { pricing: { inputPerMillion: 0, outputPerMillion: 0 } }),
    entry('openrouter', 'openai/gpt-4o', {
      input: ['text', 'image'],
      pricing: { inputPerMillion: 2.5, outputPerMillion: 10 },
    }),
    entry('openrouter', 'meta/llama-free', {
      pricing: { inputPerMillion: 0, outputPerMillion: 0 },
    }),
    entry(
      'openrouter',
      'anthropic/claude',
      { input: ['text', 'image', 'pdf'], pricing: { inputPerMillion: 20, outputPerMillion: 100 } },
      { hidden: false },
    ),
    entry('openrouter', 'unknown/no-price'),
    entry('gemini', 'gemini-2.5-flash', { input: ['text', 'image', 'audio', 'video', 'pdf'] }, { hidden: true }),
  ]

  it('filters by provider, modality, price and visibility', () => {
    const f = defaultModelPickerFilters()
    expect(filterModelEntries(items, f, '')).toHaveLength(items.length)
    expect(filterModelEntries(items, { ...f, providers: ['openrouter'] }, '')).toHaveLength(4)
    expect(filterModelEntries(items, { ...f, inputs: ['image'] }, '')).toHaveLength(3)
    expect(filterModelEntries(items, { ...f, inputs: ['image', 'pdf'] }, '')).toHaveLength(2)
    expect(filterModelEntries(items, { ...f, price: 'free' }, '')).toHaveLength(2)
    expect(filterModelEntries(items, { ...f, price: 'paid' }, '')).toHaveLength(2)
    expect(filterModelEntries(items, { ...f, price: '1to5' }, '')[0].model).toBe('openai/gpt-4o')
    expect(filterModelEntries(items, { ...f, price: 'over15' }, '')[0].model).toBe('anthropic/claude')
    expect(filterModelEntries(items, { ...f, visibility: 'hidden' }, '')[0].model).toBe('gemini-2.5-flash')
    expect(filterModelEntries(items, f, 'gpt').map((x) => x.model)).toEqual(['openai/gpt-4o'])
    // unknown pricing is excluded by any price filter except 'any'
    expect(filterModelEntries(items, { ...f, price: 'under1' }, '').some((x) => x.model === 'unknown/no-price')).toBe(false)
  })

  it('counts active filter groups', () => {
    const f = defaultModelPickerFilters()
    const allProviders = ['ollama', 'lmstudio', 'openrouter', 'gemini'] as const
    expect(activeFilterCount(f, [...allProviders])).toBe(0)
    expect(
      activeFilterCount({ ...f, providers: ['openrouter'], inputs: ['image'], price: 'free' }, [...allProviders]),
    ).toBe(3)
  })

  it('sorts by provider, name and pricing with unknown pricing last', () => {
    expect(sortModelEntries(items, 'provider').map((x) => x.provider)).toEqual([
      'ollama',
      'openrouter',
      'openrouter',
      'openrouter',
      'openrouter',
      'gemini',
    ])
    expect(sortModelEntries(items, 'name-asc')[0].model).toBe('anthropic/claude')
    expect(sortModelEntries(items, 'name-desc')[0].model).toBe('unknown/no-price')
    const asc = sortModelEntries(items, 'input-asc').map((x) => x.model)
    expect(asc[0]).toBe('llama3')
    expect(asc[asc.length - 1]).toBe('unknown/no-price')
    expect(asc.indexOf('openai/gpt-4o')).toBeLessThan(asc.indexOf('anthropic/claude'))
    const desc = sortModelEntries(items, 'input-desc').map((x) => x.model)
    expect(desc[0]).toBe('anthropic/claude')
    expect(desc[desc.length - 1]).toBe('unknown/no-price')
  })
})

describe('modelPickerView pagination + pricing format', () => {
  it('returns compact ellipsis page ranges', () => {
    expect(pageNumbers(1, 1)).toEqual([1])
    expect(pageNumbers(2, 5)).toEqual([1, 2, 3, 4, 5])
    expect(pageNumbers(1, 14)).toEqual([1, 2, 3, 4, 'ellipsis', 14])
    expect(pageNumbers(5, 14)).toEqual([1, 'ellipsis', 4, 5, 6, 'ellipsis', 14])
    expect(pageNumbers(14, 14)).toEqual([1, 'ellipsis', 11, 12, 13, 14])
  })

  it('formats pricing per million and free/unknown', () => {
    expect(formatPricing(null)).toBe('—')
    expect(formatPricing({ inputPerMillion: 0, outputPerMillion: 0 })).toBe('Free')
    expect(formatPricing({ inputPerMillion: 0.15, outputPerMillion: 0.6 })).toBe('$0.15 / $0.60')
    expect(formatPricing({ inputPerMillion: 2.5, outputPerMillion: 10 })).toBe('$2.50 / $10.00')
    expect(formatPricing({ inputPerMillion: 0.0002, outputPerMillion: 0.003 })).toBe('$0.0002 / $0.003')
  })
})
