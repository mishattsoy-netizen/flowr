'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Loader2, RefreshCw, Trash2 } from 'lucide-react'

interface CfConnector {
  id: string
  kind: string
  enabled: boolean
  config: { accountId?: string; accountName?: string; project?: string }
}

interface CfState {
  connectors: CfConnector[]
  cloudflare: {
    configured: boolean
    project: string
    accountName?: string
    missing: string[]
    hasToken: boolean
    tokenMask?: { last4: string }
    url: string | null
  }
}

interface CfTest {
  ok: boolean
  error?: string
  accountId?: string
  accountName?: string
  project?: string
  projectExists?: boolean
}

const INPUT =
  'h-9 w-full rounded-[8px] border border-[var(--bone-12)] bg-[var(--bone-5)] px-2.5 text-[12.5px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)] focus:border-[var(--brand-blue)]'
const BTN =
  'inline-flex h-8 items-center justify-center gap-1 rounded-[8px] bg-[var(--bone-10)] px-3 text-[12px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50'
const LINK = 'font-medium text-[var(--brand-blue)] underline underline-offset-2 hover:brightness-110'

/**
 * Cloudflare connector setup — rendered inside the Plugins → Connectors popup.
 * One connection (API token + account) powers share links now and future Cloudflare
 * features (Workers, storage, Workers AI) as they light up.
 */
export function CloudflareSetup({ onChanged }: { onChanged?: () => void }) {
  const [state, setState] = useState<CfState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [token, setToken] = useState('')
  const [accountId, setAccountId] = useState('')
  const [project, setProject] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      const r = await fetch('/api/connectors')
      const j = (await r.json()) as CfState & { error?: string }
      if (!r.ok) throw new Error(j.error || 'failed to load')
      setState(j)
      const cf = j.connectors.find((c) => c.kind === 'cloudflare')
      if (cf) {
        setAccountId(cf.config.accountId ?? '')
        setProject(cf.config.project ?? '')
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
        const j = (await r.json()) as CfState & { error?: string; cloudflareTest?: CfTest }
        if (!r.ok) throw new Error(j.error || 'request failed')
        if (body.action === 'add_cloudflare' || body.action === 'update_cloudflare') {
          setToken('')
          const t = j.cloudflareTest
          if (t?.ok) {
            setAccountId(t.accountId ?? '')
            setProject(t.project ?? '')
            setNotice(`Connected${t.accountName ? ` to ${t.accountName}` : ''} — ${t.project}.pages.dev${t.projectExists ? '' : ' (created on first publish)'}`)
          }
        } else if (body.action === 'test_cloudflare') {
          const t = j.cloudflareTest
          setNotice(t?.ok ? `Token OK${t.accountName ? ` · ${t.accountName}` : ''} — ${t.project}.pages.dev${t.projectExists ? '' : ' (created on first publish)'}` : null)
          if (t && !t.ok) setError(t.error || 'Test failed')
        } else if (body.action === 'remove_connector') {
          setAccountId('')
          setProject('')
          setNotice('Cloudflare removed — the API token was cleared from this vault.')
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

  const cf = state.connectors.find((c) => c.kind === 'cloudflare')
  const connected = !!state.cloudflare.configured
  const statusText = connected
    ? `Connected${state.cloudflare.accountName ? ` · ${state.cloudflare.accountName}` : ''} · ${state.cloudflare.project}.pages.dev`
    : cf
      ? `Incomplete — missing ${state.cloudflare.missing.join(', ')}`
      : 'Not connected'

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between rounded-[10px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-3 py-2">
        <span className="text-[12.5px] text-[var(--bone-70)]">{statusText}</span>
        <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-[var(--bone-25)]'}`} aria-hidden />
      </div>

      {error ? (
        <div role="alert" className="danger-soft rounded-[8px] px-3 py-1.5 text-[12px]">
          {error}
        </div>
      ) : null}

      <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
        API token {state.cloudflare.hasToken ? `(saved …${state.cloudflare.tokenMask?.last4 ?? ''})` : ''}
        <input
          type="password"
          className={INPUT}
          placeholder="Account API token with Cloudflare Pages · Edit"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          autoComplete="off"
        />
      </label>
      <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
        Account ID <span className="text-[11px] text-[var(--bone-45)]">(leave empty to detect it from the token)</span>
        <input className={INPUT} placeholder="Auto-detect" value={accountId} onChange={(e) => setAccountId(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
        Pages project
        <input className={INPUT} placeholder="flowr-share" value={project} onChange={(e) => setProject(e.target.value)} />
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="inline-flex h-8 items-center justify-center gap-1 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          disabled={busy !== null || (!cf && !token.trim())}
          onClick={() =>
            void post('save', {
              action: cf ? 'update_cloudflare' : 'add_cloudflare',
              ...(cf ? { id: cf.id } : {}),
              ...(token.trim() ? { token: token.trim() } : {}),
              ...(accountId.trim() ? { accountId: accountId.trim() } : {}),
              ...(project.trim() ? { project: project.trim().toLowerCase() } : {}),
            })
          }
        >
          {busy === 'save' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          {cf ? 'Save' : 'Connect'}
        </button>
        {(cf || token.trim()) ? (
          <button
            type="button"
            className={BTN}
            disabled={busy !== null}
            onClick={() =>
              void post('test', {
                action: 'test_cloudflare',
                ...(token.trim() ? { token: token.trim() } : {}),
                ...(accountId.trim() ? { accountId: accountId.trim() } : {}),
                ...(project.trim() ? { project: project.trim().toLowerCase() } : {}),
              })
            }
          >
            {busy === 'test' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Test connection
          </button>
        ) : null}
        {cf ? (
          <button
            type="button"
            className={BTN}
            disabled={busy !== null}
            onClick={() => void post('remove', { action: 'remove_connector', id: cf.id })}
            title="Remove Cloudflare connector and token"
          >
            {busy === 'remove' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            Remove
          </button>
        ) : null}
      </div>
      {notice ? <div className="text-[12px] text-[var(--bone-60)]">{notice}</div> : null}
      <div className="rounded-[10px] border border-[var(--bone-10)] bg-[var(--bone-4)] px-3 py-2.5 text-[11.5px] leading-relaxed text-[var(--bone-55)]">
        <div className="mb-1 text-[12px] font-medium text-[var(--bone-80)]">How to connect (3 steps)</div>
        <ol className="ml-4 list-decimal space-y-1">
          <li>
            Open{' '}
            <a href="https://dash.cloudflare.com/?to=/:account/api-tokens" target="_blank" rel="noreferrer" className={LINK}>
              Cloudflare → Account API tokens
            </a>{' '}
            → Create Token → <span className="font-mono text-[11px]">Create Custom Token</span> → add{' '}
            <span className="font-mono text-[11px]">Account · Cloudflare Pages · Edit</span> → copy the token.
          </li>
          <li>
            Find your Account ID on{' '}
            <a href="https://dash.cloudflare.com/?to=/:account/workers-and-pages" target="_blank" rel="noreferrer" className={LINK}>
              Workers &amp; Pages
            </a>{' '}
            (right-hand sidebar) — or leave the field empty and Flowr reads it from the token.
          </li>
          <li>
            Paste the token above, press Connect, then <span className="font-mono text-[11px]">Share link…</span> on any interactive page.
            One connection also covers the Cloudflare features Flowr adds later (Workers, cloud routines, storage).
          </li>
        </ol>
      </div>
    </div>
  )
}
