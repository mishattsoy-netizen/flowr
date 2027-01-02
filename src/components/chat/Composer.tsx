'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  ArrowUp,
  Check,
  ChevronRight,
  CornerDownRight,
  File as FileIcon,
  FileAudio,
  FileImage,
  FileText,
  FileUp,
  FileVideo,
  FolderOpen,
  GitBranch,
  Loader2,
  Minimize2,
  Mic,
  Plus,
  RefreshCw,
  Reply,
  Settings2,
  ShieldCheck,
  Square,
  Star,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { localClient, type AIProviderId, type LocalConfigState } from '@/data/localClient'
import { useChatStore, type ApprovalMode, type ModelSelection } from '@/data/chatStore'
import { useStore } from '@/data/store'
import { reasoningCapability, effortLabel } from '@/lib/agent/capabilities'
import type { EffortLevel } from '@/lib/agent/models/types'
import { PRESET_IDS, PRESET_META, type AgentPresetId } from '@/lib/agent/presets'
import { DANGER_AT, formatTokens, meterInfo, toneColor } from '@/lib/chat/meter'
import { useVoiceRecorder } from '@/hooks/useVoiceRecorder'
import { isLiveTranscriptionModel } from '@/lib/media/liveCapability'
import { memoryClient, type MemoryStatusResponse } from '@/data/memoryClient'
import { BUDGET_COLORS } from '@/components/memory/BudgetBar'
import { TONES } from '@/lib/palette'
import { Tooltip } from '@/components/layout/Tooltip'
import { ModelCapabilityIcons } from '@/components/models/ModelCapabilityIcons'

import { ScrollFade } from '@/components/ui/ScrollFade';
import { MenuBackHeader, MenuSearch, MenuSection, useEscapeClose, usePopupLayer, usePopupPresence } from '@/components/ui/menu';
import { useAnchoredPopup } from '@/lib/ui/useAnchoredPopup';
import { isInsidePopup, placeSideSubmenu, rectOf, viewportSize } from '@/lib/ui/popupPosition';
import {
  PASTE_TEXT_CHARS,
  PASTE_TEXT_LINES,
  attachmentUrl,
  formatBytes,
  type AttachmentMeta,
  type AttachmentState,
  type ModelCapabilities,
} from '@/lib/attachments/types'

// Portaled to document.body and placed with fixed coordinates (see lib/ui/popupPosition.ts), so a
// narrow chat column / split pane can never clip the composer menus. z-[300] sits above the chat
// header (z-20) and drag overlay (z-60) but below modal dialogs (z-400).
const PANEL = 'flowr-menu fixed z-[300]'
const ROW = 'flowr-menu-item disabled:cursor-default'

/** Per-chat shell approval modes (5m.8d) — mirrors flowr.yaml `shell.mode` (Settings → System). */
const APPROVAL_MODES: ApprovalMode[] = ['ask', 'allowlist', 'auto', 'off']
const APPROVAL_META: Record<ApprovalMode, { label: string; desc: string }> = {
  ask: { label: 'Ask', desc: 'Every shell command needs your approval.' },
  allowlist: { label: 'Allowlist', desc: 'Only commands on the allow list run without asking (every segment must match).' },
  auto: { label: 'Auto', desc: 'Safe shell commands run; risky ones ask; dangerous ones stay blocked.' },
  off: { label: 'Off', desc: 'No restrictions at all — every command runs without asking or blocking.' },
}
const ICON = 'h-4 w-4 shrink-0 opacity-60'

/** Side submenus that hang off the model picker; only one is open at a time. */
type SubmenuKey = 'effort' | 'agent' | 'permissions'
type SubmenuPlacement = { left: number; top: number; side: 'right' | 'left' }
/** Side submenu widths (px) — Effort fits the Thinking toggle row, Permissions the two-line rows. */
const EFFORT_SUB_WIDTH = 192
const AGENT_SUB_WIDTH = 148
const PERM_SUB_WIDTH = 272

export type ComposerAttachment = AttachmentMeta

interface ComposerProps {
  input: string
  onInput: (v: string) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void
  onSend: () => void
  onStop: () => void
  /** Send the typed text into the running reply (mid-turn steer) instead of waiting for the next turn. */
  onSteer?: () => void
  /** Messages typed during the running reply, waiting for the next turn. */
  queuedCount?: number
  isStreaming: boolean
  isCompressing: boolean
  sendDisabled: boolean
  attachments: AttachmentMeta[]
  attachmentStates: Record<string, AttachmentState>
  attachmentIssue: string | null
  attachmentNote: string | null
  capability: ModelCapabilities | null
  onRemoveAttachment: (id: string) => void
  onPreviewAttachment: (att: AttachmentMeta) => void
  fileInputRef: React.RefObject<HTMLInputElement | null>
  onFilesAdded: (files: FileList | File[] | null) => void
  onLargePaste: (text: string) => void
  usage: { promptTokens?: number | null; completionTokens?: number | null } | null
  estimateTokens: number
  window: number
  onCompress: () => void
  /** Bump to focus the textarea (e.g. after picking a starter prompt). */
  focusSignal?: number
  /** Optional control under the message bar on the left (Code project location). */
  underBarLeft?: React.ReactNode
}

const PROVIDER_LABEL: Record<string, string> = {
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  openrouter: 'OpenRouter',
  gemini: 'Gemini API',
}

function shortModel(id: string): string {
  return id.split('/').pop() || id
}

interface ModelOption {
  key: string
  provider: AIProviderId
  model: string
}

interface ModelSection {
  key: string
  label: string
  options: ModelOption[]
  /** Favourite block: provider headers repeat above starred models. */
  favourite?: boolean
}

const PROVIDER_ORDER: AIProviderId[] = ['ollama', 'lmstudio', 'openrouter', 'gemini']

