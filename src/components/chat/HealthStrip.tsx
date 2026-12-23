'use client'

import { Tooltip } from '@/components/layout/Tooltip'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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

  const reportRef = useRef<HealthReport | null>(null)
  const confirmTimerRef = useRef<number | null>(null)
  const load = useCallback(async (confirm = false) => {
    try {
      const res = await fetch('/api/vault/health')
      if (!res.ok) return
      const next = (await res.json()) as HealthReport
      const sigOf = (r: HealthReport | null) =>
        (r?.interrupted ?? []).map((t) => `${t.chatId}:${t.turnId}`).sort().join('|')
      const prevSig = sigOf(reportRef.current)
      const nextSig = sigOf(next)
      // Never flash a newly-appeared interrupted notice from a transient journal race:
      // require it to still be there ~300ms later before showing it.
      if (nextSig && nextSig !== prevSig && !confirm) {
        if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current)
        confirmTimerRef.current = window.setTimeout(() => {
          confirmTimerRef.current = null
          void load(true)
        }, 300)
        return
      }
      reportRef.current = next
      setReport(next)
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
      if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current)
      window.removeEventListener('flowr:health-refresh', onRefresh)
      window.removeEventListener('focus', onRefresh)
    }
  }, [load])

  const openInterruptedChat = (chatId: string) => {
    void useChatStore.getState().openChat(chatId)
    useStore.getState().setActiveEntityId('chat')
  }

  // A journal exists for the whole duration of a live reply. Ignore interrupted warnings for chats
  // this renderer is actively streaming / waiting on approval (their live session dot already shows);
  // any other dirty journal (e.g. after a reload with a stale server session) still counts.
  const sessions = useChatStore((s) => s.sessions)
  const activeChatId = useChatStore((s) => s.activeChatId)
  const rootStreaming = useChatStore((s) => s.isStreaming)
  // A chat can carry its own model (saved chat's last used model, or a new chat falling back to the
  // last used one) even when flowr.yaml has no default — then the config "No model" error is moot.
  const modelLabel = useChatStore((s) => s.modelLabel)
  const modelSelection = useChatStore((s) => s.modelSelection)
  const hasChatModel = !!(modelSelection?.model?.trim() || (modelLabel && modelLabel !== 'No model selected'))
  const liveChatIds = useMemo(() => {
    const ids = new Set(
      Object.values(sessions)
        .filter((s) => s.chatId && (s.isStreaming || s.waitingApproval || s.stopping))
        .map((s) => s.chatId as string),
    )
    // The active streaming chat is live even if its session key hasn't been promoted yet.
    if (rootStreaming && activeChatId) ids.add(activeChatId)
    return ids
  }, [sessions, activeChatId, rootStreaming])
  const interrupted = useMemo(
    () => (report?.interrupted ?? []).filter((t) => !liveChatIds.has(t.chatId)),
    [report, liveChatIds],
  )

  const issues = useMemo(() => {
    const raw = (report?.checks ?? []).filter((c) => c.status !== 'ok' && !(c.id === 'model' && hasChatModel))
    const out: HealthCheck[] = []
    for (const c of raw) {
      if (c.id === 'turns') {
        if (!interrupted.length) continue
        out.push({
          ...c,
          message: `${interrupted.length} interrupted repl${interrupted.length === 1 ? 'y is' : 'ies are'} waiting in chat to resume or discard.`,
        })
      } else {
        out.push(c)
      }
    }
    return out
  }, [report, interrupted, hasChatModel])
  const signature = useMemo(
    () =>
      issues
        .map((c) =>
          c.id === 'turns'
            ? `${c.id}:${c.status}:${interrupted.map((t) => `${t.chatId}:${t.turnId}`).join(',')}`
            : `${c.id}:${c.status}`,
        )
        .join('|') + `|model:${hasChatModel ? 'set' : 'none'}`,
    [issues, interrupted, hasChatModel],
  )
  const contentRef = useRef<HTMLDivElement>(null)
  const [multiLine, setMultiLine] = useState(false)

  const hidden = !report || !issues.length || (!!dismissedSig && dismissedSig === signature)

  // A one-line warning centers icon, message and controls; a wrapped/two-line warning anchors the
  // icon to the first row and keeps the close button in the top-right corner.
  useEffect(() => {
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
    if (fix.id === 'open_models') {
      // "Choose model" opens the composer's model picker popup (same event the error cards use).
      window.dispatchEvent(new Event('flowr:open-model-picker'))
      return
    }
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
          'flex w-full gap-1.5 rounded-[12px] bg-[var(--surface-card)] py-[7px] pl-3 pr-[7px] text-[12.5px] leading-snug shadow-[inset_0_0_0_1px_var(--bone-10)]',
          multiLine ? 'items-start' : 'items-center',
        )}
        role="status"
      >
        <AlertCircle
          className={cn('mr-1.5 h-3.5 w-3.5 shrink-0', hasError ? 'text-danger' : 'text-amber-500', multiLine && 'mt-[5px]')}
          strokeWidth={2}
        />
        <div ref={contentRef} className="flex min-h-6 min-w-0 flex-1 flex-col gap-1.5">
          {issues.map((c) => {
            const isTurns = c.id === 'turns'
            const btnCls =
              'flex h-6 shrink-0 items-center justify-center rounded-[6px] px-2 text-[12px] font-medium transition-colors disabled:opacity-50'
            return (
              <div key={c.id} className="flex min-h-6 min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 pt-px text-[var(--bone-70)]">{c.message}</span>
                <div className="flex shrink-0 items-center gap-1.5">
                  {isTurns && interrupted.length ? (
                    <button
                      type="button"
                      onClick={() => openInterruptedChat(interrupted[0].chatId)}
                      className={cn(btnCls, 'bg-[var(--bone-10)] text-[var(--bone-100)] hover:bg-[var(--bone-15)]')}
                    >
                      Open interrupted chat
                    </button>
                  ) : null}
                  {c.fix ? (
                    <button
                      type="button"
                      disabled={busy === c.id}
                      onClick={() => void runFix(c, c.fix!)}
                      className={cn(btnCls, 'bg-[var(--bone-10)] text-[var(--bone-100)] hover:bg-[var(--bone-15)]')}
                    >
                      {busy === c.id ? 'Working…' : c.fix.label}
                    </button>
                  ) : null}
                  {c.id === 'memory' && c.status !== 'ok' ? (
                    <button
                      type="button"
                      disabled={busy === c.id}
                      onClick={() => void runAction(c, 'clear_memory')}
                      className={cn(btnCls, 'bg-[var(--bone-6)] text-[var(--bone-70)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] disabled:opacity-50')}
                    >
                      Clear queue
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
        <Tooltip content="Dismiss until the problem changes" delay={400}>
          <button
            type="button"
            aria-label="Dismiss health warnings"
            onClick={dismiss}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-[var(--bone-6)] text-[var(--bone-50)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
          >
            <X className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </Tooltip>
      </div>
    </div>
  )
}