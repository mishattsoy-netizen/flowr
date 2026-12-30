'use client'

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  AlertCircle,
  CalendarClock,
  Check,
  ChevronDown,
  Clock,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/Skeleton'
import { readUiCache, writeUiCache } from '@/lib/ui/swrCache'
import { createPortal } from 'react-dom'
import { useAnchoredPopup } from '@/lib/ui/useAnchoredPopup'
import { isInsidePopup } from '@/lib/ui/popupPosition'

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

type TriggerType = 'interval' | 'daily'

/** Exact trigger values the API accepts — labels are what the themed dropdown shows. */
const TRIGGER_OPTIONS: ReadonlyArray<{ value: TriggerType; label: string }> = [
  { value: 'interval', label: 'Every N minutes' },
  { value: 'daily', label: 'Daily at HH:MM' },
]

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-0'

/** Fill-only field (matches Task / Notes inputs): bone-5 rest, bone-10 hover/focus, blue focus ring. */
const FIELD = cn(
  'h-8 w-full rounded-[8px] bg-[var(--bone-5)] px-2.5 text-[12.5px] font-normal text-[var(--bone-100)] outline-none',
  'placeholder:text-[var(--bone-35)] transition-colors duration-150 ease-out hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)]',
  FOCUS_RING,
)

/** 16px card on surface-nested, 1px bone-10 border, hover = subtle fill only (never a border flash). */
const CARD =
  'rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] transition-colors duration-150 ease-out hover:bg-[var(--hover-bg)]'

const ACTION_BTN = cn(
  'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bone-6)] px-2.5 text-[12px] font-medium text-[var(--bone-100)] opacity-90',
  'transition-[opacity,background-color] duration-150 ease-out hover:bg-[var(--bone-10)] hover:opacity-100 disabled:pointer-events-none disabled:opacity-40',
  FOCUS_RING,
)

/**
 * Trash: neutral at rest, red glyph + soft red wash on hover. Explicit hover classes — the legacy
 * `delete-hover` / `danger-soft` globals paint a permanent solid red fill, which is not wanted here.
 */
const ICON_BTN = cn(
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-35',
  'transition-[opacity,color,background-color] duration-150 ease-out hover:bg-[rgba(229,72,77,0.15)] hover:text-danger hover:opacity-100 disabled:pointer-events-none disabled:opacity-15',
  FOCUS_RING,
)

/** Neutral square icon action (edit): quiet at rest, subtle fill + full-tone glyph on hover. */
const EDIT_BTN = cn(
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-35',
  'transition-[opacity,background-color] duration-150 ease-out hover:bg-[var(--hover-bg)] hover:opacity-100 disabled:pointer-events-none disabled:opacity-15',
  FOCUS_RING,
)

const CHIP =
  'inline-flex h-[21px] shrink-0 items-center gap-1 rounded-[6px] bg-[var(--bone-6)] px-1.5 text-[11.5px] font-normal leading-none text-[var(--bone-60)]'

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

/** Human schedule label ("Every 10 hours") with the raw "every Nm" fallback for odd values. */
function scheduleLabel(t: RoutineView['trigger']): string {
  if (t.type === 'daily') return t.time ? `Daily at ${t.time}` : 'Daily'
  const m = Number(t.minutes)
  if (!Number.isFinite(m) || m <= 0) return `every ${t.minutes ?? '?'}m`
  if (m === 1) return 'Every minute'
  if (m === 60) return 'Every hour'
  if (m === 1440) return 'Every day'
  if (m % 60 === 0) return `Every ${m / 60} hours`
  return `Every ${m} minutes`
}

function triggerValue(t: RoutineView['trigger']): string {
  return t.type === 'interval' ? `every ${t.minutes ?? '?'}m` : `daily ${t.time ?? '?'}`
}

/**
 * Next run timestamp derived from the trigger + lastRunAt (the API exposes no nextRunAt).
 * Mirrors `routineDue` in the connector store: a routine with no last run (or an overdue one)
 * is due on the next 20s ticker pass, so its next run is "now".
 */
