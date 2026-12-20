import { parseHTML } from 'linkedom'
import {
  BROWSER_UA,
  SEARCH_RETRY_DELAY_MS,
  SEARCH_TIMEOUT_MS,
  WebToolError,
  type FetchLike,
  type WebEnv,
  type WebSearchResponse,
  type WebSearchResult,
} from './types'

/**
 * Web search providers + fallback chain (task 5.7).
 * Order: configured backend → other providers whose key/url is set → ddgs last.
 * Each provider gets 20 s; 429/5xx is retried once before moving down the chain.
 */

export interface SearchProvider {
  name: string
  run(query: string, limit: number): Promise<WebSearchResult[]>
}

interface HttpCtx {
  fetchImpl: FetchLike
  timeoutMs: number
  retryDelayMs: number
}

export interface SearchOptions {
  limit: number
  preferred?: string
  searxngUrl?: string
  env?: WebEnv
  fetchImpl?: FetchLike
  timeoutMs?: number
  retryDelayMs?: number
}

const DEFAULT_FETCH: FetchLike = (input, init) => fetch(input, init)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function requestOnce(ctx: HttpCtx, url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ctx.timeoutMs)
  try {
    return await ctx.fetchImpl(url, { ...init, signal: ctrl.signal })
  } finally {
    clearTimeout(timer)
  }
}

/** One retry on 429/5xx, then hand the final response back. */
async function requestRetry(ctx: HttpCtx, url: string, init: RequestInit): Promise<Response> {
  let res = await requestOnce(ctx, url, init)
  if (res.status === 429 || res.status >= 500) {
    await sleep(ctx.retryDelayMs)
    res = await requestOnce(ctx, url, init)
  }
  return res
}

async function requestJson(ctx: HttpCtx, url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const res = await requestRetry(ctx, url, init)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const json = (await res.json()) as unknown
  if (!json || typeof json !== 'object') throw new Error('unexpected JSON response')
  return json as Record<string, unknown>
}

// ── DuckDuckGo (HTML + lite) ────────────────────────────────────────────────

function clean(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim()
}

/** Resolve DDG redirect links (//duckduckgo.com/l/?uddg=…) to the real URL. */
export function decodeDdgHref(href: string): string | null {
  try {
    let h = href.trim()
    if (!h) return null
    if (h.startsWith('//')) h = `https:${h}`
    const u = new URL(h, 'https://duckduckgo.com')
    const uddg = u.searchParams.get('uddg')
    if (uddg) {
      const target = decodeURIComponent(uddg)
      return /^https?:\/\//i.test(target) ? target : null
    }
    if (/(^|\.)duckduckgo\.com$/i.test(u.hostname)) return null // internal ddg link
    return /^https?:\/\//i.test(u.href) ? u.href : null
  } catch {
    return null
  }
}

export function parseDdgHtml(html: string): WebSearchResult[] {
  const { document } = parseHTML(html)
  const out: WebSearchResult[] = []
  for (const a of Array.from(document.querySelectorAll('a.result__a'))) {
    const title = clean(a.textContent)
    const url = decodeDdgHref(a.getAttribute('href') ?? '')
    if (!title || !url) continue
    const block = a.closest('.result') ?? a.parentElement
    const snippet = clean(block?.querySelector('.result__snippet')?.textContent)
    out.push({ title, url, snippet })
  }
  return out
}

export function parseDdgLiteHtml(html: string): WebSearchResult[] {
  const { document } = parseHTML(html)
  const out: WebSearchResult[] = []
  for (const a of Array.from(document.querySelectorAll('a.result-link'))) {
    const title = clean(a.textContent)
    const url = decodeDdgHref(a.getAttribute('href') ?? '')
    if (!title || !url) continue
    const row = a.closest('tr') ?? a.parentElement
    // DDG lite puts the link and the snippet in two consecutive rows
    const next = (row as { nextElementSibling?: unknown } | null)?.nextElementSibling as
      | { querySelector?: (sel: string) => { textContent?: string | null } | null }
      | null
      | undefined
    const sn = row?.querySelector('.result-snippet') ?? next?.querySelector?.('.result-snippet')
    const snippet = clean(sn?.textContent)
    out.push({ title, url, snippet })
  }
  return out
}

