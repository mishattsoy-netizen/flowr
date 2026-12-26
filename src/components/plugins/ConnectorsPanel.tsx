'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Loader2, Plug, Plus, RefreshCw, Send, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'

interface ConnectorView {
  id: string
  kind: 'telegram' | 'http-json'
  name: string
  enabled: boolean
  config: { allow?: string[]; approvalMode?: string; url?: string; ttlMin?: number }
  hasToken?: boolean
  tokenMask?: { last4: string }
}
interface RoutineView {
  id: string
  name: string
  enabled: boolean
  trigger: { type: 'interval' | 'daily'; minutes?: number; time?: string }
  action: { type: 'agent_prompt' | 'connector_action'; prompt?: string; chatId?: string; connectorId?: string; action?: string }
  lastRunAt?: string
  lastStatus?: 'ok' | 'error'
  lastError?: string
}
interface State {
  connectors: ConnectorView[]
  telegram: { running: boolean; username?: string; error?: string }
  hasTelegramToken: boolean
  telegramTokenMask?: { last4: string }
  routines: RoutineView[]
}

const INPUT =
  'h-8 w-full rounded-[8px] border border-[var(--bone-12)] bg-[var(--bone-5)] px-2.5 text-[12.5px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)] focus:border-[var(--brand-blue)]'
const BTN =
  'inline-flex h-7 items-center justify-center gap-1 rounded-[8px] bg-[var(--bone-10)] px-2.5 text-[12px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50'
const BTN_PRIMARY =
  'inline-flex h-7 items-center justify-center gap-1 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50'

