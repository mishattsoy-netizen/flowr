'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Loader2, RefreshCw, Trash2 } from 'lucide-react'

interface TgState {
  connectors: Array<{ id: string; kind: string; enabled: boolean; config: { allow?: string[]; approvalMode?: string } }>
  telegram: { running: boolean; username?: string; error?: string }
  hasTelegramToken: boolean
  telegramTokenMask?: { last4: string }
}

const INPUT =
  'h-9 w-full rounded-[8px] border border-[var(--bone-12)] bg-[var(--bone-5)] px-2.5 text-[12.5px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)] focus:border-[var(--brand-blue)]'
const BTN =
  'inline-flex h-8 items-center justify-center gap-1 rounded-[8px] bg-[var(--bone-10)] px-3 text-[12px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50'

/** Telegram channel setup — rendered inside the Plugins → Connectors popup. */
export function TelegramSetup({ onChanged }: { onChanged?: () => void }) {
  const [state, setState] = useState<TgState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [token, setToken] = useState('')
  const [allow, setAllow] = useState('')
  const [approval, setApproval] = useState('auto')
  const [notice, setNotice] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      const r = await fetch('/api/connectors')
      const j = (await r.json()) as TgState & { error?: string }
      if (!r.ok) throw new Error(j.error || 'failed to load')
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
      setNotice(null)
      try {
        const r = await fetch('/api/connectors', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        const j = (await r.json()) as TgState & { error?: string; telegramMe?: { ok: boolean; username?: string; error?: string } }
        if (!r.ok) throw new Error(j.error || 'request failed')
        if (body.action === 'add_telegram' || body.action === 'update_telegram') {
          setToken('')
          setNotice(j.telegramMe?.ok ? `Connected as @${j.telegramMe.username}` : j.telegramMe?.error || null)
        }
        await refresh()
        onChanged?.()
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setBusy(null)
      }
    },
    [refresh, onChanged],
  )

  if (!state) {
    return <div className="py-2 text-[13px] text-[var(--bone-60)]">{error ? <span className="text-danger">{error}</span> : 'Loading…'}</div>
  }

  const tg = state.connectors.find((c) => c.kind === 'telegram')
  const statusText = tg
    ? state.telegram.running
      ? `Connected${state.telegram.username ? ` as @${state.telegram.username}` : ''}`
      : state.telegram.error || 'Stopped'
    : 'Not connected'

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between rounded-[10px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-3 py-2">
        <span className="text-[12.5px] text-[var(--bone-70)]">{statusText}</span>
        <span className={`h-2 w-2 rounded-full ${tg && state.telegram.running ? 'bg-emerald-500' : 'bg-[var(--bone-25)]'}`} aria-hidden />
      </div>

      {error ? (
        <div role="alert" className="danger-soft rounded-[8px] px-3 py-1.5 text-[12px]">
          {error}
        </div>
      ) : null}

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

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="inline-flex h-8 items-center justify-center gap-1 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          disabled={busy !== null || (!tg && !token.trim())}
          onClick={() =>
            void post('save', {
              action: tg ? 'update_telegram' : 'add_telegram',
              ...(tg ? { id: tg.id } : {}),
              ...(token.trim() ? { token: token.trim() } : {}),
              allow,
              approvalMode: approval,
            })
          }
        >
          {busy === 'save' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          {tg ? 'Save' : 'Connect'}
        </button>
        {tg ? (
          <>
            <button type="button" className={BTN} disabled={busy !== null} onClick={() => void post('test', { action: 'test_telegram' })}>
              {busy === 'test' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Test
            </button>
            <button
              type="button"
              className={BTN}
              disabled={busy !== null}
              onClick={() => void post('remove', { action: 'remove_connector', id: tg.id })}
              title="Remove Telegram connector and token"
            >
              {busy === 'remove' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              Remove
            </button>
          </>
        ) : null}
      </div>
      {notice ? <div className="text-[12px] text-[var(--bone-60)]">{notice}</div> : null}
      <p className="text-[11.5px] leading-relaxed text-[var(--bone-45)]">
        Create a bot with @BotFather in Telegram, paste its token here, then message the bot once — it replies with your
        chat id; add that id above and message again. Messages run as normal agent turns in a Flowr chat (one chat per
        Telegram chat) and replies come back here. Approvals still appear in Flowr when needed.
      </p>
    </div>
  )
}