/** Decode Bing redirect links (bing.com/ck/a?...&u=a1<base64url>). */
export function decodeBingHref(href: string): string | null {
  try {
    const u = new URL(href.startsWith('//') ? `https:${href}` : href)
    if (!/(^|\.)bing\.com$/i.test(u.hostname) || !u.pathname.startsWith('/ck/')) {
      return /^https?:\/\//i.test(href) ? href : null
    }
    const raw = u.searchParams.get('u') ?? ''
    if (!raw.startsWith('a1')) return null
    const b = raw.slice(2).replace(/-/g, '+').replace(/_/g, '/')
    const decoded = Buffer.from(b, 'base64').toString('utf8')
    return /^https?:\/\//i.test(decoded) ? decoded : null
  } catch {
    return null
  }
}

/** Parse Bing organic results (li.b_algo). Used as a last-resort free fallback. */
export function parseBingHtml(html: string): WebSearchResult[] {
  const { document } = parseHTML(html)
  const out: WebSearchResult[] = []
  for (const li of Array.from(document.querySelectorAll('li.b_algo'))) {
    const a = li.querySelector('h2 a')
    const title = clean(a?.textContent)
    const url = decodeBingHref(a?.getAttribute('href') ?? '')
    if (!title || !url) continue
    const sn = li.querySelector('.b_caption p') ?? li.querySelector('p')
    out.push({ title, url, snippet: clean(sn?.textContent) })
  }
  return out
}

function ddgsProvider(ctx: HttpCtx): SearchProvider {
  const headers = {
    'content-type': 'application/x-www-form-urlencoded',
    'user-agent': BROWSER_UA,
    accept: 'text/html,application/xhtml+xml',
    'accept-language': 'en-US,en;q=0.8',
  }
  const post = async (endpoint: string, query: string): Promise<string> => {
    const res = await requestRetry(ctx, endpoint, { method: 'POST', headers, body: new URLSearchParams({ q: query }).toString() })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.text()
  }
  const get = async (endpoint: string): Promise<string> => {
    const res = await requestRetry(ctx, endpoint, {
      method: 'GET',
      headers: { 'user-agent': BROWSER_UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.8' },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.text()
  }
  return {
    name: 'ddgs',
    async run(query) {
      const errors: string[] = []
      let reachable = false
      // 1. DuckDuckGo HTML (POST) — blocked with 403 for some runtimes (e.g. Node fetch TLS fingerprint).
      try {
        const html = await post('https://html.duckduckgo.com/html/', query)
        reachable = true
        const results = parseDdgHtml(html)
        if (results.length) return results
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e))
      }
      // 2. DuckDuckGo lite via GET (often allowed when POST is blocked).
      try {
        const liteHtml = await get(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`)
        reachable = true
        const results = parseDdgLiteHtml(liteHtml)
        if (results.length) return results
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e))
      }
      // 3. Bing organic results (free HTML fallback).
      try {
        const bingHtml = await get(`https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=en&cc=us`)
        reachable = true
        const results = parseBingHtml(bingHtml)
        if (results.length) return results
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e))
      }
      if (reachable) return []
      const uniq = [...new Set(errors)].filter(Boolean)
      throw new Error(uniq.length ? uniq.join('; ') : 'network error')
    },
  }
}

// ── keyed providers ─────────────────────────────────────────────────────────

function asRecords(v: unknown): Array<Record<string, unknown>> {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Array<Record<string, unknown>>) : []
}

function strOf(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function braveProvider(ctx: HttpCtx, key: string): SearchProvider {
  return {
    name: 'brave',
    async run(query, limit) {
      const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${limit}`
      const json = await requestJson(ctx, url, {
        method: 'GET',
        headers: { Accept: 'application/json', 'X-Subscription-Token': key },
      })
      const web = (json.web ?? {}) as Record<string, unknown>
      return asRecords(web.results)
        .map((r) => ({ title: strOf(r.title), url: strOf(r.url), snippet: clean(strOf(r.description)) }))
        .filter((r) => r.url)
    },
  }
}

function exaProvider(ctx: HttpCtx, key: string): SearchProvider {
  return {
    name: 'exa',
    async run(query, limit) {
      const json = await requestJson(ctx, 'https://api.exa.ai/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key },
        body: JSON.stringify({ query, numResults: limit }),
      })
      return asRecords(json.results)
        .map((r) => ({
          title: strOf(r.title) || strOf(r.url),
          url: strOf(r.url),
          snippet: clean(strOf(r.text) || strOf((Array.isArray(r.highlights) ? r.highlights[0] : '') as string)).slice(0, 400),
        }))
        .filter((r) => r.url)
    },
  }
}

function tavilyProvider(ctx: HttpCtx, key: string): SearchProvider {
  return {
    name: 'tavily',
    async run(query, limit) {
      const json = await requestJson(ctx, 'https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ api_key: key, query, max_results: limit }),
      })
      return asRecords(json.results)
        .map((r) => ({ title: strOf(r.title), url: strOf(r.url), snippet: clean(strOf(r.content)) }))
        .filter((r) => r.url)
    },
  }
}

function firecrawlProvider(ctx: HttpCtx, key: string): SearchProvider {
  return {
    name: 'firecrawl',
    async run(query, limit) {
      const json = await requestJson(ctx, 'https://api.firecrawl.dev/v1/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ query, limit }),
      })
      const data = Array.isArray(json.data) ? json.data : ((json.data as Record<string, unknown> | undefined)?.web ?? [])
      return asRecords(data)
        .map((r) => ({ title: strOf(r.title), url: strOf(r.url), snippet: clean(strOf(r.description)) }))
        .filter((r) => r.url)
    },
  }
}