function relTime(iso?: string): string {
  if (!iso) return 'never'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'never'
  const s = Math.round((Date.now() - d.getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return d.toLocaleDateString()
}

export function ConnectorsPanel() {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [token, setToken] = useState('')
  const [allow, setAllow] = useState('')
  const [approval, setApproval] = useState('auto')
  const [testMsg, setTestMsg] = useState<string | null>(null)

  const [rtName, setRtName] = useState('')
  const [rtTrigger, setRtTrigger] = useState<'interval' | 'daily'>('interval')
  const [rtMinutes, setRtMinutes] = useState('60')
  const [rtTime, setRtTime] = useState('09:00')
  const [rtPrompt, setRtPrompt] = useState('')

  const refresh = useCallback(async () => {
    try {
      const r = await fetch('/api/connectors')
      const j = (await r.json()) as State & { error?: string }
      if (!r.ok) throw new Error(j.error || 'failed to load connectors')
      setState(j)
      const tg = j.connectors.find((c) => c.kind === 'telegram')
      if (tg) {
        setAllow((tg.config.allow ?? []).join(', '))
        setApproval(tg.config.approvalMode ?? 'auto')
      }
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const post = useCallback(
    async (key: string, body: Record<string, unknown>) => {
      setBusy(key)
      setError(null)
      try {
        const r = await fetch('/api/connectors', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        const j = (await r.json()) as State & { error?: string; telegramMe?: { ok: boolean; username?: string; error?: string } }
        if (!r.ok) throw new Error(j.error || 'request failed')
        if (body.action === 'add_telegram' || body.action === 'update_telegram') {
          setToken('')
          setTestMsg(j.telegramMe?.ok ? `Connected as @${j.telegramMe.username}` : j.telegramMe?.error || null)
        }
        await refresh()
        return j
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        return null
      } finally {
        setBusy(null)
      }
    },
    [refresh],
  )

  if (!state) {
    return (
      <div className="mt-8 px-4 text-[13px] text-[var(--bone-60)]">
        {error ? <span className="text-danger">{error}</span> : 'Loading connectors…'}
      </div>
    )
  }

  const tg = state.connectors.find((c) => c.kind === 'telegram')
  const tgStatus = state.telegram
  const statusText = tg
    ? tgStatus.running
      ? `Connected${tgStatus.username ? ` as @${tgStatus.username}` : ''}`
      : tgStatus.error || 'Stopped'
    : 'Not connected'

  return (
    <div className="mt-6 flex flex-col gap-8 px-4">
      {error ? (
        <div role="alert" className="danger-soft inline-flex items-center gap-2 rounded-[8px] px-3 py-1.5 text-[12px]">
          {error}
        </div>
      ) : null}

      {/* Telegram channel */}
      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <div className="text-[17px] font-semibold text-[var(--bone-90)]">Connectors</div>
          <div className="text-[12px] text-[var(--bone-35)]">Telegram channel · agent & routines bridge</div>
        </div>
        <div className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[var(--bone-10)]">
                <Send className="h-4 w-4 text-[var(--bone-80)]" strokeWidth={2} />
              </span>
              <div>
                <div className="text-[13.5px] font-medium text-[var(--bone-100)]">Telegram</div>
                <div className="text-[12px] text-[var(--bone-55)]">{statusText}</div>
              </div>
            </div>
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                tg && tgStatus.running ? 'bg-emerald-500' : 'bg-[var(--bone-25)]',
              )}
              aria-hidden
            />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-2">
            <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
              Bot token {state.hasTelegramToken ? `(saved …${state.telegramTokenMask?.last4 ?? ''})` : ''}
              <input
                type="password"
                className={INPUT}
                placeholder="123456:ABC… from @BotFather"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                autoComplete="off"
              />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
              Allowed Telegram chat IDs (comma separated)
              <input className={INPUT} placeholder="e.g. 123456789" value={allow} onChange={(e) => setAllow(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
              Approval mode for Telegram turns
              <select className={INPUT} value={approval} onChange={(e) => setApproval(e.target.value)}>
                <option value="auto">Auto (default)</option>
                <option value="ask">Ask</option>
                <option value="allowlist">Allowlist</option>
                <option value="off">Off</option>
              </select>
            </label>
            <div className="flex items-end gap-2">
              <button
                type="button"
                className={BTN_PRIMARY}
                disabled={busy !== null || (!tg && !token.trim())}
                onClick={() =>
                  void post('tg-save', {
                    action: tg ? 'update_telegram' : 'add_telegram',
                    ...(tg ? { id: tg.id } : {}),
                    ...(token.trim() ? { token: token.trim() } : {}),
                    allow,
                    approvalMode: approval,
                  })
                }
              >
                {busy === 'tg-save' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                {tg ? 'Save' : 'Connect'}
              </button>
              {tg ? (
                <>
                  <button type="button" className={BTN} disabled={busy !== null} onClick={() => void post('tg-test', { action: 'test_telegram' })}>
                    {busy === 'tg-test' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                    Test
                  </button>
                  <button
                    type="button"
                    className={BTN}
                    disabled={busy !== null}
                    onClick={() => void post('tg-remove', { action: 'remove_connector', id: tg.id })}
                    title="Remove Telegram connector and token"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : null}
            </div>
          </div>
          {testMsg ? <div className="mt-2 text-[12px] text-[var(--bone-60)]">{testMsg}</div> : null}
          <div className="mt-3 text-[11.5px] leading-relaxed text-[var(--bone-45)]">
            Create a bot with @BotFather in Telegram, paste its token here, then message the bot once — it replies with
            your chat id; add that id above and message again. Messages run as normal agent turns in a Flowr chat (one
            chat per Telegram chat); replies come back here. Approvals still appear in Flowr when needed.
          </div>
        </div>
      </section>

      {/* Routines */}
      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <div className="text-[17px] font-semibold text-[var(--bone-90)]">Routines</div>
          <div className="text-[12px] text-[var(--bone-35)]">Scheduled actions · agent prompts or connector calls</div>
        </div>

        {state.routines.length ? (
          <div className="mb-3 flex flex-col gap-2">
            {state.routines.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--bone-100)]">
                    <span className="truncate">{r.name}</span>
                    <span className="rounded-[5px] bg-[var(--bone-8)] px-1.5 py-0.5 text-[10.5px] font-normal text-[var(--bone-60)]">
                      {r.trigger.type === 'interval' ? `every ${r.trigger.minutes}m` : `daily ${r.trigger.time}`}
                    </span>
                    {!r.enabled ? <span className="text-[10.5px] text-[var(--bone-45)]">paused</span> : null}
                  </div>
                  <div className="mt-0.5 truncate text-[12px] text-[var(--bone-55)]">
                    {r.action.type === 'agent_prompt' ? r.action.prompt : `connector ${r.action.connectorId} · ${r.action.action}`}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--bone-40)]">
                    last run {relTime(r.lastRunAt)}
                    {r.lastStatus ? ` · ${r.lastStatus}` : ''}
                    {r.lastError ? ` · ${r.lastError.slice(0, 80)}` : ''}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button type="button" className={BTN} disabled={busy !== null} onClick={() => void post(`run-${r.id}`, { action: 'run_routine', id: r.id })}>
                    {busy === `run-${r.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plug className="h-3.5 w-3.5" />}
                    Run now
                  </button>
                  <button
                    type="button"
                    className={BTN}
                    disabled={busy !== null}
                    onClick={() => void post(`toggle-${r.id}`, { action: 'update_routine', id: r.id, enabled: !r.enabled })}
                  >
                    {r.enabled ? 'Pause' : 'Resume'}
                  </button>
                  <button type="button" className={BTN} disabled={busy !== null} onClick={() => void post(`del-${r.id}`, { action: 'remove_routine', id: r.id })} title="Delete routine">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="mb-3 rounded-[12px] border border-dashed border-[var(--bone-12)] bg-[var(--bone-2)] px-4 py-3 text-[12.5px] text-[var(--bone-55)]">
            No routines yet — schedule a prompt to run every morning or every hour.
          </div>
        )}

        <div className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-4">
            <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
              Name
              <input className={INPUT} placeholder="Morning briefing" value={rtName} onChange={(e) => setRtName(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
              Trigger
              <select className={INPUT} value={rtTrigger} onChange={(e) => setRtTrigger(e.target.value as 'interval' | 'daily')}>
                <option value="interval">Every N minutes</option>
                <option value="daily">Daily at HH:MM</option>
              </select>
            </label>
            {rtTrigger === 'interval' ? (
              <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
                Minutes
                <input className={INPUT} type="number" min={1} value={rtMinutes} onChange={(e) => setRtMinutes(e.target.value)} />
              </label>
            ) : (
              <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
                Time (local)
                <input className={INPUT} type="time" value={rtTime} onChange={(e) => setRtTime(e.target.value)} />
              </label>
            )}
            <div className="flex items-end">
              <button
                type="button"
                className={BTN_PRIMARY}
                disabled={busy !== null || !rtName.trim() || !rtPrompt.trim()}
                onClick={async () => {
                  const ok = await post('rt-add', {
                    action: 'add_routine',
                    name: rtName.trim(),
                    trigger: rtTrigger === 'interval' ? { type: 'interval', minutes: Math.max(1, Number(rtMinutes) || 1) } : { type: 'daily', time: rtTime },
                    routineAction: { type: 'agent_prompt', prompt: rtPrompt.trim() },
                  })
                  if (ok) {
                    setRtName('')
                    setRtPrompt('')
                  }
                }}
              >
                {busy === 'rt-add' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Add routine
              </button>
            </div>
            <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)] md:col-span-4">
              Agent prompt (runs in a new chat each time, approval mode auto)
              <textarea
                className={cn(INPUT, 'h-auto min-h-[64px] py-2 leading-relaxed')}
                placeholder="E.g. Summarise today's tasks and my calendar notes, then save a short plan note."
                value={rtPrompt}
                onChange={(e) => setRtPrompt(e.target.value)}
              />
            </label>
          </div>
        </div>
      </section>
    </div>
  )
}
