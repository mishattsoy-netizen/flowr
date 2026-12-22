'use client'

import { useState } from 'react'

/** Small neutral citation pill for external links whose label is the bare source/domain name. */
export function SourcePill({ href, label, host }: { href: string; label: string; host: string }) {
  const [faviconOk, setFaviconOk] = useState(true)
  const favicon = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32`
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={host}
      data-source-pill=""
      className="mx-0.5 inline-flex max-w-full translate-y-[-1px] items-center gap-1.5 rounded-[5px] bg-[var(--bone-6)] px-[6px] py-[1.5px] align-baseline text-[12px] font-medium leading-[1.45] text-[var(--bone-70)] no-underline transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
    >
      {faviconOk ? (
        <img
          src={favicon}
          alt=""
          width={12}
          height={12}
          className="h-3 w-3 shrink-0 rounded-[3px] object-contain opacity-80"
          onError={() => setFaviconOk(false)}
        />
      ) : (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--bone-35)]" aria-hidden="true" />
      )}
      <span className="truncate">{label}</span>
    </a>
  )
}

/** True when an external link's short label matches the site's base name (github, huggingface…). */
export function sourcePillFor(href: string | undefined, label: string): { href: string; label: string; host: string } | null {
  if (!href) return null
  const text = label.trim()
  if (!text || /\s/.test(text) || text.includes('.') || text.length > 22) return null
  try {
    const u = new URL(href)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    const host = u.hostname.replace(/^www\./, '')
    const base = host.split('.')[0]
    if (base.toLowerCase() !== text.toLowerCase()) return null
    return { href, label: text, host }
  } catch {
    return null
  }
}
