'use client'

import { Tooltip } from '@/components/layout/Tooltip'
import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { cn } from '@/lib/utils'

const LANG_ALIASES: Record<string, string> = {
  js: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  tsx: 'tsx',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  console: 'bash',
  md: 'markdown',
  yml: 'yaml',
  rs: 'rust',
  'c++': 'cpp',
  cs: 'csharp',
  rb: 'ruby',
  ps1: 'powershell',
  pwsh: 'powershell',
  plaintext: 'text',
  txt: 'text',
}

function normalizeLang(lang: string): string {
  const l = lang.trim().toLowerCase()
  return LANG_ALIASES[l] ?? l
}

/** Fenced code container with optional language label, Shiki highlighting (after streaming) and copy. */
export function CodeBlock({
  code,
  language,
  streaming,
}: {
  code: string
  language?: string
  streaming?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const [html, setHtml] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current)
      if (showTimer.current) clearTimeout(showTimer.current)
    }
  }, [])

  const lang = language?.trim().toLowerCase() ?? ''
  const showHeader = !!lang || !streaming
  const plainCode = code.replace(/\n$/, '')

  useEffect(() => {
    setHtml(null)
    if (streaming || !lang) return
    let cancelled = false
    const highlight = async () => {
      try {
        const { codeToHtml } = await import('shiki')
        const dark = typeof document === 'undefined' || document.documentElement.classList.contains('dark')
        const out = await codeToHtml(plainCode, {
          lang: normalizeLang(lang),
          theme: dark ? 'github-dark-default' : 'github-light-default',
        })
        if (!cancelled) setHtml(out)
      } catch {
        /* unknown language or highlighter unavailable: keep plain code */
      }
    }
    void highlight()
    return () => {
      cancelled = true
    }
  }, [plainCode, lang, streaming])

  const copy = async () => {
    let ok = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(plainCode)
        ok = true
      }
    } catch {
      /* fall back to execCommand below (unfocused window / denied permission) */
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea')
        ta.value = plainCode
        ta.setAttribute('readonly', '')
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        ok = document.execCommand('copy')
        document.body.removeChild(ta)
      } catch {
        ok = false
      }
    }
    if (!ok) return
    // Weighted feedback: let the press settle briefly, then crossfade Copy → Check instead of snapping.
    if (showTimer.current) clearTimeout(showTimer.current)
    if (timer.current) clearTimeout(timer.current)
    showTimer.current = setTimeout(() => {
      setCopied(true)
      timer.current = setTimeout(() => setCopied(false), 1800)
    }, 130)
  }

  return (
    <div
      data-code-block=""
      className="group/code my-3.5 overflow-hidden rounded-[12px] border border-[var(--bone-6)] bg-[var(--surface-nested)]"
    >
      {showHeader ? (
        <div className="flex items-center justify-between gap-3 pl-3.5 pr-2 pt-2">
          <span className="min-h-[20px] select-none font-mono text-[11px] leading-[20px] text-[var(--bone-35)]">
            {lang}
          </span>
          {!streaming ? (
            <Tooltip content={copied ? 'Copied' : 'Copy code'} delay={300}>
              <button
                type="button"
                onClick={() => void copy()}
                aria-label={copied ? 'Copied' : 'Copy code'}
                className={cn(
                  'btn-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-60)] transition-colors',
                  'hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
                )}
              >
              <span className="relative flex h-[13px] w-[13px] items-center justify-center">
                <Copy
                  className={cn(
                    'absolute h-[13px] w-[13px] transition-all duration-200 ease-out',
                    copied ? 'scale-50 opacity-0' : 'scale-100 opacity-100',
                  )}
                  strokeWidth={2}
                />
                <Check
                  className={cn(
                    'absolute h-[13px] w-[13px] text-[var(--brand-blue)] transition-all duration-200 ease-out',
                    copied ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
                  )}
                  strokeWidth={2}
                />
              </span>
            </button>
            </Tooltip>
          ) : null}
        </div>
      ) : null}
      {html ? (
        // Shiki escapes the source and emits only its own styled spans — no raw model HTML is injected.
        <div
          className="flowr-code-shiki overflow-x-auto px-3.5 pb-3.5 pt-0.5"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <pre
          className={cn(
            'overflow-x-auto px-3.5 pb-3.5 font-mono text-[13px] leading-[1.65] text-[var(--bone-90)]',
            showHeader ? 'pt-0.5' : 'pt-3.5',
          )}
        >
          <code className={lang ? `language-${lang}` : undefined}>{plainCode}</code>
        </pre>
      )}
    </div>
  )
}