function nextRunAt(r: RoutineView, now: number): number | null {
  if (!r.enabled) return null
  if (r.trigger.type === 'interval') {
    const minutes = Number(r.trigger.minutes)
    if (!Number.isFinite(minutes) || minutes <= 0) return null
    const last = r.lastRunAt ? new Date(r.lastRunAt).getTime() : NaN
    if (!Number.isFinite(last)) return now
    return last + Math.max(1, minutes) * 60_000
  }
  const m = /^(\d{1,2}):(\d{2})$/.exec(r.trigger.time ?? '')
  if (!m) return null
  const hh = Number(m[1])
  const mm = Number(m[2])
  const d = new Date(now)
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm, 0, 0).getTime()
  if (now < target) return target
  const last = r.lastRunAt ? new Date(r.lastRunAt).getTime() : NaN
  if (!Number.isFinite(last) || last < target) return now
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, hh, mm, 0, 0).getTime()
}

/** "4m 12s" / "1h 05m" / "9s" countdown label. */
function countdownLabel(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`
  if (m > 0) return `${m}m ${String(sec).padStart(2, '0')}s`
  return `${sec}s`
}

/** Themed trigger picker — button + chevron, flowr-menu dropping below the trigger (no native select). */
function TriggerSelect({
  value,
  onChange,
  disabled,
  ariaLabel = 'Trigger',
}: {
  value: TriggerType
  onChange: (v: TriggerType) => void
  disabled?: boolean
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const btnRef = useRef<HTMLButtonElement | null>(null)
  const listboxId = useId()
  const selected = TRIGGER_OPTIONS.find((o) => o.value === value) ?? TRIGGER_OPTIONS[0]
  // Portaled to document.body: floats over the page / scroll container instead of being clipped,
  // clamped to the viewport and flipped above the trigger when there is no room below.
  const popup = useAnchoredPopup({
    open,
    anchor: btnRef,
    matchAnchorWidth: true,
    height: 160,
    prefer: 'below',
    align: 'start',
    gap: 4,
  })

  const openMenu = useCallback(() => {
    if (disabled) return
    const i = TRIGGER_OPTIONS.findIndex((o) => o.value === value)
    setActive(i >= 0 ? i : 0)
    setOpen(true)
  }, [disabled, value])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      // The listbox is portaled to document.body — clicks inside it are not in wrapRef.
      if (isInsidePopup(e.target)) return
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      btnRef.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const pick = (v: TriggerType) => {
    onChange(v)
    setOpen(false)
    btnRef.current?.focus()
  }

  const onTriggerKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const last = TRIGGER_OPTIONS.length - 1
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) {
        openMenu()
        return
      }
      setActive((i) => {
        const next = i + (e.key === 'ArrowDown' ? 1 : -1)
        return next < 0 ? last : next > last ? 0 : next
      })
    } else if (e.key === 'Home' || e.key === 'End') {
      if (open) {
        e.preventDefault()
        setActive(e.key === 'Home' ? 0 : last)
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (open) {
        e.preventDefault()
        const opt = TRIGGER_OPTIONS[active]
        if (opt) pick(opt.value)
      }
    } else if (e.key === 'Tab') {
      if (open) setOpen(false)
    }
  }

  const activeOpt = TRIGGER_OPTIONS[active]

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={btnRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && activeOpt ? `${listboxId}-${activeOpt.value}` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onTriggerKeyDown}
        className={cn(FIELD, 'flex items-center justify-between gap-2 pr-2 text-left disabled:pointer-events-none disabled:opacity-40')}
      >
        <span className="min-w-0 flex-1 truncate">{selected.label}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn('h-3.5 w-3.5 shrink-0 text-[var(--bone-100)] opacity-60 transition-transform duration-150 ease-out', open && 'rotate-180')}
          strokeWidth={2}
        />
      </button>
      {open && typeof document !== 'undefined' ? createPortal(
        <div
          ref={popup.ref}
          data-flowr-popup="trigger-select"
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          data-popup-state="open"
          data-popup-motion={popup.side === 'above' ? 'up' : 'drop'}
          className="flowr-menu fixed z-[300] overflow-y-auto"
          style={popup.style}
        >
          {TRIGGER_OPTIONS.map((o, i) => {
            const isSel = o.value === value
            return (
              <button
                key={o.value}
                id={`${listboxId}-${o.value}`}
                type="button"
                role="option"
                aria-selected={isSel}
                tabIndex={-1}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o.value)}
                className={cn('flowr-menu-item justify-between', i === active && 'bg-[var(--hover-bg)]')}
              >
                <span className="truncate">{o.label}</span>
                {isSel ? <Check className="flowr-menu-check h-3.5 w-3.5 shrink-0" strokeWidth={2.2} aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>,
        document.body,
      ) : null}
    </div>
  )
}

function RoutineCard({
  routine: r,
  busy,
  now,
  onRun,
  onToggle,
  onEdit,
  onDelete,
}: {
  routine: RoutineView
  busy: string | null
  /** Shared panel clock (null during SSR / first paint) — drives the live next-run countdown. */
  now: number | null
  onRun: (r: RoutineView) => void
  onToggle: (r: RoutineView) => void
  onEdit: (r: RoutineView) => void
  onDelete: (r: RoutineView) => void
}) {
  const running = busy === `run-${r.id}`
  const toggling = busy === `toggle-${r.id}`
  const deleting = busy === `del-${r.id}`
  const disabled = busy !== null
  const isPrompt = r.action.type === 'agent_prompt'
  const body = isPrompt
    ? r.action.prompt ?? ''
    : `connector ${r.action.connectorId ?? ''} · ${r.action.action ?? ''}`.trim()
  const tgOn = isPrompt && !!r.action.notifyTelegramChatId
  const nextAt = now !== null ? nextRunAt(r, now) : null
  const nextLabel =
    now !== null && nextAt !== null
      ? nextAt - now <= 0
        ? 'Next run due now'
        : `Next run in ${countdownLabel(nextAt - now)}`
      : null

  return (
    <article className={cn(CARD, 'px-4 py-3.5')}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="min-w-0 max-w-full truncate text-[14px] font-medium leading-[1.3] text-[var(--bone-100)]" title={r.name}>
              {r.name}
            </h3>
            {r.enabled ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] leading-none text-[var(--bone-60)]">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--tone-green)]" />
                Active
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] leading-none text-[var(--bone-35)]">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--bone-30)]" />
                Paused
              </span>
            )}
            <span className={CHIP} title={triggerValue(r.trigger)}>
              {r.trigger.type === 'daily' ? (
                <CalendarClock className="h-3 w-3 shrink-0" strokeWidth={2} aria-hidden="true" />
              ) : (
                <Clock className="h-3 w-3 shrink-0" strokeWidth={2} aria-hidden="true" />
              )}
              {scheduleLabel(r.trigger)}
            </span>
            {tgOn ? (
              <span className={CHIP}>
                <Send className="h-3 w-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                Telegram
              </span>
            ) : null}
          </div>

          {body ? (
            <p className="mt-1.5 line-clamp-2 break-words text-[12.5px] leading-[1.5] text-[var(--bone-60)]" title={body}>
              {body}
            </p>
          ) : null}

          <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] leading-[1.4] text-[var(--bone-35)]">
            <span className="shrink-0">{r.lastRunAt ? `Last run ${relTime(r.lastRunAt)}` : 'Never run'}</span>
            {r.lastStatus ? (
              <span className={cn('shrink-0', r.lastStatus === 'error' && 'text-danger')}>· {r.lastStatus}</span>
            ) : null}
            {nextLabel ? <span className="shrink-0 tabular-nums">· {nextLabel}</span> : null}
            {r.lastError ? (
              <span
                className={cn('min-w-0 max-w-full truncate', r.lastStatus === 'error' && 'text-danger')}
                title={r.lastError}
              >
                · {r.lastError.slice(0, 90)}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:justify-end">
          <button
            type="button"
            className={ACTION_BTN}
            disabled={disabled}
            aria-label={`Run ${r.name} now`}
            onClick={() => onRun(r)}
          >
            {running ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            )}
            Run now
          </button>
          <button
            type="button"
            className={ACTION_BTN}
            disabled={disabled}
            aria-label={r.enabled ? `Pause ${r.name}` : `Resume ${r.name}`}
            onClick={() => onToggle(r)}
          >
            {toggling ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : r.enabled ? (
              <Pause className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            )}
            {r.enabled ? 'Pause' : 'Resume'}
          </button>
          {isPrompt ? (
            <button
              type="button"
              className={EDIT_BTN}
              disabled={disabled}
              aria-label={`Edit ${r.name}`}
              title="Edit routine"
              onClick={() => onEdit(r)}
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            className={ICON_BTN}
            disabled={disabled}
            aria-label={`Delete ${r.name}`}
            title="Delete routine"
            onClick={() => onDelete(r)}
          >
            {deleting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </article>
  )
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
  const [mode, setMode] = useState<'closed' | 'create' | 'edit'>('closed')
  const [editing, setEditing] = useState<RoutineView | null>(null)
  const [name, setName] = useState('')
  const [trigger, setTrigger] = useState<TriggerType>('interval')
  const [minutes, setMinutes] = useState('60')
  const [time, setTime] = useState('09:00')
  const [prompt, setPrompt] = useState('')
  const [notifyTg, setNotifyTg] = useState(false)
  const [notifyChat, setNotifyChat] = useState('')
  const [defaultTgChat, setDefaultTgChat] = useState(
    () => readUiCache<RoutinesCache>(CACHE_KEY)?.defaultTgChat ?? '',
  )
  const [now, setNow] = useState<number | null>(null)
  const nameRef = useRef<HTMLInputElement | null>(null)
  const promptId = useId()
  const formOpen = mode !== 'closed'
  const isEdit = mode === 'edit'

  // One 1s clock for every card's next-run countdown. `now` stays null until mount so the first
  // client render matches the server HTML (no hydration mismatch); the interval is cleared on unmount.
  const hasActive = useMemo(() => (routines ?? []).some((r) => r.enabled), [routines])
  useEffect(() => {
    if (!hasActive) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [hasActive])

  const resetFields = useCallback(() => {
    setName('')
    setTrigger('interval')
    setMinutes('60')
    setTime('09:00')
    setPrompt('')
    setNotifyTg(false)
    setNotifyChat('')
  }, [])

  const modeRef = useRef(mode)
  modeRef.current = mode

  // The page's blue "New routine" button bumps createNonce — switch to a fresh create form
  // (or keep the draft when already creating; the focus effect below re-focuses Name).
  useEffect(() => {
    if (createNonce <= 0) return
    if (modeRef.current !== 'create') {
      resetFields()
      setEditing(null)
      setMode('create')
    }
  }, [createNonce, resetFields])

  // Focus + reveal the composer whenever it opens, switches mode, or the header button is pressed.
  useEffect(() => {
    if (!formOpen) return
    const t = window.setTimeout(() => {
      nameRef.current?.focus()
      nameRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }, 50)
    return () => window.clearTimeout(t)
  }, [formOpen, createNonce, editing?.id])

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

  // Active routines first; paused ones follow under a muted label when both groups are present.
  const activeList = useMemo(() => shown.filter((r) => r.enabled), [shown])
  const pausedList = useMemo(() => shown.filter((r) => !r.enabled), [shown])
  const showPausedLabel = activeList.length > 0 && pausedList.length > 0

  const runNow = useCallback(
    (r: RoutineView) => {
      void post(`run-${r.id}`, { action: 'run_routine', id: r.id })
    },
    [post],
  )
  const toggleEnabled = useCallback(
    (r: RoutineView) => {
      void post(`toggle-${r.id}`, { action: 'update_routine', id: r.id, enabled: !r.enabled })
    },
    [post],
  )
  const removeRoutine = useCallback(
    (r: RoutineView) => {
      void post(`del-${r.id}`, { action: 'remove_routine', id: r.id })
    },
    [post],
  )

  // Edit reuses the same composer, pre-filled with the routine's current values.
  const openEdit = useCallback((r: RoutineView) => {
    const isPrompt = r.action.type === 'agent_prompt'
    setEditing(r)
    setName(r.name)
    setTrigger(r.trigger.type)
    setMinutes(String(r.trigger.minutes ?? 60))
    setTime(r.trigger.time ?? '09:00')
    setPrompt(isPrompt ? r.action.prompt ?? '' : '')
    setNotifyTg(isPrompt && !!r.action.notifyTelegramChatId)
    setNotifyChat(isPrompt ? r.action.notifyTelegramChatId ?? '' : '')
    setMode('edit')
  }, [])

  const submit = useCallback(async () => {
    if (busy !== null || !name.trim() || !prompt.trim()) return
    const triggerPayload =
      trigger === 'interval'
        ? { type: 'interval' as const, minutes: Math.max(1, Number(minutes) || 1) }
        : { type: 'daily' as const, time }
    const routineAction = {
      type: 'agent_prompt' as const,
      prompt: prompt.trim(),
      ...(notifyTg && (notifyChat.trim() || defaultTgChat) ? { notifyTelegramChatId: notifyChat.trim() || defaultTgChat } : {}),
    }
    // `update_routine` patches name/trigger/action in place (enabled is left untouched).
    const ok = editing
      ? await post(`edit-${editing.id}`, {
          action: 'update_routine',
          id: editing.id,
          name: name.trim(),
          trigger: triggerPayload,
          routineAction,
        })
      : await post('add', {
          action: 'add_routine',
          name: name.trim(),
          trigger: triggerPayload,
          routineAction,
        })
    if (ok) {
      setName('')
      setPrompt('')
      setMode('closed')
      setEditing(null)
    }
  }, [busy, defaultTgChat, editing, minutes, name, notifyChat, notifyTg, post, prompt, time, trigger])

  const closeForm = useCallback(() => {
    if (modeRef.current === 'edit') resetFields()
    setMode('closed')
    setEditing(null)
  }, [resetFields])
  const adding = busy === 'add' || (editing !== null && busy === `edit-${editing.id}`)
  const canSubmit = busy === null && name.trim().length > 0 && prompt.trim().length > 0

  return (
    <div className="mt-6 flex flex-col gap-5">
      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[10px] border border-[var(--tone-red-border)] bg-[var(--tone-red-soft)] px-3.5 py-2.5 text-[12px] leading-[1.5] text-danger"
        >
          <AlertCircle className="mt-[1px] h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      ) : null}

      {routines === null ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading routines">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-4 py-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <Skeleton className="h-4 w-1/3 rounded-[6px]" />
                  <Skeleton className="mt-2 h-3 w-2/3 rounded-[6px]" />
                  <Skeleton className="mt-1.5 h-3 w-1/4 rounded-[6px]" />
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Skeleton className="h-8 w-[84px] rounded-[8px]" />
                  <Skeleton className="h-8 w-[68px] rounded-[8px]" />
                  <Skeleton className="h-8 w-8 rounded-[8px]" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : shown.length === 0 ? (
        query.trim() ? (
          <div className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] px-5 py-10 text-center">
            <div className="text-[14px] text-[var(--bone-90)]">Nothing matches “{query.trim()}”</div>
            <div className="mt-1 text-[12.5px] text-[var(--bone-60)]">Try another word, or clear the search.</div>
          </div>
        ) : (
          <div className="rounded-[16px] border border-dashed border-[var(--bone-12)] bg-[var(--surface-nested)] px-5 py-10 text-center">
            <span
              aria-hidden="true"
              className="mx-auto flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--bone-5)] text-[var(--bone-35)]"
            >
              <CalendarClock className="h-5 w-5" strokeWidth={1.75} />
            </span>
            <div className="mt-3 text-[14px] font-medium text-[var(--bone-90)]">No routines yet</div>
            <p className="mx-auto mt-1 max-w-[420px] text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
              Schedule an agent prompt to run every hour, every morning, or at a set time — start with New routine above.
            </p>
          </div>
        )
      ) : (
        <div className="flex flex-col gap-2">
          {activeList.map((r) => (
            <RoutineCard
              key={r.id}
              routine={r}
              busy={busy}
              now={now}
              onRun={runNow}
              onToggle={toggleEnabled}
              onEdit={openEdit}
              onDelete={removeRoutine}
            />
          ))}
          {showPausedLabel ? (
            <div className="mb-0.5 mt-3 flex items-center gap-2 px-1">
              <span className="shrink-0 text-[11.5px] font-medium leading-none text-[var(--bone-35)]">Paused</span>
              <span aria-hidden="true" className="h-px flex-1 bg-[var(--bone-6)]" />
            </div>
          ) : null}
          {pausedList.map((r) => (
            <RoutineCard
              key={r.id}
              routine={r}
              busy={busy}
              now={now}
              onRun={runNow}
              onToggle={toggleEnabled}
              onEdit={openEdit}
              onDelete={removeRoutine}
            />
          ))}
        </div>
      )}

      {formOpen ? (
        <form
          aria-label={isEdit ? 'Edit routine' : 'New routine'}
          className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4 sm:p-5"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !e.defaultPrevented && !adding) {
              e.preventDefault()
              closeForm()
            }
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[14px] font-medium leading-[1.3] text-[var(--bone-100)]">
                {isEdit ? 'Edit routine' : 'New routine'}
              </h2>
              <p className="mt-0.5 text-[12px] leading-[1.5] text-[var(--bone-60)]">
                {isEdit
                  ? 'Changes apply from the next run — the pause state stays as it is.'
                  : 'Schedules an agent prompt — each run starts a new chat in approval mode auto.'}
              </p>
            </div>
            <button
              type="button"
              onClick={closeForm}
              disabled={adding}
              aria-label={isEdit ? 'Close edit routine form' : 'Close new routine form'}
              title="Close"
              className={cn(
                'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-60 transition-[opacity,background-color] duration-150 ease-out hover:bg-[var(--hover-bg)] hover:opacity-100 disabled:pointer-events-none disabled:opacity-20',
                FOCUS_RING,
              )}
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[12px] font-medium leading-none text-[var(--bone-60)]">Name</span>
              <input
                ref={nameRef}
                type="text"
                className={FIELD}
                placeholder="Morning briefing"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>

            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[12px] font-medium leading-none text-[var(--bone-60)]">Trigger</span>
              <TriggerSelect value={trigger} onChange={setTrigger} disabled={busy !== null} />
            </div>

            {trigger === 'interval' ? (
              <label className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[12px] font-medium leading-none text-[var(--bone-60)]">Minutes</span>
                <input
                  className={FIELD}
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                />
              </label>
            ) : (
              <label className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[12px] font-medium leading-none text-[var(--bone-60)]">Time (local)</span>
                <input className={FIELD} type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </label>
            )}
          </div>

          <div className="mt-3 flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor={promptId} className="text-[12px] font-medium leading-none text-[var(--bone-60)]">
                Agent prompt
              </label>
              <span className="hidden text-[11.5px] leading-none text-[var(--bone-35)] sm:inline">
                Runs in a new chat · approval mode auto
              </span>
            </div>
            <textarea
              id={promptId}
              className={cn(FIELD, 'h-auto min-h-[88px] resize-y py-2 leading-[1.55]')}
              placeholder="E.g. Summarise today's tasks and my calendar notes, then save a short plan note."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <button
              type="button"
              role="checkbox"
              aria-checked={notifyTg}
              onClick={() => setNotifyTg((v) => !v)}
              className={cn(
                'group inline-flex items-center gap-2 rounded-[8px] py-0.5 text-[12.5px] leading-none text-[var(--bone-70)] transition-colors duration-150 ease-out hover:text-[var(--bone-100)]',
                FOCUS_RING,
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-150 ease-out',
                  notifyTg
                    ? 'border-[var(--brand-blue)] bg-[var(--brand-blue)] text-white'
                    : 'border-[var(--bone-15)] bg-transparent group-hover:bg-[var(--hover-bg)]',
                )}
              >
                {notifyTg ? <Check className="h-3 w-3" strokeWidth={2.6} /> : null}
              </span>
              <Send className="h-3.5 w-3.5 shrink-0 text-[var(--bone-100)] opacity-35" strokeWidth={2} aria-hidden="true" />
              Send result to Telegram
            </button>

            {notifyTg ? (
              <input
                className={cn(FIELD, 'w-full sm:w-[240px]')}
                placeholder={defaultTgChat ? `chat id (default ${defaultTgChat})` : 'Telegram chat id'}
                aria-label="Telegram chat id"
                value={notifyChat}
                onChange={(e) => setNotifyChat(e.target.value)}
              />
            ) : null}

            {notifyTg && !notifyChat.trim() && !defaultTgChat ? (
              <span className="text-[11.5px] leading-[1.4] text-[var(--bone-35)]">
                Add an allowlisted chat id in Plugins → Connectors → Telegram first.
              </span>
            ) : null}
          </div>

          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={closeForm}
              disabled={adding}
              className={cn(
                'inline-flex h-8 items-center justify-center rounded-[8px] px-3 text-[12px] font-medium text-[var(--bone-100)] opacity-60 transition-[opacity,background-color] duration-150 ease-out hover:bg-[var(--hover-bg)] hover:opacity-100 disabled:pointer-events-none disabled:opacity-20',
                FOCUS_RING,
              )}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className={cn(
                'btn-pop inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12px] font-medium text-white transition-[filter,opacity] duration-150 ease-out hover:brightness-110 disabled:pointer-events-none disabled:opacity-40',
                FOCUS_RING,
              )}
            >
              {adding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : isEdit ? (
                <Check className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              )}
              {isEdit ? 'Save changes' : 'Add routine'}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  )
}
