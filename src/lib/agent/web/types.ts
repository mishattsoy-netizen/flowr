/** Shared types + limits for the web tools (docs/plan-v0.1.md task 5.7). */

export interface WebSearchResult {
  title: string
  url: string
  snippet: string
}

export interface WebSearchResponse {
  results: WebSearchResult[]
  provider: string
  cached?: boolean
}

export interface ExtractResult {
  /** URL that was requested. */
  url: string
  /** URL after redirects (same as url when the provider gives none). */
  finalUrl: string
  title: string
  markdown: string
  provider: string
  cached: boolean
}

export type WebErrorCode =
  | 'bad_input'
  | 'private_url'
  | 'fetch_failed'
  | 'http_error'
  | 'unsupported'
  | 'needs_renderer'
  | 'no_providers'

export class WebToolError extends Error {
  readonly code: WebErrorCode
  constructor(message: string, code: WebErrorCode = 'fetch_failed') {
    super(message)
    this.name = 'WebToolError'
    this.code = code
  }
}

/** Minimal fetch signature so tests can pass a mocked implementation. */
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

/** Environment map (usually the vault's .flowr/.env) holding optional provider keys. */
export interface WebEnv {
  BRAVE_SEARCH_API_KEY?: string
  EXA_API_KEY?: string
  TAVILY_API_KEY?: string
  FIRECRAWL_API_KEY?: string
  [key: string]: string | undefined
}

export const WEB_UA = 'Flowr/0.1 (+https://github.com/mishattsoy-netizen/flowr)'
export const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 Flowr/0.1'

export const SEARCH_TIMEOUT_MS = 20_000
export const EXTRACT_TIMEOUT_MS = 30_000
export const SEARCH_RETRY_DELAY_MS = 500

/** The full extracted text is never kept above this many characters. */
export const MAX_FULL_TEXT_CHARS = 2_000_000
export const DEFAULT_CHAR_LIMIT = 15_000
export const MIN_CHAR_LIMIT = 500
export const MAX_CHAR_LIMIT = 100_000
/** Extracted pages with less readable text than this are treated as JS-only. */
export const MIN_RENDERER_CHARS = 200

export const DEFAULT_SEARCH_LIMIT = 5
export const MAX_SEARCH_LIMIT = 10

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.trunc(n)))
}
