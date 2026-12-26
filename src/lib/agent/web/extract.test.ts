import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { extractUrl, htmlToArticle, isPrivateHost, validatePublicUrl } from './extract'
import { WebCache } from './cache'
import { headBudget, truncateWebText } from './truncate'
import { createWebTools, registerWebTools } from './index'
import type { FetchLike } from './types'
import { ToolRegistry } from '../registry'
import { ARTICLE_HTML, JS_ONLY_HTML, longText, htmlResponse, jsonResponse, makeFetch } from './fixtures'

const URL_A = 'https://example.com/deep-work'

// ── SSRF guard ──────────────────────────────────────────────────────────────

describe('SSRF guard', () => {
  it('flags loopback, private, link-local and local names', () => {
    for (const host of [
      'localhost',
      'app.localhost',
      'printer.local',
      'box.internal',
      '127.0.0.1',
      '127.5.5.5',
      '10.0.0.8',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '0.0.0.0',
      '::1',
      '[::1]',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      '::ffff:127.0.0.1',
    ]) {
      expect(isPrivateHost(host), host).toBe(true)
    }
  })

  it('allows public hosts', () => {
    for (const host of ['example.com', '172.32.0.1', '8.8.8.8', '1.1.1.1', 'sub.example.org']) {
      expect(isPrivateHost(host), host).toBe(false)
    }
  })

  it('validatePublicUrl accepts http(s) only and blocks private unless allowed', () => {
    expect(validatePublicUrl('https://example.com/a')).toBe('https://example.com/a')
    expect(() => validatePublicUrl('file:///etc/passwd')).toThrowError(/http/i)
    expect(() => validatePublicUrl('ftp://example.com/x')).toThrowError(/http/i)
    expect(() => validatePublicUrl('not a url')).toThrowError(/valid URL/i)
    expect(() => validatePublicUrl('http://127.0.0.1:3000/api')).toThrowError(/private/i)
    expect(validatePublicUrl('http://127.0.0.1:3000/api', true)).toBe('http://127.0.0.1:3000/api')
  })

  it('extractUrl refuses private URLs before any fetch happens', async () => {
    const spy = vi.fn()
    const fetchImpl = spy as unknown as FetchLike
    await expect(extractUrl('http://192.168.0.10/secret', { fetchImpl })).rejects.toMatchObject({ code: 'private_url' })
    await expect(extractUrl('http://localhost:3200/app', { fetchImpl })).rejects.toMatchObject({ code: 'private_url' })
    expect(spy).not.toHaveBeenCalled()
  })
})

// ── HTML → markdown ─────────────────────────────────────────────────────────

describe('htmlToArticle', () => {
  it('extracts the article text as markdown and drops navigation/footer', () => {
    const a = htmlToArticle(ARTICLE_HTML)
    expect(a.title).toContain('Deep Work and Focus')
    expect(a.textLength).toBeGreaterThan(400)
    expect(a.markdown).toContain('Deep work is the ability to focus without distraction')
    expect(a.markdown).toContain('## Why it matters')
    expect(a.markdown).toMatch(/[-*]\s+Plan the session before you start/)
    expect(a.markdown).toMatch(/\[the original study\]\(https:\/\/example\.com\/ref\)/)
    expect(a.markdown).not.toContain('Login')
    expect(a.markdown).not.toContain('Privacy policy')
    expect(a.markdown).not.toContain('Copyright Example Blog')
  })

  it('reports a JS-only shell as almost empty', () => {
    const a = htmlToArticle(JS_ONLY_HTML)
    expect(a.textLength).toBeLessThan(200)
  })
})

// ── extractUrl ──────────────────────────────────────────────────────────────

