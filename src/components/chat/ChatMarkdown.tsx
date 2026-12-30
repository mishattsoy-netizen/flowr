'use client'

import React, { createContext, isValidElement, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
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
import { openUrlInBrowserPane } from '@/lib/openTargets'
import { prepareStreamingMarkdown } from '@/lib/chat/streamMarkdown'
import { CodeBlock } from './markdown/CodeBlock'
import { rehypeFade } from './markdown/rehypeFade'
import { siteNameFor, sourcePillFor } from './markdown/SourcePill'

const REF_KINDS: VaultRefKind[] = ['note', 'task', 'canvas', 'folder', 'brain', 'skill', 'plugin', 'chat', 'file']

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
  if (/^(flowr:|flowr-source:|notes\/|canvases\/|brain\/|tasks\/|chats\/|\/|#)/i.test(url)) return url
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
  return <VaultRefPill kind={kind} title={title} path={path} split />
}

/** Hover card for external links/emails in chat answers: favicon (or @), title, dimmed link, Open + Copy. */
function ExternalLinkCard({ href, children, pill }: { href: string; children: React.ReactNode; pill?: { siteName: string } }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const isMail = href.toLowerCase().startsWith('mailto:')
  const isWeb = /^https?:\/\//i.test(href)
  const openHref = (e: React.MouseEvent) => {
    if (!isWeb || e.metaKey || e.ctrlKey || e.shiftKey) return
    e.preventDefault()
    e.stopPropagation()
    openUrlInBrowserPane(href)
  }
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
        onClick={openHref}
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
                  <AtSign className="h-4 w-4 text-[var(--bone-100)] opacity-70" strokeWidth={2} />
                ) : (
                  <>
                    <Globe className="h-4 w-4 text-[var(--bone-100)] opacity-60" strokeWidth={2} />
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
                className="flex h-7 flex-1 items-center justify-center gap-1 rounded-[6px] bg-[var(--bone-6)] text-[12.5px] font-medium leading-none text-[var(--bone-100)] opacity-70 transition-[opacity,background-color] hover:bg-[var(--hover-bg)] hover:opacity-100"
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
                onClick={openHref}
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

/** Hide incomplete math / table fragments at the streaming tail so raw $... or | | never flashes. */
export function stripStreamingIncomplete(text: string): string {
  let out = text
  // Scan trailing math state across lines, skipping fenced code and table rows (a `$$` inside a
  // table cell is a price, not display math). Unclosed display/inline math is hidden until closed.
  const lines = out.split('\n')
  let inFence = false
  let math: { kind: 'display' | 'inline'; line: number; col: number } | null = null
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    if (/^\s*\|/.test(line) && !math) continue
    for (let j = 0; j < line.length; j++) {
      const ch = line[j]
      if (ch === '\\') {
        j++
        continue
      }
      if (ch !== '$') continue
      if (!math) {
        if (line[j + 1] === '$') {
          math = { kind: 'display', line: li, col: j }
          j++
        } else {
          math = { kind: 'inline', line: li, col: j }
        }
      } else if (math.kind === 'display') {
        if (line[j + 1] === '$') {
          math = null
          j++
        }
      } else if (line[j + 1] !== '$') {
        math = null
      }
    }
  }
  if (math) {
    lines[math.line] = lines[math.line].slice(0, math.col)
    lines.length = math.line + 1
  }
  // While streaming, a table line is only complete once its newline has arrived. Holding the
  // unterminated trailing table line prevents partial rows from repeatedly appearing/disappearing
  // (and replaying their fade/slide animation) as each cell/pipe streams in.
  if (lines.length) {
    const last = lines.length - 1
    if (lines[last].trim() !== '' && /^\s*\|/.test(lines[last])) lines.splice(last, 1)
  }
  // Complete the table handling on the trimmed lines.
  let end = lines.length - 1
  while (end >= 0 && lines[end].trim() === '') end--
  end = lines.length - 1
  while (end >= 0 && lines[end].trim() === '') end--
  if (end >= 0 && /^\s*\|/.test(lines[end])) {
    let start = end
    while (start >= 0 && /^\s*\|/.test(lines[start])) start--
    const block = lines.slice(start + 1, end + 1)
    const sepIdx = block.findIndex((l) => /^\s*\|?\s*:?-{2,}/.test(l))
    // Hide the table until the header, separator, and at least one complete data row exist, so it
    // appears with final column widths (no header-only frame that shifts when rows arrive).
    if (sepIdx < 0 || block.length <= sepIdx + 1) lines.splice(start + 1, block.length)
  }
  out = lines.join('\n')
  return out
}

/** Models often put a formula alone on a line with single `$...$`; render it as display math. */
function promoteStandaloneMath(text: string): string {
  if (!text.includes('$')) return text
  const lines = text.split('\n')
  const out: string[] = []
  for (const line of lines) {
    // Model output often uses `$$...$$` on one line; remark-math treats that as inline math unless
    // the fences sit on their own lines. Also promote standalone single-dollar `$...$` lines.
    const dm = /^([ \t]*)\$\$(.+?)\$\$[ \t]*$/.exec(line)
    const m = dm ? null : /^([ \t]*)\$(?!\$)([^\n$]+?)\$(?!\$)[ \t]*$/.exec(line)
    const match = dm ? ([dm[0], dm[1], dm[2]] as const) : m
    if (match && /[\\^_=]/.test(match[2]) && !match[2].includes('$$')) {
      if (out.length && out[out.length - 1].trim() !== '') out.push('')
      out.push(`${match[1]}$$`)
      out.push(`${match[1]}${match[2]}`)
      out.push(`${match[1]}$$`)
      out.push('')
    } else {
      out.push(line)
    }
  }
  return out.join('\n')
}

const SOURCE_PREFIX = 'flowr-source:'
const stripSrc = (url: string) => (url.startsWith(SOURCE_PREFIX) ? url.slice(SOURCE_PREFIX.length) : url)
const isExternal = (url: string) => /^https?:\/\//i.test(stripSrc(url))

function markSourceLink(m: string, label: string, url: string): string {
  if (!isExternal(url)) return m
  return `[${label}](${url.startsWith(SOURCE_PREFIX) ? url : SOURCE_PREFIX + url})`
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
  for (let i = 0; i < 4; i++) {
    const next = out.replace(
      new RegExp(`\\(\\s*((?:${link})(?:\\s*(?:[,;·•/]|and|&)\\s*(?:${link}))*)\\s*\\)`, 'g'),
      (_m, group: string) =>
        group
          .replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, markSourceLink)
          .replace(/\s*(?:[,;·•/]|and|&)\s*(?=\[)/g, ' ')
          .trim(),
    )
    if (next === out) break
    out = next
  }
  for (let i = 0; i < 4; i++) {
    const next = out.replace(new RegExp(`(${link})\\s*[,;]\\s*(?=${link})`, 'g'), '$1 ')
    if (next === out) break
    out = next
  }
  // Links right after sentence punctuation are citations → force pill styling.
  out = out.replace(/([.!?])[ \t]+\[([^\]\n]+)\]\(([^)\n]+)\)/g, (m, p: string, label: string, url: string) => {
    if (!isExternal(url) || url.startsWith(SOURCE_PREFIX) || !sourcePillFor(stripSrc(url), label)) return m
    return `${p} [${label}](${SOURCE_PREFIX}${url})`
  })
  // Citation pills that sit before sentence punctuation move BEHIND it.
  out = out.replace(/((?:\[[^\]\n]+\]\([^)\n]+\)\s*)+)([.!?])/g, (m, group: string, punct: string) => {
    const links = [...group.matchAll(/\[([^\]\n]+)\]\(([^)\n]+)\)/g)]
    if (!links.length) return m
    const allPills = links.every((lm) => lm[2].startsWith(SOURCE_PREFIX) || sourcePillFor(stripSrc(lm[2]), lm[1]) !== null)
    return allPills ? `${punct} ${group.trim()}` : m
  })
  const seen = new Set<string>()
  const seenHosts = new Set<string>()
  let kept = 0
  out = out.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, (m, label: string, url: string) => {
    const realUrl = stripSrc(url)
    const forced = url.startsWith(SOURCE_PREFIX)
    const pill = sourcePillFor(realUrl, label)
    let hostKey = ''
    try {
      const u = new URL(realUrl)
      if (u.protocol === 'http:' || u.protocol === 'https:') hostKey = u.hostname.replace(/^www\./, '').toLowerCase()
    } catch {
      /* vault/relative link */
    }
    if (!pill && !forced) return hostKey && seenHosts.has(hostKey) ? '' : m
    let siteName = pill?.siteName ?? label
    try {
      if (!pill) siteName = siteNameFor(new URL(realUrl).hostname, label)
    } catch {
      /* keep label */
    }
    const key = /wiki/i.test(siteName) ? 'wiki' : siteName.toLowerCase()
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

function elementText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(elementText).join('')
  if (isValidElement(node)) {
    const p = node.props as { children?: React.ReactNode }
    return elementText(p.children)
  }
  return ''
}

