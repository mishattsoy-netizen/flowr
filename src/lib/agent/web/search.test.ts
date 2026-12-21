import { describe, expect, it } from 'vitest'
import { buildSearchChain, decodeDdgHref, parseDdgHtml, parseDdgLiteHtml, webSearch } from './search'
import { WebToolError, type WebSearchResult } from './types'
import { DDG_HTML, DDG_LITE_HTML, EMPTY_HTML, htmlResponse, jsonResponse, makeFetch } from './fixtures'

const BASE = { limit: 5, retryDelayMs: 1 }

describe('DuckDuckGo parsing', () => {
  it('decodes redirect links and direct links', () => {
    expect(decodeDdgHref('//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1&rut=x')).toBe('https://example.com/a?b=1')
    expect(decodeDdgHref('https://direct.example.org/beta')).toBe('https://direct.example.org/beta')
    expect(decodeDdgHref('https://duckduckgo.com/settings')).toBeNull()
    expect(decodeDdgHref('javascript:alert(1)')).toBeNull()
    expect(decodeDdgHref('')).toBeNull()
  })

  it('parses the HTML endpoint fixture and skips internal links', () => {
    const results = parseDdgHtml(DDG_HTML)
    expect(results).toEqual([
      { title: 'Alpha Article', url: 'https://example.com/alpha', snippet: 'First snippet about alpha stuff.' },
      { title: 'Beta Page', url: 'https://direct.example.org/beta', snippet: 'Second snippet here.' },
    ])
  })

  it('parses the lite endpoint fixture', () => {
    expect(parseDdgLiteHtml(DDG_LITE_HTML)).toEqual([
      { title: 'Gamma Result', url: 'https://lite.example.com/gamma', snippet: 'Gamma snippet text.' },
    ])
  })
})

describe('webSearch — ddgs default', () => {
  it('POSTs the query to the html endpoint and returns parsed results', async () => {
    const { fetchImpl, calls } = makeFetch(() => htmlResponse(DDG_HTML))
    const res = await webSearch('deep work', { ...BASE, fetchImpl })
    expect(res.provider).toBe('ddgs')
    expect(res.results).toHaveLength(2)
    expect(res.results[0].url).toBe('https://example.com/alpha')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://html.duckduckgo.com/html/')
    expect(calls[0].init?.method).toBe('POST')
    expect(calls[0].init?.body).toBe('q=deep+work')
    expect((calls[0].init?.headers as Record<string, string>)['content-type']).toBe('application/x-www-form-urlencoded')
  })

  it('falls back to the lite endpoint when the html markup yields nothing', async () => {
    const { fetchImpl, calls } = makeFetch((url) => (url.includes('/lite/') ? htmlResponse(DDG_LITE_HTML) : htmlResponse(EMPTY_HTML)))
    const res = await webSearch('gamma', { ...BASE, fetchImpl })
    expect(res.provider).toBe('ddgs')
    expect(res.results.map((r) => r.title)).toEqual(['Gamma Result'])
    expect(calls.map((c) => new URL(c.url).hostname)).toEqual(['html.duckduckgo.com', 'lite.duckduckgo.com'])
  })

  it('rejects an empty query', async () => {
    await expect(webSearch('   ', BASE)).rejects.toMatchObject({ code: 'bad_input' })
  })

  it('limits the number of returned results', async () => {
    const { fetchImpl } = makeFetch(() => htmlResponse(DDG_HTML))
    const res = await webSearch('alpha', { ...BASE, limit: 1, fetchImpl })
    expect(res.results).toHaveLength(1)
  })
})

