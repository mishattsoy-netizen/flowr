'use client'

import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { AtSign, Check, Copy, ExternalLink, Globe } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { VaultRefKind } from '@/lib/agent/toolLabels'
import { VaultRefPill } from './VaultRefPill'
import { prepareStreamingMarkdown } from '@/lib/chat/streamMarkdown'

const REF_KINDS: VaultRefKind[] = ['note', 'task', 'canvas', 'folder', 'brain', 'workspace', 'skill', 'plugin', 'chat']

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Render a flowr:<kind>/<target> markdown link as a vault pill; null when it isn't one. */
function flowrRef(href: string | undefined, children: React.ReactNode) {
  if (!href) return null
  let kind: VaultRefKind | null = null
  let target = ''
  if (href.startsWith('flowr:')) {
    const rest = href.slice('flowr:'.length)
    const slash = rest.indexOf('/')
    const kindRaw = (slash >= 0 ? rest.slice(0, slash) : rest).toLowerCase()
    target = safeDecode(slash >= 0 ? rest.slice(slash + 1) : '')
    kind = (REF_KINDS as string[]).includes(kindRaw) ? (kindRaw as VaultRefKind) : 'note'
  } else if (/^(notes|canvases|brain|tasks|chats)\//.test(href)) {
    // relative vault path written by the model, e.g. notes/random-note.md
    const decoded = safeDecode(href.replace(/^\/+/, ''))
    kind = decoded.startsWith('canvases/')
      ? 'canvas'
      : decoded.startsWith('brain/')
        ? 'brain'
        : decoded.startsWith('tasks/')
          ? 'task'
          : decoded.startsWith('chats/')
            ? 'chat'
            : 'note'
    target = decoded
  } else {
    return null
  }
  const childText =
    typeof children === 'string'
      ? children
      : Array.isArray(children)
        ? children.filter((c) => typeof c === 'string' || typeof c === 'number').join('')
        : ''
  const fallback = target.split('/').filter(Boolean).pop() ?? target
  const GENERIC = new Set(['task', 'note', 'canvas', 'folder', 'memory', 'brain', 'file', 'link', 'page', 'chat'])
  const childTrim = childText.trim()
  const title = (childTrim && !GENERIC.has(childTrim.toLowerCase()) ? childTrim : fallback.replace(/\.(md|excalidraw)$/, '')) || childTrim
  const path = kind === 'task' ? undefined : target || undefined
  return <VaultRefPill kind={kind} title={title} path={path} />
}

/** Minimal markdown rendering for chat answers (GFM, code blocks, links). */
/** Spaces break markdown link destinations — wrap flowr/vault links containing spaces in <...>. */
export function normalizeRefLinks(text: string): string {
  return text.replace(
    /\[([^\]\n]+)\]\(((?:flowr:|notes\/|canvases\/|brain\/|tasks\/|chats\/)[^)\n]*)\)/g,
    (m, label: string, target: string) => (target.includes(' ') ? `[${label}](<${target}>)` : m),
  )
}