/** Existing table rows stay byte-identical during streaming (no re-render / flash). */
const StableTableRow = memo(
  function StableTableRow({ children }: { children?: React.ReactNode }) {
    return <tr>{children}</tr>
  },
  (prev, next) => elementText(prev.children) === elementText(next.children),
)

function extractTableRows(node: React.ReactNode, rows: string[][] = []): string[][] {
  if (Array.isArray(node)) {
    node.forEach((n) => extractTableRows(n, rows))
    return rows
  }
  if (!isValidElement(node)) return rows
  const kids = React.Children.toArray((node.props as { children?: React.ReactNode }).children)
  const cells = kids.filter(
    (k): k is React.ReactElement =>
      isValidElement(k) &&
      (k.type === 'td' || k.type === 'th' || k.type === markdownComponents.td || k.type === markdownComponents.th),
  )
  if (cells.length > 0) {
    rows.push(cells.map((c) => elementText((c.props as { children?: React.ReactNode }).children).trim()))
    return rows
  }
  kids.forEach((k) => extractTableRows(k, rows))
  return rows
}

function computeTableColWidths(rows: string[][]): number[] | null {
  if (rows.length < 2) return null
  const cols = Math.max(...rows.map((r) => r.length))
  const weights = Array.from({ length: cols }, (_, i) => {
    const maxLen = Math.max(...rows.map((r) => (r[i] ?? '').length), 1)
    // Approximate rendered width: characters × factor + cell padding, capped so one long
    // description doesn't starve narrow numeric/provider columns.
    return Math.min(44, Math.max(6.5, maxLen * 0.75 + 4))
  })
  const sumW = weights.reduce((a, b) => a + b, 0) || 1
  // Blend content-length shares with longest-token shares so inline code / URLs get room without
  // letting one long token dominate the whole table.
  const needs = colTokenNeeds(rows, cols)
  const sumN = needs.reduce((a, b) => a + b, 0) || 1
  return weights.map((w, i) => ((w / sumW) * 100 + (needs[i] / sumN) * 100) / 2)
}