describe('webSearch — provider chain', () => {
  it('prefers the configured backend, retries 429/5xx once, then fails over to DDGS', async () => {
    const env = { BRAVE_SEARCH_API_KEY: 'brave-key' }
    const { fetchImpl, calls } = makeFetch((url) => {
      if (url.startsWith('https://api.search.brave.com/')) return new Response('busy', { status: 503 })
      return htmlResponse(DDG_HTML)
    })
    const res = await webSearch('alpha', { ...BASE, preferred: 'brave', env, fetchImpl })
    expect(res.provider).toBe('ddgs')
    expect(res.results).toHaveLength(2)
    // brave tried twice (initial + one retry), then ddgs once
    expect(calls.map((c) => new URL(c.url).hostname)).toEqual([
      'api.search.brave.com',
      'api.search.brave.com',
      'html.duckduckgo.com',
    ])
  })

  it('succeeds on the retry after a 429', async () => {
    const env = { BRAVE_SEARCH_API_KEY: 'brave-key' }
    let n = 0
    const { fetchImpl, calls } = makeFetch((url) => {
      if (url.startsWith('https://api.search.brave.com/')) {
        n++
        if (n === 1) return new Response('slow down', { status: 429 })
        return jsonResponse({ web: { results: [{ title: 'Brave Hit', url: 'https://brave.example/hit', description: 'From Brave.' }] } })
      }
      return htmlResponse(DDG_HTML)
    })
    const res = await webSearch('alpha', { ...BASE, preferred: 'brave', env, fetchImpl })
    expect(res.provider).toBe('brave')
    expect(res.results).toEqual([{ title: 'Brave Hit', url: 'https://brave.example/hit', snippet: 'From Brave.' }])
    expect(calls).toHaveLength(2)
    const headers = calls[0].init?.headers as Record<string, string>
    expect(headers['X-Subscription-Token']).toBe('brave-key')
  })

  it('does not retry a 401 and moves on to the next provider', async () => {
    const env = { BRAVE_SEARCH_API_KEY: 'bad', EXA_API_KEY: 'exa-key' }
    const { fetchImpl, calls } = makeFetch((url) => {
      if (url.startsWith('https://api.search.brave.com/')) return new Response('no', { status: 401 })
      if (url.startsWith('https://api.exa.ai/')) return jsonResponse({ results: [{ title: 'Exa Hit', url: 'https://exa.example/x', text: 'exa text' }] })
      return htmlResponse(DDG_HTML)
    })
    const res = await webSearch('alpha', { ...BASE, preferred: 'brave', env, fetchImpl })
    expect(res.provider).toBe('exa')
    expect(res.results[0]).toMatchObject({ title: 'Exa Hit', url: 'https://exa.example/x', snippet: 'exa text' })
    expect(calls.map((c) => new URL(c.url).hostname)).toEqual(['api.search.brave.com', 'api.exa.ai'])
  })

  const keyed: Array<{ name: string; env: Record<string, string>; body: unknown; expected: WebSearchResult; check?: (c: { init?: RequestInit }) => void }> = [
    {
      name: 'exa',
      env: { EXA_API_KEY: 'k' },
      body: { results: [{ title: 'Exa', url: 'https://exa.example/1', text: 'Exa body' }] },
      expected: { title: 'Exa', url: 'https://exa.example/1', snippet: 'Exa body' },
      check: (c) => expect((c.init?.headers as Record<string, string>)['x-api-key']).toBe('k'),
    },
    {
      name: 'tavily',
      env: { TAVILY_API_KEY: 'k' },
      body: { results: [{ title: 'Tavily', url: 'https://tavily.example/1', content: 'Tavily body' }] },
      expected: { title: 'Tavily', url: 'https://tavily.example/1', snippet: 'Tavily body' },
    },
    {
      name: 'firecrawl',
      env: { FIRECRAWL_API_KEY: 'k' },
      body: { success: true, data: [{ title: 'Firecrawl', url: 'https://fc.example/1', description: 'FC body' }] },
      expected: { title: 'Firecrawl', url: 'https://fc.example/1', snippet: 'FC body' },
    },
    {
      name: 'searxng',
      env: {},
      body: { results: [{ title: 'Searx', url: 'https://searx.example/1', content: 'Searx body' }] },
      expected: { title: 'Searx', url: 'https://searx.example/1', snippet: 'Searx body' },
      check: (c) => expect((c.init?.headers as Record<string, string>).Accept).toBe('application/json'),
    },
  ]

  for (const p of keyed) {
    it(`parses ${p.name} responses`, async () => {
      const { fetchImpl, calls } = makeFetch(() => jsonResponse(p.body))
      const res = await webSearch('q', {
        ...BASE,
        preferred: p.name,
        env: p.env,
        searxngUrl: p.name === 'searxng' ? 'https://searx.example' : undefined,
        fetchImpl,
      })
      expect(res.provider).toBe(p.name)
      expect(res.results).toEqual([p.expected])
      p.check?.(calls[0])
      if (p.name === 'searxng') expect(calls[0].url).toBe('https://searx.example/search?q=q&format=json')
    })
  }

  it('throws with every provider error when the whole chain fails', async () => {
    const { fetchImpl } = makeFetch(() => {
      throw new Error('network down')
    })
    await expect(webSearch('q', { ...BASE, env: {}, fetchImpl })).rejects.toMatchObject({
      name: 'WebToolError',
      code: 'no_providers',
      message: expect.stringContaining('ddgs: network down'),
    })
  })

  it('aborts a hanging provider after the timeout and keeps walking the chain', async () => {
    const { fetchImpl } = makeFetch((url, init) => {
      if (url.startsWith('https://api.search.brave.com/')) {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        })
      }
      return htmlResponse(DDG_HTML)
    })
    const res = await webSearch('alpha', {
      limit: 5,
      preferred: 'brave',
      env: { BRAVE_SEARCH_API_KEY: 'k' },
      timeoutMs: 25,
      retryDelayMs: 1,
      fetchImpl,
    })
    expect(res.provider).toBe('ddgs')
    expect(res.results).toHaveLength(2)
    expect(new WebToolError('x').code).toBe('fetch_failed')
  })
})

describe('buildSearchChain ordering', () => {
  const ctx = () => ({ fetchImpl: makeFetch(() => htmlResponse(DDG_HTML)).fetchImpl, timeoutMs: 50, retryDelayMs: 1 })

  it('puts a configured keyed provider (tavily) first and ddgs last when no preference is given', () => {
    const chain = buildSearchChain({ env: { TAVILY_API_KEY: 'k' }, ctx: ctx() })
    expect(chain[0].name).toBe('tavily')
    expect(chain[chain.length - 1].name).toBe('ddgs')
  })

  it('still honours an explicit ddgs preference', () => {
    const chain = buildSearchChain({ preferred: 'ddgs', env: { TAVILY_API_KEY: 'k' }, ctx: ctx() })
    expect(chain[0].name).toBe('ddgs')
    expect(chain[1].name).toBe('tavily')
  })
})
