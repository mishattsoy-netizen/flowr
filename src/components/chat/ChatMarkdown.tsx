'use client'

import React, { createContext, isValidElement, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypeKatex from 'rehype-katex'
import { AtSign, Check, Copy, ExternalLink, Globe } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { VaultRefKind } from '@/lib/agent/toolLabels'
import { VaultRefPill } from './VaultRefPill'
import { prepareStreamingMarkdown } from '@/lib/chat/streamMarkdown'
import { CodeBlock } from './markdown/CodeBlock'
import { rehypeFade } from './markdown/rehypeFade'
import { sourcePillFor } from './markdown/SourcePill'

const REF_KINDS: VaultRefKind[] = ['note', 'task', 'canvas', 'folder', 'brain', 'workspace', 'skill', 'plugin', 'chat']

/** Only inline formatting tags are accepted from raw HTML; markdown + math + tables are kept. */
const SANITIZE_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
  'a', 'strong', 'em', 'del', 's', 'u', 'ins', 'sub', 'sup',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'input', 'img',
]

const sanitizeSchema = {
  ...defaultSchema,
  tagNames: SANITIZE_TAGS,
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.href ?? []), 'flowr'],
  },
  attributes: {
    ...defaultSchema.attributes,
    code: [['className', /^language-/, 'math-inline', 'math-display']],
    th: [...(defaultSchema.attributes?.th ?? []), ['align', 'left', 'center', 'right']],
    td: [...(defaultSchema.attributes?.td ?? []), ['align', 'left', 'center', 'right']],
    input: [['type', 'checkbox'], ['checked', true], ['disabled', true]],
    u: [],
    ins: [],
    sub: [],
    sup: [],
  },
}

function textOf(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement(node)) return textOf((node.props as { children?: React.ReactNode }).children)
  return ''
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