function searxngProvider(ctx: HttpCtx, baseUrl: string): SearchProvider {
  return {
    name: 'searxng',
    async run(query) {
      const base = baseUrl.replace(/\/+$/, '')
      const url = `${base}/search?q=${encodeURIComponent(query)}&format=json`
      const json = await requestJson(ctx, url, { method: 'GET', headers: { Accept: 'application/json' } })
      return asRecords(json.results)
        .map((r) => ({ title: strOf(r.title), url: strOf(r.url), snippet: clean(strOf(r.content)) }))
        .filter((r) => r.url)
    },
  }
}

// ── chain ───────────────────────────────────────────────────────────────────

/** Build the ordered provider chain for the given configuration/env. */
export function buildSearchChain(opts: Omit<SearchOptions, 'limit' | 'fetchImpl' | 'timeoutMs' | 'retryDelayMs'> & { ctx: HttpCtx }): SearchProvider[] {
  const env = opts.env ?? {}
  const built: SearchProvider[] = []
  const push = (p: SearchProvider | null) => {
    if (p && !built.some((b) => b.name === p.name)) built.push(p)
  }
  const byName = (name: string): SearchProvider | null => {
    switch (name) {
      case 'brave':
        return env.BRAVE_SEARCH_API_KEY ? braveProvider(opts.ctx, env.BRAVE_SEARCH_API_KEY) : null
      case 'exa':
        return env.EXA_API_KEY ? exaProvider(opts.ctx, env.EXA_API_KEY) : null
      case 'tavily':
        return env.TAVILY_API_KEY ? tavilyProvider(opts.ctx, env.TAVILY_API_KEY) : null
      case 'firecrawl':
        return env.FIRECRAWL_API_KEY ? firecrawlProvider(opts.ctx, env.FIRECRAWL_API_KEY) : null
      case 'searxng':
        return opts.searxngUrl ? searxngProvider(opts.ctx, opts.searxngUrl) : null
      case 'ddgs':
      case 'duckduckgo':
        return ddgsProvider(opts.ctx)
      default:
        return null
    }
  }

  const preferred = (opts.preferred ?? '').trim().toLowerCase()
  if (preferred) push(byName(preferred))
  for (const name of ['brave', 'exa', 'tavily', 'firecrawl', 'searxng']) push(byName(name))
  push(ddgsProvider(opts.ctx))
  return built
}

export async function webSearch(query: string, opts: SearchOptions): Promise<WebSearchResponse> {
  const q = query.trim()
  if (!q) throw new WebToolError('query is required.', 'bad_input')
  const ctx: HttpCtx = {
    fetchImpl: opts.fetchImpl ?? DEFAULT_FETCH,
    timeoutMs: opts.timeoutMs ?? SEARCH_TIMEOUT_MS,
    retryDelayMs: opts.retryDelayMs ?? SEARCH_RETRY_DELAY_MS,
  }
  const chain = buildSearchChain({ preferred: opts.preferred, searxngUrl: opts.searxngUrl, env: opts.env, ctx })
  const errors: string[] = []
  for (const provider of chain) {
    try {
      const results = (await provider.run(q, opts.limit)).slice(0, opts.limit)
      return { results, provider: provider.name }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      errors.push(`${provider.name}: ${msg}`)
    }
  }
  throw new WebToolError(`All search providers failed — ${errors.join('; ')}`, 'no_providers')
}
