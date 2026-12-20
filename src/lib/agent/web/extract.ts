import { parseHTML } from 'linkedom'
import { Readability } from '@mozilla/readability'
import TurndownService from 'turndown'
import {
  EXTRACT_TIMEOUT_MS,
  MAX_FULL_TEXT_CHARS,
  MIN_RENDERER_CHARS,
  WEB_UA,
  WebToolError,
  type ExtractResult,
  type FetchLike,
  type WebEnv,
} from './types'
import type { WebCache } from './cache'

/**
 * Page extraction (task 5.7).
 * `local`: fetch → linkedom parse → Readability → turndown → markdown.
 * Pages with almost no readable text are flagged as needing a renderer.
 * Optional firecrawl / tavily backends run first when configured with a key;
 * any failure there falls back to local.
 */

const DEFAULT_FETCH: FetchLike = (input, init) => fetch(input, init)

// ── SSRF guard ──────────────────────────────────────────────────────────────

export function isPrivateHost(hostnameRaw: string): boolean {
  const h = hostnameRaw.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!h) return true
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true
  if (h === '::1' || h === '0:0:0:0:0:0:0:1') return true
  if (h.startsWith('::ffff:')) return isPrivateHost(h.slice('::ffff:'.length))
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4) {
    const a = Number(v4[1])
    const b = Number(v4[2])
    if (a === 0 || a === 127 || a === 10) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 169 && b === 254) return true
    return false
  }
  if (h.includes(':')) {
    if (/^f[cd][0-9a-f]{2}:/.test(h)) return true // fc00::/7 unique local
    if (/^fe[89ab][0-9a-f]:/.test(h)) return true // fe80::/10 link local
  }
  return false
}

/** Validate + normalise a URL for fetching. Throws WebToolError on bad/private URLs. */
export function validatePublicUrl(input: string, allowPrivate = false): string {
  let u: URL
  try {
    u = new URL(input.trim())
  } catch {
    throw new WebToolError(`Not a valid URL: "${input}"`, 'bad_input')
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new WebToolError(`Only http(s) URLs can be fetched (got ${u.protocol.replace(':', '')})`, 'bad_input')
  }
  if (!allowPrivate && isPrivateHost(u.hostname)) {
    throw new WebToolError(`Refusing to fetch private/loopback address ${u.hostname}.`, 'private_url')
  }
  return u.href
}

// ── HTML → markdown ─────────────────────────────────────────────────────────

const STRIP_SELECTORS = ['script', 'style', 'noscript', 'template', 'nav', 'header', 'footer', 'aside', 'form']

function newTurndown(): TurndownService {
  const td = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
    strongDelimiter: '**',
    linkStyle: 'inlined',
  })
  td.remove(['script', 'style', 'noscript'])
  return td
}

export interface Article {
  title: string
  markdown: string
  /** Readable text length (whitespace-collapsed), used to detect JS-only pages. */
  textLength: number
}

/** Readability + turndown with a cleaned-body fallback. */
export function htmlToArticle(html: string): Article {
  const td = newTurndown()
  const dom = parseHTML(html)
  const docTitle = (dom.document.querySelector('title')?.textContent ?? '').trim()
  let title = docTitle
  let markdown = ''
  let textLength = 0

  try {
    const doc = parseHTML(html).document as unknown as Document
    const article = new Readability(doc, { charThreshold: 50 }).parse()
    if (article && article.content) {
      if (article.title?.trim()) title = article.title.trim()
      markdown = td.turndown(article.content).trim()
      textLength = (article.textContent ?? '').replace(/\s+/g, ' ').trim().length
    }
  } catch {
    // fall through to the body fallback
  }

  if (textLength < MIN_RENDERER_CHARS) {
    try {
      const body = dom.document.body
      if (body) {
        for (const sel of STRIP_SELECTORS) {
          for (const el of Array.from(body.querySelectorAll(sel))) el.remove()
        }
        const altLen = (body.textContent ?? '').replace(/\s+/g, ' ').trim().length
        if (altLen > textLength) {
          markdown = td.turndown(body.innerHTML ?? '').trim()
          textLength = altLen
        }
      }
    } catch {
      // keep whatever Readability produced
    }
  }

  return { title: title || 'Untitled page', markdown, textLength }
}

// ── fetching ────────────────────────────────────────────────────────────────

