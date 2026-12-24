import type { AIProviderId, ModelMetaState, ModelPricingState } from '@/data/localClient'

/** Pure filter/sort/pagination helpers for the Settings → Models chat-picker list. */

export const MODEL_PICKER_PAGE_SIZE = 30

export const PROVIDER_ORDER: AIProviderId[] = ['ollama', 'lmstudio', 'openrouter', 'gemini']

export type ModelPriceFilter = 'any' | 'free' | 'paid' | 'under1' | '1to5' | '5to15' | 'over15'
export type ModelVisibilityFilter = 'all' | 'shown' | 'hidden'

export interface ModelPickerFilters {
  /** null = every provider. */
  providers: AIProviderId[] | null
  inputs: string[]
  outputs: string[]
  price: ModelPriceFilter
  visibility: ModelVisibilityFilter
}

export function defaultModelPickerFilters(): ModelPickerFilters {
  return { providers: null, inputs: [], outputs: [], price: 'any', visibility: 'all' }
}

export function activeFilterCount(filters: ModelPickerFilters, providerIds: AIProviderId[]): number {
  let n = 0
  if (filters.providers !== null && filters.providers.length !== providerIds.length) n += 1
  if (filters.inputs.length) n += 1
  if (filters.outputs.length) n += 1
  if (filters.price !== 'any') n += 1
  if (filters.visibility !== 'all') n += 1
  return n
}

export function filtersEqual(a: ModelPickerFilters, b: ModelPickerFilters): boolean {
  return (
    JSON.stringify(normalizeFilters(a)) === JSON.stringify(normalizeFilters(b))
  )
}

export function normalizeFilters(f: ModelPickerFilters): ModelPickerFilters {
  return {
    providers: f.providers === null ? null : [...f.providers].sort(),
    inputs: [...f.inputs].sort(),
    outputs: [...f.outputs].sort(),
    price: f.price,
    visibility: f.visibility,
  }
}

export interface ModelPickerEntry {
  key: string
  provider: AIProviderId
  model: string
  meta?: ModelMetaState | null
  hidden?: boolean
  favourite?: boolean
}

function effectiveInput(meta?: ModelMetaState | null): string[] {
  return meta?.input?.length ? meta.input : ['text']
}

function effectiveOutput(meta?: ModelMetaState | null): string[] {
  return meta?.output?.length ? meta.output : ['text']
}

export function pricingFor(meta?: ModelMetaState | null): ModelPricingState | null {
  const p = meta?.pricing
  if (!p) return null
  if (!Number.isFinite(p.inputPerMillion) || !Number.isFinite(p.outputPerMillion)) return null
  return p
}

export function isFreePricing(p: ModelPricingState | null): boolean {
  return !!p && p.inputPerMillion === 0 && p.outputPerMillion === 0
}

export function matchesPriceFilter(
  p: ModelPricingState | null,
  filter: ModelPriceFilter,
): boolean {
  if (filter === 'any') return true
  if (!p) return false
  if (filter === 'free') return isFreePricing(p)
  if (filter === 'paid') return !isFreePricing(p)
  const input = p.inputPerMillion
  if (filter === 'under1') return input < 1
  if (filter === '1to5') return input >= 1 && input < 5
  if (filter === '5to15') return input >= 5 && input < 15
  return input >= 15
}