function baseModelOptions(cfg: LocalConfigState | null): ModelOption[] {
  if (!cfg) return []
  const out: ModelOption[] = []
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
    if (!configured) continue
    for (const m of cfg.cloud?.[id] ?? []) {
      const key = `${id}:${m}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ key, provider: id, model: m })
    }
    // Keep the current default selectable even when the provider list is empty or stale.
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

function chatCapable(cfg: LocalConfigState, o: ModelOption): boolean {
  const meta = cfg.modelMeta?.[o.key]
  if (meta) return meta.chat && meta.input.includes('text') && meta.output.includes('text')
  // Offline fallback when metadata hasn't loaded: drop obvious non-chat models.
  const id = o.model.toLowerCase()
  if (o.provider === 'gemini' && /transcribe|lyria|banana|embedding|imagen|robotics|computer-use|deep-research/.test(id)) return false
  if (/embedding|nomic-embed/.test(id)) return false
  return true
}

/**
 * Chat picker sections: favourite models first (grouped under provider headers), then the remaining
 * models by provider. Provider headers repeat for favourites; hidden/non-chat models are removed.
 */
function modelSections(cfg: LocalConfigState | null): ModelSection[] {
  if (!cfg) return []
  const hidden = new Set(cfg.model.hidden_models ?? [])
  const visible = baseModelOptions(cfg).filter((o) => !hidden.has(o.key) && chatCapable(cfg, o))
  const byKey = new Map(visible.map((o) => [o.key, o]))
  const favKeys = cfg.model.favourite_models ?? []
  const favSet = new Set(favKeys)
  const favs = favKeys.map((k) => byKey.get(k)).filter((o): o is ModelOption => !!o)
  const sections: ModelSection[] = []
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

// ── Context ring ────────────────────────────────────────────────────────────


function ContextRing({
  usage,
  estimateTokens,
  window: win,
  onCompress,
  compressing,
  queued = false,
  disabled,
  shape = 'linear',
  visible = true,
}: {
  usage: { promptTokens?: number | null; completionTokens?: number | null } | null
  estimateTokens: number
  window: number
  onCompress: () => void
  compressing: boolean
  /** A Compact click was queued while the agent is replying — runs after the turn finishes. */
  queued?: boolean
  disabled: boolean
  /** Meter shape from Settings → Appearance (default linear). */
  shape?: 'linear' | 'circle' | 'percent'
  /** Hidden on brand-new empty chats — only shown once there is context to measure. */
  visible?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [breakdown, setBreakdown] = useState<MemoryStatusResponse | null>(null)
  const [hoverSeg, setHoverSeg] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const autoCompressAt = useChatStore((s) => s.autoCompressAt)
  usePopupLayer(open, () => setOpen(false))
  useEscapeClose(open, () => setOpen(false))
  useEffect(() => {
    if (!open) return
    let live = true
    void memoryClient
      .status(win)
      .then((r) => {
        if (live) setBreakdown(r)
      })
      .catch(() => {
        if (live) setBreakdown(null)
      })
    return () => {
      live = false
    }
  }, [open, win])
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])
  const info = meterInfo({
    promptTokens: usage?.promptTokens,
    completionTokens: usage?.completionTokens,
    estimateTokens,
    window: win,
  })
  if (!info || !visible) return null
  const fillColor = info.tone === 'ok' ? 'var(--brand-blue)' : toneColor(info.tone)
  const threshold = Math.round((autoCompressAt > 0 && autoCompressAt < 1 ? autoCompressAt : DANGER_AT) * 100)
  const canCompress = info.pct >= 5
  const compressOff = !onCompress || compressing || queued || !canCompress

  // Prompt breakdown with the app's budget palette (same segments as the Memory page).
  const seg = breakdown?.segments
  const contextSegments = seg
    ? [
        {
          // Personal instructions ride in the system prompt, so they're folded into this bucket.
          key: 'system',
          label: 'System & tools',
          tokens: Math.max(0, seg.systemAndTools) + Math.max(0, seg.dynamic) + Math.max(0, seg.instructions),
          color: BUDGET_COLORS.system,
        },
        { key: 'vault', label: 'Vault guide', tokens: Math.max(0, seg.vaultGuide), color: BUDGET_COLORS.vaultGuide },
        { key: 'skills', label: 'Skills', tokens: Math.max(0, seg.skills), color: BUDGET_COLORS.skills },
        { key: 'memories', label: 'Memories', tokens: Math.max(0, seg.memories), color: BUDGET_COLORS.memories },
        // History is the fastest-growing, least valuable context — grey it out.
        { key: 'history', label: 'History', tokens: Math.max(0, estimateTokens), color: TONES.gray },
      ]
    : [{ key: 'history', label: 'History', tokens: Math.max(0, info.used), color: TONES.gray }];
  const hoveredSeg = hoverSeg ? contextSegments.find(segm => segm.key === hoverSeg) || null : null;

  return (
    <div ref={rootRef} className="relative flex items-center">
      <button
        type="button"
        role="meter"
        aria-label="Context usage"
        aria-valuemin={0}
        aria-valuemax={info.window}
        aria-valuenow={info.used}
        aria-valuetext={info.compact}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'group relative flex items-center outline-none transition-colors',
          // The percentage pill is the button itself — highlight the pill, not an extra box around it.
          shape === 'percent'
            ? 'rounded-[6px]'
            : 'h-8 rounded-[8px] px-1.5 hover:bg-[var(--hover-bg)] focus-visible:bg-[var(--hover-bg)]',
          // A button that opens a popup stays highlighted until that popup closes.
          open && shape !== 'percent' && 'bg-[var(--bone-10)]',
        )}
      >
        {shape === 'percent' ? (
          <span className={cn(
            'flex h-[22px] min-w-[34px] items-center justify-center rounded-[6px] px-1.5 text-[12.5px] font-medium tabular-nums transition-colors group-hover:text-[var(--bone-90)]',
            open ? 'bg-[var(--bone-10)] text-[var(--bone-100)]' : 'bg-[var(--bone-6)] text-[var(--bone-70)] group-hover:bg-[var(--hover-bg)]',
          )}>
            {Math.round(info.pct)}%
          </span>
        ) : shape === 'circle' ? (
          <svg width="18" height="18" viewBox="0 0 18 18" className="-rotate-90">
            <circle cx="9" cy="9" r="7" fill="none" stroke="var(--bone-12)" strokeWidth="2.5" />
            <circle
              cx="9"
              cy="9"
              r="7"
              fill="none"
              stroke={fillColor}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={2 * Math.PI * 7}
              strokeDashoffset={2 * Math.PI * 7 * (1 - Math.min(100, Math.max(0, info.pct)) / 100)}
              className="transition-[stroke-dashoffset] duration-300 ease-out"
            />
          </svg>
        ) : (
          <span className="block h-[3px] w-[72px] overflow-hidden rounded-full bg-[var(--bone-10)]">
            <span
              className="block h-full rounded-full transition-[width] duration-300 ease-out"
              style={{ width: `${Math.min(100, Math.max(2, info.pct))}%`, background: fillColor }}
            />
          </span>
        )}
        {!open ? (
          <span className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-[6px] border border-[var(--bone-10)] bg-[var(--color-panel)] px-1.5 py-0.5 text-[12px] font-medium tabular-nums text-[var(--bone-70)] shadow-[0_4px_12px_rgba(0,0,0,0.25)] group-hover:block">
            {info.compact}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          data-popup-state="open"
          data-popup-motion="up"
          // Shell = the shared popup tokens (radius / border / panel / shadow); marginLeft instead of
          // -translate-x-1/2 because the rise animation owns `translate`.
          className="absolute bottom-full left-1/2 z-50 mb-2 flex w-[288px] flex-col rounded-[var(--menu-radius)] border border-[var(--bone-12)] bg-[var(--app-panel)] p-3 shadow-[0_4px_12px_var(--popup-shadow-color)]"
          style={{ marginLeft: -144 }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13.5px] font-medium leading-none text-[var(--bone-100)]">Context</span>
            <Tooltip
              content={
                queued
                  ? 'Queued — compacts right after the current reply finishes.'
                  : !canCompress
                    ? 'Needs at least 5% of context used.'
                    : compressing
                      ? 'Compressing…'
                      : 'Summarise older messages into a shorter summary. Applies after the current reply.'
              }
            >
              <button
                type="button"
                onClick={onCompress}
                disabled={compressOff}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-[8px] bg-[var(--brand-blue)] px-2.5 text-[12.5px] font-medium leading-none text-white transition-[background-color,filter] duration-150 ease-out btn-pop',
                  compressOff ? 'cursor-not-allowed opacity-35' : 'hover:brightness-110',
                )}
              >
                {compressing || queued ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />
                ) : (
                  <Minimize2 className="h-3.5 w-3.5" strokeWidth={2} />
                )}
                {compressing ? 'Compressing…' : queued ? 'Queued' : 'Compact'}
              </button>
            </Tooltip>
          </div>

          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-[22px] font-medium leading-none tracking-[-0.01em] tabular-nums text-[var(--bone-100)]">
              {formatTokens(hoveredSeg ? hoveredSeg.tokens : info.used)}
            </span>
            <span className="text-[12.5px] font-medium leading-none text-[var(--bone-35)]">
              {hoveredSeg ? hoveredSeg.label : `of ${formatTokens(info.window)} · ${Math.round(info.pct)}%`}
            </span>
          </div>

          {/* Stacked bar: hovering a colour (or its pill) highlights it, dims the rest and swaps
              the big number to that category's count. Every shown colour keeps a 10px minimum
              so tiny categories still read at low context usage. */}
          <div
            role="img"
            aria-label={`Context token breakdown: ${info.compact}`}
            className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--bone-6)]"
            onMouseLeave={() => setHoverSeg(null)}
          >
            {contextSegments.filter(segm => segm.tokens > 0).map(segm => {
              const dim = hoverSeg !== null && hoverSeg !== segm.key;
              return (
                <span
                  key={segm.key}
                  onMouseEnter={() => setHoverSeg(segm.key)}
                  className="h-full shrink-0 transition-opacity duration-150"
                  style={{
                    flexGrow: Math.max(1, segm.tokens),
                    flexBasis: 0,
                    minWidth: 10,
                    backgroundColor: segm.color,
                    opacity: dim ? 0.25 : 1,
                  }}
                />
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1.5" onMouseLeave={() => setHoverSeg(null)}>
            {contextSegments.map(segm => {
              const on = hoverSeg === segm.key;
              const dim = hoverSeg !== null && !on;
              return (
                <Tooltip key={segm.key} content={`${segm.label}: ${formatTokens(segm.tokens)} tokens`} delay={250}>
                  <span
                    onMouseEnter={() => setHoverSeg(segm.key)}
                    onMouseLeave={() => setHoverSeg(null)}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-[12.5px] font-medium leading-none transition-colors',
                      on ? 'bg-[var(--bone-10)] text-[var(--bone-100)]' : 'bg-[var(--bone-6)] text-[var(--bone-70)]',
                      dim && 'opacity-55',
                    )}
                  >
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: segm.color }} aria-hidden="true" />
                    {segm.label}
                  </span>
                </Tooltip>
              );
            })}
          </div>

          {info.tone !== 'ok' ? (
            <p className={cn('mt-2 text-[12px] leading-snug', info.tone === 'danger' ? 'text-danger' : 'text-[#D9A441]')}>
              {info.tone === 'danger'
                ? `Auto-compress kicks in at ${threshold}% — older rounds are summarised.`
                : `Shortening older tool results above ${threshold}%.`}
            </p>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setOpen(false)
              useStore.getState().openModal({ kind: 'settings', tab: 'models' })
            }}
            className="mt-2.5 self-start text-left text-[11.5px] leading-none text-[var(--bone-35)] transition-colors hover:text-[var(--bone-70)]"
          >
            Auto-compress at {threshold}%
          </button>
        </div>
      ) : null}
    </div>
  )
}

// ── Composer ────────────────────────────────────────────────────────────────

/** Upload one recording segment to the transcription route and return its text. */
async function postTranscribe(blob: Blob, seq: number): Promise<string> {
  const type = blob.type || 'audio/webm'
  const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : type.includes('wav') ? 'wav' : 'webm'
  const formData = new FormData()
  formData.append('audio', blob, `voice-${seq}.${ext}`)
  const res = await fetch('/api/ai/chat/transcribe', { method: 'POST', body: formData })
  const data = (await res.json().catch(() => null)) as { text?: string; error?: string; code?: string } | null
  if (!res.ok) {
    const err = new Error(data?.error || 'Transcription failed.') as Error & { code?: string }
    err.code = data?.code
    throw err
  }
  return (data?.text || '').trim()
}

export function Composer(props: ComposerProps) {
  const { input, onInput, onKeyDown, onSend, onStop, isStreaming, isCompressing, sendDisabled } = props
  const [openMenu, setOpenMenu] = useState<'plus' | 'model' | null>(null)
  const [modelView, setModelView] = useState<'main' | 'models'>('main')
  /** Direction of the last replace-view change: 'in' = drilled into a sub view, 'back' = returned. */
  const [modelViewDir, setModelViewDir] = useState<'in' | 'back'>('in')
  const modelPresence = usePopupPresence(openMenu === 'model')
  const plusPresence = usePopupPresence(openMenu === 'plus')
  // One side submenu at a time (Effort / Agent / Permissions) together with its fixed placement.
  const [submenu, setSubmenu] = useState<{ which: SubmenuKey; pos: SubmenuPlacement } | null>(null)
  const effortOpen = submenu?.which === 'effort'
  const agentOpen = submenu?.which === 'agent'
  const permissionsOpen = submenu?.which === 'permissions'
  const effortPos = effortOpen ? submenu.pos : null
  const agentPos = agentOpen ? submenu.pos : null
  const permissionsPos = permissionsOpen ? submenu.pos : null
  // Only one floating popup at a time: opening this menu closes any other open popup.
  usePopupLayer(openMenu !== null, () => setOpenMenu(null))
  // Escape closes an open submenu first; with only the main menu open it closes the menu.
  useEscapeClose(openMenu !== null, () => {
    if (submenu) setSubmenu(null)
    else setOpenMenu(null)
  })
  const [query, setQuery] = useState('')
  const [cfg, setCfg] = useState<LocalConfigState | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [voiceNote, setVoiceNote] = useState<string | null>(null)
  const [transcribing, setTranscribing] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  // Triggers for the two portaled composer popups (they float over the app, not inside the column).
  const plusBtnRef = useRef<HTMLButtonElement>(null)
  const modelBtnRef = useRef<HTMLButtonElement>(null)
  const plusPopup = useAnchoredPopup({
    open: plusPresence.mounted,
    anchor: plusBtnRef,
    width: 224,
    height: 132,
    prefer: 'above',
    align: 'start',
    gap: 8,
  })

  const selection = useChatStore((s) => s.modelSelection)
  const contextBarShape = useChatStore((s) => s.chatSettings.contextBar)
  const contextBarCodeOnly = useChatStore((s) => s.chatSettings.contextBarCodeOnly)
  const chatSurface = useChatStore((s) => s.surface)
  const codeProcessMode = chatSurface === 'code'
  const hasMessages = useChatStore((s) => s.messages.length > 0)
  const setModelSelection = useChatStore((s) => s.setModelSelection)
  const vaultAgentPreset = useChatStore((s) => s.vaultAgentPreset)
  const agentPreset = useChatStore((s) => s.agentPreset)
  const setAgentPreset = useChatStore((s) => s.setAgentPreset)
  const approvalOverride = useChatStore((s) => s.approvalOverride)
  const setApprovalOverride = useChatStore((s) => s.setApprovalOverride)
  const compressQueued = useChatStore((s) => s.compressQueued)
  const effectiveApproval: ApprovalMode = approvalOverride ?? ((cfg?.shell?.mode ?? 'auto') as ApprovalMode)
  const effectivePreset: AgentPresetId = agentPreset ?? vaultAgentPreset
  const replyTo = useChatStore((s) => s.replyTo)
  const setReplyTo = useChatStore((s) => s.setReplyTo)

  // Jump into the input as soon as the user picks Reply.
  useEffect(() => {
    if (replyTo) taRef.current?.focus()
  }, [replyTo])

  // Focus the composer after a starter prompt is placed in it.
  useEffect(() => {
    if (!props.focusSignal) return
    const el = taRef.current
    if (!el) return
    el.focus()
    const len = el.value.length
    el.setSelectionRange(len, len)
  }, [props.focusSignal])
  const { isRecording, startRecording, stopRecording, chunk } = useVoiceRecorder()
  // Latest input value + setter, read when an async transcription finishes.
  const composeStateRef = useRef({ input, onInput })
  composeStateRef.current = { input, onInput }
  // Voice session bookkeeping: live mode, whether any text arrived yet, first live error, queue.
  const liveModeRef = useRef(false)
  const gotTextRef = useRef(false)
  const liveErrorNotifiedRef = useRef(false)
  const voiceQueueRef = useRef<Promise<void>>(Promise.resolve())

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

  // Refresh preferences whenever the model menu opens (stars/hidden may have changed in Settings).
  useEffect(() => {
    if (openMenu === 'model') void loadCfg()
  }, [openMenu, loadCfg])

  // Other chat surfaces (e.g. error card "Switch model") ask the composer to open its model picker.
  useEffect(() => {
    const openPicker = () => {
      setSubmenu(null)
      setOpenMenu('model')
      setModelView('models')
      setQuery('')
      void loadCfg()
    }
    window.addEventListener('flowr:open-model-picker', openPicker)
    return () => window.removeEventListener('flowr:open-model-picker', openPicker)
  }, [loadCfg])

  // Close portal submenus when the model menu closes, the window resizes or the chat scrolls.
  useEffect(() => {
    if (openMenu !== 'model') {
      closeSubsNow()
      return
    }
    const closeSubs = () => setSubmenu(null)
    window.addEventListener('resize', closeSubs)
    window.addEventListener('scroll', closeSubs, true)
    return () => {
      window.removeEventListener('resize', closeSubs)
      window.removeEventListener('scroll', closeSubs, true)
    }
  }, [openMenu])

  // Grow with the message (multi-line like Claude), capped, then scroll.
  useEffect(() => {
    const el = taRef.current
    if (!el) return
    el.style.height = 'auto'
    const full = el.scrollHeight
    el.style.height = `${Math.max(32, Math.min(full, 200))}px`
    el.style.overflowY = full > 200 ? 'auto' : 'hidden'
  }, [input])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element | null
      if (target?.closest?.('[data-flowr-model-submenu]')) return
      // The composer menus are portaled to document.body, so they are not DOM children of rootRef:
      // a click inside any portaled popup must not count as an outside click.
      if (isInsidePopup(target)) return
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenMenu(null)
        setSubmenu(null)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  // Voice chunks: live mode transcribes every ~2.5s segment while speaking; single-shot mode only
  // gets the final chunk on stop. Text is appended to the input as each segment settles.
  useEffect(() => {
    if (!chunk) return
    const { blob, final, seq } = chunk
    const live = liveModeRef.current
    if (blob.size < 200) {
      if (final) {
        setTranscribing(false)
        if (!gotTextRef.current) setVoiceNote('No audio was captured — check your microphone and try again.')
      }
      return
    }
    if (final) {
      setTranscribing(true)
      setVoiceNote(live ? 'Finishing transcription…' : 'Transcribing your recording…')
    } else if (!live) {
      return
    }
    voiceQueueRef.current = voiceQueueRef.current.then(async () => {
      try {
        const text = await postTranscribe(blob, seq)
        if (text) {
          gotTextRef.current = true
          const { input: cur, onInput: setCur } = composeStateRef.current
          setCur(cur.trim().length > 0 ? `${cur.replace(/\s+$/, '')} ${text}` : text)
          if (final) setVoiceNote(null)
        } else if (final) {
          setVoiceNote(gotTextRef.current ? null : 'No speech was detected in the recording.')
        }
      } catch (err: unknown) {
        const e = err as Error & { code?: string }
        const noSpeech = e?.code === 'empty_transcript' || /no speech/i.test(e?.message || '')
        if (final) {
          setVoiceNote(noSpeech ? (gotTextRef.current ? null : 'No speech was detected in the recording.') : e?.message || 'Transcription failed.')
        } else if (!noSpeech && !liveErrorNotifiedRef.current) {
          // Quiet windows are normal between words; real errors are shown once and recording continues.
          liveErrorNotifiedRef.current = true
          setVoiceNote(e?.message || 'Live transcription failed — the recording will be transcribed when you stop.')
        }
      } finally {
        if (final) setTranscribing(false)
      }
    })
  }, [chunk])

  const sel: ModelSelection = selection ?? { provider: 'ollama', model: '', effort: null, thinking: null }
  const selMeta = cfg?.modelMeta?.[`${sel.provider}:${sel.model}`]
  const cap = useMemo(() => {
    const m = selMeta?.reasoningMeta
    if (m) {
      return {
        supported: m.supported,
        levels: m.levels as ReturnType<typeof reasoningCapability>['levels'],
        defaultLevel: m.defaultLevel as ReturnType<typeof reasoningCapability>['defaultLevel'],
        recommendedLevel: m.recommendedLevel as ReturnType<typeof reasoningCapability>['recommendedLevel'],
        canDisable: m.canDisable,
        defaultEnabled: m.defaultEnabled,
        toggleOnly: m.toggleOnly,
      }
    }
    return reasoningCapability({ provider: sel.provider, model: sel.model })
  }, [sel.provider, sel.model, selMeta])
  const thinkingOn = sel.thinking === null ? cap.defaultEnabled : sel.thinking
  const effort = sel.effort ?? cap.recommendedLevel
  const showPickerIcons = cfg?.model.picker_icons !== false
  const sections = useMemo(() => modelSections(cfg), [cfg])
  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return sections
    return sections
      .map((sec) => ({
        ...sec,
        options: sec.options.filter((o) =>
          `${o.model} ${PROVIDER_LABEL[o.provider] ?? o.provider}`.toLowerCase().includes(q),
        ),
      }))
      .filter((sec) => sec.options.length > 0)
  }, [sections, query])

  const modelName = shortModel(sel.model) || cfg?.model.model || 'No model'
  const hasContent = input.trim().length > 0 || props.attachments.length > 0

  // Portaled model menu: floats above the composer, flips below only when there is no room above,
  // and scrolls internally when the window is too short for the full list.
  const modelPopup = useAnchoredPopup({
    open: modelPresence.mounted,
    anchor: modelBtnRef,
    width: showPickerIcons ? 424 : 288,
    height: 260,
    prefer: 'above',
    align: 'end',
    gap: 6,
  })

  // One submenu rule for the whole app: a side submenu overlaps the parent menu's edge by 4px
  // and lines up with the triggering row's top (flip to the left when there is no room).
  const placeSubmenu = (row: HTMLElement, width: number, height: number): { left: number; top: number; side: 'right' | 'left' } =>
    placeSideSubmenu({
      row: rectOf(row),
      panel: row.closest('.flowr-menu') ? rectOf(row.closest('.flowr-menu') as Element) : null,
      width,
      height,
      viewport: viewportSize(),
    })

  // Submenu hover intent: short delay before opening, longer grace before closing so the
  // pointer can travel from the row into the submenu (WCAG 1.4.13). Only one submenu can be
  // open at a time — opening Effort closes Agent/Permissions and vice versa.
  const subOpenTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const subCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clearSubTimers = () => {
    if (subOpenTimer.current) { clearTimeout(subOpenTimer.current); subOpenTimer.current = null }
    if (subCloseTimer.current) { clearTimeout(subCloseTimer.current); subCloseTimer.current = null }
  }
  const closeSubsNow = () => {
    clearSubTimers()
    setSubmenu(null)
  }
  const openSubNow = (which: SubmenuKey, row: HTMLElement) => {
    clearSubTimers()
    if (which === 'effort') {
      // Thinking toggle row on top, then one row per effort level (plus the divider between them).
      const divider = cap.levels.length > 0 ? 9 : 0
      setSubmenu({ which, pos: placeSubmenu(row, EFFORT_SUB_WIDTH, (cap.levels.length + 1) * 31 + divider + 10) })
    } else if (which === 'agent') {
      setSubmenu({ which, pos: placeSubmenu(row, AGENT_SUB_WIDTH, PRESET_IDS.length * 31 + 10) })
    } else {
      // Permissions: 4 two-line rows (label + description, ~56px each).
      setSubmenu({ which, pos: placeSubmenu(row, PERM_SUB_WIDTH, APPROVAL_MODES.length * 56 + 10) })
    }
  }
  const submenuEnter = (which: SubmenuKey, row: HTMLElement) => {
    if (subCloseTimer.current) { clearTimeout(subCloseTimer.current); subCloseTimer.current = null }
    if (submenu?.which === which) return
    if (subOpenTimer.current) clearTimeout(subOpenTimer.current)
    // Instant switch: with another submenu already open, hover swaps straight over.
    if (submenu) { openSubNow(which, row); return }
    subOpenTimer.current = setTimeout(() => {
      subOpenTimer.current = null
      openSubNow(which, row)
    }, 90)
  }
  const submenuLeave = () => {
    if (subOpenTimer.current) { clearTimeout(subOpenTimer.current); subOpenTimer.current = null }
    if (subCloseTimer.current) clearTimeout(subCloseTimer.current)
    subCloseTimer.current = setTimeout(() => {
      subCloseTimer.current = null
      setSubmenu(null)
    }, 150)
  }
  const submenuStay = () => {
    if (subCloseTimer.current) { clearTimeout(subCloseTimer.current); subCloseTimer.current = null }
  }
  useEffect(() => clearSubTimers, [])

  const toggleMenu = (menu: 'plus' | 'model') => {
    setVoiceNote(null)
    closeSubsNow()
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
    if (transcribing) return
    // Live dictation only for models fast enough to transcribe ~2.5s segments in near real time.
    const live = isLiveTranscriptionModel(cfg?.media?.whisper_model)
    liveModeRef.current = live
    gotTextRef.current = false
    liveErrorNotifiedRef.current = false
    voiceQueueRef.current = Promise.resolve()
    setTranscribing(false)
    void Promise.resolve(startRecording({ live })).catch((err: unknown) => {
      // startRecording only resolves when the recorder is really running, so "Recording" is
      // never shown for a failed session — the reason appears under the composer instead.
      const msg = err instanceof Error && err.message ? err.message : 'Microphone unavailable — check Windows privacy settings.'
      setVoiceNote(msg)
    })
  }

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const dt = e.clipboardData
    if (!dt) return
    const files = Array.from(dt.files ?? [])
    if (files.length > 0) {
      e.preventDefault()
      props.onFilesAdded(files)
      return
    }
    const text = dt.getData('text/plain')
    if (!text) return
    const lines = text.split(/\r?\n/).length
    if (text.length > PASTE_TEXT_CHARS || lines > PASTE_TEXT_LINES) {
      e.preventDefault()
      props.onLargePaste(text)
    }
  }

  const hasUnsupported = Object.values(props.attachmentStates).some((s) => s.status === 'unsupported')

  return (
    <div ref={rootRef} className="relative mx-auto w-full max-w-[800px] px-7 pb-5">
      {props.queuedCount && props.queuedCount > 0 ? (
        <div className="mb-2 flex items-center">
          <span className="inline-flex items-center rounded-full bg-[var(--bone-6)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--bone-70)]">
            {props.queuedCount} queued — sends after this reply · Stop cancels
          </span>
        </div>
      ) : null}
      {props.attachments.length > 0 ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {props.attachments.map((a) => {
            const st = props.attachmentStates[a.id]
            const isImage = a.kind === 'image' && !a.error
            const Icon = a.kind === 'image' ? FileImage : a.kind === 'pdf' ? FileText : a.kind === 'video' ? FileVideo : a.kind === 'audio' ? FileAudio : a.kind === 'text' ? FileText : FileIcon
            return (
              <div
                key={a.id}
                className="inline-flex max-w-[290px] items-center gap-2 rounded-[10px] bg-[var(--bone-6)] p-1 pr-1.5"
              >
                <button
                  type="button"
                  onClick={() => props.onPreviewAttachment(a)}
                  aria-label={`Preview ${a.name}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-[var(--bone-10)] text-[var(--bone-60)]"
                >
                  {isImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={attachmentUrl(a)} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <Icon className="h-4 w-4" strokeWidth={1.9} />
                  )}
                </button>
                <Tooltip content={a.name} delay={400} ignoreSuppression>
                  <button
                    type="button"
                    onClick={() => props.onPreviewAttachment(a)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate text-[12.5px] font-medium leading-tight text-[var(--bone-90)]">{a.name}</span>
                    <Tooltip content={st?.label || formatBytes(a.size)} delay={400} ignoreSuppression>
                      <span
                        className={cn(
                          'mt-0.5 block truncate text-[11px] leading-tight',
                          st?.status === 'error'
                            ? 'text-danger'
                            : st?.status === 'unsupported'
                              ? 'text-amber-500'
                              : 'text-[var(--bone-60)]',
                        )}
                      >
                        {st?.label || `${formatBytes(a.size)} · reading…`}
                      </span>
                    </Tooltip>
                  </button>
                </Tooltip>
                <Tooltip content="Remove attachment" delay={400} ignoreSuppression>
                  <button
                    type="button"
                    onClick={() => props.onRemoveAttachment(a.id)}
                    aria-label={`Remove ${a.name}`}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                </Tooltip>
              </div>
            )
          })}
        </div>
      ) : null}
      {props.attachmentNote ? (
        <p className="mb-2 text-[12px] leading-snug text-[var(--bone-60)]">{props.attachmentNote}</p>
      ) : null}
      {props.attachmentIssue ? (
        <div className="mb-2 flex w-full items-center gap-3 rounded-[12px] bg-[var(--surface-card)] py-[7px] pl-3 pr-[7px] text-[12.5px] leading-snug shadow-[inset_0_0_0_1px_var(--bone-10)]">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-500" strokeWidth={2} />
          <span className="min-w-0 flex-1 pt-px text-[var(--bone-70)]">{props.attachmentIssue}</span>
          {hasUnsupported ? (
            <button
              type="button"
              onClick={() => {
                setOpenMenu('model')
                setModelView('models')
                setQuery('')
                setSubmenu(null)
              }}
              className="flex h-6 shrink-0 items-center justify-center rounded-[6px] bg-[var(--bone-10)] px-2 text-[12px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)]"
            >
              Switch model
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Bar: + · text · mic/send on one row */}
      <div className="rounded-[18px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-1.5 transition-colors hover:border-[var(--bone-15)] focus-within:border-[var(--bone-15)]">
        {replyTo ? (
          <div className="mb-1.5 flex items-center gap-2 rounded-[10px] bg-[var(--bone-6)] py-1.5 pl-2.5 pr-1.5">
            <Reply className="h-4 w-4 shrink-0 text-[var(--bone-60)]" strokeWidth={2} />
            <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium tracking-wide text-[var(--bone-90)]">
              “{replyTo.text.replace(/\s+/g, ' ')}”
            </span>
            <span className="shrink-0 rounded-[6px] bg-[var(--bone-6)] px-1.5 py-[1px] text-[11.5px] font-medium text-[var(--bone-60)]">
              {replyTo.author === 'you' ? 'You' : 'Flowr'}
            </span>
            <button
              type="button"
              aria-label="Cancel reply"
              onClick={() => setReplyTo(null)}
              className="flex h-7 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        ) : null}
        <div className="flex items-end gap-1">
          <div className="relative">
            <button
              type="button"
              ref={plusBtnRef}
              aria-label="Add"
              disabled={isCompressing}
              onClick={() => toggleMenu('plus')}
              className={cn(
                'flex h-9 w-9 items-center justify-center rounded-[12px] text-[var(--bone-70)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
                openMenu === 'plus' && 'bg-[var(--hover-bg)] text-[var(--bone-100)]',
              )}
            >
              <Plus className={cn('h-4 w-4 transition-transform', openMenu === 'plus' && 'rotate-45')} strokeWidth={2} />
            </button>
            {plusPresence.mounted && typeof document !== 'undefined' ? createPortal(
              <div
                ref={plusPopup.ref}
                data-flowr-popup="composer"
                className={cn(PANEL, 'w-[224px] overflow-y-auto')}
                data-popup-state={plusPresence.state}
                data-popup-motion={plusPopup.side === 'above' ? 'up-left' : 'down-left'}
                style={{ ...plusPopup.style, '--popup-origin': plusPopup.side === 'above' ? 'bottom left' : 'top left' } as React.CSSProperties}
              >
                <button
                  type="button"
                  className={ROW}
                  onClick={() => {
                    setOpenMenu(null)
                    props.fileInputRef.current?.click()
                  }}
                >
                  <FileUp className={ICON} strokeWidth={2} />
                  Upload files
                </button>
                <button type="button" className={ROW} disabled>
                  <FolderOpen className={ICON} strokeWidth={2} />
                  <span className="flex-1">Attach from vault</span>
                  <span className="text-[11.5px] font-normal text-[var(--bone-35)]">Soon</span>
                </button>
                <button type="button" className={ROW} disabled>
                  <GitBranch className={ICON} strokeWidth={2} />
                  <span className="flex-1">Add from GitHub</span>
                  <span className="text-[11.5px] font-normal text-[var(--bone-35)]">Soon</span>
                </button>
              </div>,
              document.body,
            ) : null}
          </div>
          <input
            ref={props.fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              props.onFilesAdded(e.target.files)
              e.target.value = ''
            }}
          />

          <textarea
            ref={taRef}
            rows={1}
            value={input}
            readOnly={isCompressing}
            onChange={(e) => onInput(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            placeholder={isCompressing ? 'Compressing the conversation…' : 'Write a message…'}
            aria-label="Message Flowr AI"
            className="min-h-[36px] flex-1 resize-none overflow-hidden bg-transparent px-1.5 py-[7px] text-[15px] leading-[1.45] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]"
          />

          {isRecording ? (
            <button
              type="button"
              aria-label="Stop recording"
              onClick={onMicrophone}
              className="btn-main-red flex h-9 items-center gap-2 rounded-[12px] px-3 text-[13px] font-medium"
            >
              <span className="flex h-4 items-end gap-[2px]" aria-hidden="true">
                <span className="rec-bar" />
                <span className="rec-bar" />
                <span className="rec-bar" />
              </span>
              <span>Recording</span>
            </button>
          ) : isStreaming ? (
            <div className="flex items-center gap-1.5">
              {hasContent && props.onSteer ? (
                <button
                  type="button"
                  aria-label="Steer the running reply"
                  title="Send this note into the reply that is running — the agent reads it at its next step"
                  onClick={props.onSteer}
                  className="btn-pop flex h-9 items-center gap-1.5 rounded-[12px] bg-[var(--brand-blue)] px-3 text-[13px] font-medium text-white hover:brightness-110"
                >
                  <CornerDownRight className="h-3.5 w-3.5" strokeWidth={2.4} />
                  Steer
                </button>
              ) : null}
              <button
                type="button"
                aria-label="Stop generating"
                onClick={onStop}
                className="btn-main-red flex h-9 w-9 items-center justify-center rounded-[12px]"
              >
                <Square className="h-3 w-3 fill-current" strokeWidth={0} />
              </button>
            </div>
          ) : isCompressing ? (
            <span className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-[var(--bone-6)] text-[var(--bone-35)]">
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.2} />
            </span>
          ) : transcribing ? (
            <span
              aria-label="Transcribing"
              className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-[var(--bone-6)] text-[var(--bone-35)]"
            >
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.2} />
            </span>
          ) : hasContent ? (
            <button
              type="button"
              aria-label="Send message"
              disabled={sendDisabled}
              onClick={onSend}
              className={cn(
                'flex h-9 w-9 items-center justify-center rounded-[12px]',
                sendDisabled
                  ? 'cursor-default bg-[var(--bone-6)] text-[var(--bone-35)]'
                  : 'btn-pop bg-[var(--brand-blue)] text-white hover:brightness-110',
              )}
            >
              <ArrowUp className="h-4 w-4" strokeWidth={2.4} />
            </button>
          ) : (
            <button
              type="button"
              aria-label="Record voice message"
              onClick={onMicrophone}
              className="btn-icon flex h-9 w-9 items-center justify-center rounded-[12px] text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
            >
              <Mic className="h-4 w-4" strokeWidth={2} />
            </button>
          )}
        </div>
      </div>

      {/* Under the bar: project location on the left (Code), context ring + model · effort on the right */}
      <div className="mt-1.5 flex items-center justify-between gap-2">
        {props.underBarLeft ? (
          <div className="flex min-w-0 items-center gap-1">{props.underBarLeft}</div>
        ) : (
          <div className="min-w-0 flex-1" />
        )}
        <div className="flex min-w-0 shrink-0 items-center gap-0.5">
        <ContextRing
          usage={props.usage}
          estimateTokens={props.estimateTokens}
          window={selMeta?.contextWindow ?? props.window}
          onCompress={props.onCompress}
          compressing={isCompressing}
          queued={compressQueued}
          disabled={false}
          shape={contextBarShape === 'off' ? 'linear' : contextBarShape}
          visible={hasMessages && contextBarShape !== 'off' && (!contextBarCodeOnly || codeProcessMode)}
        />
        {effectivePreset === 'light' ? (
          <Tooltip content="This chat runs the Light agent — no shell, plugins or MCP." delay={400}>
            <span className="mr-1 inline-flex h-8 items-center rounded-[7px] bg-[var(--bone-6)] px-2.5 text-[12.5px] font-normal text-[var(--bone-60)]">
              Light agent
            </span>
          </Tooltip>
        ) : null}
        <div className="relative">
          <Tooltip content={sel.model || 'No model selected'} delay={400} ignoreSuppression>
            <button
              type="button"
              ref={modelBtnRef}
              onClick={() => toggleMenu('model')}
              className={cn(
                'flex h-8 max-w-[340px] items-center gap-1.5 rounded-[8px] px-2 text-[14px] font-medium tracking-wide text-[var(--bone-70)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] focus-visible:bg-[var(--bone-10)] focus-visible:text-[var(--bone-100)] focus-visible:outline-none',
                openMenu === 'model' && 'bg-[var(--hover-bg)] text-[var(--bone-100)]',
              )}
            >
              <span className="truncate">{modelName}</span>
              {cap.supported && effort && thinkingOn ? (
                <span className="shrink-0 font-normal text-[var(--bone-60)]">{effortLabel(effort)}</span>
              ) : null}
            </button>
          </Tooltip>

          {modelPresence.mounted && typeof document !== 'undefined' ? createPortal(
            <div
              ref={modelPopup.ref}
              data-flowr-popup="composer"
              className={cn(PANEL, 'overflow-y-auto', showPickerIcons ? 'w-[424px]' : 'w-[288px]')}
              data-popup-state={modelPresence.state}
              data-popup-motion={modelPopup.side === 'above' ? 'up-right' : 'down-right'}
              style={{ ...modelPopup.style, '--popup-origin': modelPopup.side === 'above' ? 'bottom right' : 'top right' } as React.CSSProperties}
            >
              {modelView === 'main' ? (
                <div
                  key="view-main"
                  data-menu-view={modelViewDir === 'back' ? 'back' : undefined}
                  className="flex flex-col gap-[var(--menu-gap)]"
                >
                  <button type="button" className={ROW} onClick={() => { void loadCfg(); setModelViewDir('in'); setModelView('models'); setQuery('') }}>
                    <span className="flex-1 font-medium">Model</span>
                    <Tooltip content={sel.model} delay={400} ignoreSuppression>
                      <span className="max-w-[150px] truncate text-[12.5px] font-normal text-[var(--bone-60)]">{modelName}</span>
                    </Tooltip>
                    <ChevronRight className={ICON} strokeWidth={2} />
                  </button>

                  {cap.supported ? (
                    <div className="relative">
                      <button
                        type="button"
                        className={cn(ROW, effortOpen && 'bg-[var(--hover-bg)] text-[var(--bone-100)]')}
                        onMouseEnter={(e) => submenuEnter('effort', e.currentTarget)}
                        onMouseLeave={submenuLeave}
                        onClick={(e) => {
                          if (effortOpen) { closeSubsNow(); return }
                          openSubNow('effort', e.currentTarget)
                        }}
                      >
                        <span className="flex-1 font-medium">Effort</span>
                        <span className="text-[12.5px] font-normal text-[var(--bone-60)]">
                          {effort ? effortLabel(effort) : cap.toggleOnly ? (thinkingOn ? 'On' : 'Off') : '—'}
                        </span>
                        <ChevronRight className={ICON} strokeWidth={2} />
                      </button>
                      {effortOpen && effortPos && typeof document !== 'undefined'
                        ? createPortal(
                            <div
                              data-flowr-model-submenu
                              data-popup-state="open"
                              data-popup-motion={effortPos.side === 'left' ? 'left' : 'right'}
                              className={cn(PANEL, 'z-[310] w-[192px] overflow-y-auto')}
                              style={{ left: effortPos.left, top: effortPos.top }}
                              onMouseEnter={submenuStay}
                              onMouseLeave={submenuLeave}
                            >
                              <span
                                className="flowr-submenu-bridge"
                                data-side={effortPos.side}
                                aria-hidden="true"
                              />
                              {/* Thinking is the top row of the Effort submenu; levels below dim while it is off. */}
                              <div className={cn(ROW, 'cursor-default hover:bg-transparent hover:text-[var(--bone-70)]')}>
                                <span className="flex-1 font-medium">Thinking</span>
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
                                    'relative h-[16px] w-[28px] rounded-full transition-colors',
                                    thinkingOn ? 'bg-[var(--brand-blue)]' : 'bg-[var(--bone-15)]',
                                    !cap.canDisable && 'cursor-default opacity-60',
                                  )}
                                >
                                  <span
                                    className={cn(
                                      'absolute top-[2px] h-[12px] w-[12px] rounded-full bg-white transition-all',
                                      thinkingOn ? 'left-[14px]' : 'left-[2px]',
                                    )}
                                  />
                                </button>
                              </div>
                              {cap.levels.length > 0 ? <div className="my-1 h-px bg-[var(--bone-10)]" /> : null}
                              {cap.levels.map((lvl) => {
                                const active = lvl === effort
                                return (
                                  <button
                                    key={lvl}
                                    type="button"
                                    className={cn(ROW, !thinkingOn && 'opacity-45')}
                                    onClick={() => {
                                      void setModelSelection({ effort: lvl as EffortLevel, thinking: true })
                                      closeSubsNow()
                                      setOpenMenu(null)
                                    }}
                                  >
                                    <span className="flex-1">{effortLabel(lvl)}</span>
                                    {lvl === cap.recommendedLevel ? (
                                      <span className="text-[11.5px] font-normal text-[var(--bone-35)]">Default</span>
                                    ) : null}
                                    {active ? <Check className="flowr-menu-check h-4 w-4 shrink-0" strokeWidth={2.4} /> : null}
                                  </button>
                                )
                              })}
                            </div>,
                            document.body,
                          )
                        : null}
                    </div>
                  ) : null}

                  <div className="popup-divider" />
                  <div className="relative">
                    <button
                      type="button"
                      className={cn(ROW, agentOpen && 'bg-[var(--hover-bg)] text-[var(--bone-100)]')}
                      onMouseEnter={(e) => submenuEnter('agent', e.currentTarget)}
                      onMouseLeave={submenuLeave}
                      onClick={(e) => {
                        if (agentOpen) { closeSubsNow(); return }
                        openSubNow('agent', e.currentTarget)
                      }}
                    >
                      <span className="flex-1 font-medium">Agent</span>
                      <span className="text-[12.5px] font-normal text-[var(--bone-60)]">
                        {PRESET_META[effectivePreset].label}
                      </span>
                      <ChevronRight className={ICON} strokeWidth={2} />
                    </button>
                    {agentOpen && agentPos && typeof document !== 'undefined'
                      ? createPortal(
                          <div
                            data-flowr-model-submenu
                            data-popup-state="open"
                            data-popup-motion={agentPos.side === 'left' ? 'left' : 'right'}
                            className={cn(PANEL, 'z-[310] w-[148px] max-h-[75vh] overflow-y-auto')}
                            style={{ left: agentPos.left, top: agentPos.top }}
                            onMouseEnter={submenuStay}
                            onMouseLeave={submenuLeave}
                          >
                            <span
                              className="flowr-submenu-bridge"
                              data-side={agentPos.side}
                              aria-hidden="true"
                            />
                            {PRESET_IDS.map((id) => {
                              const active = id === effectivePreset
                              return (
                                <Tooltip key={id} content={PRESET_META[id].description} delay={400} ignoreSuppression>
                                  <button
                                    type="button"
                                    className={ROW}
                                    onClick={() => {
                                      setAgentPreset(id)
                                      closeSubsNow()
                                      setOpenMenu(null)
                                    }}
                                  >
                                    <span className="flex-1">{PRESET_META[id].label}</span>
                                    {active ? <Check className="flowr-menu-check h-4 w-4 shrink-0" strokeWidth={2.4} /> : null}
                                  </button>
                                </Tooltip>
                              )
                            })}
                          </div>,
                          document.body,
                        )
                      : null}
                  </div>
                  <div className="relative">
                    <button
                      type="button"
                      className={cn(ROW, permissionsOpen && 'bg-[var(--hover-bg)] text-[var(--bone-100)]')}
                      onMouseEnter={(e) => submenuEnter('permissions', e.currentTarget)}
                      onMouseLeave={submenuLeave}
                      onClick={(e) => {
                        if (permissionsOpen) { closeSubsNow(); return }
                        openSubNow('permissions', e.currentTarget)
                      }}
                    >
                      <ShieldCheck className={ICON} strokeWidth={2} />
                      <span className="flex-1 font-medium">Permissions</span>
                      <span className="text-[12.5px] font-normal text-[var(--bone-60)]">
                        {APPROVAL_META[effectiveApproval].label}
                      </span>
                      <ChevronRight className={ICON} strokeWidth={2} />
                    </button>
                    {permissionsOpen && permissionsPos && typeof document !== 'undefined'
                      ? createPortal(
                          <div
                            data-flowr-model-submenu
                            data-popup-state="open"
                            data-popup-motion={permissionsPos.side === 'left' ? 'left' : 'right'}
                            className={cn(PANEL, 'z-[310] w-[272px] max-h-[75vh] overflow-y-auto overflow-x-hidden')}
                            style={{ left: permissionsPos.left, top: permissionsPos.top }}
                            onMouseEnter={submenuStay}
                            onMouseLeave={submenuLeave}
                          >
                            <span
                              className="flowr-submenu-bridge"
                              data-side={permissionsPos.side}
                              aria-hidden="true"
                            />
                            <div className="flex w-full min-w-0 flex-col gap-[var(--menu-gap)]">
                              {APPROVAL_MODES.map((m) => {
                                const active = m === effectiveApproval
                                return (
                                  <button
                                    key={m}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => {
                                      setApprovalOverride(m)
                                      closeSubsNow()
                                    }}
                                    style={{ whiteSpace: 'normal' }}
                                    className={cn(ROW, 'items-start', active && 'bg-[var(--bone-5)]')}
                                  >
                                    <span className="min-w-0 flex-1">
                                      <span
                                        className={cn(
                                          'block text-[13px] font-medium leading-tight',
                                          active ? 'text-[var(--bone-100)]' : 'text-[var(--bone-90)]',
                                        )}
                                      >
                                        {APPROVAL_META[m].label}
                                      </span>
                                      <span className="mt-0.5 block text-[11.5px] font-normal leading-snug text-[var(--bone-60)]">
                                        {APPROVAL_META[m].desc}
                                      </span>
                                    </span>
                                    {active ? <Check className="flowr-menu-check mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.4} /> : null}
                                  </button>
                                )
                              })}
                            </div>
                          </div>,
                          document.body,
                        )
                      : null}
                  </div>
                  <div className="popup-divider" />
                  <button
                    type="button"
                    className={ROW}
                    onClick={() => {
                      setOpenMenu(null)
                      useStore.getState().openModal({ kind: 'settings', tab: 'models' })
                    }}
                  >
                    <Settings2 className={ICON} strokeWidth={2} />
                    <span className="menu-muted flex-1 font-normal">Model settings</span>
                    <ChevronRight className={ICON} strokeWidth={2} />
                  </button>
                </div>
              ) : (
                <div
                  key="view-models"
                  data-menu-view={modelViewDir === 'back' ? 'back' : 'in'}
                  className="flex flex-col gap-[var(--menu-gap)]"
                >
                  <MenuBackHeader
                    title="Model"
                    onBack={() => {
                      setModelViewDir('back')
                      setModelView('main')
                      setQuery('')
                    }}
                  />
                  <MenuSearch
                    autoFocus
                    value={query}
                    onChange={(v) => setQuery(v)}
                    placeholder="Search models"
                    ariaLabel="Search models"
                  />
                  <ScrollFade className="max-h-[300px] overflow-y-auto">
                    {filteredSections.length === 0 ? (
                      <p className="px-2.5 py-2.5 text-[13px] leading-relaxed text-[var(--bone-60)]">
                        No models found. Check your providers in Settings → Providers.
                      </p>
                    ) : (
                      filteredSections.map((sec, secIdx) => (
                        <div key={sec.key}>
                          {secIdx > 0 && <div className="flowr-menu-divider" />}
                          <MenuSection>{sec.label}</MenuSection>
                          {sec.options.map((o) => {
                            const active = o.provider === sel.provider && o.model === sel.model
                            return (
                              <button key={o.key} type="button" className={ROW} onClick={() => pickModel(o.provider, o.model)}>
                                {sec.favourite ? (
                                  <Star className="h-3.5 w-3.5 shrink-0 fill-current text-[var(--bone-60)]" strokeWidth={1.5} />
                                ) : null}
                                <Tooltip content={o.model} delay={500} ignoreSuppression>
                                  <span
                                    className="min-w-0 flex-1 truncate"
                                    style={
                                      showPickerIcons
                                        ? {
                                            maskImage: 'linear-gradient(to right, black 76%, transparent 100%)',
                                            WebkitMaskImage: 'linear-gradient(to right, black 76%, transparent 100%)',
                                          }
                                        : undefined
                                    }
                                  >
                                    {o.model}
                                  </span>
                                </Tooltip>
                                {showPickerIcons ? (
                                  <ModelCapabilityIcons meta={cfg?.modelMeta?.[o.key]} size="sm" className="ml-1" />
                                ) : null}
                                {active ? <Check className="flowr-menu-check h-4 w-4 shrink-0" strokeWidth={2.4} /> : null}
                              </button>
                            )
                          })}
                        </div>
                      ))
                    )}
                  </ScrollFade>
                  <div className="flex items-center">
                    <button type="button" className={ROW} onClick={() => void loadCfg(true)}>
                      <RefreshCw className={cn(ICON, refreshing && 'animate-spin')} strokeWidth={2} />
                      Refresh
                    </button>
                  </div>
                </div>
              )}
            </div>,
            document.body,
          ) : null}
        </div>
        </div>
      </div>

      {voiceNote ? (
        <p className="mt-1.5 text-right text-[12px] leading-relaxed text-[var(--bone-35)]">{voiceNote}</p>
      ) : null}
    </div>
  )
}
