const KNOWN_SITES: Record<string, string> = {
  'youtube.com': 'YouTube',
  'youtu.be': 'YouTube',
  'instagram.com': 'Instagram',
  'github.com': 'GitHub',
  'x.com': 'X',
  'twitter.com': 'X',
  'tiktok.com': 'TikTok',
  'linkedin.com': 'LinkedIn',
  'reddit.com': 'Reddit',
  'openai.com': 'OpenAI',
  'google.com': 'Google',
  'wikipedia.org': 'Wikipedia',
}

const GENERIC_LINK_WORDS = new Set([
  'the', 'a', 'an', 'this', 'that', 'these', 'those', 'here', 'more', 'details', 'full', 'official',
  'website', 'site', 'page', 'link', 'source', 'sources', 'report', 'article', 'guide', 'read', 'view',
  'open', 'visit', 'click', 'his', 'her', 'their', 'my', 'it', 'and', 'or', 'of', 'for', 'on', 'in',
])

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '')

/** Human site name for a source pill: Instagram, YouTube, Wikipedia, Fello AI, Grokipedia… */
export function siteNameFor(host: string, label = ''): string {
  const clean = host.replace(/^www\./i, '').toLowerCase()
  if (clean.endsWith('.wikipedia.org')) return 'Wikipedia'
  if (KNOWN_SITES[clean]) return KNOWN_SITES[clean]
  const base = clean.split('.')[0]
  const labelNorm = norm(label)
  if (label && (labelNorm.includes(norm(base)) || norm(base).includes(labelNorm))) return label
  if (base.length <= 4 && label.toUpperCase().startsWith(base.toUpperCase())) return base.toUpperCase()
  return base.charAt(0).toUpperCase() + base.slice(1)
}

/**
 * Decide whether an external link is a citation/source pill (short source-like label or matching
 * the host) versus a regular blue prose link (descriptive generic labels like "the full guide").
 */
export function sourcePillFor(
  href: string | undefined,
  label: string,
): { href: string; label: string; siteName: string; host: string } | null {
  if (!href) return null
  const text = label.trim()
  if (!text || text.length > 36) return null
  let u: URL
  try {
    u = new URL(href)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  const host = u.hostname.replace(/^www\./, '')
  const base = host.split('.')[0]
  const words = text.split(/\s+/).filter(Boolean)
  if (words.length > 4) return null
  const hostMatch = norm(base).length >= 3 && (norm(text).includes(norm(base)) || norm(base).includes(norm(text)))
  const domainLike = text.includes('.') || norm(text) === norm(host)
  const proper = words.every((w) => /^[A-Z0-9]/.test(w)) || text === text.toUpperCase()
  const allGeneric = words.every((w) => GENERIC_LINK_WORDS.has(w.toLowerCase()))
  const citationLike = hostMatch || domainLike || (proper && !allGeneric)
  if (!citationLike) return null
  return { href, label: text, siteName: siteNameFor(host, text), host }
}
