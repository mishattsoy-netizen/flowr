import * as fs from 'node:fs'
import * as path from 'node:path'
import { safeDesignFile } from './store'

/**
 * Make a design system's tokens.css safe for the sandboxed iframe (5g):
 * - strips @import and any remote url(...) (no network in the sandbox),
 * - inlines local url(...) files (fonts/images under the design folder) as data: URLs,
 *   because the iframe has an opaque origin and cannot load vault paths.
 */
const MIME: Record<string, string> = {
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
}

export function inlineDesignTokens(dirAbs: string, css: string, maxBytes = 4_000_000): string {
  let used = 0
  const cleaned = css.replace(/@import[^;]*;?/gi, '')
  return cleaned.replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, (whole, _q, raw: string) => {
    const ref = raw.trim()
    if (!ref || ref.startsWith('data:') || ref.startsWith('about:')) return whole
    if (/^(?:https?:)?\/\//i.test(ref) || ref.startsWith('http:')) return 'url(about:blank)'
    const abs = safeDesignFile(dirAbs, ref.replace(/^\.?\//, ''))
    if (!abs) return 'url(about:blank)'
    try {
      const buf = fs.readFileSync(abs)
      if (used + buf.length > maxBytes) return 'url(about:blank)'
      const mime = MIME[path.extname(abs).toLowerCase()] ?? 'application/octet-stream'
      used += buf.length
      return `url("data:${mime};base64,${buf.toString('base64')}")`
    } catch {
      return 'url(about:blank)'
    }
  })
}