async function fetchWithTimeout(fetchImpl: FetchLike, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetchImpl(url, { ...init, signal: ctrl.signal })
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      throw new WebToolError(`Fetching ${url} timed out after ${Math.round(timeoutMs / 1000)}s.`, 'fetch_failed')
    }
    if (e instanceof WebToolError) throw e
    throw new WebToolError(`Could not fetch ${url}: ${e instanceof Error ? e.message : String(e)}`, 'fetch_failed')
  } finally {
    clearTimeout(timer)
  }
}

function contentTypeOf(res: Response): string {
  return (res.headers.get('content-type') ?? '').toLowerCase()
}

async function localExtract(url: string, fetchImpl: FetchLike, timeoutMs: number): Promise<ExtractResult> {
  const res = await fetchWithTimeout(
    fetchImpl,
    url,
    {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'user-agent': WEB_UA,
        accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        'accept-language': 'en-US,en;q=0.8',
      },
    },
    timeoutMs,
  )
  if (!res.ok) throw new WebToolError(`HTTP ${res.status} ${res.statusText || ''}`.trim() + ` from ${new URL(url).hostname}`, 'http_error')
  const finalUrl = res.url || url
  const ctype = contentTypeOf(res)
  const RAW_ALLOWED = ['text/html', 'application/xhtml+xml', 'text/plain']
  if (ctype && !RAW_ALLOWED.some((t) => ctype.includes(t))) {
    throw new WebToolError(`Unsupported content type "${ctype.split(';')[0].trim()}" — web_extract reads HTML/text pages only.`, 'unsupported')
  }
  const raw = await res.text()

  if (ctype.includes('text/plain')) {
    const markdown = raw.slice(0, MAX_FULL_TEXT_CHARS).trim()
    if (markdown.length < MIN_RENDERER_CHARS) {
      throw new WebToolError('Page has (almost) no text. The page probably needs a renderer.', 'needs_renderer')
    }
    return { url, finalUrl, title: new URL(finalUrl).hostname, markdown, provider: 'local', cached: false }
  }

  const article = htmlToArticle(raw)
  if (article.textLength < MIN_RENDERER_CHARS || !article.markdown.trim()) {
    throw new WebToolError(
      `Page appears to need a renderer (only ${article.textLength} characters of readable text). It is probably built with JavaScript — try another source.`,
      'needs_renderer',
    )
  }
  return {
    url,
    finalUrl,
    title: article.title,
    markdown: article.markdown.slice(0, MAX_FULL_TEXT_CHARS),
    provider: 'local',
    cached: false,
  }
}

async function postJson(fetchImpl: FetchLike, url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<Record<string, unknown>> {
  const res = await fetchWithTimeout(
    fetchImpl,
    url,
    { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) },
    timeoutMs,
  )
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const json = (await res.json()) as unknown
  if (!json || typeof json !== 'object') throw new Error('unexpected JSON response')
  return json as Record<string, unknown>
}

async function firecrawlExtract(url: string, key: string, fetchImpl: FetchLike, timeoutMs: number): Promise<ExtractResult> {
  const json = await postJson(fetchImpl, 'https://api.firecrawl.dev/v1/scrape', { Authorization: `Bearer ${key}` }, { url, formats: ['markdown'] }, timeoutMs)
  const data = (json.data ?? {}) as Record<string, unknown>
  const markdown = typeof data.markdown === 'string' ? data.markdown : ''
  if (!markdown.trim()) throw new Error('firecrawl returned no markdown')
  const meta = (data.metadata ?? {}) as Record<string, unknown>
  return {
    url,
    finalUrl: typeof meta.sourceURL === 'string' ? meta.sourceURL : url,
    title: typeof meta.title === 'string' && meta.title.trim() ? meta.title.trim() : new URL(url).hostname,
    markdown: markdown.slice(0, MAX_FULL_TEXT_CHARS),
    provider: 'firecrawl',
    cached: false,
  }
}

async function tavilyExtract(url: string, key: string, fetchImpl: FetchLike, timeoutMs: number): Promise<ExtractResult> {
  const json = await postJson(fetchImpl, 'https://api.tavily.com/extract', { Authorization: `Bearer ${key}` }, { api_key: key, urls: [url] }, timeoutMs)
  const first = Array.isArray(json.results) ? (json.results[0] as Record<string, unknown> | undefined) : undefined
  const markdown = typeof first?.raw_content === 'string' ? first.raw_content : ''
  if (!markdown.trim()) throw new Error('tavily returned no content')
  return {
    url,
    finalUrl: url,
    title: new URL(url).hostname,
    markdown: markdown.slice(0, MAX_FULL_TEXT_CHARS),
    provider: 'tavily',
    cached: false,
  }
}

