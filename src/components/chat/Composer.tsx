'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FileUp,
  FolderOpen,
  GitBranch,
  Loader2,
  Mic,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  Square,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { localClient, type AIProviderId, type LocalConfigState } from '@/data/localClient'
import { useChatStore, type ModelSelection } from '@/data/chatStore'
import { reasoningCapability, effortLabel } from '@/lib/agent/capabilities'
import type { EffortLevel } from '@/lib/agent/models/types'
import { DANGER_AT, WARN_AT, formatTokens, meterInfo, toneColor } from '@/lib/chat/meter'
import { useVoiceRecorder } from '@/hooks/useVoiceRecorder'

const PANEL =
  'absolute z-50 rounded-[14px] border border-[var(--bone-10)] bg-[var(--surface-card)] shadow-[0_10px_28px_rgba(0,0,0,0.38)]'
const ROW =
  'flex h-8 w-full items-center gap-2 rounded-[9px] px-2.5 text-left text-[12.5px] font-medium text-[var(--bone-80)] transition-colors hover:bg-[var(--hover-bg)] disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent'

export interface ComposerAttachment {
  id: string
  name: string
  text: string
}

interface ComposerProps {
  input: string
  onInput: (v: string) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void
  onSend: () => void
  onStop: () => void
  isStreaming: boolean
  isCompressing: boolean
  sendDisabled: boolean
  attachments: ComposerAttachment[]
  onRemoveAttachment: (id: string) => void
  fileInputRef: React.RefObject<HTMLInputElement | null>
  onFilesAdded: (files: FileList | null) => void
  usage: { promptTokens?: number | null; completionTokens?: number | null } | null
  estimateTokens: number
  window: number
  onCompress: () => void
}

const PROVIDER_LABEL: Record<string, string> = {
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  openrouter: 'OpenRouter',
  gemini: 'Gemini',
}

function shortModel(id: string): string {
  const s = id.split('/').pop() || id
  return s.length > 26 ? `${s.slice(0, 25)}…` : s
}