describe('extractUrl — local provider', () => {
  it('fetches a page, converts it and reports metadata', async () => {
    const { fetchImpl, calls } = makeFetch(() => htmlResponse(ARTICLE_HTML))
    const res = await extractUrl(URL_A, { fetchImpl })
    expect(res).toMatchObject({ url: URL_A, finalUrl: URL_A, provider: 'local', cached: false })
    expect(res.title).toContain('Deep Work and Focus')
    expect(res.markdown).toContain('Deep work is the ability to focus')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(URL_A)
    expect(calls[0].init?.method).toBe('GET')
    expect(calls[0].init?.redirect).toBe('follow')
    expect((calls[0].init?.headers as Record<string, string>)['user-agent']).toBe('Flowr/0.1 (+https://github.com/mishattsoy-netizen/flowr)')
  })

  it('flags JS-only pages as needing a renderer', async () => {
    const { fetchImpl } = makeFetch(() => htmlResponse(JS_ONLY_HTML))
    await expect(extractUrl(URL_A, { fetchImpl })).rejects.toMatchObject({ code: 'needs_renderer' })
    await expect(extractUrl(URL_A, { fetchImpl })).rejects.toThrowError(/needs? a renderer/)
  })

  it('maps HTTP errors and unsupported content types', async () => {
    const notFound = makeFetch(() => new Response('nope', { status: 404, statusText: 'Not Found' }))
    await expect(extractUrl(URL_A, { fetchImpl: notFound.fetchImpl })).rejects.toMatchObject({
      code: 'http_error',
    })
    await expect(extractUrl(URL_A, { fetchImpl: notFound.fetchImpl })).rejects.toThrowError(/HTTP 404/)

    const pdf = makeFetch(() => new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }))
    await expect(extractUrl(URL_A, { fetchImpl: pdf.fetchImpl })).rejects.toMatchObject({ code: 'unsupported' })
  })

  it('wraps network errors as readable failures', async () => {
    const broken = makeFetch(() => {
      throw new Error('ECONNREFUSED')
    })
    await expect(extractUrl(URL_A, { fetchImpl: broken.fetchImpl })).rejects.toMatchObject({ code: 'fetch_failed' })
    await expect(extractUrl(URL_A, { fetchImpl: broken.fetchImpl })).rejects.toThrowError(/Could not fetch/)
  })

  it('handles plain-text responses and still rejects near-empty pages', async () => {
    const plain = makeFetch(() => new Response('Plain text page. '.repeat(30), { status: 200, headers: { 'content-type': 'text/plain' } }))
    const res = await extractUrl(URL_A, { fetchImpl: plain.fetchImpl })
    expect(res.markdown).toContain('Plain text page.')

    const empty = makeFetch(() => new Response('tiny', { status: 200, headers: { 'content-type': 'text/plain' } }))
    await expect(extractUrl(URL_A, { fetchImpl: empty.fetchImpl })).rejects.toMatchObject({ code: 'needs_renderer' })
  })
})

describe('extractUrl — remote backend with fallback', () => {
  it('uses firecrawl when configured with a key', async () => {
    const { fetchImpl, calls } = makeFetch(() =>
      jsonResponse({ data: { markdown: '# FC\n\n' + 'Firecrawl body. '.repeat(30), metadata: { title: 'FC Title', sourceURL: URL_A } } }),
    )
    const res = await extractUrl(URL_A, { fetchImpl, extractBackend: 'firecrawl', env: { FIRECRAWL_API_KEY: 'fc-key' } })
    expect(res.provider).toBe('firecrawl')
    expect(res.title).toBe('FC Title')
    expect(res.markdown).toContain('Firecrawl body.')
    expect(calls[0].url).toBe('https://api.firecrawl.dev/v1/scrape')
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer fc-key')
  })

  it('falls back to local when the remote backend fails', async () => {
    const { fetchImpl, calls } = makeFetch((url) => {
      if (url.startsWith('https://api.firecrawl.dev/')) return new Response('down', { status: 500 })
      return htmlResponse(ARTICLE_HTML)
    })
    const res = await extractUrl(URL_A, { fetchImpl, extractBackend: 'firecrawl', env: { FIRECRAWL_API_KEY: 'fc-key' } })
    expect(res.provider).toBe('local')
    expect(res.markdown).toContain('Deep work')
    expect(calls.map((c) => new URL(c.url).hostname)).toEqual(['api.firecrawl.dev', 'example.com'])
  })

  it('ignores the remote backend without a key', async () => {
    const { fetchImpl, calls } = makeFetch(() => htmlResponse(ARTICLE_HTML))
    const res = await extractUrl(URL_A, { fetchImpl, extractBackend: 'firecrawl', env: {} })
    expect(res.provider).toBe('local')
    expect(calls[0].url).toBe(URL_A)
  })
})

// ── cache ───────────────────────────────────────────────────────────────────