function safeUrl(raw: string): string {
  const url = raw.trim()
  if (/^(https?:|mailto:)/i.test(url)) return url
  if (/^(flowr:|notes\/|canvases\/|brain\/|tasks\/|chats\/|\/|#)/i.test(url)) return url
  return ''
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
  const childText = textOf(children)
  const fallback = target.split('/').filter(Boolean).pop() ?? target
  const GENERIC = new Set(['task', 'note', 'canvas', 'folder', 'memory', 'brain', 'file', 'link', 'page', 'chat'])
  const childTrim = childText.trim()
  const title = (childTrim && !GENERIC.has(childTrim.toLowerCase()) ? childTrim : fallback.replace(/\.(md|excalidraw)$/, '')) || childTrim
  const path = kind === 'task' ? undefined : target || undefined
  return <VaultRefPill kind={kind} title={title} path={path} />
}

/** Hover card for external links/emails in chat answers: favicon (or @), title, dimmed link, Open + Copy. */
function ExternalLinkCard({ href, children, pill }: { href: string; children: React.ReactNode; pill?: { siteName: string } }) {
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
  const label = textOf(children)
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
        data-source-pill={pill ? '' : undefined}
        className={
          pill
            ? 'mx-0.5 inline-flex max-w-full translate-y-[-1px] items-center gap-1.5 rounded-full bg-[var(--bone-6)] px-2 py-[2px] align-baseline text-[12px] font-medium leading-[1.45] text-[var(--bone-70)] no-underline transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]'
            : 'flowr-link text-[var(--brand-blue)] underline underline-offset-[3px] decoration-1 transition-colors'
        }
        onFocus={() => setOpen(true)}
        onBlur={(e) => {
          if (!e.currentTarget.parentElement?.contains(e.relatedTarget as Node | null)) setOpen(false)
        }}
      >
        {pill ? (
          <span className="truncate">{pill.siteName}</span>
        ) : (
          children
        )}
      </a>
      {open ? (
        <span className="absolute bottom-full left-0 z-50 block pb-1.5 text-left font-normal tracking-normal normal-case">
          <span className="block w-[226px] max-w-[80vw] whitespace-normal rounded-[10px] border border-[var(--bone-12)] bg-[var(--color-panel)] p-2 text-[14px] leading-normal shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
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

/** Spaces break markdown link destinations — wrap flowr/vault links containing spaces in <...>. */
export function normalizeRefLinks(text: string): string {
  return text.replace(
    /\[([^\]\n]+)\]\(((?:flowr:|notes\/|canvases\/|brain\/|tasks\/|chats\/)[^)\n]*)\)/g,
    (m, label: string, target: string) => (target.includes(' ') ? `[${label}](<${target}>)` : m),
  )
}

function extractFence(children: React.ReactNode): { code: string; language?: string } {
  const child = Array.isArray(children) ? children[0] : children
  if (isValidElement(child)) {
    const props = child.props as { className?: string; children?: React.ReactNode }
    const cls = typeof props.className === 'string' ? props.className : ''
    const language = /language-([\w+-]+)/.exec(cls)?.[1]
    return { code: textOf(props.children), language }
  }
  return { code: textOf(children) }
}

/** Hide incomplete markdown links / bare URLs at the streaming tail so raw URLs never flash. */
function hideIncompleteLinks(text: string): string {
  return text
    .replace(/!?\[[^\]\n]*\]\([^\n)]*$/, '')
    .replace(/!?\[[^\]\n]*$/, '')
    .replace(/<?https?:\/\/[^\s>)]*$/i, '')
}

/** Strip parentheses/brackets and comma separators that models wrap around citation links. */
export function cleanCitationLinks(text: string): string {
  let out = text.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const clean = label
      .trim()
      .replace(/^[\(\[\s]+/g, '')
      .replace(/[\)\]\s]+$/g, '')
      .trim()
    return `[${clean || label}](${url})`
  })
  const link = '\\[[^\\]\\n]+\\]\\([^)\\n]+\\)'
  // Parenthesised citation groups: ([A](u1), [B](u2)) → [A](u1) [B](u2)
  for (let i = 0; i < 4; i++) {
    const next = out.replace(
      new RegExp(`\\(\\s*((?:${link})(?:\\s*(?:[,;·•/]|and|&)\\s*(?:${link}))*)\\s*\\)`, 'g'),
      (_m, group: string) => group.replace(/\s*(?:[,;·•/]|and|&)\s*(?=\[)/g, ' ').trim(),
    )
    if (next === out) break
    out = next
  }
  // Adjacent citations separated only by a comma/semicolon: drop the separator.
  for (let i = 0; i < 4; i++) {
    const next = out.replace(new RegExp(`(${link})\\s*[,;]\\s*(?=${link})`, 'g'), '$1 ')
    if (next === out) break
    out = next
  }
  // Citation pills that sit before the sentence punctuation move BEHIND it: "... [Wiki](u)." → "... . [Wiki](u)"
  out = out.replace(/((?:\[[^\]\n]+\]\([^)\n]+\)\s*)+)([.!?])/g, (m, group: string, punct: string) => {
    const links = [...group.matchAll(/\[([^\]\n]+)\]\(([^)\n]+)\)/g)]
    if (!links.length) return m
    const allPills = links.every((lm) => sourcePillFor(lm[2], lm[1]) !== null)
    return allPills ? `${punct} ${group.trim()}` : m
  })
  // Keep only a few unique, important source pills: no repeats (Wikipedia & Wikiwide count as one wiki),
  // max 3 pills per answer; flowr/vault links and ordinary prose links are untouched.
  const seen = new Set<string>()
  const seenHosts = new Set<string>()
  let kept = 0
  out = out.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, (m, label: string, url: string) => {
    const pill = sourcePillFor(url, label)
    let hostKey = ''
    try {
      const u = new URL(url)
      if (u.protocol === 'http:' || u.protocol === 'https:') hostKey = u.hostname.replace(/^www\./, '').toLowerCase()
    } catch {
      /* relative/vault link */
    }
    if (!pill) {
      // Same site already used as a pill must not appear again as a link.
      if (hostKey && seenHosts.has(hostKey)) return ''
      return m
    }
    const key = /wiki/i.test(pill.siteName) ? 'wiki' : pill.siteName.toLowerCase()
    if (seen.has(key) || (hostKey && seenHosts.has(hostKey)) || kept >= 2) return ''
    seen.add(key)
    if (hostKey) seenHosts.add(hostKey)
    kept += 1
    return m
  })
  out = out.replace(/[ \t]+([.!?])/g, '$1').replace(/([.!?])[ \t]*\1+/g, '$1').replace(/\.{2,}/g, '.').replace(/[ \t]{2,}/g, ' ')
  return out
}

