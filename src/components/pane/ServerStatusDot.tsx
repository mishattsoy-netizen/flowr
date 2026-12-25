'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Clipboard, ExternalLink, Play, RefreshCw, Square, Terminal } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  derivePhase,
  originOf,
  phaseLabel,
  reloadBrowserTab,
  useServerStatus,
  type ServerPhase,
} from '@/data/serverStatus'

const DOT_CLASS: Record<ServerPhase, string> = {
  live: 'bg-emerald-400 animate-pulse',
  connecting: 'bg-amber-400 animate-pulse',
  error: 'bg-red-400',
  off: 'bg-[var(--bone-30)]',
  unknown: 'bg-[var(--bone-30)] opacity-60',
}

function ago(ts: number | null | undefined): string {
  if (!ts) return ''
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (s < 3) return 'just now'
  if (s < 60) return `${s}s ago`
  return `${Math.round(s / 60)}m ago`
}

/**
 * Local-server status chip on browser tabs (2026-12-25): a dot next to the tab's close button —
 * amber pulsing = connecting/refreshing, emerald pulsing = live, red = error, grey = off.
 * Clicking it opens a popup with the server status, stop/start, reload, hard reload, log and more.
 */
export function ServerStatusDot({ url }: { url: string }) {
  const origin = originOf(url)
  const st = useServerStatus((s) => s.byOrigin[origin])
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const [confirmStop, setConfirmStop] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [copied, setCopied] = useState<'url' | 'log' | null>(null)
  const [showLog, setShowLog] = useState(false)

  useEffect(() => {
    useServerStatus.getState().ensure(url)
    return () => useServerStatus.getState().release(url)
  }, [url])

  useEffect(() => {
    if (!pos) return
    const onDown = (e: MouseEvent) => {
      if (!(e.target instanceof Node)) return
      if (buttonRef.current?.contains(e.target)) return
      if (menuRef.current?.contains(e.target)) return
      setPos(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPos(null)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [pos])

  const phase = derivePhase(st)
  const info = st?.info ?? null
  const label = phaseLabel(phase)

  const openPopup = () => {
    const r = buttonRef.current?.getBoundingClientRect()
    if (!r) return
    const w = 292
    setPos({ x: Math.max(8, Math.min(r.left - w / 2 + r.width / 2, window.innerWidth - w - 10)), y: r.bottom + 6 })
    setConfirmStop(false)
    setActionError(null)
    setCopied(null)
    setShowLog(false)
    void useServerStatus.getState().refresh(url)
  }

  const run = async (key: string, fn: () => Promise<{ ok: boolean; error?: string } | void>) => {
    setBusy(key)
    setActionError(null)
    const res = await fn()
    setBusy(null)
    if (res && !res.ok) setActionError(res.error || 'Something went wrong.')
  }

  const copy = async (text: string, which: 'url' | 'log') => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(which)
      setTimeout(() => setCopied(null), 1400)
    } catch {
      /* clipboard blocked */
    }
  }

  const stopTarget = info?.job?.running ? 'job' : info?.pid ? 'pid' : null
  const canStart = !!info && !info.job?.running && info.canStart

  const chip =
    'inline-flex h-7 flex-1 items-center justify-center gap-1.5 rounded-[7px] bg-[var(--bone-6)] px-2 text-[12px] font-medium text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] disabled:pointer-events-none disabled:opacity-45'

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Server status: ${label}`}
        title={`${label}${info && info.reachable && info.httpStatus !== undefined ? ` · HTTP ${info.httpStatus}` : info?.error ? ` · ${info.error}` : ''}`}
        onClick={(e) => {
          e.stopPropagation()
          if (pos) setPos(null)
          else openPopup()
        }}
        onMouseDown={(e) => e.stopPropagation()}
        className="flex h-[22px] w-[18px] shrink-0 items-center justify-center rounded-[5px] transition-colors hover:bg-[var(--hover-bg)]"
      >
        <span className={cn('block h-[7px] w-[7px] rounded-full', DOT_CLASS[phase])} />
      </button>
      {pos
        ? createPortal(
            <div
              ref={menuRef}
              role="dialog"
              aria-label="Local server status"
              className="fixed z-[200] w-[292px] rounded-[11px] border border-[var(--bone-10)] bg-[var(--color-panel)] p-2.5 shadow-lg"
              style={{ left: pos.x, top: pos.y }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              {/* Status block */}
              <div className="flex items-start gap-2">
                <span className={cn('mt-[5px] block h-[8px] w-[8px] shrink-0 rounded-full', DOT_CLASS[phase])} />
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium text-[var(--bone-95)]">
                    {label}
                    {info?.reachable && info.httpStatus !== undefined ? (
                      <span className="font-normal text-[var(--bone-45)]">
                        {' '}· HTTP {info.httpStatus} · {info.latencyMs} ms
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--bone-45)]" title={url}>
                    {info ? `${info.host}:${info.port}` : url}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-[var(--bone-30)]">
                    {info && !info.reachable && info.error ? `${info.error} · ` : ''}
                    {info?.checkedAt ? `checked ${ago(info.checkedAt)}` : 'checking…'}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Check now"
                  title="Check now"
                  disabled={busy !== null || st?.checking === true}
                  onClick={() => void useServerStatus.getState().refresh(url)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-45)] transition-colors hover:bg-[var(--bone-8)] hover:text-[var(--bone-100)]"
                >
                  <RefreshCw className={cn('h-3 w-3', st?.checking && 'animate-spin')} strokeWidth={2} />
                </button>
              </div>

              {/* Tab actions */}
              <div className="mt-2.5 flex gap-1.5">
                <button type="button" className={chip} onClick={() => reloadBrowserTab(url, false)}>
                  <RefreshCw className="h-3 w-3" strokeWidth={2} />
                  Reload
                </button>
                <button type="button" className={chip} title="Reload without cache" onClick={() => reloadBrowserTab(url, true)}>
                  <RefreshCw className="h-3 w-3" strokeWidth={2.2} />
                  Hard
                </button>
                <button
                  type="button"
                  className={chip}
                  title="Open in system browser"
                  onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
                >
                  <ExternalLink className="h-3 w-3" strokeWidth={2} />
                  Open
                </button>
              </div>

              {/* Server block */}
              {info && (stopTarget || canStart) ? (
                <div className="mt-2.5 rounded-[8px] bg-[var(--bone-3)] p-2">
                  {info.lastCommand ? (
                    <div className="mb-1.5 truncate font-mono text-[10.5px] text-[var(--bone-40)]" title={info.lastCommand}>
                      $ {info.lastCommand}
                    </div>
                  ) : null}

                  {stopTarget === 'job' && info.job ? (
                    confirmStop ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void run('stop', async () => { const r = await useServerStatus.getState().stopServer(url); if (r.ok) setConfirmStop(false); return r })}
                          className="inline-flex h-7 flex-1 items-center justify-center gap-1.5 rounded-[7px] bg-red-500/15 px-2 text-[12px] font-medium text-red-400 transition-colors hover:bg-red-500/25"
                        >
                          <Square className="h-3 w-3" strokeWidth={2} />
                          {busy === 'stop' ? 'Stopping…' : 'Confirm stop'}
                        </button>
                        <button type="button" className={chip + ' flex-none'} onClick={() => setConfirmStop(false)}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button type="button" className={chip + ' w-full'} onClick={() => setConfirmStop(true)}>
                        <Square className="h-3 w-3" strokeWidth={2} />
                        Stop server
                      </button>
                    )
                  ) : stopTarget === 'pid' && info.pid ? (
                    confirmStop ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void run('stop', () => useServerStatus.getState().stopServer(url, info.pid!.pid))}
                          className="inline-flex h-7 flex-1 items-center justify-center gap-1.5 rounded-[7px] bg-red-500/15 px-2 text-[12px] font-medium text-red-400 transition-colors hover:bg-red-500/25"
                        >
                          <Square className="h-3 w-3" strokeWidth={2} />
                          {busy === 'stop' ? 'Stopping…' : `Kill PID ${info.pid.pid}`}
                        </button>
                        <button type="button" className={chip + ' flex-none'} onClick={() => setConfirmStop(false)}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        <div className="text-[11px] text-[var(--bone-45)]">
                          Port {info.port} is served by an outside process{info.pid.name ? ` (${info.pid.name})` : ''} — PID {info.pid.pid}.
                        </div>
                        <button type="button" className={chip + ' w-full'} onClick={() => setConfirmStop(true)}>
                          <Square className="h-3 w-3" strokeWidth={2} />
                          Stop this process
                        </button>
                      </div>
                    )
                  ) : null}

                  {canStart ? (
                    <button
                      type="button"
                      disabled={busy !== null || st?.starting === true}
                      onClick={() => void run('start', () => useServerStatus.getState().startServer(url))}
                      className={chip + ' mt-1.5 w-full'}
                    >
                      <Play className="h-3 w-3" strokeWidth={2} />
                      {st?.starting ? 'Starting…' : stopTarget ? 'Restart server' : 'Start server'}
                    </button>
                  ) : null}

                  {info.job?.running && canStart ? null : null}
                </div>
              ) : null}

              {/* Log */}
              {info && (info.logTail || info.lastCommand) ? (
                <div className="mt-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className={chip + ' flex-1'}
                      onClick={() => setShowLog((v) => !v)}
                    >
                      <Terminal className="h-3 w-3" strokeWidth={2} />
                      {showLog ? 'Hide log' : 'Show log'}
                    </button>
                    {info.logTail ? (
                      <button type="button" className={chip + ' flex-none'} title="Copy server log" onClick={() => void copy(info.logTail, 'log')}>
                        {copied === 'log' ? <Check className="h-3 w-3" strokeWidth={2.2} /> : <Clipboard className="h-3 w-3" strokeWidth={2} />}
                      </button>
                    ) : null}
                  </div>
                  {showLog ? (
                    <pre className="mt-1.5 max-h-[150px] overflow-auto whitespace-pre-wrap break-words rounded-[6px] bg-[var(--bone-2)] p-2 font-mono text-[10.5px] leading-[15px] text-[var(--bone-55)]">
                      {info.logTail || 'No log output yet.'}
                    </pre>
                  ) : null}
                </div>
              ) : null}

              {actionError ? <div className="mt-2 text-[11px] leading-snug text-red-400">{actionError}</div> : null}

              <div className="mt-2 flex items-center justify-between border-t border-[var(--bone-6)] pt-1.5">
                <span className="truncate font-mono text-[10.5px] text-[var(--bone-30)]" title={url}>
                  {info?.port ? `localhost:${info.port}` : origin}
                </span>
                <button type="button" className="text-[11px] text-[var(--bone-45)] hover:text-[var(--bone-90)]" onClick={() => void copy(url, 'url')}>
                  {copied === 'url' ? 'Copied' : 'Copy URL'}
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
