import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'

/**
 * Web cache (task 5.7):
 *  - search results: in memory, keyed by normalized query (+ limit), TTL;
 *  - extracted pages: on disk under .flowr/cache/web/<sha1(url)>.md + .json meta, TTL;
 *  - identical in-flight calls are coalesced (one network request);
 *  - callers never store failures or private URLs here.
 */

export interface ExtractCacheEntry {
  url: string
  finalUrl: string
  title: string
  markdown: string
  provider: string
  fetchedAt: number
}

export interface WebCacheOptions {
  vaultDir: string
  enabled: boolean
  ttlMs: number
  now?: () => number
}

interface SearchEntry {
  value: unknown
  expires: number
}

export class WebCache {
  private readonly search = new Map<string, SearchEntry>()
  private readonly inflight = new Map<string, Promise<unknown>>()
  private readonly now: () => number

  constructor(private readonly opts: WebCacheOptions) {
    this.now = opts.now ?? (() => Date.now())
  }

  get enabled(): boolean {
    return this.opts.enabled
  }

  sha(url: string): string {
    return createHash('sha1').update(url).digest('hex')
  }

  /** Vault-relative cache path (used in footers). */
  relPath(url: string): string {
    return `.flowr/cache/web/${this.sha(url)}.md`
  }

  absPath(url: string): string {
    return path.join(this.opts.vaultDir, '.flowr', 'cache', 'web', `${this.sha(url)}.md`)
  }

  private metaPath(url: string): string {
    return path.join(this.opts.vaultDir, '.flowr', 'cache', 'web', `${this.sha(url)}.json`)
  }

  // ── search (memory) ────────────────────────────────────────────────────────

  searchGet<T>(key: string): T | null {
    if (!this.opts.enabled) return null
    const hit = this.search.get(key)
    if (!hit) return null
    if (hit.expires <= this.now()) {
      this.search.delete(key)
      return null
    }
    return hit.value as T
  }

  searchSet(key: string, value: unknown): void {
    if (!this.opts.enabled) return
    this.search.set(key, { value, expires: this.now() + this.opts.ttlMs })
  }

  // ── coalescing ─────────────────────────────────────────────────────────────

  /** Run fn once for concurrent callers with the same kind+key; never caches failures. */
  coalesce<T>(kind: string, key: string, fn: () => Promise<T>): Promise<T> {
    const k = `${kind}:${key}`
    const running = this.inflight.get(k)
    if (running) return running as Promise<T>
    const p = fn().finally(() => {
      this.inflight.delete(k)
    })
    this.inflight.set(k, p)
    return p
  }

  // ── extract (disk) ─────────────────────────────────────────────────────────

  async extractGet(url: string): Promise<ExtractCacheEntry | null> {
    if (!this.opts.enabled) return null
    try {
      const meta = JSON.parse(await fs.readFile(this.metaPath(url), 'utf8')) as Omit<ExtractCacheEntry, 'markdown'>
      if (typeof meta.fetchedAt !== 'number' || meta.fetchedAt + this.opts.ttlMs <= this.now()) return null
      if (meta.url !== url) return null
      const markdown = await fs.readFile(this.absPath(url), 'utf8')
      return { ...meta, markdown }
    } catch {
      return null
    }
  }

  async extractSet(url: string, entry: Omit<ExtractCacheEntry, 'url' | 'fetchedAt'>): Promise<void> {
    if (!this.opts.enabled) return
    try {
      const dir = path.join(this.opts.vaultDir, '.flowr', 'cache', 'web')
      await fs.mkdir(dir, { recursive: true })
      const full: ExtractCacheEntry = { url, fetchedAt: this.now(), ...entry }
      const { markdown, ...meta } = full
      await fs.writeFile(this.absPath(url), markdown, 'utf8')
      await fs.writeFile(this.metaPath(url), JSON.stringify(meta), 'utf8')
    } catch {
      // caching must never break a successful fetch
    }
  }
}