describe('WebCache (disk extract cache + coalescing)', () => {
  let vaultDir: string
  let clock: number

  beforeEach(async () => {
    vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-web-cache-'))
    clock = 1_000_000
  })

  afterEach(async () => {
    await fs.rm(vaultDir, { recursive: true, force: true })
  })

  const newCache = (over: { enabled?: boolean; ttlMs?: number } = {}) =>
    new WebCache({ vaultDir, enabled: over.enabled ?? true, ttlMs: over.ttlMs ?? 60_000, now: () => clock })

  it('caches a successful extraction on disk and serves the second call from it', async () => {
    const cache = newCache()
    const { fetchImpl, calls } = makeFetch(() => htmlResponse(ARTICLE_HTML))
    const first = await extractUrl(URL_A, { fetchImpl, cache })
    expect(first.cached).toBe(false)
    const second = await extractUrl(URL_A, { fetchImpl, cache })
    expect(second.cached).toBe(true)
    expect(second.markdown).toBe(first.markdown)
    expect(calls).toHaveLength(1)

    const mdPath = path.join(vaultDir, '.flowr', 'cache', 'web', `${cache.sha(URL_A)}.md`)
    const metaPath = path.join(vaultDir, '.flowr', 'cache', 'web', `${cache.sha(URL_A)}.json`)
    expect(await fs.readFile(mdPath, 'utf8')).toBe(first.markdown)
    const meta = JSON.parse(await fs.readFile(metaPath, 'utf8')) as { url: string; title: string; provider: string; fetchedAt: number }
    expect(meta).toMatchObject({ url: URL_A, provider: 'local', fetchedAt: clock })
    expect(meta.title).toContain('Deep Work')
    expect(cache.relPath(URL_A)).toBe(`.flowr/cache/web/${cache.sha(URL_A)}.md`)
  })

  it('refetches after the TTL expires', async () => {
    const cache = newCache({ ttlMs: 1000 })
    const { fetchImpl, calls } = makeFetch(() => htmlResponse(ARTICLE_HTML))
    await extractUrl(URL_A, { fetchImpl, cache })
    clock += 999
    await extractUrl(URL_A, { fetchImpl, cache })
    expect(calls).toHaveLength(1)
    clock += 2
    const third = await extractUrl(URL_A, { fetchImpl, cache })
    expect(third.cached).toBe(false)
    expect(calls).toHaveLength(2)
  })

  it('does nothing when disabled', async () => {
    const cache = newCache({ enabled: false })
    const { fetchImpl, calls } = makeFetch(() => htmlResponse(ARTICLE_HTML))
    await extractUrl(URL_A, { fetchImpl, cache })
    await extractUrl(URL_A, { fetchImpl, cache })
    expect(calls).toHaveLength(2)
    expect(await fs.readdir(path.join(vaultDir, '.flowr', 'cache', 'web')).catch(() => [])).toEqual([])
  })

  it('never caches failures', async () => {
    const cache = newCache()
    const { fetchImpl, calls } = makeFetch(() => new Response('nope', { status: 404 }))
    await expect(extractUrl(URL_A, { fetchImpl, cache })).rejects.toThrow()
    await expect(extractUrl(URL_A, { fetchImpl, cache })).rejects.toThrow()
    expect(calls).toHaveLength(2)

    const jsOnly = makeFetch(() => htmlResponse(JS_ONLY_HTML))
    await expect(extractUrl('https://example.com/spa', { fetchImpl: jsOnly.fetchImpl, cache })).rejects.toThrow()
    await expect(extractUrl('https://example.com/spa', { fetchImpl: jsOnly.fetchImpl, cache })).rejects.toThrow()
    expect(jsOnly.calls).toHaveLength(2)
    expect(await cache.extractGet('https://example.com/spa')).toBeNull()
  })

  it('coalesces identical in-flight extractions into one fetch', async () => {
    const cache = newCache()
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    let fetches = 0
    const fetchImpl: FetchLike = async () => {
      fetches++
      await gate
      return htmlResponse(ARTICLE_HTML)
    }
    const p1 = extractUrl(URL_A, { fetchImpl, cache })
    const p2 = extractUrl(URL_A, { fetchImpl, cache })
    await new Promise((r) => setTimeout(r, 5))
    release()
    const [a, b] = await Promise.all([p1, p2])
    expect(fetches).toBe(1)
    expect(a.markdown).toBe(b.markdown)
    // after completion the result is cached
    const third = await extractUrl(URL_A, { fetchImpl, cache })
    expect(third.cached).toBe(true)
  })

  it('coalesce does not remember failures', async () => {
    const cache = newCache()
    let n = 0
    const run = () =>
      cache.coalesce('x', 'k', async () => {
        n++
        throw new Error('boom')
      })
    await expect(run()).rejects.toThrow('boom')
    await expect(run()).rejects.toThrow('boom')
    expect(n).toBe(2)
  })

  it('does not cache allowed private URLs', async () => {
    const cache = newCache()
    const { fetchImpl, calls } = makeFetch(() => new Response('Local page text. '.repeat(30), { status: 200, headers: { 'content-type': 'text/plain' } }))
    const opts = { fetchImpl, cache, allowPrivateUrls: true }
    await extractUrl('http://127.0.0.1:3200/page', opts)
    await extractUrl('http://127.0.0.1:3200/page', opts)
    expect(calls).toHaveLength(2)
  })
})

