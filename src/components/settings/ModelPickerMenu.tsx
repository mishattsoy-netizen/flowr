'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronRight, RefreshCw, Search, Star } from 'lucide-react'
import type { AIProviderId, LocalConfigState } from '@/data/localClient'
import { ModelCapabilityIcons } from '@/components/models/ModelCapabilityIcons'
import { ScrollFade } from '@/components/ui/ScrollFade'
import { Tooltip } from '@/components/layout/Tooltip'
import { cn } from '@/lib/utils'

/**
 * Model picker for Settings — the same panel the chat composer uses:
 * search box, favourite/provider sections (with divider), star markers, capability icons,
 * tooltips, blue check for the active model and a Refresh row. Rendered inside a portal menu
 * anchored to an inline trigger button (same shell as the settings Select).
 */

const PROVIDER_ORDER: AIProviderId[] = ['ollama', 'lmstudio', 'openrouter', 'gemini']
const PROVIDER_LABEL: Record<string, string> = {
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  openrouter: 'OpenRouter',
  gemini: 'Gemini API',
}

export interface PickerModelOption {
  key: string
  provider: AIProviderId
  model: string
}

export interface PickerModelSection {
  key: string
  label: string
  options: PickerModelOption[]
  favourite?: boolean
}

function baseModelOptions(cfg: LocalConfigState | null): PickerModelOption[] {
  if (!cfg) return []
  const out: PickerModelOption[] = []
  const seen = new Set<string>()
  for (const id of ['ollama', 'lmstudio'] as const) {
    for (const m of cfg.local[id]?.models ?? []) {
      const key = `${id}:${m}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ key, provider: id, model: m })
    }
  }
  for (const id of ['openrouter', 'gemini'] as const) {
    const keyName = id === 'openrouter' ? 'OPENROUTER_API_KEY' : 'GEMINI_API_KEY'
    if (!cfg.keys[keyName]?.configured) continue
    for (const m of cfg.cloud?.[id] ?? []) {
      const key = `${id}:${m}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ key, provider: id, model: m })
    }
    if (cfg.model.provider === id && cfg.model.model) {
      const key = `${id}:${cfg.model.model}`
      if (!seen.has(key)) {
        seen.add(key)
        out.push({ key, provider: id, model: cfg.model.model })
      }
    }
  }
  return out
}

function chatCapable(cfg: LocalConfigState, o: PickerModelOption): boolean {
  const meta = cfg.modelMeta?.[o.key]
  if (meta) return meta.chat && meta.input.includes('text') && meta.output.includes('text')
  const id = o.model.toLowerCase()
  if (o.provider === 'gemini' && /transcribe|lyria|banana|embedding|imagen|robotics|computer-use|deep-research/.test(id)) return false
  if (/embedding|nomic-embed/.test(id)) return false
  return true
}

/** Same sections as the chat model picker: favourites first, then the rest by provider. */
export function modelPickerSections(cfg: LocalConfigState | null): PickerModelSection[] {
  if (!cfg) return []
  const hidden = new Set(cfg.model.hidden_models ?? [])
  const visible = baseModelOptions(cfg).filter((o) => !hidden.has(o.key) && chatCapable(cfg, o))
  const byKey = new Map(visible.map((o) => [o.key, o]))
  const favKeys = cfg.model.favourite_models ?? []
  const favSet = new Set(favKeys)
  const favs = favKeys.map((k) => byKey.get(k)).filter((o): o is PickerModelOption => !!o)
  const sections: PickerModelSection[] = []
  for (const id of PROVIDER_ORDER) {
    const opts = favs.filter((o) => o.provider === id)
    if (opts.length) sections.push({ key: `fav-${id}`, label: PROVIDER_LABEL[id] ?? id, options: opts, favourite: true })
  }
  for (const id of PROVIDER_ORDER) {
    const opts = visible.filter((o) => o.provider === id && !favSet.has(o.key))
    if (opts.length) sections.push({ key: id, label: PROVIDER_LABEL[id] ?? id, options: opts })
  }
  return sections
}

const ROW =
  'flowr-menu-item w-full justify-start gap-1.5 px-2.5 py-1.5 text-left text-[13px] font-medium text-[var(--bone-100)]'
const ICON = 'h-4 w-4 shrink-0 text-[var(--bone-60)]'

