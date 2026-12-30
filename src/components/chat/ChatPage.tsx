'use client'

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { buildActivityCalendar, buildCodeActivity, countChatTurnsByDay, type CodeActivity } from '@/lib/chat/codeActivity'
import { OverlayScrollbar } from '@/components/tracker/OverlayScrollbar'
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  GitBranch,
  ChevronLeft,
  ChevronUp,
  Search,
  Check,
  ChevronRight,
  Code2,
  Pencil,
  RotateCcw,
  Copy,
  Download,
  Eraser,
  File as FileIcon,
  FileAudio,
  FileImage,
  FileSearch,
  FileText,
  FileVideo,
  History,
  Lightbulb,
  ListTodo,
  MessageCircle,
  Plus,
  MessageCircleDashed,
  Minimize2,
  PenLine,
  Play,
  Reply,
  Square,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react'
import { cn, stripHtml } from '@/lib/utils'
import {
  clearChatScroll,
  getChatScroll,
  saveChatScroll,
  settleScroll,
  type ChatScrollAnchor,
} from '@/lib/scrollMemory'
import { Tooltip } from '@/components/layout/Tooltip'
import { useSurfaceId } from '@/components/layout/SurfaceContext'
import { usePopupLayer, usePopupPresence } from '@/components/ui/menu'
import { AIAvatar } from '@/components/assistant/components/AIAvatar'
import {
  useChatStore,
  chatSessionKey,
  estimateHistoryTokens,
  type ChatDisplaySettings,
  type UiMessage,
  type UiSummary,
} from '@/data/chatStore'
import { useComposerDraft } from '@/data/composerDraft'
import { useStore } from '@/data/store'
import { DEFAULT_CONTEXT_WINDOW, formatTokens, freshTokensOf } from '@/lib/chat/meter'
import { StepsBlock } from './StepsBlock'
import { ProjectPickerButton, ProjectPickerMenu, ProjectPickerModal, projectNameFor } from './ProjectPicker'
import { ProjectGitBadge } from './ProjectGitBadge'
import { WidgetBlock } from './WidgetBlock'
import { ChangedFilesStrip } from './ChangedFilesStrip'
import { CodeSteps } from './CodeSteps'
import { PromptRail } from './PromptRail'
import { isDesktop } from '@/lib/env'
import { ChatHistoryPopup } from './ChatHistoryPopup'
import { matchesShortcut } from '@/lib/shortcuts'
import { computeUnread, seenSnapshot, type SeenSnapshot } from '@/lib/chat/unreadBelow'
import { isLongChat } from '@/lib/chat/search'
import { findNewSinceIndex, readChatSeen, writeChatSeen } from '@/lib/chat/seen'
import { useChatSearch } from './useChatSearch'
import { exactTime, timeAgo } from '@/lib/chat/timeAgo'
import { useNowMinute } from './useNowMinute'
import { DeleteConfirmCard, parseDeletePayload } from './DeleteConfirmCard'
import { QuestionnaireCard } from './QuestionnaireCard'
import { ChoicesCard } from './ChoicesCard'
import { ToolCardSummary } from './ToolCardSummary'
import { latestQuestionnaire, latestChoices, isDeleteRequestTool } from '@/lib/chat/toolCards'
import { CapabilitySwitchCard } from './CapabilitySwitchCard'
import { ApprovalCard } from './ApprovalCard'
import { ErrorCard } from './ErrorCard'
import { RecoveryCard } from './RecoveryCard'
import { HealthStrip } from './HealthStrip'
import { DeletedNotice } from '@/components/DeletedNotice'
import { TeamPanel } from './TeamPanel'
import { PRESETS, parseCapabilityRequest, type AgentPresetId } from '@/lib/agent/presets'
import { Composer } from './Composer'
import { ChatMarkdown } from './ChatMarkdown'
import { useSmoothText } from './useSmoothText'
import { MemoryProposalChip } from './MemoryProposalChip'
import { memoryClient } from '@/data/memoryClient'
import { vaultClient } from '@/data/vaultClient'
import type { MemoryProposal } from '@/lib/memory/types'
import { uploadAttachment, useModelCapability } from '@/data/attachmentsClient'
import {
  MAX_ATTACHMENTS,
  IMAGE_TOKEN_ESTIMATE,
  attachmentTypeLabel,
  attachmentUrl,
  formatBytes,
  formatCharCount,
  guessAttachmentKind,
  maxAttachmentBytes,
  isOfficeArchiveMime,
  type AttachmentMeta,
} from '@/lib/attachments/types'
import { validateAttachments } from '@/lib/attachments/rules'
import { openFileInPane } from '@/lib/openTargets'

function AttachmentKindIcon({ kind, className }: { kind: AttachmentMeta['kind']; className?: string }) {
  const Icon = kind === 'image' ? FileImage : kind === 'pdf' ? FileText : kind === 'video' ? FileVideo : kind === 'audio' ? FileAudio : kind === 'text' ? FileText : FileIcon
  return <Icon className={cn('h-4 w-4', className)} strokeWidth={1.9} />
}

function UserAttachment({ att, onOpen }: { att: AttachmentMeta; onOpen: (att: AttachmentMeta) => void }) {
  const meta = att.error || att.notice || [
    attachmentTypeLabel(att),
    att.pages ? `${att.pages} pages` : null,
    formatBytes(att.size),
    att.chars ? `${formatCharCount(att.chars)} chars` : null,
  ].filter(Boolean).join(' · ')
  return (
    <Tooltip content={`${att.name} — click to open`} delay={400}>
<button
      type="button"
      onClick={() => onOpen(att)}
      className="flex h-11 w-[232px] max-w-full shrink-0 items-center gap-2 rounded-[10px] bg-[var(--bone-6)] px-2 py-1.5 text-left transition-colors hover:bg-[var(--hover-bg)]"
    >
      {att.kind === 'image' && !att.error ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={attachmentUrl(att)} alt="" className="h-8 w-8 shrink-0 rounded-[6px] object-cover" />
      ) : (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-[var(--bone-10)] text-[var(--bone-60)]">
          <AttachmentKindIcon kind={att.kind} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] font-medium text-[var(--bone-90)]">{att.name}</span>
        <span className="block truncate text-[11px] text-[var(--bone-60)]">{meta}</span>
      </span>
    </button>
</Tooltip>
  )
}

function parseAttachedAssets(m: UiMessage): AttachmentMeta[] {
  const out: AttachmentMeta[] = []
  const seen = new Set<string>()
  for (const t of m.tools) {
    if (t.name !== 'attach_asset' || t.state === 'error' || !t.detail) continue
    try {
      const j = JSON.parse(t.detail) as { attachments?: unknown }
      if (!Array.isArray(j.attachments)) continue
      for (const raw of j.attachments) {
        if (!raw || typeof raw !== 'object') continue
        const a = raw as Partial<AttachmentMeta>
        if (
          typeof a.id !== 'string' ||
          typeof a.name !== 'string' ||
          typeof a.path !== 'string' ||
          !a.path.startsWith('assets/chat/') ||
          typeof a.kind !== 'string' ||
          typeof a.mime !== 'string' ||
          typeof a.size !== 'number' ||
          seen.has(a.id)
        ) {
          continue
        }
        seen.add(a.id)
        out.push(a as AttachmentMeta)
      }
    } catch {
      /* ignore malformed tool detail */
    }
  }
  return out
}