// ── truncate ────────────────────────────────────────────────────────────────

describe('truncateWebText', () => {
  const LONG = longText(400) // ≈ 28 000 chars, 70-char lines
  const BUDGET = 1000
  const URL = 'https://example.com/long'

  it('returns the full text when it fits the budget', () => {
    const exact = 'a'.repeat(BUDGET)
    expect(truncateWebText(exact, { budget: BUDGET })).toBe(exact)
    expect(truncateWebText('short text', { budget: BUDGET })).toBe('short text')
  })

  it('cuts on line boundaries keeping ~75% head and ~25% tail, plus a footer', () => {
    const out = truncateWebText(LONG, { budget: BUDGET, url: URL, cachePath: '.flowr/cache/web/abc.md' })
    expect(LONG.length).toBeGreaterThan(BUDGET)
    const [body, footer] = out.split('\n\n[Truncated: ')
    expect(footer).toContain(`of ${LONG.length}`)
    expect(footer).toContain('page 1 of')
    expect(footer).toContain('Full text saved at .flowr/cache/web/abc.md.')
    expect(footer).toContain('web_extract({"url": "https://example.com/long", "page": 2})')
    expect(out).toContain('\n\n…\n\n')

    const bodyLen = body.length
    expect(bodyLen).toBeLessThanOrEqual(BUDGET)

    const [head, tail] = body.split('\n\n…\n\n')
    // head: whole lines from the start, close to the 75% share
    expect(LONG.startsWith(head)).toBe(true)
    expect(LONG[head.length]).toBe('\n')
    expect(head.length).toBeLessThanOrEqual(headBudget(BUDGET))
    expect(head.length).toBeGreaterThan(headBudget(BUDGET) - 80)
    // tail: starts at a line start, close to the 25% share
    expect(LONG.endsWith(tail)).toBe(true)
    expect(LONG[LONG.length - tail.length - 1]).toBe('\n')
    expect(tail.length).toBeLessThanOrEqual(BUDGET - head.length)
    expect(tail.length).toBeGreaterThan(BUDGET - head.length - 80)
  })

  it('page 2 continues right after the head and pages walk to the end', () => {
    const p1 = truncateWebText(LONG, { budget: BUDGET, url: URL, page: 1 })
    const head = p1.split('\n\n…\n\n')[0]
    const p2 = truncateWebText(LONG, { budget: BUDGET, url: URL, page: 2 })
    const chunk2 = p2.split('\n\n[Page 2 of ')[0]
    expect(LONG.slice(head.length).startsWith(chunk2)).toBe(true)
    expect(chunk2.length).toBeGreaterThan(BUDGET * 0.9)
    expect(p2).toContain('[Page 2 of ')
    expect(p2).toContain(`characters ${head.length + 1}–${head.length + chunk2.length} `)
    expect(p2).toContain('Read the next part with web_extract({"url": "https://example.com/long", "page": 3})')

    const total = Number(/\[Page 2 of (\d+):/.exec(p2)![1])
    expect(total).toBeGreaterThan(2)
    expect(p1).toContain(`page 1 of ${total}`)

    // chunk size stays within the budget (footer excluded)
    const chunk = p2.split('\n\n[Page 2 of ')[0]
    expect(chunk.length).toBeLessThanOrEqual(BUDGET)

    const last = truncateWebText(LONG, { budget: BUDGET, url: URL, page: total })
    expect(last).toContain(`[Page ${total} of ${total}:`)
    expect(last).toContain('This is the last part.')
    const beyond = truncateWebText(LONG, { budget: BUDGET, url: URL, page: total + 1 })
    expect(beyond).toContain(`[No more content: page ${total + 1} is past the end (${total} pages total).]`)
  })

  it('uses a generic hint when no URL is given', () => {
    const out = truncateWebText(LONG, { budget: BUDGET })
    expect(out).toContain('web_extract(page: 2)')
    expect(out).not.toContain('Full text saved')
  })

  it('page 1 with no room left for the tail still returns clean content', () => {
    const text = 'y'.repeat(5000) // no newlines at all
    const out = truncateWebText(text, { budget: BUDGET })
    const body = out.split('\n\n[Truncated: ')[0]
    expect(body.length).toBeLessThanOrEqual(BUDGET)
    expect(body).toContain('…')
  })
})

// ── tools ───────────────────────────────────────────────────────────────────

describe('web tools (createWebTools)', () => {
  let vaultDir: string

  beforeEach(async () => {
    vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-web-tools-'))
  })

  afterEach(async () => {
    await fs.rm(vaultDir, { recursive: true, force: true })
  })

  function tools(fetchImpl: FetchLike, extra: Partial<Parameters<typeof createWebTools>[0]> = {}) {
    const list = createWebTools({ vaultDir, fetchImpl, retryDelayMs: 1, ...extra }, {})
    const map = new Map(list.map((t) => [t.name, t]))
    const call = (name: string, args: Record<string, unknown> = {}) => map.get(name)!.execute(args, {})
    return { call, map }
  }

  it('registers web_search and web_extract as parallel-safe tools', () => {
    const reg = new ToolRegistry()
    const names = registerWebTools(reg, { vaultDir })
    expect(names).toEqual(['web_search', 'web_extract'])
    expect(reg.names().sort()).toEqual(['web_extract', 'web_search'])
    expect(reg.get('web_search')!.parallelSafe).toBe(true)
    expect(reg.get('web_extract')!.parallelSafe).toBe(true)
  })

  it('web_search formats numbered results, labels the provider and uses the cache', async () => {
    const { fetchImpl, calls } = makeFetch((url) => {
      if (url.includes('duckduckgo.com')) {
        return new Response(
          `<!DOCTYPE html><html><body><div class="result"><a class="result__a" href="https://example.com/a">Alpha</a><span class="result__snippet">About alpha.</span></div><div class="result"><a class="result__a" href="https://example.com/b">Beta</a><span class="result__snippet">About beta.</span></div></body></html>`,
          { status: 200, headers: { 'content-type': 'text/html' } },
        )
      }
      return new Response('no', { status: 404 })
    })
    const { call } = tools(fetchImpl)
    const out = await call('web_search', { query: 'deep work', limit: 2 })
    expect(out).toContain('Search results for "deep work" — provider: ddgs')
    expect(out).toContain('1. Alpha\n   https://example.com/a\n   About alpha.')
    expect(out).toContain('2. Beta\n   https://example.com/b\n   About beta.')
    expect(calls).toHaveLength(1)

    const again = await call('web_search', { query: 'Deep   Work', limit: 2 })
    expect(again).toContain('provider: ddgs, cached')
    expect(calls).toHaveLength(1)
  })

  it('web_search reports no results, bad input and provider failures', async () => {
    const empty = tools(async () => htmlResponse('<!DOCTYPE html><html><body></body></html>'))
    expect(await empty.call('web_search', { query: 'zzz' })).toBe('No results for "zzz" (provider: ddgs).')
    expect(JSON.parse(await empty.call('web_search', {}))).toEqual({ error: 'query is required.' })

    const broken = tools(() => {
      throw new Error('offline')
    })
    const failed = await broken.call('web_search', { query: 'x' })
    expect(JSON.parse(failed).error).toContain('Web search failed')
  })

  it('web_extract returns title, URL, provider and markdown for a short page', async () => {
    const { fetchImpl, calls } = makeFetch(() => htmlResponse(ARTICLE_HTML))
    const { call } = tools(fetchImpl)
    const out = await call('web_extract', { url: URL_A })
    expect(out).toMatch(/^<untrusted_content source="web_extract" url="/)
    expect(out).toContain('Title: Deep Work and Focus')
    expect(out.trimEnd()).toMatch(/<\/untrusted_content>$/)
    expect(out).toContain(`URL: ${URL_A}`)
    expect(out).toContain('Provider: local')
    expect(out).toContain('Deep work is the ability to focus')
    expect(out).not.toContain('[Truncated:')
    expect(calls).toHaveLength(1)

    const cached = await call('web_extract', { url: URL_A })
    expect(cached).toContain('Provider: local, cached')
    expect(calls).toHaveLength(1)
  })

  it('web_extract truncates long pages with a footer naming the cache file, and page 2 continues', async () => {
    const text = longText(400)
    const { fetchImpl } = makeFetch(() => new Response(text, { status: 200, headers: { 'content-type': 'text/plain' } }))
    const { call } = tools(fetchImpl)
    const out = await call('web_extract', { url: URL_A, char_limit: 1000 })
    expect(out).toContain('[Truncated:')
    expect(out).toContain('Full text saved at .flowr/cache/web/')
    expect(out).toContain('"page": 2')
    const body = out.split('\n\n[Truncated: ')[0].split('\n\n')[3] ?? ''
    expect(body.length).toBeLessThanOrEqual(1000)

    const page2 = await call('web_extract', { url: URL_A, char_limit: 1000, page: 2 })
    expect(page2).toContain('Provider: local, cached')
    expect(page2).toContain('[Page 2 of ')
    // cache file really exists on disk
    const hit = await fs.readdir(path.join(vaultDir, '.flowr', 'cache', 'web'))
    expect(hit.some((f) => f.endsWith('.md'))).toBe(true)
  })

  it('web_extract handles single vs multiple URLs, private refusals and validation', async () => {
    const { fetchImpl, calls } = makeFetch((url) => {
      if (url.includes('publish.example')) return htmlResponse(ARTICLE_HTML)
      if (url.includes('flaky.example')) return new Response('nope', { status: 500 })
      return htmlResponse(ARTICLE_HTML)
    })
    const { call } = tools(fetchImpl)
    let out = await call('web_extract', { url: 'http://localhost:3000/api' })
    expect(JSON.parse(out).error).toMatch(/Refusing to fetch private/)

    out = await call('web_extract', { urls: ['https://publish.example/1', 'https://flaky.example/2'] })
    expect(out).toContain('URL: https://publish.example/1')
    expect(out).toContain('Deep work is the ability')
    expect(out).toContain('URL: https://flaky.example/2\nError: HTTP 500')
    expect(out).toContain('\n\n---\n\n')

    expect(JSON.parse(await call('web_extract', {}))).toEqual({ error: 'Pass url or urls to extract.' })
    expect(JSON.parse(await call('web_extract', { urls: ['https://a.example/1', 'https://a.example/2', 'https://a.example/3', 'https://a.example/4', 'https://a.example/5', 'https://a.example/6'] })).error).toContain('At most 5 URLs')

    const before = calls.length
    expect(before).toBeGreaterThanOrEqual(2)
  })

  it('web_extract allows private URLs only when configured', async () => {
    const { fetchImpl } = makeFetch(() => new Response('Local dev notes. '.repeat(40), { status: 200, headers: { 'content-type': 'text/plain' } }))
    const { call } = tools(fetchImpl, { allowPrivateUrls: true })
    const out = await call('web_extract', { url: 'http://127.0.0.1:3200/page' })
    expect(out).toContain('Provider: local')
    expect(out).toContain('Local dev notes.')
  })

  it('createWebTools can be switched off with cacheEnabled: false', async () => {
    const { fetchImpl, calls } = makeFetch(() => htmlResponse(ARTICLE_HTML))
    const { call } = tools(fetchImpl, { cacheEnabled: false })
    await call('web_extract', { url: URL_A })
    const second = await call('web_extract', { url: URL_A })
    expect(second).toContain('Provider: local\n')
    expect(calls).toHaveLength(2)
  })
})
