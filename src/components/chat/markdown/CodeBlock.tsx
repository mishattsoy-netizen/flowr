'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Fenced code container with an optional language label and a copy button (hidden while streaming). */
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
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  const lang = language?.trim().toLowerCase() ?? ''
  const showHeader = !!lang || !streaming

  const copy = async () => {
    const text = code.replace(/\n$/, '')
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1600)
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <div
      data-code-block=""
      className="group/code my-3 overflow-hidden rounded-[12px] border border-[var(--bone-6)] bg-[var(--surface-nested)]"
    >
      {showHeader ? (
        <div className="flex items-center justify-between gap-3 pl-3.5 pr-2 pt-2">
          <span className="min-h-[20px] select-none font-mono text-[11px] leading-[20px] text-[var(--bone-35)]">
            {lang}
          </span>
          {!streaming ? (
            <button
              type="button"
              onClick={() => void copy()}
              aria-label={copied ? 'Copied' : 'Copy code'}
              title={copied ? 'Copied' : 'Copy code'}
              className={cn(
                'flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-60)] transition-colors',
                'hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
              )}
            >
              {copied ? (
                <Check className="h-[13px] w-[13px] text-[var(--brand-blue)]" strokeWidth={2} />
              ) : (
                <Copy className="h-[13px] w-[13px]" strokeWidth={2} />
              )}
            </button>
          ) : null}
        </div>
      ) : null}
      <pre
        className={cn(
          'overflow-x-auto px-3.5 pb-3.5 font-mono text-[13px] leading-[1.65] text-[var(--bone-90)]',
          showHeader ? 'pt-0.5' : 'pt-3.5',
        )}
      >
        <code className={lang ? `language-${lang}` : undefined}>{code.replace(/\n$/, '')}</code>
      </pre>
    </div>
  )
}
