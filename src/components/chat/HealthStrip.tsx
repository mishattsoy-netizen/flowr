'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, X } from 'lucide-react'
import type { HealthCheck, HealthFix, HealthReport } from '@/lib/health'
import { useStore } from '@/data/store'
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
    const t = window.setInterval(() => void load(), 60_000)
    return () => window.clearInterval(t)
  }, [load])

  const issues = useMemo(() => (report?.checks ?? []).filter((c) => c.status !== 'ok'), [report])
  const signature = useMemo(() => issues.map((c) => `${c.id}:${c.status}`).join('|'), [issues])

  const dismiss = () => {
    setDismissedSig(signature)
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(DISMISS_KEY, signature)
    } catch {
      /* ignore */
    }
  }

  if (!report || !issues.length || (dismissedSig && dismissedSig === signature)) return null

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
    <div
      className="mx-auto mb-2 flex w-full max-w-[800px] items-start gap-2 rounded-[10px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-3 py-2 text-[12.5px] leading-snug"
      role="status"
    >
      <AlertCircle
        className={cn('mt-[1px] h-3.5 w-3.5 shrink-0', hasError ? 'text-danger' : 'text-amber-500')}
        strokeWidth={2}
      />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        {issues.map((c) => (
          <span key={c.id} className="inline-flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="text-[var(--bone-70)]">{c.message}</span>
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
        className="mt-[1px] shrink-0 text-[var(--bone-45)] transition-colors hover:text-[var(--bone-100)]"
      >
        <X className="h-3.5 w-3.5" strokeWidth={2} />
      </button>
    </div>
  )
}