function modelOptions(cfg: LocalConfigState | null): Array<{ key: string; provider: AIProviderId; model: string }> {
  if (!cfg) return []
  const out: Array<{ key: string; provider: AIProviderId; model: string }> = []
  const seen = new Set<string>()
  for (const id of ['ollama', 'lmstudio'] as const) {
    for (const m of cfg.local[id].models ?? []) {
      const key = `${id}:${m}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ key, provider: id, model: m })
    }
  }
  for (const id of ['openrouter', 'gemini'] as const) {
    const keyName = id === 'openrouter' ? 'OPENROUTER_API_KEY' : 'GEMINI_API_KEY'
    const configured = cfg.keys[keyName]?.configured
    if (configured && cfg.model.provider === id && cfg.model.model) {
      const key = `${id}:${cfg.model.model}`
      if (!seen.has(key)) {
        seen.add(key)
        out.push({ key, provider: id, model: cfg.model.model })
      }
    }
  }
  return out
}

// ── Context ring ────────────────────────────────────────────────────────────

function ContextRing({
  usage,
  estimateTokens,
  window: win,
  onCompress,
  compressing,
  disabled,
}: {
  usage: { promptTokens?: number | null; completionTokens?: number | null } | null
  estimateTokens: number
  window: number
  onCompress: () => void
  compressing: boolean
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const info = meterInfo({
    promptTokens: usage?.promptTokens,
    completionTokens: usage?.completionTokens,
    estimateTokens,
    window: win,
  })
  if (!info) return null
  const r = 7
  const c = 2 * Math.PI * r
  const pct = Math.min(100, Math.max(0, info.pct))
  const threshold = Math.round((info.tone === 'danger' ? DANGER_AT : WARN_AT) * 100)

  return (
    <div
      className="relative flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        role="meter"
        aria-label="Context usage"
        aria-valuemin={0}
        aria-valuemax={info.window}
        aria-valuenow={info.used}
        aria-valuetext={info.compact}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--bone-60)] outline-none transition-colors hover:bg-[var(--hover-bg)] focus-visible:ring-1 focus-visible:ring-[var(--bone-20)]"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" className="-rotate-90">
          <circle cx="8" cy="8" r={r} fill="none" stroke="var(--bone-10)" strokeWidth="2.5" />
          <circle
            cx="8"
            cy="8"
            r={r}
            fill="none"
            stroke={toneColor(info.tone)}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - pct / 100)}
            className="transition-[stroke-dashoffset] duration-300"
          />
        </svg>
      </button>

      {open ? (
        <div className={cn(PANEL, 'bottom-full right-0 mb-1.5 w-[232px] p-3')}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--bone-100)]">Context</span>
            <span className="text-[11.5px] font-medium tabular-nums text-[var(--bone-60)]">
              {formatTokens(info.used)} / {formatTokens(info.window)}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--bone-50)]">
            {Math.round(info.pct)}% used · {info.exact ? 'measured' : 'estimated'}
          </div>
          {info.tone !== 'ok' ? (
            <p className={cn('mt-1.5 text-[11px] leading-relaxed', info.tone === 'danger' ? 'text-danger' : 'text-[#D9A441]')}>
              {info.tone === 'danger'
                ? `Auto-compress kicks in at ${threshold}% — older rounds are summarised.`
                : `Shortening older tool results above ${threshold}%.`}
            </p>
          ) : null}
          <button
            type="button"
            onClick={onCompress}
            disabled={!onCompress || disabled || compressing}
            className={cn(ROW, 'mt-2 bg-[var(--bone-6)]')}
          >
            {compressing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />
            ) : (
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={2} />
            )}
            {compressing ? 'Compressing…' : 'Compress now'}
          </button>
          <p className="mt-2 text-[10.5px] leading-relaxed text-[var(--bone-40)]">
            Auto-compress at {threshold}% · Settings → Models
          </p>
        </div>
      ) : null}
    </div>
  )
}

// ── Composer ────────────────────────────────────────────────────────────────

export function Composer(props: ComposerProps) {
  const { input, onInput, onKeyDown, onSend, onStop, isStreaming, isCompressing, sendDisabled } = props
  const [openMenu, setOpenMenu] = useState<'plus' | 'model' | null>(null)
  const [modelView, setModelView] = useState<'main' | 'models' | 'effort'>('main')
  const [query, setQuery] = useState('')
  const [cfg, setCfg] = useState<LocalConfigState | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [voiceNote, setVoiceNote] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  const selection = useChatStore((s) => s.modelSelection)
  const setModelSelection = useChatStore((s) => s.setModelSelection)
  const { isRecording, volume, startRecording, stopRecording, audioBlob } = useVoiceRecorder()

  const loadCfg = useCallback(async (spinner = false) => {
    if (spinner) setRefreshing(true)
    try {
      const c = await localClient.getConfig()
      setCfg(c)
    } catch {
      /* keep last */
    } finally {
      if (spinner) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void loadCfg()
  }, [loadCfg])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpenMenu(null)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  // Voice: recording works locally; transcription needs a speech-to-text backend (not wired yet).
  useEffect(() => {
    if (!audioBlob) return
    setVoiceNote('Transcription is not connected yet — type your message instead.')
  }, [audioBlob])

  const sel: ModelSelection = selection ?? { provider: 'ollama', model: '', effort: null, thinking: null }
  const cap = useMemo(() => reasoningCapability({ provider: sel.provider, model: sel.model }), [sel.provider, sel.model])
  const thinkingOn = sel.thinking === null ? cap.defaultEnabled : sel.thinking
  const effort = sel.effort ?? cap.recommendedLevel
  const options = useMemo(() => modelOptions(cfg), [cfg])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((o) => `${o.model} ${PROVIDER_LABEL[o.provider] ?? o.provider}`.toLowerCase().includes(q))
  }, [options, query])

  const pillModel = shortModel(sel.model) || cfg?.model.model || 'No model'
  const pillLabel = cap.supported && effort && thinkingOn ? `${pillModel} · ${effortLabel(effort)}` : pillModel
  const hasContent = input.trim().length > 0 || props.attachments.length > 0

  const toggleMenu = (menu: 'plus' | 'model') => {
    setVoiceNote(null)
    setOpenMenu((cur) => {
      const next = cur === menu ? null : menu
      if (next === 'model') setModelView('main')
      if (next === 'plus') setQuery('')
      return next
    })
  }

  const pickModel = (provider: string, model: string) => {
    void setModelSelection({ provider, model, effort: null, thinking: null })
    setOpenMenu(null)
  }

  const onMicrophone = () => {
    setVoiceNote(null)
    if (isRecording) {
      stopRecording()
      return
    }
    void Promise.resolve(startRecording()).catch(() => setVoiceNote('Microphone unavailable — check Windows privacy settings.'))
  }

  return (
    <div ref={rootRef} className="relative mx-auto w-full max-w-3xl px-6 pb-5">
      {props.attachments.length > 0 ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {props.attachments.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => props.onRemoveAttachment(a.id)}
              title="Remove attachment"
              className="inline-flex h-6 items-center gap-1.5 rounded-full bg-[var(--bone-6)] px-2.5 text-[11.5px] font-medium text-[var(--bone-70)] transition-colors hover:bg-[var(--hover-bg)]"
            >
              {a.name}
              <X className="h-3 w-3 opacity-70" strokeWidth={2} />
            </button>
          ))}
        </div>
      ) : null}

      <div className="rounded-[22px] bg-[var(--surface-nested)] p-2 focus-within:ring-1 focus-within:ring-[var(--bone-10)]">
        <textarea
          rows={1}
          value={input}
          readOnly={isCompressing}
          onChange={(e) => onInput(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={isCompressing ? 'Compressing the conversation…' : 'Write a message…'}
          aria-label="Message Flowr AI"
          className="max-h-[200px] w-full resize-none bg-transparent px-2.5 pt-1.5 pb-1 text-[14px] leading-[1.5] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-40)]"
        />
        <div className="flex items-center gap-1 px-0.5 pb-0.5">
          {/* + menu */}
          <div className="relative">
            <button
              type="button"
              aria-label="Add"
              disabled={isCompressing}
              onClick={() => toggleMenu('plus')}
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-full text-[var(--bone-70)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
                openMenu === 'plus' && 'bg-[var(--hover-bg)] text-[var(--bone-100)]',
              )}
            >
              <Plus className={cn('h-4 w-4 transition-transform', openMenu === 'plus' && 'rotate-45')} strokeWidth={2} />
            </button>
            {openMenu === 'plus' ? (
              <div className={cn(PANEL, 'bottom-full left-0 mb-2 w-[228px] p-1.5')}>
                <button type="button" className={ROW} onClick={() => { setOpenMenu(null); props.fileInputRef.current?.click() }}>
                  <FileUp className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  Upload file
                </button>
                <button type="button" className={ROW} disabled>
                  <FolderOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  <span className="flex-1">Attach from vault</span>
                  <span className="text-[10.5px] font-normal text-[var(--bone-40)]">Soon</span>
                </button>
                <button type="button" className={ROW} disabled>
                  <GitBranch className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  <span className="flex-1">Add from GitHub</span>
                  <span className="text-[10.5px] font-normal text-[var(--bone-40)]">Soon</span>
                </button>
              </div>
            ) : null}
          </div>
          <input
            ref={props.fileInputRef}
            type="file"
            multiple
            accept=".txt,.md,.markdown,.json,.csv,.yaml,.yml,.log,text/*"
            className="hidden"
            onChange={(e) => props.onFilesAdded(e.target.files)}
          />

          <div className="flex-1" />

          {isRecording ? (
            <button
              type="button"
              aria-label="Stop recording"
              onClick={onMicrophone}
              className="flex h-8 items-center gap-2 rounded-full bg-[#E5484D]/15 px-3 text-[12px] font-medium text-[#E5484D]"
            >
              <span className="inline-block h-2 w-2 rounded-full bg-[#E5484D]" style={{ opacity: 0.4 + Math.min(0.6, volume) }} />
              Recording… stop
            </button>
          ) : isStreaming ? (
            <button
              type="button"
              aria-label="Stop generating"
              onClick={onStop}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E5484D] text-white transition-opacity hover:opacity-90"
            >
              <Square className="h-3 w-3 fill-current" strokeWidth={0} />
            </button>
          ) : isCompressing ? (
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bone-8)] text-[var(--bone-40)]">
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.2} />
            </span>
          ) : hasContent ? (
            <button
              type="button"
              aria-label="Send message"
              disabled={sendDisabled}
              onClick={onSend}
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-full transition-colors',
                sendDisabled
                  ? 'cursor-default bg-[var(--bone-8)] text-[var(--bone-40)]'
                  : 'bg-[var(--brand-blue)] text-white hover:brightness-110',
              )}
            >
              <ArrowUp className="h-4 w-4" strokeWidth={2.4} />
            </button>
          ) : (
            <button
              type="button"
              aria-label="Record voice message"
              onClick={onMicrophone}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--bone-70)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
            >
              <Mic className="h-4 w-4" strokeWidth={2} />
            </button>
          )}
        </div>
      </div>

      {/* Under the bar: context ring + model · effort pill */}
      <div className="mt-2 flex items-center justify-end gap-1 pr-0.5">
        <ContextRing
          usage={props.usage}
          estimateTokens={props.estimateTokens}
          window={props.window}
          onCompress={props.onCompress}
          compressing={isCompressing}
          disabled={isStreaming}
        />
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('model')}
            title={sel.model || 'No model selected'}
            className={cn(
              'flex h-7 max-w-[300px] items-center gap-1.5 rounded-full bg-[var(--bone-6)] px-3 text-[12px] font-medium text-[var(--bone-80)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
              openMenu === 'model' && 'bg-[var(--hover-bg)] text-[var(--bone-100)]',
            )}
          >
            <span className="truncate">{pillLabel}</span>
            <ChevronDown
              className={cn('h-3 w-3 shrink-0 opacity-70 transition-transform', openMenu === 'model' && 'rotate-180')}
              strokeWidth={2}
            />
          </button>

          {openMenu === 'model' ? (
            <div className={cn(PANEL, 'bottom-full right-0 mb-2 w-[268px] p-1.5')}>
              {modelView === 'main' ? (
                <>
                  <button type="button" className={ROW} onClick={() => setModelView('models')}>
                    <Cpu className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                    <span className="flex-1 truncate">{sel.model || 'Choose a model'}</span>
                    <span className="text-[10.5px] font-normal text-[var(--bone-40)]">
                      {PROVIDER_LABEL[sel.provider] ?? sel.provider}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" strokeWidth={2} />
                  </button>

                  {cap.supported ? (
                    <>
                      <div className="my-1 h-px bg-[var(--bone-8)]" />
                      <div className={cn(ROW, 'cursor-default hover:bg-transparent')}>
                        <span className="flex-1">Thinking</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={thinkingOn}
                          aria-label="Thinking"
                          disabled={!cap.canDisable}
                          onClick={() =>
                            void setModelSelection({
                              thinking: !thinkingOn,
                              effort: !thinkingOn ? (sel.effort ?? cap.recommendedLevel) : sel.effort,
                            })
                          }
                          className={cn(
                            'relative h-[18px] w-[30px] rounded-full transition-colors',
                            thinkingOn ? 'bg-[var(--brand-blue)]' : 'bg-[var(--bone-12)]',
                            !cap.canDisable && 'cursor-default opacity-60',
                          )}
                        >
                          <span
                            className={cn(
                              'absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white transition-all',
                              thinkingOn ? 'left-[14px]' : 'left-[2px]',
                            )}
                          />
                        </button>
                      </div>
                      {!cap.toggleOnly ? (
                        <button
                          type="button"
                          className={ROW}
                          disabled={!thinkingOn}
                          onClick={() => setModelView('effort')}
                        >
                          <span className="flex-1">Effort</span>
                          <span className="text-[var(--bone-50)]">{effort ? effortLabel(effort) : '—'}</span>
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" strokeWidth={2} />
                        </button>
                      ) : null}
                    </>
                  ) : null}

                  <div className="my-1 h-px bg-[var(--bone-8)]" />
                  <button type="button" className={ROW} onClick={() => setModelView('models')}>
                    <span className="flex-1">More models…</span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" strokeWidth={2} />
                  </button>
                </>
              ) : modelView === 'models' ? (
                <>
                  <div className="relative mb-1">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--bone-40)]"
                      strokeWidth={2}
                    />
                    <input
                      autoFocus
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search models"
                      aria-label="Search models"
                      className="h-8 w-full rounded-[9px] bg-[var(--bone-6)] pl-8 pr-2.5 text-[12px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-40)]"
                    />
                  </div>
                  <div className="max-h-[260px] overflow-y-auto">
                    {filtered.length === 0 ? (
                      <p className="px-2.5 py-2 text-[11.5px] text-[var(--bone-50)]">
                        No models found. Check your providers in Settings → Providers.
                      </p>
                    ) : (
                      filtered.map((o) => {
                        const active = o.provider === sel.provider && o.model === sel.model
                        return (
                          <button
                            key={o.key}
                            type="button"
                            className={ROW}
                            onClick={() => pickModel(o.provider, o.model)}
                          >
                            <span className="flex-1 truncate" title={o.model}>
                              {o.model}
                            </span>
                            <span className="shrink-0 text-[10.5px] font-normal text-[var(--bone-40)]">
                              {PROVIDER_LABEL[o.provider] ?? o.provider}
                            </span>
                            {active ? <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} /> : null}
                          </button>
                        )
                      })
                    )}
                  </div>
                  <div className="my-1 h-px bg-[var(--bone-8)]" />
                  <div className="flex items-center gap-1">
                    <button type="button" className={ROW} onClick={() => void loadCfg(true)}>
                      <RefreshCw className={cn('h-3.5 w-3.5 shrink-0', refreshing && 'animate-spin')} strokeWidth={2} />
                      Refresh
                    </button>
                    <button type="button" className={cn(ROW, 'justify-end')} disabled>
                      <span className="flex-1">Add custom</span>
                      <span className="text-[10.5px] font-normal text-[var(--bone-40)]">Soon</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-1 px-1 pb-1 pt-0.5">
                    <button
                      type="button"
                      aria-label="Back"
                      onClick={() => setModelView('main')}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                    >
                      <ChevronLeft className="h-4 w-4" strokeWidth={2} />
                    </button>
                    <span className="text-[12px] font-medium text-[var(--bone-100)]">Effort</span>
                    <span className="ml-auto truncate pl-2 text-[11px] text-[var(--bone-50)]">{shortModel(sel.model)}</span>
                  </div>
                  {cap.levels.map((lvl) => {
                    const active = lvl === effort
                    return (
                      <button
                        key={lvl}
                        type="button"
                        className={ROW}
                        onClick={() => {
                          void setModelSelection({ effort: lvl as EffortLevel, thinking: true })
                          setOpenMenu(null)
                        }}
                      >
                        <span className="flex-1">{effortLabel(lvl)}</span>
                        {lvl === cap.recommendedLevel ? (
                          <span className="text-[10.5px] font-normal text-[var(--bone-40)]">Recommended</span>
                        ) : null}
                        {active ? <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} /> : null}
                      </button>
                    )
                  })}
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {voiceNote ? (
        <p className="mt-1.5 text-right text-[11px] leading-relaxed text-[var(--bone-50)]">{voiceNote}</p>
      ) : null}
    </div>
  )
}