export function ModelPickerSelect({
  cfg,
  value,
  onChange,
  ariaLabel = 'Default model',
  className,
  disabled,
  allowNone = false,
  noneLabel = 'No default model',
  placeholder = 'Choose…',
  onRefresh,
  refreshing = false,
}: {
  cfg: LocalConfigState | null
  /** Selected model key (`provider:model`) or '' for none. */
  value: string
  onChange: (key: string) => void
  ariaLabel?: string
  className?: string
  disabled?: boolean
  allowNone?: boolean
  noneLabel?: string
  placeholder?: string
  onRefresh?: () => void | Promise<void>
  refreshing?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [pos, setPos] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const sections = useMemo(() => modelPickerSections(cfg), [cfg])
  const q = query.trim().toLowerCase()
  const filtered = useMemo(() => {
    if (!q) return sections
    return sections
      .map((sec) => ({
        ...sec,
        options: sec.options.filter((o) => `${o.model} ${PROVIDER_LABEL[o.provider] ?? o.provider}`.toLowerCase().includes(q)),
      }))
      .filter((sec) => sec.options.length > 0)
  }, [sections, q])
  const showNone = allowNone && (!q || noneLabel.toLowerCase().includes(q))

  const selected = useMemo(() => {
    for (const sec of sections) for (const o of sec.options) if (o.key === value) return o
    return undefined
  }, [sections, value])

  const close = useCallback(() => {
    setOpen(false)
    setQuery('')
  }, [])

  // Dismiss on outside click / scroll / resize, and close on Escape without closing Settings.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return
      close()
    }
    const onScroll = (e: Event) => {
      const t = e.target as Node | null
      if (t && menuRef.current && menuRef.current.contains(t)) return
      close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        close()
      }
    }
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open, close])

  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => inputRef.current?.focus(), 0)
    return () => clearTimeout(t)
  }, [open])

  const openMenu = () => {
    if (disabled || !btnRef.current) return
    const r = btnRef.current.getBoundingClientRect()
    const width = Math.max(r.width, 320)
    const maxHeight = Math.max(180, Math.min(420, window.innerHeight - 24))
    const spaceBelow = window.innerHeight - r.bottom - 12
    const spaceAbove = r.top - 12
    const up = spaceBelow < maxHeight && spaceAbove > spaceBelow
    setPos({
      left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)),
      top: up ? Math.max(8, r.top - maxHeight - 4) : r.bottom + 4,
      width,
      maxHeight: Math.min(maxHeight, up ? spaceAbove - 4 : spaceBelow - 4),
    })
    setQuery('')
    setOpen(true)
  }

  const pick = (key: string) => {
    onChange(key)
    close()
  }

  return (
    <div className={cn('inline-flex', className)}>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : openMenu())}
        className={cn(
          'flex h-9 w-full items-center justify-between gap-2 rounded-[8px] bg-[var(--bone-6)] pl-3 pr-2.5 text-left text-[13px] font-medium text-[var(--bone-100)] outline-none transition-colors hover:bg-[var(--bone-10)] disabled:pointer-events-none disabled:opacity-40',
          open && 'ring-1 ring-[var(--brand-blue)]',
        )}
      >
        <span className="min-w-0 flex-1 truncate">{selected?.model ?? (allowNone && !value ? noneLabel : placeholder)}</span>
        <ChevronRight
          aria-hidden="true"
          className={cn('h-4 w-4 shrink-0 text-[var(--bone-60)] transition-transform duration-150', open && 'rotate-90')}
          strokeWidth={2}
        />
      </button>
      {open && pos
        ? createPortal(
            <div
              ref={menuRef}
              className="flowr-menu fixed z-[520] overflow-hidden"
              style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight }}
            >
              <div className="flex flex-col" role="listbox" aria-label={ariaLabel}>
                <div className="relative px-1 pb-1 pt-1">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--bone-35)]"
                    strokeWidth={2}
                  />
                  <input
                    ref={inputRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search models"
                    aria-label="Search models"
                    className="h-8 w-full rounded-[8px] border border-[var(--bone-10)] bg-[var(--bone-6)] pl-8 pr-2 text-[13px] font-medium text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)] focus:border-[var(--brand-blue)]"
                  />
                </div>
                <ScrollFade className="max-h-[300px] overflow-y-auto" style={{ maxHeight: Math.max(120, pos.maxHeight - 96) }}>
                  {showNone && !q ? (
                    <button type="button" className={ROW} onClick={() => pick('')}>
                      <span className="min-w-0 flex-1 truncate text-[var(--bone-70)]">{noneLabel}</span>
                      {!value ? <Check className="h-4 w-4 shrink-0" style={{ color: '#4DA3FF' }} strokeWidth={2.4} /> : null}
                    </button>
                  ) : null}
                  {filtered.length === 0 ? (
                    <p className="px-2.5 py-2.5 text-[13px] leading-relaxed text-[var(--bone-60)]">
                      No models found. Check your providers in Settings → Providers.
                    </p>
                  ) : (
                    filtered.map((sec) => (
                      <div key={sec.key}>
                        <div className="px-2.5 pb-1 pt-1.5 text-[11.5px] font-medium text-[var(--bone-35)]">{sec.label}</div>
                        {sec.options.map((o) => {
                          const active = o.key === value
                          return (
                            <button key={o.key} type="button" className={ROW} onClick={() => pick(o.key)}>
                              {sec.favourite ? (
                                <Star className="h-3.5 w-3.5 shrink-0 fill-current text-[var(--bone-60)]" strokeWidth={1.5} />
                              ) : null}
                              <Tooltip content={o.model} delay={500} ignoreSuppression>
                                <span
                                  className="min-w-0 flex-1 truncate"
                                  style={{
                                    maskImage: 'linear-gradient(to right, black 76%, transparent 100%)',
                                    WebkitMaskImage: 'linear-gradient(to right, black 76%, transparent 100%)',
                                  }}
                                >
                                  {o.model}
                                </span>
                              </Tooltip>
                              <ModelCapabilityIcons meta={cfg?.modelMeta?.[o.key]} size="sm" className="ml-1" />
                              {active ? <Check className="h-4 w-4 shrink-0" style={{ color: '#4DA3FF' }} strokeWidth={2.4} /> : null}
                            </button>
                          )
                        })}
                      </div>
                    ))
                  )}
                </ScrollFade>
                {onRefresh ? (
                  <div className="flex items-center border-t border-[var(--bone-6)]">
                    <button type="button" className={ROW} onClick={() => void onRefresh()}>
                      <RefreshCw className={cn(ICON, refreshing && 'animate-spin')} strokeWidth={2} />
                      Refresh
                    </button>
                  </div>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
