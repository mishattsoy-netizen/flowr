/** Pure usage aggregation for Settings → Usage (no Node imports; safe in client components). */

export type UsageRange = 'today' | '7d' | '30d' | 'all'

export interface UsageRecord {
  /** Epoch ms when the turn finished. */
  at: number
  provider: string
  model: string
  modelLabel?: string
  promptTokens: number
  completionTokens: number
  /** Number of model calls in the turn (usage frames). */
  requests?: number
  durationMs?: number
  chatId?: string | null
}

export interface ProviderQuota {
  provider: 'openrouter'
  ok: boolean
  totalCredits?: number
  totalUsage?: number
  remaining?: number
  error?: string
}

export interface UsageBucket {
  label: string
  inTok: number
  outTok: number
}

export interface UsageModelRow {
  provider: string
  model: string
  label: string
  requests: number
  promptTokens: number
  completionTokens: number
}

export interface UsagePricing {
  inputPerMillion: number
  outputPerMillion: number
}

/** Estimated USD cost for a row at the given per-1M-token prices; null when pricing is unknown. */
export function estimateUsageCost(
  row: Pick<UsageModelRow, 'promptTokens' | 'completionTokens'>,
  pricing?: UsagePricing | null,
): number | null {
  if (!pricing) return null
  if (!Number.isFinite(pricing.inputPerMillion) || !Number.isFinite(pricing.outputPerMillion)) return null
  return (row.promptTokens / 1_000_000) * pricing.inputPerMillion + (row.completionTokens / 1_000_000) * pricing.outputPerMillion
}

export interface UsageSummary {
  buckets: UsageBucket[]
  totals: {
    tokensIn: number
    tokensOut: number
    requests: number
    models: number
  }
  models: UsageModelRow[]
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

function daySerial(d: Date): number {
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
}

function validRecord(r: UsageRecord): boolean {
  return (
    Number.isFinite(r.at) &&
    Number.isFinite(r.promptTokens) &&
    Number.isFinite(r.completionTokens) &&
    r.promptTokens >= 0 &&
    r.completionTokens >= 0
  )
}

export function summarizeUsage(
  records: readonly UsageRecord[],
  range: UsageRange,
  now = Date.now(),
): UsageSummary {
  const nowD = new Date(now)
  const today = startOfLocalDay(nowD)
  let startMs: number
  let bucketAt: (d: Date) => number
  let labels: string[]

  if (range === 'today') {
    startMs = today.getTime()
    labels = Array.from({ length: 12 }, (_, i) => `${String(i * 2).padStart(2, '0')}:00`)
    bucketAt = (d) => Math.floor(d.getHours() / 2)
  } else if (range === '7d') {
    const startD = new Date(today)
    startD.setDate(today.getDate() - 6)
    startMs = startD.getTime()
    const base = daySerial(today)
    labels = Array.from({ length: 7 }, (_, i) => WEEKDAYS[new Date(startD.getTime() + i * 86_400_000).getDay()])
    bucketAt = (d) => base - daySerial(d)
  } else if (range === '30d') {
    const startD = new Date(today)
    startD.setDate(today.getDate() - 29)
    startMs = startD.getTime()
    const base = daySerial(today)
    labels = Array.from({ length: 30 }, (_, i) => {
      const d = new Date(startD)
      d.setDate(startD.getDate() + i)
      return String(d.getDate())
    })
    bucketAt = (d) => base - daySerial(d)
  } else {
    // All: monthly buckets from the earliest stored turn (capped to the last 24 months).
    let earliest = now
    for (const r of records) if (validRecord(r) && r.at < earliest) earliest = r.at
    const e = new Date(earliest)
    const monthsDiff = (nowD.getFullYear() - e.getFullYear()) * 12 + (nowD.getMonth() - e.getMonth()) + 1
    const count = Math.max(1, Math.min(24, monthsDiff))
    const curMonth = nowD.getFullYear() * 12 + nowD.getMonth()
    const firstMonth = curMonth - (count - 1)
    const startD = new Date(Math.floor(firstMonth / 12), firstMonth % 12, 1)
    startMs = startD.getTime()
    labels = Array.from({ length: count }, (_, i) => {
      const m = firstMonth + i
      const month = ((m % 12) + 12) % 12
      const year = Math.floor(m / 12)
      const suffix = count > 12 ? ` '${String(year).slice(-2)}` : ''
      return `${MONTHS[month]}${suffix}`
    })
    bucketAt = (d) => curMonth - (d.getFullYear() * 12 + d.getMonth())
  }

  const buckets: UsageBucket[] = labels.map((label) => ({ label, inTok: 0, outTok: 0 }))
  const models = new Map<string, UsageModelRow>()
  let tokensIn = 0
  let tokensOut = 0
  let requests = 0

  for (const r of records) {
    if (!validRecord(r)) continue
    if (r.at < startMs || r.at > now) continue
    const d = new Date(r.at)
    const idx = bucketAt(d)
    if (idx >= 0 && idx < buckets.length) {
      buckets[idx].inTok += r.promptTokens
      buckets[idx].outTok += r.completionTokens
    }
    tokensIn += r.promptTokens
    tokensOut += r.completionTokens
    const reqs = Number.isFinite(r.requests) && (r.requests ?? 0) > 0 ? Math.floor(r.requests!) : 1
    requests += reqs
    const key = `${r.provider}:${r.model}:${r.modelLabel ?? ''}`
    const row = models.get(key) ?? {
      provider: r.provider,
      model: r.model,
      label: r.modelLabel || r.model,
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
    }
    row.requests += reqs
    row.promptTokens += r.promptTokens
    row.completionTokens += r.completionTokens
    models.set(key, row)
  }

  const modelRows = [...models.values()].sort(
    (a, b) => b.promptTokens + b.completionTokens - (a.promptTokens + a.completionTokens),
  )

  return {
    buckets,
    totals: { tokensIn, tokensOut, requests, models: modelRows.length },
    models: modelRows,
  }
}