/** Per-column required width (px) for the longest unbreakable token in any cell. */
function colTokenNeeds(rows: string[][], cols: number): number[] {
  return Array.from({ length: cols }, (_, i) => {
    const longest = Math.max(
      1,
      ...rows.map((r) => Math.max(0, ...(r[i] ?? '').split(/\s+/).map((t) => t.replace(/`/g, '').length))),
    )
    return Math.min(260, Math.max(56, longest * 8.2 + 30))
  })
}

/**
 * Minimum table width (px) so every column is at least as wide as its longest unbreakable token
 * (inline code / URLs never wrap mid-token). Columns keep their blended shares from `widths`;
 * when a share would make a token overflow, the whole table widens and scrolls instead.
 */
function tableMinWidthPx(rows: string[][], widths: number[] | null): number {
  if (!rows.length || !widths) return 0
  const cols = Math.max(...rows.map((r) => r.length))
  if (cols < 2) return 0
  const needs = colTokenNeeds(rows, cols)
  let total = needs.reduce((a, b) => a + b, 0)
  let minTotal = 0
  for (let i = 0; i < cols; i += 1) {
    const share = (widths[i] ?? 0) / 100
    if (share > 0) minTotal = Math.max(minTotal, needs[i] / share)
  }
  return Math.round(Math.max(total, minTotal))
}

/** Table with content-proportional widths locked on the first complete row (no shifts while rows stream). */
function ChatTable({ children }: { children?: React.ReactNode }) {
  const widthsRef = useRef<number[] | null>(null)
  if (!widthsRef.current) widthsRef.current = computeTableColWidths(extractTableRows(children))
  const widths = widthsRef.current
  // Wide tables scroll sideways inside the thread; the min width keeps every column at least as
  // wide as its longest unbreakable token so cells never squash or overlap.
  const minWidth = tableMinWidthPx(extractTableRows(children), widths)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [fade, setFade] = useState({ left: false, right: false })
  const [bar, setBar] = useState({ show: false, canScroll: false, leftPct: 0, widthPct: 100 })
  const [barHover, setBarHover] = useState(false)
  const dragRef = useRef<{ startX: number; startScroll: number; trackW: number; scrollW: number } | null>(null)

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => {
      const left = el.scrollLeft > 2
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
      setFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }))
      const canScroll = el.scrollWidth > el.clientWidth + 1
      const widthPct = canScroll ? Math.max(8, (el.clientWidth / el.scrollWidth) * 100) : 100
      const leftPct = canScroll ? (el.scrollLeft / el.scrollWidth) * 100 : 0
      setBar((prev) => {
        const next = { show: prev.show, canScroll, leftPct, widthPct }
        return prev.canScroll === next.canScroll && Math.abs(prev.leftPct - next.leftPct) < 0.05 && Math.abs(prev.widthPct - next.widthPct) < 0.05
          ? prev
          : next
      })
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      ro.disconnect()
    }
    // Re-measure when the table content changes (streaming rows grow scrollWidth).
  }, [minWidth, widths])

  // The custom scrollbar only appears while the table (or its bottom edge) is hovered.
  const setShown = (show: boolean) => setBar((prev) => (prev.show === show ? prev : { ...prev, show }))

  const startBarDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current
    if (!el) return
    e.preventDefault()
    e.stopPropagation()
    const track = (e.currentTarget.parentElement as HTMLElement | null)?.getBoundingClientRect()
    dragRef.current = {
      startX: e.clientX,
      startScroll: el.scrollLeft,
      trackW: track?.width ?? el.clientWidth,
      scrollW: el.scrollWidth,
    }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const moveBarDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    const el = scrollRef.current
    if (!d || !el) return
    const dx = e.clientX - d.startX
    const maxScroll = d.scrollW - el.clientWidth
    el.scrollLeft = Math.max(0, Math.min(maxScroll, d.startScroll + (dx / Math.max(1, d.trackW)) * d.scrollW))
  }
  const endBarDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null
    try {
      ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
    } catch {
      /* already released */
    }
  }

  return (
    <div
      className="relative mb-6 mt-3.5 max-w-full"
      onPointerEnter={() => setShown(true)}
      onPointerLeave={() => {
        if (!dragRef.current) setShown(false)
        setBarHover(false)
      }}
      onPointerMove={(e) => {
        // "Close to the scrollbar": the bottom 22px of the table shows the handle too.
        const r = e.currentTarget.getBoundingClientRect()
        setShown(e.clientY > r.bottom - 22 || r.top <= e.clientY)
      }}
    >
      <div ref={scrollRef} className="flowr-md-table-scroll max-w-full overflow-x-auto">
        <table
          className="flowr-md-table w-full table-fixed border-collapse text-[14px] leading-[1.5]"
          style={minWidth ? { minWidth: `max(100%, ${minWidth}px)` } : undefined}
        >
          {widths ? (
            <colgroup>
              {widths.map((w, i) => (
                <col key={i} style={{ width: `${w.toFixed(2)}%` }} />
              ))}
            </colgroup>
          ) : null}
          {children}
        </table>
      </div>
      {/* Fade out the side that hides more of the table. */}
      {fade.left ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-8 transition-opacity duration-150"
          style={{ background: 'linear-gradient(to right, var(--app-background) 0%, transparent 100%)' }}
        />
      ) : null}
      {fade.right ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-8 transition-opacity duration-150"
          style={{ background: 'linear-gradient(to left, var(--app-background) 0%, transparent 100%)' }}
        />
      ) : null}
      {/* Custom scrollbar: fades in only while the table / its bottom edge is hovered. */}
      {bar.canScroll ? (
        <div
          aria-hidden={!bar.show}
          className="absolute inset-x-0 bottom-0 h-[10px]"
          style={{ pointerEvents: bar.show ? 'auto' : 'none' }}
        >
          <div
            role="scrollbar"
            aria-orientation="horizontal"
            aria-valuenow={Math.round(bar.leftPct)}
            aria-valuemin={0}
            aria-valuemax={100}
            onPointerDown={startBarDrag}
            onPointerMove={moveBarDrag}
            onPointerUp={endBarDrag}
            onPointerCancel={endBarDrag}
            onPointerEnter={() => setBarHover(true)}
            onPointerLeave={() => setBarHover(false)}
            className="absolute bottom-[2px] h-[6px] cursor-pointer rounded-full"
            style={{
              left: `${bar.leftPct}%`,
              width: `${bar.widthPct}%`,
              backgroundColor: barHover ? 'var(--bone-30)' : 'var(--bone-15)',
              opacity: bar.show ? 1 : 0,
              transition: 'opacity 180ms ease, background-color 140ms ease',
            }}
          />
        </div>
      ) : null}
    </div>
  )
}

const markdownComponents: Components = {
  p: ({ children }) => (
    <p className="mb-3.5 whitespace-pre-wrap break-words text-[15px] leading-[1.68] last:mb-0">{children}</p>
  ),
  a: ({ href, children }) => {
    const pill = flowrRef(href, children)
    if (pill) return pill
    const label = textOf(children)
    if (href?.startsWith('flowr-source:')) {
      const real = href.slice('flowr-source:'.length)
      const forced = sourcePillFor(real, label)
      let siteName = forced?.siteName ?? label
      try {
        siteName = forced?.siteName ?? siteNameFor(new URL(real).hostname, label)
      } catch {
        /* keep label */
      }
      return <ExternalLinkCard href={real} pill={{ siteName }}>{children}</ExternalLinkCard>
    }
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
      <code className="rounded-[5px] bg-[var(--bone-6)] px-[5.5px] py-[1.5px] font-mono text-[12.5px] text-[var(--bone-90)] [box-decoration-break:clone]">
        {children}
      </code>
    )
  },
  table: ChatTable,
  thead: ({ children }) => <thead>{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <StableTableRow>{children}</StableTableRow>,
  th: ({ children, align }: { children?: React.ReactNode; align?: string }) => (
    <th
      style={align ? { textAlign: align as React.CSSProperties['textAlign'] } : undefined}
      className="whitespace-normal break-words px-2.5 pb-1.5 pt-0.5 text-left align-bottom text-[13px] font-semibold text-[var(--bone-100)] first:pl-0 last:pr-0"
    >
      <div className="table-cell-reveal">{children}</div>
    </th>
  ),
  td: ({ children, align }: { children?: React.ReactNode; align?: string }) => (
    <td
      style={align ? { textAlign: align as React.CSSProperties['textAlign'] } : undefined}
      className="break-words px-2.5 py-1.5 align-top text-[14px] text-[var(--bone-90)] first:pl-0 last:pr-0"
    >
      <div className="table-cell-reveal">{children}</div>
    </td>
  ),
  input: ({ checked }: { checked?: boolean }) => (
    <span
      role="checkbox"
      aria-checked={!!checked}
      aria-disabled="true"
      data-task-checkbox=""
      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-[var(--bone-30)] bg-[var(--app-dark)]"
    >
      {checked ? <Check className="h-[10px] w-[10px] text-[var(--bone-100)]" strokeWidth={3} /> : null}
    </span>
  ),
  img: ({ src, alt }: { src?: string | Blob; alt?: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={typeof src === 'string' ? src : undefined} alt={alt ?? ''} className="my-2 max-h-[380px] max-w-full rounded-[10px] object-contain" />
  ),
}

/** Split markdown into top-level blocks (blank-line separated, fence/math aware) so completed
 *  blocks can be memoized and only the growing block re-renders during reveal. */
function splitMarkdownBlocks(src: string): string[] {
  const lines = src.split('\n')
  const blocks: string[] = []
  let cur: string[] = []
  let inFence = false
  let inMath = false
  const flush = () => {
    if (!cur.length) return
    const t = cur.join('\n').trim()
    if (t) blocks.push(t)
    cur = []
  }
  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence
      cur.push(line)
      continue
    }
    if (!inFence) {
      // Table rows may contain literal `$$` prices; never let them toggle math-block splitting.
      if (!/^\s*\|/.test(line)) {
        const dd = (line.match(/(^|[^\\])\$\$/g) || []).length
        if (inMath) {
          if (dd % 2 === 1) inMath = false
        } else if (dd % 2 === 1) {
          inMath = true
        }
      }
      if (line.trim() === '' && !inMath) {
        flush()
        continue
      }
    }
    cur.push(line)
  }
  flush()
  return blocks.length ? blocks : [src]
}

/** One memoized markdown block; earlier blocks don't re-parse while the last one streams in. */
const MarkdownBlock = memo(function MarkdownBlock({ block }: { block: string }) {
  return (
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
      {block}
    </ReactMarkdown>
  )
})

export function ChatMarkdown({ text, className, streaming }: { text: string; className?: string; streaming?: boolean }) {
  const source = useMemo(() => {
    const base = promoteStandaloneMath(text)
    return streaming
      ? prepareStreamingMarkdown(hideIncompleteLinks(stripStreamingIncomplete(hideIncompleteLinks(base)))).replace(/\*{4,}/g, '')
      : base
  }, [text, streaming])
  const cleaned = useMemo(() => cleanCitationLinks(normalizeRefLinks(source)), [source])
  const blocks = useMemo(() => splitMarkdownBlocks(cleaned), [cleaned])
  const rootRef = useRef<HTMLDivElement>(null)
  const lastWordCount = useRef(0)
  const lastFormulaCount = useRef(0)
  const lastRowCount = useRef(0)
  const mountedRef = useRef(false)

  // Reveal animation is strictly sequential: only words appended since the previous render
  // (indices >= previous rendered word count) start their fade. Earlier words — mid-fade or
  // finished — are never touched again, never remounted with a class, and never re-fade.
  useIsoLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    // Table cells appear as complete rows; animating them looks like row flashing, so only
    // prose words participate in the sequential fade.
    const words = [...root.querySelectorAll<HTMLElement>('[data-word]')].filter((el) => !el.closest('table'))
    const formulas = root.querySelectorAll<HTMLElement>('.katex')
    // Remounting mid-reveal (chat switch / tab restore) must not replay the fade for existing text.
    const rows = root.querySelectorAll<HTMLElement>('thead tr, tbody tr')
    if (!mountedRef.current) {
      mountedRef.current = true
      lastWordCount.current = words.length
      lastFormulaCount.current = formulas.length
      lastRowCount.current = rows.length
      return
    }
    if (!streaming) {
      lastWordCount.current = words.length
      lastFormulaCount.current = formulas.length
      lastRowCount.current = rows.length
      return
    }
    if (words.length === 0 && formulas.length === 0 && rows.length === 0) {
      lastWordCount.current = 0
      lastFormulaCount.current = 0
      lastRowCount.current = 0
      return
    }
    // Structure can temporarily remove words (raw math hidden, links becoming pills): clamp the
    // cursor so a later appended tail still fades, while remaining earlier words stay static.
    if (words.length < lastWordCount.current) lastWordCount.current = words.length
    const startWord = lastWordCount.current
    for (let i = startWord; i < words.length; i++) {
      // Keep the class: the animation holds opacity 1 at its end, and not removing the class
      // means there is no style/layer change when the fade settles (no text shift).
      words[i].classList.add('word-in')
    }
    lastWordCount.current = words.length

    if (formulas.length < lastFormulaCount.current) lastFormulaCount.current = formulas.length
    const startFormula = lastFormulaCount.current
    for (let i = startFormula; i < formulas.length; i++) {
      formulas[i].classList.add('word-in')
    }
    lastFormulaCount.current = formulas.length

    // Table rows appear complete and fade once, one by one as they are revealed; memoized prior
    // rows are never touched again.
    if (rows.length < lastRowCount.current) lastRowCount.current = rows.length
    for (let i = lastRowCount.current; i < rows.length; i++) {
      // Keep row-in: animation fill holds opacity 1 / translateY(0), and leaving the class on the
      // row avoids a compositing-layer teardown (which caused a tiny text shift when it settled).
      rows[i].classList.add('row-in')
    }
    lastRowCount.current = rows.length
  }, [source, streaming])

  return (
    <div ref={rootRef} className={cn('flowr-md max-w-[650px] text-[15px] leading-[1.65] text-[var(--bone-100)]', streaming && 'is-streaming', className)}>
      <StreamingContext.Provider value={!!streaming}>
        {blocks.map((block, i) => (
          <MarkdownBlock key={i} block={block} />
        ))}
      </StreamingContext.Provider>
    </div>
  )
}