function AttachmentViewerModal({ att, onClose }: { att: AttachmentMeta; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const url = attachmentUrl(att)
  const needsText = att.kind === 'text' || att.kind === 'pdf'
  const [fullText, setFullText] = useState<string | null>(null)
  const [textLoading, setTextLoading] = useState(false)
  useEffect(() => {
    if (!needsText || !att.textPath) {
      setFullText(null)
      return
    }
    let live = true
    setTextLoading(true)
    void fetch(attachmentUrl({ path: att.textPath }))
      .then((r) => (r.ok ? r.text() : ''))
      .then((t) => {
        if (live) setFullText(t)
      })
      .catch(() => {
        if (live) setFullText(null)
      })
      .finally(() => {
        if (live) setTextLoading(false)
      })
    return () => {
      live = false
    }
  }, [needsText, att.textPath])
  const shownText = fullText ?? att.preview ?? ''
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div
        className="flex max-h-[88vh] w-full max-w-[880px] flex-col overflow-hidden rounded-[14px] bg-[var(--surface-card)] shadow-[0_24px_60px_rgba(0,0,0,0.55)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex h-11 shrink-0 items-center gap-2 px-3.5">
          <AttachmentKindIcon kind={att.kind} className="text-[var(--bone-100)] opacity-60" />
          <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-[var(--bone-90)]">{att.name}</span>
          <span className="shrink-0 text-[11.5px] text-[var(--bone-60)]">{formatBytes(att.size)}</span>
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="flex h-7 items-center rounded-[6px] bg-[var(--bone-6)] px-2 text-[12px] font-medium text-[var(--bone-90)] transition-colors hover:bg-[var(--hover-bg)]"
          >
            Open original
          </a>
          <button
            type="button"
            aria-label="Close preview"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-3.5">
          {att.kind === 'image' && !att.error ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={att.name} className="mx-auto max-h-[72vh] max-w-full rounded-[8px] object-contain" />
          ) : att.kind === 'video' && !att.error ? (
            <video src={url} controls className="mx-auto max-h-[72vh] w-full rounded-[8px]" />
          ) : att.kind === 'audio' && !att.error ? (
            <audio src={url} controls className="mx-auto mt-4 w-full" />
          ) : (
            <div className="space-y-2.5 text-[13px] leading-relaxed text-[var(--bone-90)]">
              {att.error ? <p className="text-danger">{att.error}</p> : null}
              {att.notice ? <p className="text-amber-500">{att.notice}</p> : null}
              {att.chars ? (
                <p className="text-[12px] text-[var(--bone-60)]">
                  {att.kind === 'pdf' ? `PDF${att.pages ? ` · ${att.pages} pages` : ''} · ` : ''}
                  {formatCharCount(att.chars)} chars{att.truncated ? ' · extracted preview truncated at 15k chars' : ''}
                </p>
              ) : null}
              {textLoading ? (
                <p className="text-[12.5px] text-[var(--bone-60)]">Loading extracted text…</p>
              ) : shownText ? (
                <pre className={cn("max-h-[62vh] overflow-auto whitespace-pre-wrap break-words rounded-[10px] bg-[var(--bone-5)] p-3 text-[12.5px] leading-[1.6] text-[var(--bone-90)]", att.kind === 'text' ? 'font-mono' : 'font-sans')}>{shownText}</pre>
              ) : !att.notice && !att.error ? (
                <p className="text-[var(--bone-60)]">No preview available. Use “Open original” to view this file.</p>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function greeting(): string {
  const h = new Date().getHours()
  if (h >= 5 && h < 12) return 'Good morning'
  if (h >= 12 && h < 17) return 'Good afternoon'
  return 'Good evening'
}

type ChatStarter = { icon: typeof ListTodo; label: string; prompt: string }

const NEW_CHAT_STARTERS: ChatStarter[] = [
  {
    icon: ListTodo,
    label: 'Plan my week',
    prompt: 'Help me plan my week and turn the important items into tasks.',
  },
  {
    icon: FileSearch,
    label: 'Find notes in my vault',
    prompt: 'Find my most recent notes and give me a quick summary.',
  },
  {
    icon: PenLine,
    label: 'Write or rewrite something',
    prompt: 'Help me write a clear, concise note.',
  },
]

const CODE_STARTERS: { icon: typeof Code2; label: string; hint: string; prompt: string }[] = [
  {
    icon: Code2,
    label: 'Explore the codebase',
    hint: 'Map structure, entry points and key files',
    prompt: 'Explore this project and explain how it is structured.',
  },
  {
    icon: AlertCircle,
    label: 'Find and fix a bug',
    hint: 'Inspect the failure path before editing',
    prompt: 'Find and fix a bug in this project. Inspect the code first and tell me what you find.',
  },
  {
    icon: GitBranch,
    label: 'Review my changes',
    hint: 'Check the working diff for risks',
    prompt: 'Review my current uncommitted changes and point out risks.',
  },
  {
    icon: PenLine,
    label: 'Add a feature',
    hint: 'Plan touch points, then implement',
    prompt: 'Help me add a feature to this project.',
  },
]

const TEMP_CHAT_STARTERS: ChatStarter[] = [
  {
    icon: MessageCircle,
    label: 'Talk something through',
    prompt: 'Help me think through something that is on my mind.',
  },
  {
    icon: PenLine,
    label: 'Draft a message',
    prompt: 'Help me draft a message I can send to someone.',
  },
  {
    icon: Lightbulb,
    label: 'Brainstorm ideas',
    prompt: "Let's brainstorm a few ideas together.",
  },
]

function StarterSuggestions({
  mode,
  onPick,
}: {
  mode: 'new' | 'chat' | 'temp'
  onPick: (prompt: string) => void
}) {
  const starters = mode === 'temp' ? TEMP_CHAT_STARTERS : NEW_CHAT_STARTERS
  return (
    <div className="flex flex-col items-start gap-0.5" role="group" aria-label="Suggested prompts">
      {starters.map((s) => {
        const Icon = s.icon
        return (
          <button
            key={s.label}
            type="button"
            onClick={() => onPick(s.prompt)}
            className="inline-flex items-center gap-3 rounded-[10px] px-3 py-2 text-left text-[14px] font-normal tracking-wide text-[var(--bone-100)] opacity-60 transition-[opacity,background-color] hover:bg-[var(--hover-bg)] hover:opacity-100"
          >
            <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.8} />
            <span>{s.label}</span>
          </button>
        )
      })}
    </div>
  )
}

function CodeStarterSuggestions({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label="Suggested code prompts">
      {CODE_STARTERS.map((s) => {
        const Icon = s.icon
        return (
          <button
            key={s.label}
            type="button"
            onClick={() => onPick(s.prompt)}
            className="group flex items-center gap-3 rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--surface-nested)]"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-[var(--bone-6)] text-[var(--bone-100)] opacity-50 transition-[opacity,background-color] group-hover:opacity-90">
              <Icon className="h-[15px] w-[15px]" strokeWidth={2} />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium leading-snug text-[var(--bone-90)]">{s.label}</span>
              <span className="mt-0.5 block text-[11.5px] leading-snug text-[var(--bone-45)]">{s.hint}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

function CodeActivityCard({ activity, accurate }: { activity: CodeActivity; accurate: boolean }) {
  const cellColor = (level: number) =>
    level === 0 ? 'var(--bone-6)' : `color-mix(in srgb, var(--tone-blue) ${level * 22}%, var(--bone-6))`

  return (
    <div className="flex min-w-0 flex-col rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-3.5 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-mono text-[10.5px] tracking-[0.10em] text-[var(--bone-45)]">Code activity</div>
          <div className="mt-1 text-[11.5px] leading-snug text-[var(--bone-45)]">
            {accurate ? 'Turns per day across Code sessions' : 'Code sessions touched per day'}
          </div>
        </div>
        <div className="shrink-0 text-right font-mono text-[10.5px] text-[var(--bone-40)]">
          <span className="text-[var(--bone-80)]">{activity.activeDays}</span> active{' '}
          {activity.activeDays === 1 ? 'day' : 'days'}
        </div>
      </div>

      <div className="mt-3 overflow-x-auto">
        <div
          className="grid w-max"
          style={{
            gridTemplateColumns: `18px repeat(${activity.weeks.length}, 11px)`,
            columnGap: 2,
            rowGap: 2,
          }}
          role="img"
          aria-label={`Code activity over the last ${activity.weeks.length} weeks: ${activity.activeDays} active days, ${activity.total} ${activity.total === 1 ? activity.unitOne : activity.unitMany}`}
        >
          <div aria-hidden="true" />
          {activity.monthLabels.map((label, i) => (
            <div key={`m-${i}`} className="relative h-3">
              {label ? (
                <span className="absolute -left-px top-0 font-mono text-[9px] leading-none text-[var(--bone-40)]">
                  {label}
                </span>
              ) : null}
            </div>
          ))}
          {activity.weekdayLabels.map((label, row) => (
            <Fragment key={`r-${row}`}>
              <div className="flex h-[11px] items-center font-mono text-[9px] leading-none text-[var(--bone-35)]">
                {label}
              </div>
              {activity.weeks.map((week, wi) => {
                const day = week[row]
                return (
                  <div
                    key={`${wi}-${row}`}
                    title={day.future ? undefined : day.tooltip}
                    className="h-[11px] w-[11px] rounded-[2.5px]"
                    style={{ backgroundColor: day.future ? 'transparent' : cellColor(day.level) }}
                  />
                )
              })}
            </Fragment>
          ))}
        </div>
      </div>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-3 font-mono text-[9.5px] text-[var(--bone-40)]">
        <span>
          {activity.total} {activity.total === 1 ? activity.unitOne : activity.unitMany}
        </span>
        <span className="inline-flex items-center gap-1">
          Less
          {[0, 1, 2, 3, 4].map((level) => (
            <span
              key={level}
              className="h-2.5 w-2.5 rounded-[2px]"
              style={{ backgroundColor: cellColor(level) }}
            />
          ))}
          More
        </span>
      </div>
    </div>
  )
}

function tok(n?: number): string {
  return typeof n === 'number' && Number.isFinite(n) ? formatTokens(n) : '—'
}

function SummaryChip({ summary, compression }: { summary: UiSummary; compression?: UiMessage['compression'] }) {
  const [open, setOpen] = useState(false)
  const beforeTokens = compression?.beforeTokens ?? summary.tokensBefore
  const afterTokens = compression?.afterTokens ?? summary.tokensAfter
  const beforeMsgs = compression?.beforeMessages ?? summary.covers
  const afterMsgs = compression?.afterMessages
  return (
    <div className="w-fit max-w-full rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-[15px] py-3">
      <div className="mb-2.5 flex items-center gap-1.5 text-[13.5px] font-medium tracking-wide text-[var(--bone-100)]">
        <Minimize2 className="h-4 w-4 text-[var(--brand-blue)]" strokeWidth={2} />
        Context compressed
      </div>
      <div className="flex items-center gap-4 text-[13px]">
        <div className="flex flex-col gap-0.5">
          <span className="text-[12px] font-medium text-[var(--bone-70)]">Before</span>
          <span className="font-medium tabular-nums text-[var(--bone-100)]">{tok(beforeTokens)} tokens</span>
          <span className="text-[12px] text-[var(--bone-60)]">{beforeMsgs} messages</span>
        </div>
        <ArrowRight className="h-4 w-4 shrink-0 text-[var(--bone-100)] opacity-35" strokeWidth={2} />
        <div className="flex flex-col gap-0.5">
          <span className="text-[12px] font-medium text-[var(--bone-70)]">After</span>
          <span className="font-medium tabular-nums text-[var(--bone-100)]">{tok(afterTokens)} tokens</span>
          <span className="text-[12px] text-[var(--bone-60)]">{afterMsgs !== undefined ? `${afterMsgs} messages` : 'summarised'}</span>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="mt-2.5 inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--bone-70)] transition-colors hover:text-[var(--bone-100)]"
      >
        {open ? 'Hide summary' : 'Show summary'}
        <ChevronRight className={cn('h-3 w-3 transition-transform duration-200', open && 'rotate-90')} strokeWidth={2} />
      </button>
      {open ? (
        <div className="mt-2 rounded-[8px] bg-[var(--surface-nested)] px-3.5 py-[11px]">
          <ChatMarkdown
            text={summary.text}
            className="text-[13px] leading-[1.55] [&_p]:text-[13px] [&_li]:text-[13px] [&_blockquote]:text-[13px] [&_h3]:text-[14px] [&_code]:text-[12px] [&_pre]:text-[12.5px]"
          />
        </div>
      ) : null}
    </div>
  )
}

function CompressionPendingCard() {
  return (
    <div className="w-fit rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-[15px] py-3">
      <div className="flex items-center gap-1.5 text-[13.5px] font-medium tracking-wide text-[var(--bone-100)]">
        <Minimize2 className="h-4 w-4 animate-pulse text-[var(--brand-blue)]" strokeWidth={2} />
        Compressing conversation
        <span className="ml-1.5 inline-flex items-center gap-1">
          <span className="h-1 w-1 animate-bounce rounded-full bg-[var(--brand-blue)] [animation-delay:-0.3s]" />
          <span className="h-1 w-1 animate-bounce rounded-full bg-[var(--brand-blue)] [animation-delay:-0.15s]" />
          <span className="h-1 w-1 animate-bounce rounded-full bg-[var(--brand-blue)]" />
        </span>
      </div>
      <p className="mt-1.5 text-[12.5px] text-[var(--bone-60)]">Summarising older rounds — this can take a moment.</p>
    </div>
  )
}

function MessageActions({
  message,
  onEdit,
  alwaysVisible = false,
}: {
  message: UiMessage
  onEdit?: () => void
  /** Last settled reply: its action bar (and token count) stays visible without hovering. */
  alwaysVisible?: boolean
}) {
  const setReplyTo = useChatStore((s) => s.setReplyTo)
  const retryVariant = useChatStore((s) => s.retryVariant)
  const switchVariant = useChatStore((s) => s.switchVariant)
  const branchFromTurn = useChatStore((s) => s.branchFromTurn)
  const canBranch = useChatStore((s) => s.mode === 'chat' && !!s.activeChatId && !s.isStreaming && !s.isCompressing)
  const chatBusy = useChatStore((s) => s.isStreaming || s.isCompressing)
  // Retry (variant) is offered only on the latest assistant reply — older ones become branches (5k.7).
  const isLastAssistant = useChatStore((s) => message.role === 'assistant' && s.messages[s.messages.length - 1]?.id === message.id)
  const [copied, setCopied] = useState(false)
  const [vote, setVote] = useState<'up' | 'down' | null>(null)
  const now = useNowMinute()
  const isUser = message.role === 'user'
  // Token count is a Code-mode readout only — Chat mode keeps the action bar clean.
  const codeSkin = useChatStore((s) => s.chatSettings.mode === 'code' || s.surface === 'code')
  const fresh = isUser || message.streaming || !codeSkin ? 0 : freshTokensOf(message)
  const cachedTokens = !isUser && !message.streaming ? (message.turnTokens?.cached ?? 0) : 0
  const variants = !isUser && !message.streaming && message.variants && message.variants.length > 1 ? message.variants : null
  const activeVariant = message.activeVariant ?? 0
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }
  const btn =
    'flex h-8 w-7 items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-35 transition-[opacity,background-color] hover:bg-[var(--hover-bg)] hover:opacity-100'
  return (
    <div
      className={cn(
        'flex items-center gap-0.5 transition-opacity duration-150 focus-within:opacity-100 group-hover:opacity-100',
        alwaysVisible ? 'opacity-[1]' : 'opacity-0',
      )}
    >
      {typeof message.at === 'number' ? (
        <Tooltip content={exactTime(message.at)} delay={300}>
          <span className="mr-1.5 cursor-default select-none whitespace-nowrap text-[12px] leading-none text-[var(--bone-35)]">
            {timeAgo(message.at, now)}
          </span>
        </Tooltip>
      ) : null}
      {message.content ? (
        <Tooltip content="Copy" delay={300}>
          <button type="button" aria-label="Copy message" className={btn} onClick={() => void copy()}>
            {copied ? (
              <Check className="h-4 w-4 text-[var(--brand-blue)]" strokeWidth={2} />
            ) : (
              <Copy className="h-4 w-4" strokeWidth={2} />
            )}
          </button>
        </Tooltip>
      ) : null}
      {message.content ? (
        <Tooltip content="Reply" delay={300}>
          <button
            type="button"
            aria-label="Reply to message"
            className={btn}
            onClick={() => setReplyTo({ messageId: message.id, author: isUser ? 'you' : 'flowr', text: message.content })}
          >
            <Reply className="h-4 w-4" strokeWidth={2} />
          </button>
        </Tooltip>
      ) : null}
      {isUser && onEdit && canBranch && typeof message.turnIndex === 'number' ? (
        <Tooltip content="Edit — branch chat" delay={300}>
          <button type="button" aria-label="Edit message" className={btn} onClick={onEdit}>
            <Pencil className="h-4 w-4" strokeWidth={2} />
          </button>
        </Tooltip>
      ) : null}
      {!isUser ? (
        <>
          {variants ? (
            <div className="mr-1 flex items-center gap-0.5">
              <button
                type="button"
                aria-label="Previous reply variant"
                disabled={activeVariant <= 0}
                onClick={() => void switchVariant(message.turnIndex ?? -1, activeVariant - 1)}
                className={cn(btn, 'w-6 disabled:pointer-events-none disabled:opacity-25')}
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={2} />
              </button>
              <span className="min-w-[30px] select-none text-center text-[12px] tabular-nums text-[var(--bone-60)]">
                {activeVariant + 1}/{variants.length}
              </span>
              <button
                type="button"
                aria-label="Next reply variant"
                disabled={activeVariant >= variants.length - 1}
                onClick={() => void switchVariant(message.turnIndex ?? -1, activeVariant + 1)}
                className={cn(btn, 'w-6 disabled:pointer-events-none disabled:opacity-25')}
              >
                <ChevronRight className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
          ) : null}
          {isLastAssistant && message.content ? (
            <Tooltip content={chatBusy ? 'Wait for the current reply to finish' : 'Retry — new variant'} delay={300}>
              <button
                type="button"
                aria-label="Retry reply"
                disabled={chatBusy}
                onClick={() => void retryVariant()}
                className={cn(btn, 'disabled:pointer-events-none disabled:opacity-30')}
              >
                <RotateCcw className="h-4 w-4" strokeWidth={2} />
              </button>
            </Tooltip>
          ) : null}
          {!isLastAssistant && message.content && typeof message.turnIndex === 'number' ? (
            <Tooltip content={canBranch ? 'Retry — branch chat from here' : 'Wait for the current reply to finish'} delay={300}>
              <button
                type="button"
                aria-label="Retry as branch"
                disabled={!canBranch}
                onClick={() => void branchFromTurn(message.turnIndex!)}
                className={cn(btn, 'disabled:pointer-events-none disabled:opacity-30')}
              >
                <RotateCcw className="h-4 w-4" strokeWidth={2} />
              </button>
            </Tooltip>
          ) : null}
          <Tooltip content="Good response" delay={300}>
            <button
              type="button"
              aria-label="Good response"
              aria-pressed={vote === 'up'}
              className={cn(btn, vote === 'up' && 'text-[var(--brand-blue)] hover:text-[var(--brand-blue)]')}
              onClick={() => setVote((v) => (v === 'up' ? null : 'up'))}
            >
              <ThumbsUp className="h-4 w-4" strokeWidth={2} />
            </button>
          </Tooltip>
          <Tooltip content="Bad response" delay={300}>
            <button
              type="button"
              aria-label="Bad response"
              aria-pressed={vote === 'down'}
              className={cn(btn, vote === 'down' && 'text-[var(--brand-blue)] hover:text-[var(--brand-blue)]')}
              onClick={() => setVote((v) => (v === 'down' ? null : 'down'))}
            >
              <ThumbsDown className="h-4 w-4" strokeWidth={2} />
            </button>
          </Tooltip>
          {fresh > 0 ? (
            <Tooltip
              content={`Fresh tokens this reply used, summed over every model call (${cachedTokens > 0 ? `${formatTokens(cachedTokens)} cached prompt tokens excluded` : 'cached prompt tokens excluded'}). The context meter shows the current context size, not total usage.`}
              delay={300}
            >
              <span
                data-token-count={fresh}
                style={{ animation: 'flowr-token-in 220ms ease-out' }}
                className="ml-1.5 cursor-default select-none whitespace-nowrap text-[12px] leading-none tabular-nums text-[var(--bone-35)]"
              >
                {formatTokens(fresh)} tokens
              </span>
            </Tooltip>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

/** Compact history chip for a past error or interrupted reply (same system as Questions answered / Stopped by you). */
function HistoryNoticeChip({ icon, label, title }: { icon: ReactNode; label: string; title?: string }) {
  return (
    <Tooltip content={title} delay={400} disabled={!title}>
      <div className="chip-compact w-fit pr-2.5">
        <span className="chip-compact-icon">{icon}</span>
        <span className="chip-compact-label">{label}</span>
      </div>
    </Tooltip>
  )
}

/**
 * Pre-tool commentary from the model. Short asides stay a quiet single line; long drafts (the
 * model writing a full report before calling a tool) collapse into a disclosure and render as
 * proper markdown when expanded instead of dumping raw dimmed markdown above the answer.
 */
function CommentaryNotes({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const trimmed = text.trim()
  if (trimmed.length <= 180 && !trimmed.includes(String.fromCharCode(10))) {
    return (
      <div className="max-w-full whitespace-pre-wrap break-words text-[14px] leading-[1.6] text-[var(--bone-60)]">
        {trimmed}
      </div>
    )
  }
  const words = trimmed.split(/\s+/).filter(Boolean).length
  return (
    <div className="max-w-full">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-[6px] py-0.5 text-[13px] leading-none text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
      >
        <ChevronRight
          strokeWidth={2}
          className={cn('h-3.5 w-3.5 transition-transform duration-150 ease-out', open && 'rotate-90')}
        />
        <span>Working notes</span>
        <span className="text-[var(--bone-35)]">· {words} words</span>
      </button>
      {open ? (
        <div className="mt-1.5 max-h-[340px] overflow-y-auto border-l border-[var(--bone-10)] pl-3 pr-1">
          <ChatMarkdown text={trimmed} className="flowr-md-quiet !max-w-full text-[14px] leading-[1.6]" />
        </div>
      ) : null}
    </div>
  )
}

function AssistantMarkdown({ id, text, live, streaming }: { id: string; text: string; live: boolean; streaming: boolean }) {
  const shown = useSmoothText(id, text, live)
  // Keep streaming treatment (partial-markdown handling + new-word fade) active while the
  // local reveal is still catching up, even after the server has finished the answer.
  const revealing = shown.length < text.length
  return <ChatMarkdown text={shown} streaming={streaming || revealing} />
}

/** Inline editor for a user message: Save & branch creates a new chat with the edited prompt (5k.7). */
function UserEditBubble({ m, onDone }: { m: UiMessage; onDone: () => void }) {
  const [text, setText] = useState(m.content)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])
  const save = async () => {
    if (busy) return
    const next = text.trim()
    if (!next || next === m.content.trim() || typeof m.turnIndex !== 'number') {
      onDone()
      return
    }
    setBusy(true)
    try {
      await useChatStore.getState().branchFromTurn(m.turnIndex, next)
    } finally {
      setBusy(false)
      onDone()
    }
  }
  return (
    <div className="group flex flex-col items-end gap-1.5">
      {/* Content-sized editor: an invisible mirror of the text sizes the box to the bubble's width/height. */}
      <div className="inline-grid min-w-[140px] max-w-[82%]">
        <span
          aria-hidden="true"
          className="invisible col-start-1 row-start-1 whitespace-pre-wrap break-words border border-transparent px-4 py-3 text-[15px] leading-[1.55]"
        >
          {text || ' '}
        </span>
        <textarea
          ref={ref}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              onDone()
            } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              void save()
            }
          }}
          disabled={busy}
          aria-label="Edit message"
          rows={1}
          cols={1}
          className="col-start-1 row-start-1 h-full w-full resize-none overflow-hidden rounded-[18px] border border-[var(--bone-15)] bg-[var(--surface-nested)] px-4 py-3 text-[15px] leading-[1.55] text-[var(--bone-100)] outline-none transition-colors focus:border-[var(--bone-30)]"
        />
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onDone}
          disabled={busy}
          className="flex h-7 items-center rounded-[8px] px-2.5 text-[12.5px] font-medium text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy || !text.trim()}
          className="btn-pop flex h-7 items-center rounded-[8px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-medium text-white transition-[filter] hover:brightness-110 disabled:opacity-40"
        >
          {busy ? 'Branching…' : 'Save & branch'}
        </button>
      </div>
    </div>
  )
}

// Memoized so selecting text (which updates ChatPage state) doesn't re-render message DOM and
// collapse the browser selection before the user can click Reply.
const MessageRow = memo(function MessageRow({
  m,
  settings,
  codeSurface,
  isLast,
  isLatest,
  agentPreset,
  onPreviewAttachment,
  editingId,
  onStartEdit,
  onEndEdit,
}: {
  m: UiMessage
  settings: ChatDisplaySettings
  /** Top-level Code surface forces the technical rendering even when the display style is Chat. */
  codeSurface?: boolean
  /** Latest settled reply (delete confirmation + capability switch cards). */
  isLast: boolean
  /** Latest message of any kind — approval cards must render while the reply is still streaming. */
  isLatest: boolean
  agentPreset: AgentPresetId
  onPreviewAttachment: (att: AttachmentMeta) => void
  editingId?: string | null
  onStartEdit?: (id: string) => void
  onEndEdit?: () => void
}) {
  if (m.summary) return <SummaryChip summary={m.summary} compression={m.compression} />
  if (m.role === 'user') {
    if (editingId === m.id && onEndEdit) return <UserEditBubble m={m} onDone={onEndEdit} />
    return (
      <div className="group flex flex-col items-end gap-1.5">
        {m.attachments?.length ? (
          <div className="flex max-w-[82%] flex-wrap items-start justify-end gap-1.5">
            {m.attachments.map((att) => (
              <UserAttachment key={`${att.id}-${att.name}`} att={att} onOpen={onPreviewAttachment} />
            ))}
          </div>
        ) : null}
        {m.content || m.quote ? (
          <div className="max-w-[82%] whitespace-pre-wrap break-words rounded-[18px] bg-[var(--surface-nested)] px-4 py-3 text-[15px] leading-[1.55] text-[var(--bone-100)]">
            {m.quote ? (
              <div className="mb-1.5 flex items-start gap-1.5 whitespace-normal border-l-2 border-[var(--bone-15)] pl-2 text-[13px] leading-snug text-[var(--bone-60)]">
                <span className="shrink-0 font-medium">{m.quote.author === 'you' ? 'You' : 'Flowr'}:</span>
                <span className="line-clamp-2">“{m.quote.text}”</span>
              </div>
            ) : null}
            {m.content}
          </div>
        ) : null}
        {!m.streaming && (m.content || (m.attachments?.length ?? 0) > 0) ? (
          <MessageActions message={m} onEdit={onStartEdit ? () => onStartEdit(m.id) : undefined} />
        ) : null}
      </div>
    )
  }
  const visibleTools = m.tools.filter((t) => t.name !== 'render_widget')
  const hasSteps = !!m.reasoning || visibleTools.length > 0
  const codeSkin = settings.mode === 'code' || codeSurface === true
  const hideProcess = !m.streaming && !codeSkin && settings.processAfter === 'hide'
  const showProcess = !hideProcess && !m.quiet && (!!m.streaming || hasSteps || !!m.finalStatus)
  let deletePayload: ReturnType<typeof parseDeletePayload> = null
  let capRequest: ReturnType<typeof parseCapabilityRequest> = null
  for (let i = m.tools.length - 1; i >= 0; i--) {
    if (!capRequest && m.tools[i].name === 'request_capability') {
      const req = parseCapabilityRequest(m.tools[i].detail)
      // Only offer the switch when the current chat preset still lacks the capability.
      if (req && !PRESETS[agentPreset].capabilities[req.capability]) capRequest = req
    }
    if (!deletePayload && isDeleteRequestTool(m.tools[i].name)) {
      const found = parseDeletePayload(m.tools[i].detail)
      if (found) deletePayload = found
    }
  }
  const questionnaire = latestQuestionnaire(m.tools)
  const choices = latestChoices(m.tools)
  const resolvedCardIds = new Set((m.toolCards ?? []).map((c) => c.id))
  const pendingDelete = deletePayload && !resolvedCardIds.has(deletePayload.id) ? deletePayload : null
  const pendingQuestionnaire = questionnaire && !resolvedCardIds.has(questionnaire.id) ? questionnaire : null
  const pendingChoices = choices && !resolvedCardIds.has(choices.id) ? choices : null
  return (
    <div className="group flex flex-col gap-2">
      {m.contextCompressed ? (
        <div className="flex items-center gap-1.5 text-[12.5px] text-[var(--bone-60)]">
          <Minimize2 className="h-3 w-3" strokeWidth={2} />
          Context compressed · {formatTokens(m.contextCompressed.tokensBefore)} → {formatTokens(m.contextCompressed.tokensAfter)}
        </div>
      ) : null}
      {showProcess ? (
        codeSkin ? (
          <CodeSteps
            reasoning={settings.showThinking ? m.reasoning : undefined}
            plan={m.plan ?? null}
            tools={visibleTools}
            streaming={!!m.streaming}
            status={m.status}
            startedAt={m.startedAt}
            durationMs={m.durationMs}
            finalStatus={m.finalStatus ?? null}
            tokens={freshTokensOf(m)}
          />
        ) : (
          <StepsBlock
            reasoning={settings.showThinking ? m.reasoning : undefined}
            plan={m.plan ?? null}
            tools={visibleTools}
            streaming={!!m.streaming}
            status={m.status}
            progress={!!m.statusProgress}
            progressPct={m.progressPct ?? null}
            startedAt={m.startedAt}
            statusStartedAt={m.statusStartedAt}
            durationMs={m.durationMs}
            finalStatus={m.finalStatus ?? null}
            tokens={codeSkin ? freshTokensOf(m) : undefined}
          />
        )
      ) : null}
      {m.commentary && settings.showWorkingNotes ? <CommentaryNotes text={m.commentary} /> : null}
      {(m.widgets?.length ?? 0) > 0 ? (
        <div className="flex w-full flex-col gap-3">
          {m.widgets!.map((w) => (
            <WidgetBlock
              key={w.id}
              widget={w}
              onSendPrompt={(text) => void useChatStore.getState().send(text)}
            />
          ))}
        </div>
      ) : null}
      {m.workers && m.workers.length > 0 ? <TeamPanel workers={m.workers} /> : null}
      {settings.toolCards === 'keep' && (m.toolCards?.length ?? 0) > 0 ? (
        <div className="flex flex-col items-start gap-1.5">
          {m.toolCards!.map((card) => (
            <ToolCardSummary key={card.id} card={card} />
          ))}
        </div>
      ) : null}
      {isLast && !m.streaming && pendingDelete ? (
        <DeleteConfirmCard payload={pendingDelete} timeoutMin={settings.toolCardTimeoutMin} />
      ) : null}
      {isLast && !m.streaming && pendingQuestionnaire ? (
        <QuestionnaireCard payload={pendingQuestionnaire} timeoutMin={settings.toolCardTimeoutMin} />
      ) : null}
      {/* Choice cards wait until the user picks — never auto-expire while they read options. */}
      {isLast && !m.streaming && pendingChoices ? (
        <ChoicesCard payload={pendingChoices} timeoutMin={0} />
      ) : null}
      {isLast && !m.streaming && capRequest ? (
        <CapabilitySwitchCard
          request={capRequest}
          onSwitch={(preset) => useChatStore.getState().setAgentPreset(preset)}
        />
      ) : null}
      {isLatest && (m.approvals?.length ?? 0) > 0 ? (
        <div className="flex w-full flex-col gap-2">
          {m.approvals!.map((a) => (
            <ApprovalCard
              key={a.id}
              approval={a}
              timeoutMin={settings.toolCardTimeoutMin}
              onDecide={(id, decision) => void useChatStore.getState().resolveApproval(id, decision)}
            />
          ))}
        </div>
      ) : null}
      {m.content ? <AssistantMarkdown id={m.id} text={m.content} live={!!m.streaming} streaming={!!m.streaming || !!m.stopped} /> : null}
      {(() => {
        const attached = parseAttachedAssets(m)
        if (!attached.length) return null
        return (
          <div className="flex flex-wrap items-start gap-1.5">
            {attached.map((att) => (
              <UserAttachment key={`att-${att.id}`} att={att} onOpen={onPreviewAttachment} />
            ))}
          </div>
        )
      })()}
      {m.recovered ? (
        isLast && !m.streaming ? (
          <RecoveryCard turn={m.recovered} />
        ) : (
          <HistoryNoticeChip
            icon={<History className="h-3.5 w-3.5" strokeWidth={2} />}
            label="Reply interrupted"
            title="This reply was interrupted before it finished."
          />
        )
      ) : null}
      {m.stopped && !m.recovered && !m.streaming ? (
        <div
          className={cn(
            'chip-compact w-fit',
            isLast ? 'pr-1' : 'pr-2.5',
          )}
        >
          <span className="chip-compact-icon">
            <Square className="h-3 w-3" strokeWidth={2.2} fill="currentColor" />
          </span>
          <span className="chip-compact-label">Stopped by you</span>
          {isLast ? (
            <button
              type="button"
              onClick={() => void useChatStore.getState().continueReply()}
              className="flex h-7 items-center justify-center gap-1 rounded-[8px] bg-[var(--bone-10)] px-2.5 text-[12px] font-medium leading-none text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)]"
            >
              <Play className="h-3 w-3" strokeWidth={2} fill="currentColor" />
              Continue
            </button>
          ) : null}
        </div>
      ) : null}
      {m.errorInfo ? (
        isLast && !m.streaming && !m.errorDismissed ? (
          <ErrorCard info={m.errorInfo} onDismiss={() => useChatStore.getState().dismissError()} />
        ) : (
          <HistoryNoticeChip
            icon={<AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />}
            label={m.errorDismissed ? 'Error dismissed' : m.errorInfo.title}
            title={m.errorInfo.message}
          />
        )
      ) : m.error ? (
        isLast && !m.streaming ? (
          <div className="rounded-[10px] border border-[var(--tone-red-border)] bg-[var(--tone-red-soft)] px-3.5 py-2.5 text-[14px] leading-relaxed text-danger">
            {m.error}
          </div>
        ) : (
          <HistoryNoticeChip
            icon={<AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />}
            label="Error"
            title={m.error}
          />
        )
      ) : null}
      {!m.streaming && codeSkin ? <ChangedFilesStrip tools={m.tools} /> : null}
      {!m.streaming && m.content ? <MessageActions message={m} alwaysVisible={isLast} /> : null}
    </div>
  )
})

/** First message visible at the scroller's top edge — the spot to return to when the chat reopens. */
function chatAnchorFromDom(el: HTMLElement): ChatScrollAnchor | null {
  const nodes = el.querySelectorAll<HTMLElement>('[data-msg-id]')
  if (nodes.length === 0) return null
  const top = el.getBoundingClientRect().top
  for (const node of nodes) {
    const rect = node.getBoundingClientRect()
    if (rect.bottom > top + 1) {
      const messageId = node.dataset.msgId ?? ''
      return messageId ? { messageId, offset: rect.top - top } : null
    }
  }
  return null
}

export default function ChatPage() {
  const mode = useChatStore((s) => s.mode)
  const activeChatId = useChatStore((s) => s.activeChatId)
  const surfaceId = useSurfaceId()
  const vaultAgentPreset = useChatStore((s) => s.vaultAgentPreset)
  const agentPresetOverride = useChatStore((s) => s.agentPreset)
  const effectiveAgentPreset: AgentPresetId = agentPresetOverride ?? vaultAgentPreset
  const conversations = useChatStore((s) => s.conversations)
  const messages = useChatStore((s) => s.messages)
  const isStreaming = useChatStore((s) => s.isStreaming)
  const isCompressing = useChatStore((s) => s.isCompressing)
  const notice = useChatStore((s) => s.notice)
  const deletedChat = useChatStore((s) => s.deletedChat)
  const chatSettings = useChatStore((s) => s.chatSettings)
  const surface = useChatStore((s) => s.surface)
  const draftProjectRoot = useChatStore((s) => s.draftProjectRoot)
  const draftProjectName = useChatStore((s) => s.draftProjectName)
  const setActiveProject = useChatStore((s) => s.setActiveProject)
  const [projectPickerOpen, setProjectPickerOpen] = useState(false)
  const [projectMenuOpen, setProjectMenuOpen] = useState(false)
  const [activityDays, setActivityDays] = useState<Map<string, number> | null>(null)
  const projectBtnRef = useRef<HTMLButtonElement>(null)
  const isCodeSurface = surface === 'code' && mode !== 'temp'
  const contextWindow = useChatStore((s) => s.contextWindow)
  const lastUsage = useChatStore((s) => s.lastUsage)
  const loadConversations = useChatStore((s) => s.loadConversations)
  const loadModelLabel = useChatStore((s) => s.loadModelLabel)
  const send = useChatStore((s) => s.send)
  const stop = useChatStore((s) => s.stop)
  const compress = useChatStore((s) => s.compress)
  const renameChat = useChatStore((s) => s.renameChat)
  const startTempChat = useChatStore((s) => s.startTempChat)
  const clearNotice = useChatStore((s) => s.clearNotice)
  const setReplyTo = useChatStore((s) => s.setReplyTo)

  const [input, setInput] = useState('')
  const [composerFocus, setComposerFocus] = useState(0)
  const draftRequest = useComposerDraft((s) => s.seq)
  // Another part of the UI (e.g. the pane's "Ask agent" on a missing file) can paste a prompt
  // into the composer — fill the input and focus it, never auto-send.
  useEffect(() => {
    const { draft, consumeDraft } = useComposerDraft.getState()
    if (!draft) return
    setInput(draft)
    consumeDraft()
    setComposerFocus((v) => v + 1)
  }, [draftRequest])
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([])
  const [attachmentNote, setAttachmentNote] = useState<string | null>(null)
  const [previewAttachment, setPreviewAttachment] = useState<AttachmentMeta | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const { capability } = useModelCapability()
  const openAttachmentPreview = useCallback((att: AttachmentMeta) => {
    // Media → lightbox popup. PDF/text/code → split file-preview tab. Office archives keep the
    // popup because the file viewer can't render them.
    const media = att.kind === 'image' || att.kind === 'video' || att.kind === 'audio'
    const office = att.kind === 'text' && isOfficeArchiveMime(att.mime)
    if (media || office || att.kind === 'other' || att.error || !att.path) {
      setPreviewAttachment(att)
      return
    }
    openFileInPane(att.path, att.name)
  }, [])
  const [pendingMine, setPendingMine] = useState<MemoryProposal[]>([])
  const [memoryReviewQueued, setMemoryReviewQueued] = useState(0)
  const memoryPendingSigRef = useRef('')
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [selPopup, setSelPopup] = useState<{
    x: number
    y: number
    text: string
    messageId: string
    author: 'you' | 'flowr'
  } | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const setChatScrollRef = useCallback((node: HTMLDivElement | null) => {
    scrollRef.current = node
  }, [])
  const stickRef = useRef(true)
  const lastUserIdRef = useRef<string | null>(null)
  const loadedChatRef = useRef<string | null>(null)
  const activeChatKeyRef = useRef<string | null>(null)
  /** Chat key waiting for its messages to arrive so it can jump to the latest turn once. */
  const openScrollPendingRef = useRef<string | null>(null)
  const anchoredUserIdRef = useRef<string | null>(null)
  const scrollModeRef = useRef<'anchor' | 'free' | null>(null)
  /** Saved-position restore in flight: scroll events are not recorded while it settles. */
  const restoringScrollRef = useRef(false)
  const cancelRestoreRef = useRef<(() => void) | null>(null)
  const anchorSaveRafRef = useRef<number | null>(null)
  /** Chat whose scroll position is being remembered (real chats only; new/temp are not saved). */
  const chatScrollKeyRef = useRef<string | null>(null)
  /** Active prompt index reported by the prompt rail (for Alt+↑/↓ jump keys). */
  const activePromptIdxRef = useRef(0)
  const [activePromptIdx, setActivePromptIdx] = useState(0)
  /** True when the active prompt's bubble is scrolled out of view above the thread. */
  const [promptAboveViewport, setPromptAboveViewport] = useState(false)
  /** In-chat search (5k.4): header bar + blue CSS-highlight matches. */
  const [searchOpen, setSearchOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const historyPopup = usePopupPresence(historyOpen)
  usePopupLayer(historyOpen, () => setHistoryOpen(false))
  // Trigger for the portaled chat-history menu (so it floats over the app, not inside the column).
  const historyBtnRef = useRef<HTMLButtonElement>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const stickyPromptTextRef = useRef<HTMLSpanElement>(null)
  /** "New since you left" divider (5k.5): index of the first message newer than the last visit. */
  const [newSinceIndex, setNewSinceIndex] = useState(-1)
  /** Chat id whose divider was already computed (once per open). */
  const dividerForChatRef = useRef<string | null>(null)
  const activeChatIdRef = useRef<string | null>(null)
  activeChatIdRef.current = mode === 'chat' ? activeChatId : null
  chatScrollKeyRef.current = mode === 'chat' && activeChatId ? `${surfaceId}:${activeChatId}` : null
  /** Last time the bottom of a chat was watched: `{ id, at }` — flushed to storage on leave. */
  const lastWatchRef = useRef<{ id: string | null; at: number }>({ id: null, at: 0 })
  const lastSeenWriteRef = useRef(0)
  /** True when the viewport sits >240px into the history above the end of the chat content. */
  const [scrolledUp, setScrolledUp] = useState(false)
  /** Assistant messages that arrived while scrolled up and haven't been seen yet. */
  const [newBelowCount, setNewBelowCount] = useState(0)
  const [newReplyStreaming, setNewReplyStreaming] = useState(false)
  const seenRef = useRef<SeenSnapshot | null>(null)
  const messagesRef = useRef(messages)
  messagesRef.current = messages
  const anchorAnimRef = useRef<number | null>(null)
  const anchorPad0Ref = useRef(0)
  const anchorContent0Ref = useRef(0)
  const spacerHRef = useRef(100)
  const spacerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const { count: searchCount, current: searchCurrent, next: searchNext, prev: searchPrev } = useChatSearch({
    active: searchOpen,
    query: searchQuery,
    messages,
    contentRef,
    scrollerRef: scrollRef,
  })
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void loadModelLabel()
    void loadConversations()
  }, [loadModelLabel, loadConversations])

  useEffect(() => {
    if (editingTitle && titleInputRef.current) {
      titleInputRef.current.focus()
      titleInputRef.current.select()
    }
  }, [editingTitle])

  // Bottom runway is owned by a CSS variable so it can be resized synchronously from scroll /
  // anchor handlers without React re-rendering or resetting it to a stale value.
  const cancelAnchorAnim = () => {
    if (anchorAnimRef.current !== null) {
      cancelAnimationFrame(anchorAnimRef.current)
      anchorAnimRef.current = null
    }
  }
  const cancelScrollRestore = () => {
    restoringScrollRef.current = false
    cancelRestoreRef.current?.()
    cancelRestoreRef.current = null
  }
  /** Remembers where the reader is in the open chat, so returning to it lands on the same spot. */
  const recordChatScroll = useCallback(() => {
    if (anchorSaveRafRef.current !== null) return
    anchorSaveRafRef.current = requestAnimationFrame(() => {
      anchorSaveRafRef.current = null
      if (restoringScrollRef.current) return
      const key = chatScrollKeyRef.current
      const el = scrollRef.current
      if (!key || !el) return
      const gap = el.scrollHeight - el.scrollTop - el.clientHeight - spacerHRef.current
      // At the bottom the default (open at the latest turn) is already right: forget any old anchor.
      if (gap < 80) {
        clearChatScroll(key)
        return
      }
      const anchor = chatAnchorFromDom(el)
      if (anchor) saveChatScroll(key, anchor)
    })
  }, [])
  /**
   * Returns the reopen scroll to a remembered message anchor. Re-applies over a few frames while
   * late layout (code blocks, images, KaTeX) settles. False = the message is gone: caller falls
   * back to the latest turn.
   */
  const restoreChatAnchor = (anchor: ChatScrollAnchor): boolean => {
    const el = scrollRef.current
    if (!el) return false
    const selector = `[data-msg-id="${CSS.escape(anchor.messageId)}"]`
    if (!el.querySelector(selector)) return false
    cancelAnchorAnim()
    cancelScrollRestore()
    scrollModeRef.current = null
    anchoredUserIdRef.current = null
    restoringScrollRef.current = true
    const apply = (scroller: HTMLElement) => {
      const node = scroller.querySelector(selector) as HTMLElement | null
      if (!node) return false
      const relTop = node.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      const target = Math.max(0, scroller.scrollTop + relTop - anchor.offset)
      if (Math.abs(scroller.scrollTop - target) > 0.5) scroller.scrollTop = target
      return Math.abs(relTop - anchor.offset) <= 1
    }
    apply(el)
    cancelRestoreRef.current = settleScroll(() => scrollRef.current, apply, {
      maxMs: 900,
      onDone: () => {
        restoringScrollRef.current = false
        cancelRestoreRef.current = null
        // Store the settled spot (layout may have moved it a little) in case the reader leaves next.
        recordChatScroll()
      },
    })
    return true
  }
  const takeOverScroll = (_el: HTMLDivElement) => {
    // Native wheel/touch takes over from our rAF anchor at the exact current pixel. The anchor
    // runway stays fixed (pad shrinks only as agent content grows), so scrolling back down still
    // stops at "my message at top" and never enters the blank gap. A wheel/touch/key also ends a
    // saved-position restore so it never fights the reader.
    cancelAnchorAnim()
    cancelScrollRestore()
  }
  // Prompt rail + jump keys: scroll to a user prompt and pause the send-anchor so the jump sticks.
  const promptList = useMemo(
    () => messages.filter((m) => m.role === 'user' && !m.hidden && m.content.trim()).map((m) => ({ id: m.id, text: m.content })),
    [messages],
  )
  const jumpToPrompt = useCallback((id: string, opts?: { instant?: boolean }) => {
    const el = scrollRef.current
    if (!el) return
    const node = el.querySelector(`[data-msg-id="${CSS.escape(id)}"]`) as HTMLElement | null
    if (!node) return
    cancelAnchorAnim()
    scrollModeRef.current = null
    anchoredUserIdRef.current = null
    const elRect = el.getBoundingClientRect()
    const nodeRect = node.getBoundingClientRect()
    const target = Math.max(0, el.scrollTop + (nodeRect.top - elRect.top) - 78)
    el.scrollTo({ top: target, behavior: opts?.instant ? 'auto' : 'smooth' })
  }, [])
  const openSearch = useCallback(() => {
    // Searching pauses the send-anchor so found matches don't get pulled back.
    if (anchorAnimRef.current !== null) {
      cancelAnimationFrame(anchorAnimRef.current)
      anchorAnimRef.current = null
    }
    scrollModeRef.current = null
    anchoredUserIdRef.current = null
    setSearchOpen(true)
  }, [])
  const closeSearch = useCallback(() => {
    setSearchOpen(false)
    setSearchQuery('')
    setHistoryOpen(false)
  }, [])
  useEffect(() => {
    if (!searchOpen) return
    const raf = requestAnimationFrame(() => {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    })
    return () => cancelAnimationFrame(raf)
  }, [searchOpen])
  // Single-prompt chats have no rail; still track whether that prompt scrolled out of view above.
  useEffect(() => {
    const el = scrollRef.current
    if (!el || promptList.length !== 1) return
    const update = () => {
      const node = el.querySelector(`[data-msg-id="${CSS.escape(promptList[0].id)}"]`) as HTMLElement | null
      if (!node) return
      const scRect = el.getBoundingClientRect()
      const bottom = el.scrollTop + (node.getBoundingClientRect().bottom - scRect.top)
      const above = bottom <= el.scrollTop + 8
      setPromptAboveViewport((prev) => (prev === above ? prev : above))
      activePromptIdxRef.current = 0
      setActivePromptIdx((prev) => (prev === 0 ? prev : 0))
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    return () => el.removeEventListener('scroll', update)
  }, [promptList])
  const handleActivePrompt = useCallback((index: number, above: boolean) => {
    activePromptIdxRef.current = index
    setActivePromptIdx((prev) => (prev === index ? prev : index))
    setPromptAboveViewport((prev) => (prev === above ? prev : above))
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return
      if (matchesShortcut(e, 'chatFind')) {
        e.preventDefault()
        openSearch()
        requestAnimationFrame(() => {
          searchInputRef.current?.focus()
          searchInputRef.current?.select()
        })
        return
      }
      const t = e.target as HTMLElement | null
      const tag = t?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || t?.isContentEditable) return
      if (promptList.length < 2) return
      let dir: 1 | -1 | 0 = 0
      if (matchesShortcut(e, 'chatPrevPrompt')) dir = -1
      else if (matchesShortcut(e, 'chatNextPrompt')) dir = 1
      if (!dir) return
      e.preventDefault()
      const cur = Math.max(0, Math.min(promptList.length - 1, activePromptIdxRef.current))
      const next = Math.max(0, Math.min(promptList.length - 1, cur + dir))
      jumpToPrompt(promptList[next].id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [promptList, jumpToPrompt, openSearch])
  // New-message notice: remember what was on screen while watching the bottom; anything that
  // arrives after the user scrolled into history counts as unread until the bottom is reached.
  /** Remember that the bottom of the current chat is being watched (for the next visit's divider). */
  const recordWatching = useCallback(() => {
    const id = activeChatIdRef.current
    if (!id) return
    const now = Date.now()
    lastWatchRef.current = { id, at: now }
    // Never write before this open's divider has read the previous value.
    if (dividerForChatRef.current !== id) return
    if (now - lastSeenWriteRef.current > 10_000) {
      writeChatSeen(id, now)
      lastSeenWriteRef.current = now
    }
  }, [])
  const markSeen = useCallback(() => {
    seenRef.current = seenSnapshot(messagesRef.current)
    setNewBelowCount(0)
    setNewReplyStreaming(false)
    recordWatching()
  }, [recordWatching])
  const scrollToLatest = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    cancelAnchorAnim()
    scrollModeRef.current = null
    anchoredUserIdRef.current = null
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [])
  useEffect(() => {
    if (stickRef.current) {
      seenRef.current = seenSnapshot(messages)
      recordWatching()
      return
    }
    const { count, streaming } = computeUnread(messages, seenRef.current)
    setNewBelowCount((c) => (c === count ? c : count))
    setNewReplyStreaming((s) => (s === streaming ? s : streaming))
  }, [messages, recordWatching])
  const applySpacer = (height: number) => {
    const next = Math.max(100, Math.ceil(height))
    if (Math.abs(next - spacerHRef.current) < 1) return
    spacerHRef.current = next
    spacerRef.current?.style.setProperty('--chat-spacer', `${next}px`)
  }

  const absorbAnchorRunway = useCallback(() => {
    const el = scrollRef.current
    if (!el || scrollModeRef.current !== 'anchor' || !anchoredUserIdRef.current) return
    // Everything inside the chat content (user bubbles, agent replies, status, action buttons,
    // error cards, notices, chips...) counts: pad shrinks 1:1 with total content growth.
    const withoutPad = el.scrollHeight - spacerHRef.current
    const growth = Math.max(0, withoutPad - anchorContent0Ref.current)
    // Track exact desired pad (min 100, max initial pad) so transient box swaps that shrink
    // content restore the pad too — total scroll height/max stay truly fixed.
    const desired = Math.min(anchorPad0Ref.current, Math.max(100, anchorPad0Ref.current - growth))
    applySpacer(desired)
    if (spacerHRef.current <= 101) {
      scrollModeRef.current = null
      anchoredUserIdRef.current = null
    }
  }, [])
  // Any size change of chat content (streamed text, status, action buttons, errors, boxes) updates
  // the runway immediately, independent of React effect timing.
  const hasMessages = messages.length > 0
  useEffect(() => {
    const node = contentRef.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => absorbAnchorRunway())
    ro.observe(node)
    return () => ro.disconnect()
  }, [absorbAnchorRunway, hasMessages])

  // Scroll policy: one bottom jump when opening a static chat. When sending a message that lands
  // in the lower third of the visible chat, add just enough bottom runway so the user's bubble can
  // become the first visible message at the top (extra space shrinks automatically as the answer
  // grows). After that nothing scrolls for you — no stream follow, no finish jump.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const chatKey = `${activeChatId ?? mode}`
    const lastUser = [...messages].reverse().find((m) => m.role === 'user' && !m.hidden)
    const freePad = (scroller: HTMLDivElement) => {
      const withoutPad = scroller.scrollHeight - spacerHRef.current
      return scroller.scrollTop + scroller.clientHeight - withoutPad + 1
    }
    const anchorUser = (id: string): boolean => {
      const node = el.querySelector(`[data-msg-id="${CSS.escape(id)}"]`) as HTMLElement | null
      if (!node) return false
      const elRect = el.getBoundingClientRect()
      const nodeRect = node.getBoundingClientRect()
      const relTop = nodeRect.top - elRect.top
      // Only when the bubble lands in the lower third of the visible chat (or below the fold).
      if (relTop < el.clientHeight * (2 / 3)) return false
      const nodeTopContent = el.scrollTop + relTop
      const withoutPad = el.scrollHeight - spacerHRef.current
      const needed = nodeTopContent - 12 + el.clientHeight - withoutPad
      scrollModeRef.current = 'anchor'
      anchoredUserIdRef.current = id
      cancelAnchorAnim()
      applySpacer(needed)
      anchorPad0Ref.current = spacerHRef.current
      anchorContent0Ref.current = withoutPad
      void el.scrollHeight
      const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const target = Math.max(0, nodeTopContent - 12)
      const run = () => {
        const cur = scrollRef.current
        if (!cur || scrollModeRef.current !== 'anchor') return
        const start = cur.scrollTop
        const delta = target - start
        if (reduce || Math.abs(delta) < 2) {
          cur.scrollTop = target
          return
        }
        // Own rAF animation: user wheel/touch can cancel it at the exact current pixel with no
        // browser-smooth-scroll target snap/teleport.
        const duration = Math.min(520, Math.max(240, Math.abs(delta) * 0.5))
        const t0 = performance.now()
        const step = (now: number) => {
          if (scrollModeRef.current !== 'anchor') {
            anchorAnimRef.current = null
            return
          }
          const p = Math.min(1, (now - t0) / duration)
          const eased = 1 - Math.pow(1 - p, 3)
          const value = start + delta * eased
          cur.scrollTop = value
          if (p < 1) anchorAnimRef.current = requestAnimationFrame(step)
          else anchorAnimRef.current = null
        }
        anchorAnimRef.current = requestAnimationFrame(step)
      }
      requestAnimationFrame(run)
      return true
    }
    const chatChanged = activeChatKeyRef.current !== chatKey
    const jumpToLatest = () => {
      const run = () => {
        const node = scrollRef.current
        if (node) node.scrollTop = node.scrollHeight
      }
      // Jump right now (effects run after layout, and rAF is throttled in hidden windows), then
      // refine on the next two frames for late layout (code blocks, KaTeX, images).
      run()
      requestAnimationFrame(() => {
        run()
        requestAnimationFrame(run)
      })
    }
    // Return to the spot the reader left in this chat; with no saved spot (or a vanished message)
    // fall through to the default: open at the latest turn.
    const openChatAtDefault = () => {
      const saved = mode === 'chat' && activeChatId ? getChatScroll(`${surfaceId}:${activeChatId}`) : null
      if (saved && restoreChatAnchor(saved)) return
      jumpToLatest()
    }
    if (chatChanged) {
      activeChatKeyRef.current = chatKey
      // New-chat promotion ('new' → real chat id) happens right after send while the same turn is
      // already anchored. Treat it as the same chat: do not reset the runway or re-anchor (that
      // would jump the scroll back if the user already started scrolling).
      if (isStreaming && lastUser && lastUser.id === lastUserIdRef.current) {
        loadedChatRef.current = chatKey
        openScrollPendingRef.current = null
        return
      }
      loadedChatRef.current = null
      anchoredUserIdRef.current = null
      scrollModeRef.current = null
      cancelAnchorAnim()
      cancelScrollRestore()
      applySpacer(100)
      lastUserIdRef.current = lastUser?.id ?? null
      // Every chat opens at its latest turn (or at the spot it was left): jump to the end now if
      // the messages are already in memory, otherwise when they finish loading (openChat clears
      // messages first and fills them asynchronously, so the chat-switch effect usually runs with
      // an empty list).
      openScrollPendingRef.current = chatKey
      if (messages.length > 0) {
        loadedChatRef.current = chatKey
        openScrollPendingRef.current = null
        openChatAtDefault()
      }
      return
    }
    if (openScrollPendingRef.current === chatKey && messages.length > 0) {
      openScrollPendingRef.current = null
      loadedChatRef.current = chatKey
      lastUserIdRef.current = lastUser?.id ?? null
      openChatAtDefault()
      return
    }
    if (lastUser && lastUser.id !== lastUserIdRef.current) {
      lastUserIdRef.current = lastUser.id
      if (isStreaming) {
        loadedChatRef.current = chatKey
        const anchored = anchorUser(lastUser.id)
        if (anchored) return
        // Above lower third: do not scroll. If a previous anchor runway is still open, fall through
        // so the new message's height also consumes that runway (all chat content is excluded).
        if (scrollModeRef.current !== 'anchor') {
          scrollModeRef.current = null
          anchoredUserIdRef.current = null
        }
      }
    }

    absorbAnchorRunway()
  }, [messages, isStreaming, isCompressing, activeChatId, mode])

  // Flush the last-seen time of the chat being left (also on unmount).
  useEffect(() => {
    const id = mode === 'chat' ? activeChatId : null
    return () => {
      const w = lastWatchRef.current
      if (id && w.id === id && w.at > 0) writeChatSeen(id, w.at)
    }
  }, [activeChatId, mode])

  // "New since you left": computed once per open, above the first message newer than last visit.
  useEffect(() => {
    if (mode !== 'chat' || !activeChatId) {
      dividerForChatRef.current = null
      setNewSinceIndex(-1)
      return
    }
    if (messages.length === 0) return
    if (dividerForChatRef.current === activeChatId) return
    dividerForChatRef.current = activeChatId
    const lastSeen = readChatSeen(activeChatId)
    const key = chatSessionKey(useChatStore.getState())
    const unread = key === activeChatId ? !!useChatStore.getState().sessions[key]?.unread : false
    setNewSinceIndex(findNewSinceIndex(messages, lastSeen, unread))
  }, [activeChatId, mode, messages])

  // Reset the scroll stickiness per chat.
  useEffect(() => {
    stickRef.current = true
    setScrolledUp(false)
    setNewBelowCount(0)
    setNewReplyStreaming(false)
    setPromptAboveViewport(false)
    activePromptIdxRef.current = 0
    setActivePromptIdx(0)
    setSearchOpen(false)
    setSearchQuery('')
    seenRef.current = null
    lastSeenWriteRef.current = 0
    setEditingTitle(false)
    setAttachments([])
    setAttachmentNote(null)
    setPreviewAttachment(null)
    setInput('')
    // Short chats may never fire a scroll event: seed "watching at the bottom" after the
    // divider has read the previous value.
    const seedId = mode === 'chat' ? activeChatId : null
    const seed = window.setTimeout(() => {
      if (seedId && stickRef.current && activeChatIdRef.current === seedId) recordWatching()
    }, 1200)
    return () => window.clearTimeout(seed)
  }, [activeChatId, mode, recordWatching])

  const loadPendingMine = useCallback(async () => {
    if (mode === 'temp') {
      setPendingMine([])
      setMemoryReviewQueued(0)
      return
    }
    const chatId = useChatStore.getState().activeChatId
    if (!chatId) {
      setPendingMine([])
      setMemoryReviewQueued(0)
      return
    }
    try {
      const list = await memoryClient.list()
      const mine = list.pending.filter((p) => p.chat_id === chatId)
      setPendingMine(mine)
      setMemoryReviewQueued(list.review.queued ?? 0)
      const sig = `${mine.map((p) => p.id).join(',')}|${list.review.queued ?? 0}`
      if (sig !== memoryPendingSigRef.current) {
        memoryPendingSigRef.current = sig
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('flowr:memory-updated'))
      }
    } catch {
      /* pending chip is best-effort */
    }
  }, [mode])

  // Background memory review finishes shortly after the reply — refresh the chip when it does,
  // and keep polling while the review queue is still working so pending items never appear late.
  useEffect(() => {
    if (mode === 'temp') {
      setPendingMine([])
      setMemoryReviewQueued(0)
      return
    }
    if (isStreaming) return
    void loadPendingMine()
    const timers = memoryReviewQueued > 0 ? [] : [2000, 6000].map((ms) => window.setTimeout(() => void loadPendingMine(), ms))
    const interval =
      memoryReviewQueued > 0 ? window.setInterval(() => void loadPendingMine(), 2000) : undefined
    return () => {
      timers.forEach((t) => window.clearTimeout(t))
      if (interval !== undefined) window.clearInterval(interval)
    }
  }, [activeChatId, isStreaming, mode, messages.length, loadPendingMine, memoryReviewQueued])

  const activeConv = conversations.find((c) => c.id === activeChatId) ?? null
  const activeProjectRoot = mode === 'chat' ? (activeConv?.project_root ?? null) : draftProjectRoot
  const activeProjectName = mode === 'chat'
    ? (activeConv?.project_root ? (projectNameFor(activeConv.project_root, activeConv.project_name) ?? 'Project') : null)
    : (draftProjectRoot ? (projectNameFor(draftProjectRoot, draftProjectName) ?? 'Project') : null)
  const codeTurnCount = messages.filter((m) => m.role === 'user' && !m.hidden).length
  const codeStepCount = messages.reduce((n, m) => n + (m.tools?.length ?? 0), 0)
  const codeConversations = useMemo(() => conversations.filter((c) => c.session_mode === 'code'), [conversations])
  const codeSessionCount = codeConversations.length
  const codeProjectCount = new Set(codeConversations.map((c) => c.project_root).filter(Boolean)).size
  const lastCodeConversation = useMemo(() => {
    if (!codeConversations.length) return null
    return [...codeConversations].sort(
      (a, b) => (Date.parse(b.updated || b.created || '') || 0) - (Date.parse(a.updated || a.created || '') || 0),
    )[0]
  }, [codeConversations])

  // Real activity: read Code transcripts once when the empty Code landing is shown, count turns per
  // day from each turn's own timestamp. Falls back to session update dates while loading / on error.
  useEffect(() => {
    if (!isCodeSurface || mode !== 'new') return
    if (codeConversations.length === 0) {
      setActivityDays(new Map())
      return
    }
    let cancelled = false
    const cutoff = Date.now() - 180 * 24 * 60 * 60 * 1000
    const recent = codeConversations.filter((c) => {
      const t = Date.parse(c.updated || c.created || '')
      return !Number.isFinite(t) || t >= cutoff
    })
    void Promise.all(
      recent.map(async (c) => {
        try {
          const full = await vaultClient.getChat(c.id)
          return { body: full.body, updated: full.updated || c.updated, created: full.created || c.created }
        } catch {
          return { updated: c.updated, created: c.created }
        }
      }),
    ).then((chats) => {
      if (!cancelled) setActivityDays(countChatTurnsByDay(chats))
    })
    return () => {
      cancelled = true
    }
  }, [isCodeSurface, mode, codeConversations])

  const codeActivity = useMemo(
    () => (activityDays ? buildActivityCalendar(activityDays) : buildCodeActivity(codeConversations)),
    [activityDays, codeConversations],
  )
  const branchedFrom = activeConv?.branched_from ?? null
  const [editingId, setEditingId] = useState<string | null>(null)
  const startEdit = useCallback((id: string) => setEditingId(id), [])
  const endEdit = useCallback(() => setEditingId(null), [])
  useEffect(() => {
    setEditingId(null)
  }, [activeChatId])
  const title = mode === 'temp' ? 'Temporary Chat' : (activeConv?.title ?? 'New Chat')
  const canEditTitle = mode === 'chat' && !!activeConv
  const validation = useMemo(() => validateAttachments(attachments, capability), [attachments, capability])
  const attachmentStates = validation.states
  const activePrompt = promptList.length
    ? promptList[Math.max(0, Math.min(promptList.length - 1, activePromptIdx))]
    : null
  const unreadLabel =
    newBelowCount > 1 ? `${newBelowCount} new messages` : newBelowCount === 1 ? '1 new message' : newReplyStreaming ? 'New reply' : null
  const stickyPromptText = activePrompt ? activePrompt.text.replace(/\s+/g, ' ') : ''
  // Sticky prompt is one line with a capped width: fade the right edge only when the text overflows.
  useEffect(() => {
    const el = stickyPromptTextRef.current
    if (!el) return
    const apply = () => {
      const overflow = el.scrollWidth > el.clientWidth + 1
      const mask = overflow ? 'linear-gradient(to right, black calc(100% - 26px), transparent 100%)' : ''
      el.style.maskImage = mask
      el.style.webkitMaskImage = mask
    }
    apply()
    const raf = requestAnimationFrame(apply)
    return () => cancelAnimationFrame(raf)
  }, [stickyPromptText, promptAboveViewport])
  const stickyPromptPill = activePrompt ? (
    <Tooltip content="Jump to this prompt" delay={350} ignoreSuppression className="pointer-events-auto">
      <button
        type="button"
        onClick={() => jumpToPrompt(activePrompt.id)}
        className="pointer-events-auto flex max-w-[min(80%,460px)] items-center gap-2 rounded-b-[10px] border border-t-0 border-[var(--bone-12)] bg-[var(--surface-nested)] px-3 py-1.5 text-[12.5px] leading-none text-[var(--bone-90)] transition-colors hover:text-[var(--bone-100)]"
      >
        <span ref={stickyPromptTextRef} className="min-w-0 overflow-hidden whitespace-nowrap">
          {stickyPromptText}
        </span>
        <ArrowUp className="h-3.5 w-3.5 shrink-0 text-[var(--bone-100)] opacity-60" strokeWidth={2} />
      </button>
    </Tooltip>
  ) : null
  const searchArrowBtn =
    'flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-100)] opacity-60 transition-[opacity,background-color] hover:bg-[var(--hover-bg)] hover:opacity-100 disabled:opacity-35 disabled:hover:bg-transparent'
  const searchBar = searchOpen ? (
    <div className="flex min-w-0 flex-1 items-center gap-1.5">
      <div className="flex h-8 min-w-0 max-w-[420px] flex-1 items-center gap-1 rounded-[8px] border border-[var(--bone-12)] bg-[var(--surface-nested)] pl-2.5 pr-1">
        <Search className="h-3.5 w-3.5 shrink-0 text-[var(--bone-100)] opacity-60" strokeWidth={2} />
        <input
          ref={searchInputRef}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (e.shiftKey) searchPrev()
              else searchNext()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              closeSearch()
            }
          }}
          placeholder="Search in chat"
          aria-label="Search in chat"
          className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]"
        />
        <span className="shrink-0 whitespace-nowrap px-1 text-[12px] tabular-nums text-[var(--bone-60)]">
          {searchQuery.trim() ? (searchCount > 0 ? `${searchCurrent + 1}/${searchCount}` : 'No matches') : ''}
        </span>
        <button
          type="button"
          aria-label="Previous match"
          title="Previous match (Shift+Enter)"
          disabled={searchCount === 0}
          onClick={searchPrev}
          className={searchArrowBtn}
        >
          <ChevronUp className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
        <button
          type="button"
          aria-label="Next match"
          title="Next match (Enter)"
          disabled={searchCount === 0}
          onClick={searchNext}
          className={searchArrowBtn}
        >
          <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>
      <button
        type="button"
        aria-label="Close search"
        title="Close search (Esc)"
        onClick={closeSearch}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
      >
        <X className="h-4 w-4" strokeWidth={2} />
      </button>
    </div>
  ) : null
  const attachmentIssue = attachments.length ? validation.reason : null
  const isBusy = isStreaming || isCompressing
  const splitViewActive = useStore((s) => s.splitViewActive)
  const splitViewLeftId = useStore((s) => s.splitViewLeftId)
  const splitViewRightId = useStore((s) => s.splitViewRightId)
  const sidebarTab = useStore((s) => s.sidebarTab)
  const splitActiveColumn = useStore((s) => s.splitActiveColumn)
  /** The sidebar is listing chats or Code sessions (= history) → don't show a second history button. */
  const sidebarHistoryContext = splitViewActive
    ? (splitActiveColumn === 'right' ? splitViewRightId : splitViewLeftId)
    : sidebarTab
  const sidebarShowsChats = sidebarHistoryContext === 'chat' || sidebarHistoryContext === 'code'
  useEffect(() => {
    if (sidebarShowsChats) setHistoryOpen(false)
  }, [sidebarShowsChats])
  /** Chat has no inner header bar: the header floats over the thread as a transparent gradient in both modes. */
  const floatingHeader = true
  // Header buttons align with the sidebar Home/Chat slider line and the note's 40px page inset
  // (measured, not hard-coded, so it holds on web and desktop header heights).
  const chatRootRef = useRef<HTMLDivElement>(null)
  const [sliderCenter, setSliderCenter] = useState<number | null>(null)
  useEffect(() => {
    let raf = 0
    const timers: ReturnType<typeof setTimeout>[] = []
    const measure = () => {
      const root = chatRootRef.current
      const slider = document.querySelector<HTMLElement>('[data-sidebar-slider]')
      if (!root || !slider) return
      const sr = slider.getBoundingClientRect()
      if (sr.width === 0 || sr.height === 0) return
      const cy = Math.round(sr.top + sr.height / 2 - root.getBoundingClientRect().top)
      setSliderCenter((prev) => (prev === cy ? prev : cy))
    }
    const schedule = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(measure)
    }
    schedule()
    timers.push(setTimeout(schedule, 150), setTimeout(schedule, 500), setTimeout(schedule, 1200))
    const ro = new ResizeObserver(schedule)
    if (chatRootRef.current) ro.observe(chatRootRef.current)
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(raf)
      timers.forEach(clearTimeout)
      ro.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [])
  // Split: no slider alignment, always 12px from the column top (pad 0 + (56-32)/2) so it matches
  // the 12px side inset. Fullscreen: centred on the sidebar Home/Chat slider (fallback centre 53).
  const headerPad = splitViewActive ? 0 : Math.max(0, (sliderCenter ?? 53) - 28)
  const headerRowH = 56
  const headerFadeLen = 32
  // Solid part ends a bit past the row centre so the fade starts under the buttons.
  const headerSolidH = headerPad + 40
  const headerFadePct = Math.round((headerSolidH / (headerSolidH + headerFadeLen)) * 100)
  const attachmentTokens = attachments.reduce(
    (n, a) => n + (a.kind === 'image' ? IMAGE_TOKEN_ESTIMATE : 0) + Math.ceil((a.chars ?? 0) / 4),
    0,
  )
  const estimate = estimateHistoryTokens(messages) + attachmentTokens
  const empty = messages.length === 0

  const pickStarter = useCallback(
    (prompt: string) => {
      setInput(prompt)
      if (notice) clearNotice()
      setComposerFocus((v) => v + 1)
    },
    [notice, clearNotice],
  )

  const resizeTextarea = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(200, Math.max(24, el.scrollHeight))}px`
  }, [])
  useEffect(resizeTextarea, [input, resizeTextarea])

  const onFiles = async (files: FileList | File[] | null) => {
    const list = Array.from(files ?? [])
    if (!list.length) return
    if (mode === 'temp' && list.length) setAttachmentNote(null)
    const room = MAX_ATTACHMENTS - attachments.length
    if (room <= 0) {
      setAttachmentNote(`Max ${MAX_ATTACHMENTS} attachments per message — remove one first.`)
      return
    }
    const accepted = list.slice(0, room)
    if (list.length > accepted.length) {
      setAttachmentNote(`Only ${accepted.length} of ${list.length} files added — max ${MAX_ATTACHMENTS} attachments per message.`)
    }
    const temp = mode === 'temp'
    let seq = 0
    for (const f of accepted) {
      seq += 1
      const fileKind = guessAttachmentKind(f.name, f.type)
      const limitBytes = maxAttachmentBytes(fileKind)
      if (f.size > limitBytes) {
        const id = `err-${Date.now()}-${seq}`
        const label = fileKind === 'pdf' ? 'PDF' : fileKind === 'video' || fileKind === 'audio' ? 'Audio/video' : fileKind === 'image' ? 'Image' : 'File'
        setAttachments((prev) => [
          ...prev,
          {
            id,
            kind: 'other' as const,
            name: f.name || 'file',
            mime: f.type || 'application/octet-stream',
            size: f.size,
            path: '',
            error: `${label} is too large — max ${Math.round(limitBytes / (1024 * 1024))} MB`,
          },
        ].slice(0, MAX_ATTACHMENTS))
        continue
      }
      try {
        const meta = await uploadAttachment(f, temp)
        setAttachments((prev) => {
          if (prev.some((a) => a.id === meta.id)) return prev
          if (prev.length >= MAX_ATTACHMENTS) return prev
          return [...prev, meta]
        })
      } catch (err) {
        const id = `err-${Date.now()}-${seq}`
        setAttachments((prev) => [
          ...prev,
          {
            id,
            kind: 'other' as const,
            name: f.name || 'file',
            mime: f.type || 'application/octet-stream',
            size: f.size,
            path: '',
            error: err instanceof Error ? err.message : String(err),
          },
        ].slice(0, MAX_ATTACHMENTS))
      }
    }
  }

  const onLargePaste = (text: string) => {
    const label = `Pasted text · ${formatCharCount(text.length)} chars.txt`
    const file = new File([text], label, { type: 'text/plain' })
    setAttachmentNote('Large paste added as a text attachment — the message box stays clean.')
    void onFiles([file])
  }

  // Floating Reply button when text is selected inside a message.
  const handleSelection = useCallback(() => {
    window.setTimeout(() => {
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setSelPopup(null)
        return
      }
      const text = sel.toString().replace(/\s+/g, ' ').trim()
      if (!text) {
        setSelPopup(null)
        return
      }
      const range = sel.getRangeAt(0)
      const node = range.commonAncestorContainer
      const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement
      const host = el?.closest('[data-msg-id]') as HTMLElement | null
      if (!host) {
        setSelPopup(null)
        return
      }
      const rect = range.getBoundingClientRect()
      setSelPopup({
        x: Math.min(window.innerWidth - 70, Math.max(70, rect.left + rect.width / 2)),
        y: Math.max(52, rect.top - 8),
        text: text.slice(0, 600),
        messageId: host.dataset.msgId ?? '',
        author: host.dataset.msgRole === 'user' ? 'you' : 'flowr',
      })
    }, 0)
  }, [])

  const submit = async () => {
    if (isBusy) return
    const text = input.trim()
    if (!text && attachments.length === 0) return
    if (!validation.ok) return
    const outgoing = attachments
    setInput('')
    setAttachments([])
    setAttachmentNote(null)
    stickRef.current = true
    await send(text, outgoing.length ? { attachments: outgoing } : undefined)
  }

  const saveTitle = () => {
    setEditingTitle(false)
    if (activeChatId && titleDraft.trim() && titleDraft.trim() !== activeConv?.title) {
      void renameChat(activeChatId, titleDraft.trim())
    }
  }

  const startNewChat = () => {
    setHistoryOpen(false)
    useChatStore.getState().newChat()
  }
  const toggleTempChat = () => {
    setHistoryOpen(false)
    if (mode === 'temp') useChatStore.getState().newChat()
    else startTempChat()
  }
  const shownMessages = useMemo(() => messages.filter((m) => !(m.role === 'user' && m.hidden)), [messages])
  const exportTranscript = () => {
    const lines: string[] = [`# ${title}`, '']
    for (const m of messages) {
      if (m.summary) {
        lines.push('## Summary', '', m.summary.text, '')
        continue
      }
      lines.push(m.role === 'user' ? '## User' : '## Flowr', '', m.content.trim(), '')
      for (const t of m.tools) {
        lines.push(`<!-- tool: ${t.name} ${typeof t.args === 'string' ? t.args : JSON.stringify(t.args ?? {})} → ${t.state === 'error' ? 'error' : 'ok'} -->`)
      }
      if (m.tools.length) lines.push('')
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${title.replace(/[^a-z0-9]+/gi, '_').toLowerCase() || 'chat'}.md`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void submit()
    }
  }

  if (deletedChat) {
    return (
      <div className="flex h-full min-h-0 w-full flex-1 flex-col bg-background">
        <DeletedNotice
          title="This chat was deleted"
          fileName={deletedChat.title}
          actionLabel="Start new chat"
          onAction={() => useChatStore.getState().newChat()}
        />
      </div>
    )
  }

  const composer = (
    // relative z-30: keeps composer popups above the floating chat header strip (z-20).
    <div className="relative z-30 w-full">
    <HealthStrip />
    <Composer
      input={input}
      onInput={(v) => {
        setInput(v)
        if (notice) clearNotice()
      }}
      onKeyDown={onKeyDown}
      onSend={() => void submit()}
      onStop={stop}
      isStreaming={isStreaming}
      isCompressing={isCompressing}
      sendDisabled={isBusy || (!input.trim() && attachments.length === 0) || (attachments.length > 0 && !validation.ok)}
      attachments={attachments}
      attachmentStates={attachmentStates}
      attachmentIssue={attachmentIssue}
      attachmentNote={attachmentNote}
      capability={capability}
      onRemoveAttachment={(id) => {
        setAttachments((prev) => prev.filter((x) => x.id !== id))
        setAttachmentNote(null)
      }}
      onPreviewAttachment={openAttachmentPreview}
      fileInputRef={fileRef}
      onFilesAdded={(files) => void onFiles(files)}
      onLargePaste={onLargePaste}
      usage={lastUsage}
      estimateTokens={estimate}
      window={contextWindow ?? DEFAULT_CONTEXT_WINDOW}
      onCompress={() => void compress()}
      focusSignal={composerFocus}
      underBarLeft={
        isCodeSurface ? (
          <Tooltip content={activeProjectRoot || 'Choose a project folder'} delay={400}>
            <ProjectPickerButton
              name={activeProjectName}
              open={projectMenuOpen}
              buttonRef={projectBtnRef}
              onClick={() => setProjectMenuOpen((o) => !o)}
            />
          </Tooltip>
        ) : undefined
      }
    />
    {notice ? (
      <div className="mx-auto mb-2 w-full max-w-[800px] px-7">
        <div
          role="status"
          className="flex w-full items-center gap-1.5 rounded-[12px] bg-[var(--surface-card)] py-[7px] pl-3 pr-[7px] text-[12.5px] leading-snug shadow-[inset_0_0_0_1px_var(--bone-10)]"
        >
          <AlertCircle
            className={cn('mr-1.5 h-3.5 w-3.5 shrink-0', notice.kind === 'error' ? 'text-danger' : 'text-amber-500')}
            strokeWidth={2}
          />
          <span className="min-w-0 flex-1 pt-px text-[var(--bone-70)]">{notice.text}</span>
          <Tooltip content="Dismiss" delay={400}>
            <button
              type="button"
              aria-label="Dismiss notice"
              onClick={clearNotice}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-[var(--bone-6)] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </Tooltip>
        </div>
      </div>
    ) : null}
    </div>
  )

  return (
    <div
      ref={chatRootRef}
      className="relative flex h-full min-h-0 w-full flex-1 flex-col bg-background"
      onDragOver={(e) => {
        if (!Array.from(e.dataTransfer.types).includes('Files')) return
        e.preventDefault()
        setDragActive(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragActive(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files?.length) return
        e.preventDefault()
        setDragActive(false)
        void onFiles(e.dataTransfer.files)
      }}
    >
      {dragActive ? (
        <div className="pointer-events-none absolute inset-0 z-[60] flex items-center justify-center bg-black/55 p-6">
          <div className="rounded-[14px] border border-dashed border-[var(--bone-30)] bg-[var(--surface-card)] px-5 py-3 text-[13.5px] font-medium text-[var(--bone-90)]">
            Drop files to attach
          </div>
        </div>
      ) : null}
      {/* Header: floating transparent overlay (no inner header bar in either mode). The gradient is
          solid through the row and fades below; buttons sit on the sidebar Home/Chat slider line
          with the note's 40px page inset. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0"
          style={{
            height: headerSolidH + headerFadeLen,
            backgroundImage: `linear-gradient(to bottom, var(--app-background) 0%, var(--app-background) ${headerFadePct}%, transparent 100%)`,
          }}
        />
        <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center">
          {promptAboveViewport && activePrompt ? stickyPromptPill : null}
        </div>
        <div
          className={cn(
            'pointer-events-auto relative flex w-full min-w-0 items-center justify-between gap-3',
            splitViewActive ? 'px-3' : 'px-10',
          )}
          style={{ marginTop: headerPad, height: headerRowH }}
        >
        <div className={cn('relative flex min-w-0 items-center gap-2', searchOpen && 'flex-1')}>
          {searchBar}
          {searchOpen || sidebarShowsChats ? null : (
            <Tooltip content="Chat history" delay={500} ignoreSuppression>
              <button
                type="button"
                ref={historyBtnRef}
                data-chat-history-trigger
                aria-expanded={historyOpen}
                onClick={() => setHistoryOpen((o) => !o)}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:bg-[var(--hover-bg)]',
                  historyOpen
                    ? 'bg-[var(--bone-10)] text-[var(--bone-100)]'
                    : 'text-[var(--bone-90)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
                )}
              >
                <History className="h-4 w-4 shrink-0" strokeWidth={2} />
                History
                <ChevronDown className="h-3 w-3 shrink-0 text-[var(--bone-100)] opacity-60" strokeWidth={2} />
              </button>
            </Tooltip>
          )}
          {historyPopup.mounted ? (
            <ChatHistoryPopup
              popupState={historyPopup.state}
              anchorRef={historyBtnRef}
              onClose={() => setHistoryOpen(false)}
            />
          ) : null}
          {branchedFrom && !searchOpen && !splitViewActive ? (
            <Tooltip content={`Branch of “${branchedFrom.title}” — open the original chat`} delay={400} ignoreSuppression>
              <button
                type="button"
                aria-label="Open parent chat"
                data-branch-chip
                onClick={() => void useChatStore.getState().openChat(branchedFrom.chatId)}
                className="flex h-7 max-w-[190px] shrink-0 items-center gap-1.5 rounded-[6px] bg-[var(--bone-6)] px-2 text-[12px] font-medium text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
              >
                <GitBranch className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                <span className="truncate">branch of {stripHtml(branchedFrom.title)}</span>
              </button>
            </Tooltip>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {empty && !isCodeSurface ? (
            <Tooltip content={mode === 'temp' ? 'Exit temporary chat' : 'Temporary chat'}>
              <button
                type="button"
                aria-label={mode === 'temp' ? 'Exit temporary chat' : 'Temporary chat'}
                aria-pressed={mode === 'temp'}
                onClick={toggleTempChat}
                className="flex h-8 w-8 items-center justify-center rounded-[8px] transition-colors"
                style={
                  mode === 'temp'
                    ? { color: 'var(--brand-blue)', background: 'color-mix(in srgb, var(--brand-blue) 14%, transparent)' }
                    : undefined
                }
              >
                <MessageCircleDashed
                  className={cn('h-4 w-4', mode !== 'temp' && 'text-[var(--bone-100)] opacity-90')}
                  strokeWidth={2}
                />
              </button>
            </Tooltip>
          ) : (
            <>
              {!searchOpen && isLongChat(messages) ? (
                <Tooltip content="Search in chat (Ctrl+F)">
                  <button
                    type="button"
                    aria-label="Search in chat"
                    onClick={openSearch}
                    className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--bone-90)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                  >
                    <Search className="h-4 w-4" strokeWidth={2} />
                  </button>
                </Tooltip>
              ) : null}
              {mode === 'temp' ? (
                <Tooltip content="Clear chat">
                  <button
                    type="button"
                    aria-label="Clear chat"
                    onClick={() => startTempChat()}
                    className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--bone-90)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                  >
                    <Eraser className="h-4 w-4" strokeWidth={2} />
                  </button>
                </Tooltip>
              ) : null}
            </>
          )}
        </div>
        </div>
      </div>

      {/* Thread */}
      <div className="relative flex min-h-0 flex-1">
        <OverlayScrollbar
          thumbOffsetRight={0}
          thumbRightClass="right-0"
          scrollRef={setChatScrollRef}
          className="min-h-0 flex-1"
          scrollClassName="overflow-x-hidden"
          scrollProps={{
            onWheel: (e) => {
              const el = e.currentTarget
              takeOverScroll(el)
            },
            onTouchMove: (e) => {
              const el = e.currentTarget
              takeOverScroll(el)
            },
            onMouseDown: (e) => {
              if (e.target === e.currentTarget) takeOverScroll(e.currentTarget)
            },
            onKeyDown: (e) => {
              if (/^(?:ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/.test(e.key)) takeOverScroll(e.currentTarget)
            },
            onMouseUp: handleSelection,
            onScroll: (e) => {
              const el = e.currentTarget
              // Distance to the end of the scroll content (the bottom runway/spacer is not content).
              const gap = el.scrollHeight - el.scrollTop - el.clientHeight - spacerHRef.current
              const watching = gap < 80
              stickRef.current = watching
              if (watching) markSeen()
              const up = gap > 240
              setScrolledUp((prev) => (prev === up ? prev : up))
              if (selPopup) setSelPopup(null)
              recordChatScroll()
            },
          }}
        >
        {empty ? isCodeSurface ? (
          <div
            className="relative flex min-h-full flex-col justify-start px-7 pb-10"
            style={{ paddingTop: headerPad + headerRowH + 20 }}
          >
            <div className="mx-auto flex w-full max-w-[800px] flex-col">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.08em] text-[var(--bone-45)]">
                    <Code2 className="h-3.5 w-3.5" strokeWidth={2} />
                    flowr / code
                  </div>
                  <h1 className="mt-2.5 font-mono text-[28px] font-medium leading-tight tracking-[-0.035em] text-[var(--bone-100)]">
                    What should this workspace do?
                  </h1>
                  <p className="mt-2 max-w-[560px] text-[13.5px] leading-relaxed text-[var(--bone-50)]">
                    Point Flowr at a project folder, then explore, edit and verify with your local shell.
                  </p>
                </div>
                <ProjectGitBadge root={activeProjectRoot} refreshKey={codeSessionCount} />
              </div>

              <div className="mt-6 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { label: 'Projects', value: codeProjectCount, hint: 'assigned folders' },
                    { label: 'Code sessions', value: codeSessionCount, hint: 'all time' },
                    { label: 'Turns', value: codeTurnCount, hint: 'this session' },
                    { label: 'Tool steps', value: codeStepCount, hint: 'this session' },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-3.5 py-3"
                    >
                      <div className="font-mono text-[10.5px] tracking-[0.10em] text-[var(--bone-45)]">{stat.label}</div>
                      <div className="mt-2 font-mono text-[22px] font-medium leading-none tabular-nums text-[var(--bone-90)]">
                        {stat.value}
                      </div>
                      <div className="mt-1.5 font-mono text-[10.5px] text-[var(--bone-40)]">{stat.hint}</div>
                    </div>
                  ))}
                </div>
                <CodeActivityCard activity={codeActivity} accurate={activityDays !== null} />
              </div>

              {lastCodeConversation ? (() => {
                const updatedMs = Date.parse(lastCodeConversation.updated || lastCodeConversation.created || '')
                const when = Number.isFinite(updatedMs) ? timeAgo(updatedMs) : ''
                const project = lastCodeConversation.project_root
                  ? projectNameFor(lastCodeConversation.project_root, lastCodeConversation.project_name) || 'Project'
                  : 'Unsorted'
                return (
                  <button
                    type="button"
                    onClick={() => void useChatStore.getState().openChat(lastCodeConversation.id)}
                    className="group mt-2.5 flex w-full items-center gap-3 rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--surface-nested)]"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-[var(--bone-6)] text-[var(--bone-100)] opacity-50 transition-opacity group-hover:opacity-90">
                      <History className="h-[15px] w-[15px]" strokeWidth={2} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-mono text-[10.5px] tracking-[0.10em] text-[var(--bone-45)]">
                        Continue last session
                      </span>
                      <span className="mt-0.5 block truncate text-[13px] font-medium leading-snug text-[var(--bone-90)]">
                        {lastCodeConversation.title || 'Untitled session'}
                      </span>
                    </span>
                    <span className="hidden shrink-0 font-mono text-[10px] text-[var(--bone-40)] sm:block">
                      {project}{when ? ` · ${when}` : ''}
                    </span>
                    <ArrowRight
                      className="h-4 w-4 shrink-0 text-[var(--bone-35)] transition-colors group-hover:text-[var(--bone-90)]"
                      strokeWidth={2}
                    />
                  </button>
                )
              })() : null}

              <div className="mt-7">
                <div className="mb-2.5 font-mono text-[11px] tracking-[0.08em] text-[var(--bone-45)]">
                  Start with a task
                </div>
                <CodeStarterSuggestions onPick={pickStarter} />
              </div>
            </div>
          </div>
        ) : (
          <div className="relative flex min-h-full flex-col items-center justify-center px-0 pb-14 pt-6">
            <div className="flex w-full flex-col items-center">
              <div className="flex flex-col items-center px-7 text-center">
                {mode === 'temp' ? (
                  <>
                    <div className="flex items-center justify-center gap-2.5">
                      <MessageCircleDashed className="h-[30px] w-[30px] shrink-0 text-[var(--bone-100)] opacity-60" strokeWidth={1.6} />
                      <h1 className="font-display text-[38px] font-normal leading-tight tracking-tight text-[var(--bone-100)]">
                        Temporary chat
                      </h1>
                    </div>
                    <p className="mt-2.5 max-w-[430px] text-[14px] leading-relaxed text-[var(--bone-60)]">
                      Nothing here is saved to your vault. It disappears when you leave or start a new chat.
                    </p>
                  </>
                ) : (
                  <div className="flex items-center justify-center gap-3">
                    <AIAvatar className="h-8 w-8" />
                    <h1 className="font-display text-[38px] font-normal leading-tight tracking-tight text-[var(--bone-100)]">
                      {greeting()}
                    </h1>
                  </div>
                )}
              </div>
              <div className="mt-7 w-full">{composer}</div>
              <div className="mx-auto -mt-2 w-full max-w-[800px] px-7">
                <StarterSuggestions mode={mode} onPick={pickStarter} />
              </div>
            </div>
          </div>
        ) : (
          <div
            className="mx-auto flex w-full max-w-[740px] flex-col gap-6 px-7 pb-4"
            style={{ paddingTop: headerPad + headerRowH + 24 }}
          >
            <div ref={contentRef} className="flex flex-col gap-6">
              {shownMessages.map((m, i) => (
                <Fragment key={m.id}>
                {i === newSinceIndex ? (
                  <div className="flex items-center gap-3" aria-label="New since you left">
                    <span className="h-px flex-1 bg-[var(--bone-10)]" aria-hidden="true" />
                    <span className="shrink-0 text-[12px] leading-none text-[var(--bone-60)]">New since you left</span>
                    <span className="h-px flex-1 bg-[var(--bone-10)]" aria-hidden="true" />
                  </div>
                ) : null}
                <div
                  data-msg-id={m.id}
                  data-msg-role={m.role}
                >
                  <MessageRow
                    m={m}
                    settings={chatSettings}
                    codeSurface={isCodeSurface}
                    isLast={i === messages.length - 1 && !isStreaming && !isCompressing}
                    isLatest={i === messages.length - 1}
                    agentPreset={effectiveAgentPreset}
                    onPreviewAttachment={openAttachmentPreview}
                    editingId={editingId}
                    onStartEdit={startEdit}
                    onEndEdit={endEdit}
                  />
                </div>
                </Fragment>
              ))}
              {!isStreaming && pendingMine.length > 0 ? (
                <MemoryProposalChip proposals={pendingMine} onChanged={() => void loadPendingMine()} />
              ) : null}
              {isCompressing ? <CompressionPendingCard /> : null}
            </div>
            <div ref={spacerRef} aria-hidden="true" className="shrink-0" style={{ height: 'var(--chat-spacer, 100px)' }} />
          </div>
        )}
        </OverlayScrollbar>
        {!empty ? (
          <PromptRail
            scrollerRef={scrollRef}
            prompts={promptList}
            onJump={jumpToPrompt}
            onActiveChange={handleActivePrompt}
            splitView={splitViewActive}
          />
        ) : null}
        {!empty && !floatingHeader && promptAboveViewport && activePrompt ? (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center">
            {stickyPromptPill}
          </div>
        ) : null}
        {!empty && (scrolledUp || newBelowCount > 0 || newReplyStreaming) ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center">
            {unreadLabel ? (
              <button
                type="button"
                aria-label={unreadLabel}
                onClick={scrollToLatest}
                className="pointer-events-auto flex h-9 items-center gap-2 rounded-full border border-[var(--bone-12)] bg-[var(--surface-nested)] pl-3.5 pr-3 text-[13px] font-medium text-[var(--bone-90)] transition-colors hover:bg-[var(--surface-nested-hover)]"
              >
                {unreadLabel}
                <ArrowDown className="h-4 w-4" strokeWidth={2} />
              </button>
            ) : (
              <Tooltip content="Scroll to bottom" delay={350} ignoreSuppression className="pointer-events-auto">
                <button
                  type="button"
                  aria-label="Scroll to bottom"
                  onClick={scrollToLatest}
                  className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full border border-[var(--bone-12)] bg-[var(--surface-nested)] text-[var(--bone-90)] transition-colors hover:bg-[var(--surface-nested-hover)] hover:text-[var(--bone-100)]"
                >
                  <ArrowDown className="h-4 w-4" strokeWidth={2} />
                </button>
              </Tooltip>
            )}
          </div>
        ) : null}
      </div>

      {/* Composer — on the empty landing it sits inside the centered hero above; Code docks it to the bottom */}
      {!empty && isCodeSurface ? (
        <div className="relative z-10 mx-auto flex w-full max-w-[800px] items-center justify-end gap-3 px-7 pb-1.5 text-[11.5px] text-[var(--bone-40)]">
          <span className="shrink-0 font-mono tabular-nums">{codeTurnCount} turns · {codeStepCount} steps</span>
        </div>
      ) : null}
      {!empty || isCodeSurface ? composer : null}
      <ProjectPickerMenu
        open={projectMenuOpen && isCodeSurface}
        anchorRef={projectBtnRef}
        currentRoot={activeProjectRoot}
        onClose={() => setProjectMenuOpen(false)}
        onApply={(p) => {
          void setActiveProject(p)
          setProjectMenuOpen(false)
        }}
        onOpenAssign={() => setProjectPickerOpen(true)}
      />
      <ProjectPickerModal
        open={projectPickerOpen && isCodeSurface}
        currentRoot={activeProjectRoot}
        currentName={activeProjectName}
        onClose={() => setProjectPickerOpen(false)}
        onApply={(p) => {
          void setActiveProject(p)
        }}
      />
      {previewAttachment ? (
        <AttachmentViewerModal att={previewAttachment} onClose={() => setPreviewAttachment(null)} />
      ) : null}
      {selPopup ? (
        <div
          className="fixed z-[80] -translate-x-1/2 -translate-y-full rounded-[8px] border border-[var(--bone-12)] bg-[var(--color-panel)] p-0.5 shadow-[0_6px_16px_rgba(0,0,0,0.3)]"
          style={{ left: selPopup.x, top: selPopup.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            onClick={() => {
              setReplyTo({ messageId: selPopup.messageId, author: selPopup.author, text: selPopup.text })
              window.getSelection()?.removeAllRanges()
              setSelPopup(null)
            }}
            className="flex items-center gap-1.5 rounded-[6px] px-1.5 py-[2px] text-[13px] font-medium text-[var(--bone-90)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
          >
            <Reply className="h-3 w-3" strokeWidth={2} />
            Reply
          </button>
        </div>
      ) : null}
    </div>
  )
}