/**
 * Free reader fallback (r.jina.ai): renders JavaScript-heavy pages / social sites
 * server-side and returns clean markdown. Used only for public URLs and only when
 * no custom fetchImplementation is injected (tests stay deterministic/offline).
 */
async function jinaReaderExtract(url: string, timeoutMs: number): Promise<ExtractResult> {
  const res = await fetchWithTimeout(
    DEFAULT_FETCH,
    `https://r.jina.ai/${url}`,
    { method: 'GET', redirect: 'follow', headers: { accept: 'text/plain', 'user-agent': WEB_UA } },
    Math.min(45_000, timeoutMs + 15_000),
  )
  if (!res.ok) throw new WebToolError(`Reader fallback failed (HTTP ${res.status}).`, 'needs_renderer')
  const raw = (await res.text()).trim()
  const marker = 'Markdown Content:'
  const idx = raw.indexOf(marker)
  const head = (idx >= 0 ? raw.slice(0, idx) : raw).trim()
  const markdown = (idx >= 0 ? raw.slice(idx + marker.length) : raw).trim().slice(0, MAX_FULL_TEXT_CHARS)
  if (markdown.length < MIN_RENDERER_CHARS) throw new WebToolError('Reader fallback returned too little text.', 'needs_renderer')
  const tm = /^Title:\s*(.+)$/m.exec(head)
  const title = tm?.[1]?.trim() || new URL(url).hostname
  return { url, finalUrl: url, title, markdown, provider: 'jina-reader', cached: false }
}

export interface ExtractOptions {
  fetchImpl?: FetchLike
  timeoutMs?: number
  allowPrivateUrls?: boolean
  extractBackend?: string
  env?: WebEnv
  cache?: WebCache
}

/**
 * Extract a page as markdown. Order: configured remote backend (when keyed)
 * → local. Successful results are cached (never failures); identical in-flight
 * requests share one fetch.
 */
export async function extractUrl(urlInput: string, opts: ExtractOptions = {}): Promise<ExtractResult> {
  const allowPrivate = opts.allowPrivateUrls === true
  const url = validatePublicUrl(urlInput, allowPrivate)
  const cache = opts.cache
  const fetchImpl = opts.fetchImpl ?? DEFAULT_FETCH
  const timeoutMs = opts.timeoutMs ?? EXTRACT_TIMEOUT_MS
  const env = opts.env ?? {}

  if (cache?.enabled) {
    const hit = await cache.extractGet(url)
    if (hit) {
      return { url, finalUrl: hit.finalUrl, title: hit.title, markdown: hit.markdown, provider: hit.provider, cached: true }
    }
  }

  const run = async (): Promise<ExtractResult> => {
    const backend = (opts.extractBackend ?? 'local').trim().toLowerCase()
    const remote =
      backend === 'firecrawl' && env.FIRECRAWL_API_KEY
        ? () => firecrawlExtract(url, env.FIRECRAWL_API_KEY!, fetchImpl, timeoutMs)
        : backend === 'tavily' && env.TAVILY_API_KEY
          ? () => tavilyExtract(url, env.TAVILY_API_KEY!, fetchImpl, timeoutMs)
          : null
    if (remote) {
      try {
        const result = await remote()
        if (cache?.enabled && !allowPrivate) await cache.extractSet(url, { finalUrl: result.finalUrl, title: result.title, markdown: result.markdown, provider: result.provider })
        return result
      } catch {
        // remote extractor failed → fall through to local
      }
    }
    let result: ExtractResult
    try {
      result = await localExtract(url, fetchImpl, timeoutMs)
    } catch (err) {
      // JS-heavy / blocked / unfetchable public pages → reader fallback (skipped when tests inject fetchImpl
      // or for private URLs, which must never be sent to a third party).
      const noInjectedFetch = opts.fetchImpl == null
      const code = err instanceof WebToolError ? err.code : 'fetch_failed'
      const retriable = code === 'needs_renderer' || code === 'http_error' || code === 'unsupported' || code === 'fetch_failed'
      if (noInjectedFetch && !allowPrivate && retriable) {
        try {
          result = await jinaReaderExtract(url, timeoutMs)
        } catch {
          throw err
        }
      } else {
        throw err
      }
    }
    if (cache?.enabled && !allowPrivate) await cache.extractSet(url, { finalUrl: result.finalUrl, title: result.title, markdown: result.markdown, provider: result.provider })
    return result
  }

  return cache ? cache.coalesce('extract', url, run) : run()
}