/** Hover card for external links/emails in chat answers: favicon (or @), title, dimmed link, Open + Copy. */
function ExternalLinkCard({ href, children }: { href: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const isMail = href.toLowerCase().startsWith('mailto:')
  let host = ''
  let favicon = ''
  try {
    if (isMail) {
      host = decodeURIComponent(href.slice('mailto:'.length).split('?')[0])
    } else {
      const u = new URL(href)
      host = u.hostname.replace(/^www\./, '')
      favicon = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(u.hostname)}&sz=64`
    }
  } catch {
    host = href
  }
  const label = typeof children === 'string' ? children : Array.isArray(children) ? children.join('') : host
  const display = isMail ? host : href.replace(/^https?:\/\//, '').replace(/\/$/, '')
  const title = isMail ? host : label || host
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(isMail ? host : href)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }
  return (
    <span
      className="relative inline"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[var(--brand-blue)] underline underline-offset-2"
        onFocus={() => setOpen(true)}
        onBlur={(e) => {
          if (!e.currentTarget.parentElement?.contains(e.relatedTarget as Node | null)) setOpen(false)
        }}
      >
        {children}
      </a>
      {open ? (
        <span className="absolute bottom-full left-0 z-50 block pb-1.5 text-left font-normal tracking-normal normal-case">
          <span className="block w-[226px] max-w-[80vw] whitespace-normal rounded-[10px] border border-[var(--bone-12)] bg-[var(--color-panel)] p-2 text-[14px] leading-normal shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur-3xl">
            <span className="flex items-center gap-2">
              <span className="relative flex h-8 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-[var(--bone-6)]">
                {isMail ? (
                  <AtSign className="h-4 w-4 text-[var(--bone-70)]" strokeWidth={2} />
                ) : (
                  <>
                    <Globe className="h-4 w-4 text-[var(--bone-60)]" strokeWidth={2} />
                    {favicon ? (
                      <img
                        src={favicon}
                        alt=""
                        className="absolute inset-0 h-full w-full bg-[var(--color-panel)] object-contain p-[6px]"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none'
                        }}
                      />
                    ) : null}
                  </>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium leading-snug text-[var(--bone-100)]">{title}</span>
                <span className="mt-0.5 block truncate text-[11.5px] leading-snug text-[var(--bone-60)]">
                  {isMail ? 'Email address' : display}
                </span>
              </span>
            </span>
            <span className="mt-1.5 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void copy()}
                className="flex h-7 flex-1 items-center justify-center gap-1 rounded-[6px] bg-[var(--bone-6)] text-[12.5px] font-medium leading-none text-[var(--bone-70)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
              >
                {copied ? (
                  <Check className="h-2.5 w-2.5 text-[var(--brand-blue)]" strokeWidth={2} />
                ) : (
                  <Copy className="h-2.5 w-2.5" strokeWidth={2} />
                )}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-7 flex-1 items-center justify-center gap-1 btn-pop rounded-[6px] bg-[var(--brand-blue)] text-[12.5px] font-medium leading-none text-white no-underline transition-opacity hover:opacity-90"
              >
                <ExternalLink className="h-2.5 w-2.5" strokeWidth={2} />
                Open
              </a>
            </span>
          </span>
        </span>
      ) : null}
    </span>
  )
}

export function ChatMarkdown({ text, className, streaming }: { text: string; className?: string; streaming?: boolean }) {
  const source = streaming ? prepareStreamingMarkdown(text) : text
  return (
    <div className={cn('text-[15px] leading-[1.65] text-[var(--bone-100)]', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => url}
        components={{
          p: ({ children }) => <p className="mb-2.5 whitespace-pre-wrap break-words last:mb-0">{children}</p>,
          a: ({ href, children }) => {
            const pill = flowrRef(href, children)
            if (pill) return pill
            if (href) return <ExternalLinkCard href={href}>{children}</ExternalLinkCard>
            return <span>{children}</span>
          },
          ul: ({ children }) => <ul className="mb-2.5 list-disc space-y-1 pl-5">{children}</ul>,
          ol: ({ children }) => <ol className="mb-2.5 list-decimal space-y-1 pl-5">{children}</ol>,
          li: ({ children }) => <li className="break-words">{children}</li>,
          h1: ({ children }) => <h3 className="mb-2 mt-3 text-[17px] font-medium first:mt-0">{children}</h3>,
          h2: ({ children }) => <h3 className="mb-2 mt-3 text-[16px] font-medium first:mt-0">{children}</h3>,
          h3: ({ children }) => <h3 className="mb-1.5 mt-2.5 text-[15px] font-medium first:mt-0">{children}</h3>,
          strong: ({ children }) => <strong className="font-medium">{children}</strong>,
          blockquote: ({ children }) => (
            <blockquote className="mb-2.5 border-l-2 border-[var(--bone-12)] pl-3 text-[var(--bone-70)]">{children}</blockquote>
          ),
          code: ({ className, children }) => {
            const block = typeof className === 'string' && className.startsWith('language-')
            if (block) return <code className={className}>{children}</code>
            return (
              <code className="rounded-[5px] bg-[var(--bone-6)] px-1 py-0.5 font-mono text-[13.5px]">{children}</code>
            )
          },
          pre: ({ children }) => (
            <pre className="mb-2.5 overflow-x-auto rounded-[10px] bg-[var(--surface-nested)] p-3 font-mono text-[13.5px] leading-relaxed">
              {children}
            </pre>
          ),
          hr: () => <hr className="my-3 border-[var(--bone-6)]" />,
          table: ({ children }) => (
            <div className="mb-2.5 overflow-x-auto">
              <table className="w-full border-collapse text-[14px]">{children}</table>
            </div>
          ),
          th: ({ children }) => <th className="border-b border-[var(--bone-10)] px-2 py-1.5 text-left font-medium">{children}</th>,
          td: ({ children }) => <td className="border-b border-[var(--bone-6)] px-2 py-1.5 align-top">{children}</td>,
        }}
      >
        {normalizeRefLinks(source)}
      </ReactMarkdown>
    </div>
  )
}