export function filterModelEntries<T extends ModelPickerEntry>(
  items: readonly T[],
  filters: ModelPickerFilters,
  query: string,
): T[] {
  const q = query.trim().toLowerCase()
  return items.filter((it) => {
    if (filters.providers !== null && !filters.providers.includes(it.provider)) return false
    if (filters.visibility !== 'all') {
      const hidden = !!it.hidden
      if (filters.visibility === 'shown' && hidden) return false
      if (filters.visibility === 'hidden' && !hidden) return false
    }
    const meta = it.meta
    if (filters.inputs.length) {
      const have = new Set(effectiveInput(meta).map((m) => m.toLowerCase()))
      if (!filters.inputs.every((m) => have.has(m.toLowerCase()))) return false
    }
    if (filters.outputs.length) {
      const have = new Set(effectiveOutput(meta).map((m) => m.toLowerCase()))
      if (!filters.outputs.every((m) => have.has(m.toLowerCase()))) return false
    }
    if (!matchesPriceFilter(pricingFor(meta), filters.price)) return false
    if (q) {
      const hay = `${it.model} ${it.provider} ${it.provider === 'lmstudio' ? 'lm studio' : ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

export type ModelPickerSort =
  | 'provider'
  | 'name-asc'
  | 'name-desc'
  | 'input-asc'
  | 'input-desc'
  | 'output-asc'
  | 'output-desc'

export const MODEL_SORT_OPTIONS: Array<{ value: ModelPickerSort; label: string; group: 'default' | 'name' | 'pricing' }> = [
  { value: 'provider', label: 'Provider', group: 'default' },
  { value: 'name-asc', label: 'Name A–Z', group: 'name' },
  { value: 'name-desc', label: 'Name Z–A', group: 'name' },
  { value: 'input-asc', label: 'Input price: low to high', group: 'pricing' },
  { value: 'input-desc', label: 'Input price: high to low', group: 'pricing' },
  { value: 'output-asc', label: 'Output price: low to high', group: 'pricing' },
  { value: 'output-desc', label: 'Output price: high to low', group: 'pricing' },
]

export function sortLabel(sort: ModelPickerSort): string {
  return MODEL_SORT_OPTIONS.find((o) => o.value === sort)?.label ?? 'Provider'
}

function compareName(a: ModelPickerEntry, b: ModelPickerEntry): number {
  return a.model.localeCompare(b.model, undefined, { numeric: true, sensitivity: 'base' })
}

function compareProviderOrder(a: ModelPickerEntry, b: ModelPickerEntry): number {
  return PROVIDER_ORDER.indexOf(a.provider) - PROVIDER_ORDER.indexOf(b.provider)
}

function comparePricing(
  a: ModelPickerEntry,
  b: ModelPickerEntry,
  kind: 'input' | 'output',
  dir: 1 | -1,
): number {
  const pa = pricingFor(a.meta)
  const pb = pricingFor(b.meta)
  const va = pa ? (kind === 'input' ? pa.inputPerMillion : pa.outputPerMillion) : null
  const vb = pb ? (kind === 'input' ? pb.inputPerMillion : pb.outputPerMillion) : null
  // Unknown pricing always sorts last, in both directions.
  if (va === null && vb === null) return compareName(a, b)
  if (va === null) return 1
  if (vb === null) return -1
  if (va !== vb) return (va - vb) * dir
  return compareName(a, b)
}

export function sortModelEntries<T extends ModelPickerEntry>(
  items: readonly T[],
  sort: ModelPickerSort,
): T[] {
  const out = [...items]
  if (sort === 'provider') {
    // Stable within each provider: keep the original list order.
    out.sort((a, b) => compareProviderOrder(a, b))
  } else if (sort === 'name-asc') out.sort(compareName)
  else if (sort === 'name-desc') out.sort((a, b) => -compareName(a, b))
  else if (sort === 'input-asc') out.sort((a, b) => comparePricing(a, b, 'input', 1))
  else if (sort === 'input-desc') out.sort((a, b) => comparePricing(a, b, 'input', -1))
  else if (sort === 'output-asc') out.sort((a, b) => comparePricing(a, b, 'output', 1))
  else if (sort === 'output-desc') out.sort((a, b) => comparePricing(a, b, 'output', -1))
  return out
}

/** Page numbers with ellipses, at most 7 slots: 1 2 3 4 … 14 / 1 … 4 5 6 … 14 / 1 … 11 12 13 14. */
export function pageNumbers(current: number, total: number): Array<number | 'ellipsis'> {
  const totalPages = Math.max(1, Math.floor(total))
  const cur = Math.min(Math.max(1, Math.floor(current)), totalPages)
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1)
  if (cur <= 3) return [1, 2, 3, 4, 'ellipsis', totalPages]
  if (cur >= totalPages - 2) {
    return [1, 'ellipsis', totalPages - 3, totalPages - 2, totalPages - 1, totalPages]
  }
  return [1, 'ellipsis', cur - 1, cur, cur + 1, 'ellipsis', totalPages]
}

/** Compact USD per 1M tokens, e.g. 0 → $0, 0.15 → $0.15, 15 → $15.00. */
export function formatPricePerMillion(value: number): string {
  if (!Number.isFinite(value)) return '—'
  if (value === 0) return '$0'
  if (value >= 0.1) return `$${value.toFixed(2)}`
  return `$${value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}`
}

/** "Free", "$0.15 / $0.60", or "—" when pricing is unavailable. */
export function formatPricing(p: ModelPricingState | null): string {
  if (!p) return '—'
  if (isFreePricing(p)) return 'Free'
  return `${formatPricePerMillion(p.inputPerMillion)} / ${formatPricePerMillion(p.outputPerMillion)}`
}
