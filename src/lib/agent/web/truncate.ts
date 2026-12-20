/**
 * Hermes-style web text budget (task 5.7):
 *  - full text ≤ budget → returned whole;
 *  - otherwise page 1 shows 75% head + 25% tail, cut on line boundaries, plus a
 *    footer that names the cache file and how to read the next part;
 *  - page ≥ 2 continues sequentially right after the head, in budget-sized chunks.
 */

const SEP = '\n\n…\n\n'
const MIN_BUDGET = 200

function cutHead(text: string, max: number): string {
  if (text.length <= max) return text
  const window = text.slice(0, max)
  const nl = window.lastIndexOf('\n')
  return nl > max * 0.5 ? window.slice(0, nl) : window
}

function cutTail(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.length - max
  const nl = text.indexOf('\n', cut)
  const limit = cut + Math.max(120, Math.floor(max * 0.25))
  const start = nl !== -1 && nl < limit ? nl + 1 : cut
  return text.slice(start)
}

function cutChunk(text: string, start: number, max: number): string {
  const window = text.slice(start, start + max)
  if (window.length < max) return window
  const nl = window.lastIndexOf('\n')
  return nl > max * 0.5 ? window.slice(0, nl) : window
}

export interface TruncateOptions {
  /** Max characters of page content (footer is added on top). */
  budget: number
  /** Vault-relative path of the cached full text, mentioned in the footer. */
  cachePath?: string | null
  /** URL used in the "read the next part" hint. */
  url?: string
  /** 1-based page; 1 = overview (head+tail), 2+ = sequential chunks after the head. */
  page?: number
}

export interface TruncateInfo {
  page: number
  totalPages: number
  headChars: number
}

/** Head length for a budget (exported so callers/tests can reason about pages). */
export function headBudget(budget: number): number {
  const b = Math.max(MIN_BUDGET, Math.trunc(budget))
  return Math.floor((b - SEP.length) * 0.75)
}

export function truncateWebText(full: string, opts: TruncateOptions): string {
  const budget = Math.max(MIN_BUDGET, Math.trunc(opts.budget))
  const page = Math.max(1, Math.trunc(opts.page ?? 1))
  const L = full.length
  if (L <= budget && page === 1) return full

  const headLen = Math.min(L, cutHead(full, headBudget(budget)).length)
  const remaining = L - headLen
  const pagesAfter = remaining > 0 ? Math.ceil(remaining / budget) : 0
  const totalPages = 1 + pagesAfter
  const cacheNote = opts.cachePath ? ` Full text saved at ${opts.cachePath}.` : ''
  const callHint = (p: number) =>
    opts.url ? `web_extract({"url": ${JSON.stringify(opts.url)}, "page": ${p}})` : `web_extract(page: ${p})`

  if (page > totalPages) {
    return `[No more content: page ${page} is past the end (${totalPages} page${totalPages === 1 ? '' : 's'} total).]`
  }

  if (page === 1) {
    const tailBudget = budget - SEP.length - headLen
    const head = full.slice(0, headLen)
    const tail = cutTail(full.slice(headLen), tailBudget)
    const footer = `\n\n[Truncated: showing the first ${head.length} and last ${tail.length} characters of ${L} (page 1 of ${totalPages}).${cacheNote} Read the next part with ${callHint(2)}.]`
    return `${head}${SEP}${tail}${footer}`
  }

  const start = headLen + (page - 2) * budget
  const chunk = cutChunk(full, start, budget)
  const end = Math.min(L, start + chunk.length)
  const more = page < totalPages ? ` Read the next part with ${callHint(page + 1)}.` : ' This is the last part.'
  const footer = `\n\n[Page ${page} of ${totalPages}: characters ${start + 1}–${end} of ${L}.${cacheNote}${more}]`
  return `${chunk}${footer}`
}