/** Rich markdown rendering for chat answers: GFM, safe underline, KaTeX math, code copy, tables, source pills. */
const StreamingContext = createContext(false)
const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

function MarkdownPre({ children }: { children?: React.ReactNode }) {
  const streaming = useContext(StreamingContext)
  const child = Array.isArray(children) ? children[0] : children
  const cls =
    isValidElement(child) && typeof (child.props as { className?: string }).className === 'string'
      ? (child.props as { className: string }).className
      : ''
  // Display math is rendered by KaTeX; never wrap it in a code container.
  if (/math-/.test(cls)) return <div className="my-3 overflow-x-auto">{children}</div>
  const fence = extractFence(children)
  return <CodeBlock code={fence.code} language={fence.language} streaming={streaming} />
}

const markdownComponents: Components = {
  p: ({ children }) => (
    <p className="mb-3.5 whitespace-pre-wrap break-words text-[15px] leading-[1.68] last:mb-0">{children}</p>
  ),
  a: ({ href, children }) => {
    const pill = flowrRef(href, children)
    if (pill) return pill
    const label = textOf(children)
    const sourcePill = sourcePillFor(href, label)
    if (href) return <ExternalLinkCard href={href} pill={sourcePill ? { siteName: sourcePill.siteName } : undefined}>{children}</ExternalLinkCard>
    return <span>{children}</span>
  },
  ul: ({ children }) => (
    <ul className="mb-3.5 list-disc space-y-[8px] pl-[1.65rem] marker:text-[var(--bone-90)] [&_ol]:mb-0 [&_ol]:mt-[6px] [&_ol]:space-y-[6px] [&_ol]:pl-[1.35rem] [&_ul]:mb-0 [&_ul]:mt-[6px] [&_ul]:space-y-[6px] [&_ul]:pl-[1.55rem]">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-3.5 list-decimal space-y-[8px] pl-[1.6rem] marker:font-medium marker:text-[var(--bone-90)] [&_ol]:mb-0 [&_ol]:mt-[6px] [&_ol]:space-y-[6px] [&_ol]:pl-[1.35rem] [&_ul]:mb-0 [&_ul]:mt-[6px] [&_ul]:space-y-[6px] [&_ul]:pl-[1.55rem]">
      {children}
    </ol>
  ),
  li: ({ children }) => (
    <li className="break-words pl-1 leading-[1.65] [&>p]:mb-0 [&>p+p]:mt-2 [&>ul]:mb-0 [&>ol]:mb-0">
      {children}
    </li>
  ),
  h1: ({ children }) => <h2 className="mb-2 mt-6 text-[21px] font-semibold leading-[1.3] tracking-[-0.01em] text-[var(--bone-100)]">{children}</h2>,
  h2: ({ children }) => <h3 className="mb-2 mt-6 text-[17.5px] font-semibold leading-[1.35] tracking-[-0.005em] text-[var(--bone-100)]">{children}</h3>,
  h3: ({ children }) => <h4 className="mb-1.5 mt-5 text-[16px] font-semibold leading-[1.4] text-[var(--bone-100)]">{children}</h4>,
  h4: ({ children }) => <h5 className="mb-1.5 mt-4 text-[15px] font-semibold leading-[1.45] text-[var(--bone-100)]">{children}</h5>,
  h5: ({ children }) => <h6 className="mb-1.5 mt-4 text-[14.5px] font-semibold leading-[1.45] text-[var(--bone-90)]">{children}</h6>,
  h6: ({ children }) => <h6 className="mb-1.5 mt-4 text-[14px] font-medium leading-[1.45] text-[var(--bone-70)]">{children}</h6>,
  strong: ({ children }) => <strong className="font-semibold text-[var(--bone-100)]">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  del: ({ children }) => <del className="text-[var(--bone-60)] line-through">{children}</del>,
  u: ({ children }) => <u className="underline decoration-[var(--bone-35)] underline-offset-[3px]">{children}</u>,
  ins: ({ children }) => <ins className="underline decoration-[var(--bone-35)] underline-offset-[3px]">{children}</ins>,
  sub: ({ children }) => <sub className="text-[0.78em]">{children}</sub>,
  sup: ({ children }) => <sup className="text-[0.78em]">{children}</sup>,
  blockquote: ({ children }) => (
    <blockquote className="my-4 border-l-2 border-[var(--bone-12)] pl-4 text-[var(--bone-70)] [&>p:last-child]:mb-0">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="mb-8 mt-6 border-[var(--bone-10)]" />,
  pre: MarkdownPre,
  code: ({ className: cls, children }) => {
    const isLanguage = typeof cls === 'string' && cls.startsWith('language-')
    if (isLanguage) return <code className={cls}>{children}</code>
    return (
      <code className="rounded-[5px] bg-[var(--bone-6)] px-[5.5px] py-[1.5px] font-mono text-[12.5px] text-[var(--bone-95)] [box-decoration-break:clone]">
        {children}
      </code>
    )
  },
  table: ({ children }) => (
    <div className="my-3.5 max-w-full overflow-x-auto">
      <table className="flowr-md-table w-full border-collapse text-[14px] leading-[1.5]">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead>{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr>{children}</tr>,
  th: ({ children, align }: { children?: React.ReactNode; align?: string }) => (
    <th
      style={align ? { textAlign: align as React.CSSProperties['textAlign'] } : undefined}
      className="whitespace-nowrap px-2.5 pb-1.5 pt-0.5 text-left align-bottom text-[13px] font-semibold text-[var(--bone-100)] first:pl-0 last:pr-0"
    >
      {children}
    </th>
  ),
  td: ({ children, align }: { children?: React.ReactNode; align?: string }) => (
    <td
      style={align ? { textAlign: align as React.CSSProperties['textAlign'] } : undefined}
      className="px-2.5 py-1.5 align-top text-[14px] text-[var(--bone-90)] first:pl-0 last:pr-0"
    >
      {children}
    </td>
  ),
  input: ({ checked }: { checked?: boolean }) => (
    <span
      role="checkbox"
      aria-checked={!!checked}
      aria-disabled="true"
      data-task-checkbox=""
      className="mr-2.5 inline-flex h-4 w-4 translate-y-[2px] shrink-0 items-center justify-center rounded-[4px] border border-[var(--bone-30)] bg-[var(--app-dark)] align-middle"
    >
      {checked ? <Check className="h-[10px] w-[10px] text-[var(--bone-100)]" strokeWidth={3} /> : null}
    </span>
  ),
  img: ({ src, alt }: { src?: string | Blob; alt?: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={typeof src === 'string' ? src : undefined} alt={alt ?? ''} className="my-2 max-h-[380px] max-w-full rounded-[10px] object-contain" />
  ),
}

export function ChatMarkdown({ text, className, streaming }: { text: string; className?: string; streaming?: boolean }) {
  const source = streaming ? prepareStreamingMarkdown(hideIncompleteLinks(text)) : text
  const rootRef = useRef<HTMLDivElement>(null)
  const seenWords = useRef(0)
  const prevLen = useRef(0)

  // Fade only newly revealed words (invisible → solid in ~340ms). Old words keep no animation class,
  // so React reconciliation can never make existing text transparent or re-fade it.
  useIsoLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const words = root.querySelectorAll<HTMLElement>('[data-word]')
    if (!streaming) {
      seenWords.current = words.length
      prevLen.current = source.length
      return
    }
    if (words.length === 0 || seenWords.current > words.length) seenWords.current = 0
    for (let i = seenWords.current; i < words.length; i++) {
      const el = words[i]
      el.classList.add('word-in')
      window.setTimeout(() => el.classList.remove('word-in'), 460)
    }
    seenWords.current = words.length
  }, [source, streaming])

  return (
    <div ref={rootRef} className={cn('flowr-md max-w-[650px] text-[15px] leading-[1.65] text-[var(--bone-100)]', streaming && 'is-streaming', className)}>
      <StreamingContext.Provider value={!!streaming}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
        rehypePlugins={[
          rehypeRaw,
          [rehypeSanitize, sanitizeSchema],
          [rehypeKatex, { throwOnError: false, strict: 'ignore', errorColor: 'var(--bone-60)' }],
          rehypeFade,
        ]}
        urlTransform={(url) => safeUrl(url)}
        components={markdownComponents}
      >
        {cleanCitationLinks(normalizeRefLinks(source))}
      </ReactMarkdown>
      </StreamingContext.Provider>
    </div>
  )
}
