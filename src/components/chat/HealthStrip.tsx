'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, X } from 'lucide-react'
import type { HealthCheck, HealthFix, HealthReport } from '@/lib/health'
import { useStore } from '@/data/store'
import { useChatStore } from '@/data/chatStore'
import { cn } from '@/lib/utils'

const DISMISS_KEY = 'flowr.health.dismissed'

function fixActionId(fix: HealthFix): string | null {
  if (fix.id === 'open_models') return null
  if (fix.id === 'open_providers') return null
  if (fix.id === 'open_system') return null
  return fix.id
}

function settingsTabFor(fix: HealthFix): 'models' | 'providers' | 'system' | null {
  if (fix.id === 'open_models') return 'models'
  if (fix.id === 'open_providers') return 'providers'
  if (fix.id === 'open_system') return 'system'
  return null
}

/**
 * Quiet preflight health strip (Slice 5d.4): shows only actionable warnings/errors,
 * each with its fix button. Never a scary full-width banner.
 */
export function HealthStrip() {
  const [report, setReport] = useState<HealthReport | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dismissedSig, setDismissedSig] = useState<string>(() => {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(DISMISS_KEY) ?? '' : ''
    } catch {
      return ''
    }
  })

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/vault/health')
      if (!res.ok) return
      setReport((await res.json()) as HealthReport)
    } catch {
      /* health check is advisory */
    }
  }, [])

  useEffect(() => {
    void load()
    const onRefresh = () => void load()
    window.addEventListener('flowr:health-refresh', onRefresh)
    window.addEventListener('focus', onRefresh)
    const t = window.setInterval(() => void load(), 60_000)
    return () => {
      window.clearInterval(t)
      window.removeEventListener('flowr:health-refresh', onRefresh)
      window.removeEventListener('focus', onRefresh)
    }
  }, [load])

  const openInterruptedChat = (chatId: string) => {
    void useChatStore.getState().openChat(chatId)
    useStore.getState().setActiveEntityId('chat')
  }

  const issues = useMemo(() => (report?.checks ?? []).filter((c) => c.status !== 'ok'), [report])
  const signature = useMemo(
    () =>
      issues
        .map((c) =>
          c.id === 'turns'
            ? `${c.id}:${c.status}:${(report?.interrupted ?? []).map((t) => `${t.chatId}:${t.turnId}`).join(',')}`
            : `${c.id}:${c.status}`,
        )
        .join('|'),
    [issues, report],
  )
  const contentRef = useRef<HTMLDivElement>(null)
  const [multiLine, setMultiLine] = useState(false)

  const hidden = !report || !issues.length || (dismissedSig && dismissedSig === signature)

  // A one-line warning centers icon, message and controls; a wrapped/two-line warning anchors the
  // icon to the first row and keeps the close button in the top-right corner.
  useLayoutEffect(() => {
    if (hidden) return
    const el = contentRef.current
    if (!el) return
    const measure = () => {
      const kids = Array.from(el.children) as HTMLElement[]
      const tops = new Set(kids.map((k) => Math.round(k.getBoundingClientRect().top)))
      const wrapped = kids.some((k) => k.getBoundingClientRect().height > 30) || el.getBoundingClientRect().height > 30
      setMultiLine(tops.size > 1 || wrapped)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [hidden, report, issues])

  const dismiss = () => {
    setDismissedSig(signature)
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(DISMISS_KEY, signature)
    } catch {
      /* ignore */
    }
  }

  if (hidden) return null

  const runAction = async (check: HealthCheck, action: string) => {
    if (busy) return
    setBusy(check.id)
    try {
      const res = await fetch('/api/vault/health', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      if (res.ok) setReport((await res.json()) as HealthReport)
      else void load()
    } catch {
      /* keep the strip; user can retry */
    } finally {
      setBusy(null)
    }
  }

  const runFix = async (check: HealthCheck, fix: HealthFix) => {
    const tab = settingsTabFor(fix)
    if (tab) {
      useStore.getState().openModal({ kind: 'settings', tab } as never)
      return
    }
    const action = fixActionId(fix)
    if (!action) return
    await runAction(check, action)
  }

  const hasError = issues.some((c) => c.status === 'error')

  return (
    // Same 800px column + 28px gutter as Composer, so the strip aligns edge-to-edge with the message bar.
    <div className="mx-auto mb-2 w-full max-w-[800px] px-7">
      <div
        className={cn(
          'flex w-full gap-[7px] rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] p-1.5 text-[12.5px] leading-snug',
          multiLine ? 'items-start' : 'items-center',
        )}
        role="status"
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center">
          <AlertCircle
            className={cn('h-3.5 w-3.5 shrink-0', hasError ? 'text-danger' : 'text-amber-500')}
            strokeWidth={2}
          />
        </span>
        <div ref={contentRef} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          {issues.map((c) => (
            <span key={c.id} className="inline-flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="pt-px text-[var(--bone-70)]">{c.message}</span>
              {c.id === 'turns' && report?.interrupted?.length ? (
                <button
                  type="button"
                  onClick={() => openInterruptedChat(report.interrupted[0].chatId)}
                  className="flex h-6 items-center justify-center rounded-[6px] bg-[var(--bone-10)] px-2 text-[12px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)]"
                >
                  Open interrupted chat
                </button>
              ) : null}
              {c.fix ? (
                <button
                  type="button"
                  disabled={busy === c.id}
                  onClick={() => void runFix(c, c.fix!)}
                  className="flex h-6 items-center justify-center rounded-[6px] bg-[var(--bone-10)] px-2 text-[12px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50"
                >
                  {busy === c.id ? 'Working…' : c.fix.label}
                </button>
              ) : null}
              {c.id === 'memory' && c.status !== 'ok' ? (
                <button
                  type="button"
                  disabled={busy === c.id}
                  onClick={() => void runAction(c, 'clear_memory')}
                  className="flex h-6 items-center justify-center rounded-[6px] bg-[var(--bone-6)] px-2 text-[12px] font-medium text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] disabled:opacity-50"
                >
                  Clear queue
                </button>
              ) : null}
            </span>
          ))}
        </div>
        <button
          type="button"
          aria-label="Dismiss health warnings"
          title="Dismiss until the problem changes"
          onClick={dismiss}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-[var(--bone-6)] text-[var(--bone-50)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
        >
          <X className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>
    </div>
  )
}
