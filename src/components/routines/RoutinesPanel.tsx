'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Pause, Play, Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/Skeleton'
import { readUiCache, writeUiCache } from '@/lib/ui/swrCache'

export interface RoutineView {
  id: string
  name: string
  enabled: boolean
  trigger: { type: 'interval' | 'daily'; minutes?: number; time?: string }
  action: { type: 'agent_prompt' | 'connector_action'; prompt?: string; chatId?: string; connectorId?: string; action?: string; notifyTelegramChatId?: string }
  lastRunAt?: string
  lastStatus?: 'ok' | 'error'
  lastError?: string
}

const CACHE_KEY = 'routines.list'

interface RoutinesCache {
  routines: RoutineView[]
  defaultTgChat: string
}

const INPUT =
  'h-8 w-full rounded-[8px] border border-[var(--bone-12)] bg-[var(--bone-5)] px-2.5 text-[12.5px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)] focus:border-[var(--brand-blue)]'
const BTN =
  'inline-flex h-7 items-center justify-center gap-1 rounded-[8px] bg-[var(--bone-10)] px-2.5 text-[12px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50'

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

/** Routines list + composer (scheduled agent prompts / connector calls, ticks every 20s in the connector runtime). */
export function RoutinesPanel({ query = '', createNonce = 0 }: { query?: string; createNonce?: number }) {
  // Seed from the last render so reopening the page paints content immediately;
  // the effect below still refetches and quietly replaces it with fresh data.
  const [routines, setRoutines] = useState<RoutineView[] | null>(
    () => readUiCache<RoutinesCache>(CACHE_KEY)?.routines ?? null,
  )
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [trigger, setTrigger] = useState<'interval' | 'daily'>('interval')
  const [minutes, setMinutes] = useState('60')
  const [time, setTime] = useState('09:00')
  const [prompt, setPrompt] = useState('')
  const [notifyTg, setNotifyTg] = useState(false)
  const [notifyChat, setNotifyChat] = useState('')
  const [defaultTgChat, setDefaultTgChat] = useState(
    () => readUiCache<RoutinesCache>(CACHE_KEY)?.defaultTgChat ?? '',
  )
  const nameRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (createNonce > 0) {
      nameRef.current?.focus()
      nameRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }
  }, [createNonce])

  const refresh = useCallback(async () => {
    try {
      const r = await fetch('/api/connectors')
      const j = (await r.json()) as {
        routines?: RoutineView[]
        connectors?: Array<{ kind: string; enabled?: boolean; config?: { allow?: string[] } }>
        error?: string
      }
      if (!r.ok) throw new Error(j.error || 'failed to load routines')
      const list = j.routines ?? []
      setRoutines(list)
      const tg = j.connectors?.find((c) => c.kind === 'telegram' && c.enabled !== false)
      const firstAllow = (tg?.config?.allow ?? []).map(String).filter(Boolean)[0] ?? ''
      setDefaultTgChat(firstAllow)
      writeUiCache<RoutinesCache>(CACHE_KEY, { routines: list, defaultTgChat: firstAllow })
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
        const j = (await r.json()) as { error?: string }
        if (!r.ok) throw new Error(j.error || 'request failed')
        await refresh()
        return true
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        return false
      } finally {
        setBusy(null)
      }
    },
    [refresh],
  )

  const shown = useMemo(() => {
    const list = routines ?? []
    const q = query.trim().toLowerCase()
    if (!q) return list
    return list.filter((r) => `${r.name}\n${r.action.type === 'agent_prompt' ? r.action.prompt ?? '' : ''}`.toLowerCase().includes(q))
  }, [routines, query])

  return (
    <div className="mt-6 flex flex-col gap-5">
      {error ? (
        <div role="alert" className="danger-soft inline-flex items-center gap-2 rounded-[8px] px-3 py-1.5 text-[12px]">
          {error}
        </div>
      ) : null}

      {routines === null ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading routines">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-4 py-3"
            >
              <Skeleton className="h-4 w-1/3 rounded-[6px]" />
              <Skeleton className="mt-2 h-3 w-2/3 rounded-[6px]" />
              <Skeleton className="mt-1.5 h-3 w-1/4 rounded-[6px]" />
            </div>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-[16px] border border-dashed border-[var(--bone-12)] bg-[var(--bone-2)] px-5 py-5 text-[13px] text-[var(--bone-60)]">
          {query.trim()
            ? 'No routines match this search.'
            : 'No routines yet — schedule an agent prompt to run every hour, every morning, or at a set time.'}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {shown.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--bone-100)]">
                  <span className="truncate">{r.name}</span>
                  <span className="shrink-0 rounded-[5px] bg-[var(--bone-8)] px-1.5 py-0.5 text-[10.5px] font-normal text-[var(--bone-60)]">
                    {r.trigger.type === 'interval' ? `every ${r.trigger.minutes}m` : `daily ${r.trigger.time}`}
                  </span>
                  {!r.enabled ? <span className="shrink-0 text-[10.5px] text-[var(--bone-45)]">paused</span> : null}
                  {r.action.type === 'agent_prompt' && r.action.notifyTelegramChatId ? (
                    <span className="shrink-0 rounded-[5px] bg-[var(--bone-8)] px-1.5 py-0.5 text-[10.5px] font-normal text-[var(--bone-60)]">→ Telegram</span>
                  ) : null}
                </div>
                <div className="mt-0.5 truncate text-[12.5px] text-[var(--bone-60)]">
                  {r.action.type === 'agent_prompt' ? r.action.prompt : `connector ${r.action.connectorId} · ${r.action.action}`}
                </div>
                <div className="mt-0.5 text-[11.5px] text-[var(--bone-45)]">
                  last run {relTime(r.lastRunAt)}
                  {r.lastStatus ? ` · ${r.lastStatus}` : ''}
                  {r.lastError ? ` · ${r.lastError.slice(0, 90)}` : ''}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button type="button" className={BTN} disabled={busy !== null} onClick={() => void post(`run-${r.id}`, { action: 'run_routine', id: r.id })}>
                  {busy === `run-${r.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  Run now
                </button>
                <button
                  type="button"
                  className={BTN}
                  disabled={busy !== null}
                  onClick={() => void post(`toggle-${r.id}`, { action: 'update_routine', id: r.id, enabled: !r.enabled })}
                >
                  {r.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {r.enabled ? 'Pause' : 'Resume'}
                </button>
                <button
                  type="button"
                  className={BTN}
                  disabled={busy !== null}
                  onClick={() => void post(`del-${r.id}`, { action: 'remove_routine', id: r.id })}
                  title="Delete routine"
                >
                  {busy === `del-${r.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4">
        <div className="mb-2 text-[13px] font-medium text-[var(--bone-90)]">New routine</div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-4">
          <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
            Name
            <input ref={nameRef} className={INPUT} placeholder="Morning briefing" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
            Trigger
            <select className={INPUT} value={trigger} onChange={(e) => setTrigger(e.target.value as 'interval' | 'daily')}>
              <option value="interval">Every N minutes</option>
              <option value="daily">Daily at HH:MM</option>
            </select>
          </label>
          {trigger === 'interval' ? (
            <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
              Minutes
              <input className={INPUT} type="number" min={1} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </label>
          ) : (
            <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)]">
              Time (local)
              <input className={INPUT} type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          )}
          <div className="flex items-end">
            <button
              type="button"
              className="inline-flex h-8 w-full items-center justify-center gap-1 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              disabled={busy !== null || !name.trim() || !prompt.trim()}
              onClick={async () => {
                const ok = await post('add', {
                  action: 'add_routine',
                  name: name.trim(),
                  trigger: trigger === 'interval' ? { type: 'interval', minutes: Math.max(1, Number(minutes) || 1) } : { type: 'daily', time },
                  routineAction: {
                    type: 'agent_prompt',
                    prompt: prompt.trim(),
                    ...(notifyTg && (notifyChat.trim() || defaultTgChat) ? { notifyTelegramChatId: notifyChat.trim() || defaultTgChat } : {}),
                  },
                })
                if (ok) {
                  setName('')
                  setPrompt('')
                }
              }}
            >
              {busy === 'add' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              Add routine
            </button>
          </div>
          <label className="flex flex-col gap-1 text-[12px] text-[var(--bone-60)] md:col-span-4">
            Agent prompt (runs in a new chat each time, approval mode auto)
            <textarea
              className={cn(INPUT, 'h-auto min-h-[64px] py-2 leading-relaxed')}
              placeholder="E.g. Summarise today's tasks and my calendar notes, then save a short plan note."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-center gap-3 md:col-span-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-[var(--bone-70)]">
              <input
                type="checkbox"
                checked={notifyTg}
                onChange={(e) => setNotifyTg(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--brand-blue)]"
              />
              Send result to Telegram
            </label>
            {notifyTg ? (
              <input
                className={cn(INPUT, 'w-[220px]')}
                placeholder={defaultTgChat ? `chat id (default ${defaultTgChat})` : 'Telegram chat id'}
                value={notifyChat}
                onChange={(e) => setNotifyChat(e.target.value)}
              />
            ) : null}
            {notifyTg && !notifyChat.trim() && !defaultTgChat ? (
              <span className="text-[11.5px] text-[var(--bone-45)]">Add an allowlisted chat id in Plugins → Connectors → Telegram first.</span>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
