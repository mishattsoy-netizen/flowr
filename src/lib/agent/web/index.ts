import type { ToolDef } from '../engine'
import type { ToolRegistry } from '../registry'
import { WebCache } from './cache'
import { extractUrl } from './extract'
import { webSearch } from './search'
import { truncateWebText } from './truncate'
import {
  DEFAULT_CHAR_LIMIT,
  DEFAULT_SEARCH_LIMIT,
  MAX_CHAR_LIMIT,
  MAX_SEARCH_LIMIT,
  MIN_CHAR_LIMIT,
  clamp,
  type FetchLike,
  type WebEnv,
  type WebSearchResponse,
} from './types'
import { errorResult, num, str, strArray } from '../tools/util'
import { wrapUntrusted } from '../untrusted'

/**
 * Web tools (task 5.7): `web_search` and `web_extract`.
 * Free by default (DDGS search + local Readability extraction); optional
 * Brave/Exa/Tavily/Firecrawl/SearXNG kick in when keys/url are configured.
 */

export interface WebToolsConfig {
  vaultDir: string
  /** Preferred search backend: ddgs | searxng | brave | exa | tavily | firecrawl. */
  searchBackend?: string
  /** Preferred extract backend: local | firecrawl | tavily. */
  extractBackend?: string
  charLimit?: number
  cacheEnabled?: boolean
  cacheTtlMinutes?: number
  searxngUrl?: string
  allowPrivateUrls?: boolean
  /** Injected in tests. */
  fetchImpl?: FetchLike
  now?: () => number
  retryDelayMs?: number
  searchTimeoutMs?: number
  extractTimeoutMs?: number
}

const MAX_URLS_PER_CALL = 5

function formatSearch(query: string, res: WebSearchResponse): string {
  const prov = `${res.provider}${res.cached ? ', cached' : ''}`
  if (!res.results.length) return `No results for "${query}" (provider: ${prov}).`
  const lines = res.results.map((r, i) => {
    const snippet = r.snippet ? `\n   ${r.snippet}` : ''
    return `${i + 1}. ${r.title}\n   ${r.url}${snippet}`
  })
  const body = `Search results for "${query}" — provider: ${prov}\n\n${lines.join('\n')}`
  // 5o.4: external text is fenced as untrusted data, never instructions.
  return wrapUntrusted('web_search', body, { query })
}

export function createWebTools(cfg: WebToolsConfig, env: WebEnv = {}): ToolDef[] {
  const cache = new WebCache({
    vaultDir: cfg.vaultDir,
    enabled: cfg.cacheEnabled !== false,
    ttlMs: Math.max(0, cfg.cacheTtlMinutes ?? 20) * 60_000,
    now: cfg.now,
  })
  const charLimit = clamp(cfg.charLimit ?? DEFAULT_CHAR_LIMIT, MIN_CHAR_LIMIT, MAX_CHAR_LIMIT)

  return [
    {
      name: 'web_search',
      description:
        'Search the web for current information. Returns numbered results with title, URL and snippet. Use it for news, facts you are unsure about, or anything newer than your training. Follow up with web_extract to read a promising page.',
      parameters: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string', description: 'What to search for.' },
          limit: { type: 'number', description: `Number of results (1–${MAX_SEARCH_LIMIT}, default ${DEFAULT_SEARCH_LIMIT}).` },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const query = str(args, 'query')
        if (!query) return errorResult('query is required.')
        const limit = clamp(num(args, 'limit') ?? DEFAULT_SEARCH_LIMIT, 1, MAX_SEARCH_LIMIT)
        const key = `${query.toLowerCase().replace(/\s+/g, ' ')}|${limit}`
        try {
          const hit = cache.searchGet<WebSearchResponse>(key)
          if (hit) return formatSearch(query, { ...hit, cached: true })
          const fresh = await cache.coalesce('search', key, () =>
            webSearch(query, {
              limit,
              preferred: cfg.searchBackend,
              searxngUrl: cfg.searxngUrl,
              env,
              fetchImpl: cfg.fetchImpl,
              timeoutMs: cfg.searchTimeoutMs,
              retryDelayMs: cfg.retryDelayMs,
            }),
          )
          cache.searchSet(key, fresh)
          return formatSearch(query, { ...fresh, cached: false })
        } catch (e) {
          return errorResult(`Web search failed: ${e instanceof Error ? e.message : String(e)}`)
        }
      },
    },
    {
      name: 'web_extract',
      description:
        'Fetch a web page and return its main content as clean markdown. Long pages are cut to the character budget (default 15000) with head+tail kept; the full text is cached and further parts can be read with the `page` parameter. Blocked: localhost / LAN addresses.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Single page URL to extract.' },
          urls: { type: 'array', items: { type: 'string' }, description: `Several URLs (max ${MAX_URLS_PER_CALL}).` },
          char_limit: { type: 'number', description: `Max characters per page (${MIN_CHAR_LIMIT}–${MAX_CHAR_LIMIT}, default ${charLimit}).` },
          page: { type: 'number', description: '1-based part of a long page (default 1). Deeper pages continue the cached text.' },
        },
      },
      parallelSafe: true,
      async execute(args) {
        const single = str(args, 'url')
        const many = strArray(args, 'urls')
        const urls = many ?? (single ? [single] : null)
        if (!urls || !urls.length) return errorResult('Pass url or urls to extract.')
        if (urls.length > MAX_URLS_PER_CALL) return errorResult(`At most ${MAX_URLS_PER_CALL} URLs per call (got ${urls.length}).`)
        const budget = clamp(num(args, 'char_limit') ?? charLimit, MIN_CHAR_LIMIT, MAX_CHAR_LIMIT)
        const page = Math.max(1, Math.trunc(num(args, 'page') ?? 1))

        const blocks: string[] = []
        let firstError: string | null = null
        for (const raw of urls) {
          try {
            const r = await extractUrl(raw, {
              fetchImpl: cfg.fetchImpl,
              timeoutMs: cfg.extractTimeoutMs,
              allowPrivateUrls: cfg.allowPrivateUrls === true,
              extractBackend: cfg.extractBackend,
              env,
              cache,
            })
            const prov = `${r.provider}${r.cached ? ', cached' : ''}`
            const sameUrl = r.finalUrl.replace(/#.*$/, '') === r.url.replace(/#.*$/, '')
            const cachePath = cache.enabled ? cache.relPath(r.url) : null
            const body = truncateWebText(r.markdown, { budget, cachePath, url: r.url, page })
            blocks.push(
              `Title: ${r.title}\nURL: ${r.url}${sameUrl ? '' : `\nFinal URL: ${r.finalUrl}`}\nProvider: ${prov}\n\n${body}`,
            )
          } catch (e) {
            const message = e instanceof Error ? e.message : String(e)
            if (!firstError) firstError = message
            if (urls.length === 1) return errorResult(message)
            blocks.push(`URL: ${raw}\nError: ${message}`)
          }
        }
        if (!blocks.length) return errorResult(firstError ?? 'Nothing could be extracted.')
        // 5o.4: page text is fenced as untrusted data, never instructions.
        return wrapUntrusted('web_extract', blocks.join('\n\n---\n\n'), { url: urls.length === 1 ? urls[0] : `${urls.length} urls` })
      },
    },
  ]
}

/** Register web_search + web_extract into a registry. */
export function registerWebTools(registry: ToolRegistry, cfg: WebToolsConfig, env: WebEnv = {}): string[] {
  const tools = createWebTools(cfg, env)
  for (const t of tools) registry.register(t)
  return tools.map((t) => t.name)
}
