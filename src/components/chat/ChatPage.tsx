'use client'

import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronRight,
  Copy,
  Download,
  Eraser,
  FileSearch,
  History,
  Lightbulb,
  ListTodo,
  MessageCircle,
  MessageCircleDashed,
  Minimize2,
  PenLine,
  Play,
  Reply,
  Square,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Tooltip } from '@/components/layout/Tooltip'
import { AIAvatar } from '@/components/assistant/components/AIAvatar'
import {
  useChatStore,
  estimateHistoryTokens,
  type ChatDisplaySettings,
  type UiMessage,
  type UiSummary,
} from '@/data/chatStore'
import { DEFAULT_CONTEXT_WINDOW, formatTokens } from '@/lib/chat/meter'
import { StepsBlock, StatusLine } from './StepsBlock'
import { DeleteConfirmCard, parseDeletePayload } from './DeleteConfirmCard'
import { QuestionnaireCard } from './QuestionnaireCard'
import { ToolCardSummary } from './ToolCardSummary'
import { latestQuestionnaire, isDeleteRequestTool } from '@/lib/chat/toolCards'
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
import { MemoryProposalChip } from './MemoryProposalChip'
import { memoryClient } from '@/data/memoryClient'
import type { MemoryProposal } from '@/lib/memory/types'

const MAX_ATTACHMENT_CHARS = 20_000
const MAX_ATTACHMENTS = 5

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
            className="inline-flex items-center gap-3 rounded-[10px] px-3 py-2 text-left text-[14px] font-normal tracking-wide text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
          >
            <Icon className="h-[17px] w-[17px] shrink-0 opacity-75" strokeWidth={1.8} />
            <span>{s.label}</span>
          </button>
        )
      })}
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
        <ArrowRight className="h-4 w-4 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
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

function MessageActions({ message }: { message: UiMessage }) {
  const setReplyTo = useChatStore((s) => s.setReplyTo)
  const [copied, setCopied] = useState(false)
  const [vote, setVote] = useState<'up' | 'down' | null>(null)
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
    'flex h-8 w-7 items-center justify-center rounded-[8px] text-[var(--bone-35)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]'
  return (
    <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover:opacity-100">
      <button type="button" aria-label="Copy message" title="Copy" className={btn} onClick={() => void copy()}>
        {copied ? (
          <Check className="h-4 w-4 text-[var(--brand-blue)]" strokeWidth={2} />
        ) : (
          <Copy className="h-4 w-4" strokeWidth={2} />
        )}
      </button>
      <button
        type="button"
        aria-label="Reply to message"
        title="Reply"
        className={btn}
        onClick={() => setReplyTo({ messageId: message.id, author: 'flowr', text: message.content })}
      >
        <Reply className="h-4 w-4" strokeWidth={2} />
      </button>
      <button
        type="button"
        aria-label="Good response"
        title="Good response"
        aria-pressed={vote === 'up'}
        className={cn(btn, vote === 'up' && 'text-[var(--brand-blue)] hover:text-[var(--brand-blue)]')}
        onClick={() => setVote((v) => (v === 'up' ? null : 'up'))}
      >
        <ThumbsUp className="h-4 w-4" strokeWidth={2} />
      </button>
      <button
        type="button"
        aria-label="Bad response"
        title="Bad response"
        aria-pressed={vote === 'down'}
        className={cn(btn, vote === 'down' && 'text-[var(--brand-blue)] hover:text-[var(--brand-blue)]')}
        onClick={() => setVote((v) => (v === 'down' ? null : 'down'))}
      >
        <ThumbsDown className="h-4 w-4" strokeWidth={2} />
      </button>
    </div>
  )
}

/** Compact history chip for a past error or interrupted reply (same system as Questions answered / Stopped by you). */
function HistoryNoticeChip({ icon, label, title }: { icon: ReactNode; label: string; title?: string }) {
  return (
    <div className="chip-compact w-fit pr-2.5" title={title}>
      <span className="chip-compact-icon">{icon}</span>
      <span className="chip-compact-label">{label}</span>
    </div>
  )
}

// Memoized so selecting text (which updates ChatPage state) doesn't re-render message DOM and
// collapse the browser selection before the user can click Reply.
const MessageRow = memo(function MessageRow({
  m,
  settings,
  isLast,
  isLatest,
  agentPreset,
}: {
  m: UiMessage
  settings: ChatDisplaySettings
  /** Latest settled reply (delete confirmation + capability switch cards). */
  isLast: boolean
  /** Latest message of any kind — approval cards must render while the reply is still streaming. */
  isLatest: boolean
  agentPreset: AgentPresetId
}) {
  if (m.summary) return <SummaryChip summary={m.summary} compression={m.compression} />
  if (m.role === 'user') {
    return (
      <div className="group flex justify-end">
        <div className="max-w-[82%] whitespace-pre-wrap break-words rounded-[18px] bg-[var(--surface-nested)] px-4 py-3 text-[15px] leading-[1.55] text-[var(--bone-100)]">
          {m.quote ? (
            <div className="mb-1.5 flex items-start gap-1.5 whitespace-normal border-l-2 border-[var(--bone-15)] pl-2 text-[13px] leading-snug text-[var(--bone-60)]">
              <span className="shrink-0 font-medium">{m.quote.author === 'you' ? 'You' : 'Flowr'}:</span>
              <span className="line-clamp-2">“{m.quote.text}”</span>
            </div>
          ) : null}
          {m.content}
        </div>
      </div>
    )
  }
  const hasSteps = !!m.reasoning || m.tools.length > 0
  const hideProcess = !m.streaming && settings.processAfter === 'hide'
  const showSteps = hasSteps && !hideProcess
  const showStatus = !showSteps && !!m.streaming && (!!m.status || !!m.narration) && !m.content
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
  const resolvedCardIds = new Set((m.toolCards ?? []).map((c) => c.id))
  const pendingDelete = deletePayload && !resolvedCardIds.has(deletePayload.id) ? deletePayload : null
  const pendingQuestionnaire = questionnaire && !resolvedCardIds.has(questionnaire.id) ? questionnaire : null
  return (
    <div className="group flex flex-col gap-2">
      {m.contextCompressed ? (
        <div className="flex items-center gap-1.5 text-[12.5px] text-[var(--bone-60)]">
          <Minimize2 className="h-3 w-3" strokeWidth={2} />
          Context compressed · {formatTokens(m.contextCompressed.tokensBefore)} → {formatTokens(m.contextCompressed.tokensAfter)}
        </div>
      ) : null}
      {showSteps ? (
        <StepsBlock
          reasoning={settings.showThinking ? m.reasoning : undefined}
          tools={m.tools}
          streaming={!!m.streaming}
          status={m.status}
          progress={!!m.statusProgress}
          progressPct={m.progressPct ?? null}
          startedAt={m.startedAt}
          statusStartedAt={m.statusStartedAt}
          durationMs={m.durationMs}
          narration={m.narration}
          narrationKey={m.narrationKey}
          narrationLive={m.narrationLive}
        />
      ) : null}
      {m.workers && m.workers.length > 0 ? <TeamPanel workers={m.workers} /> : null}
      {showStatus ? (
        <div className="flex items-center py-0.5">
          <StatusLine
            label={m.status ?? 'Thinking…'}
            progress={!!m.statusProgress && !m.narration}
            pct={m.progressPct ?? null}
            startedAt={m.startedAt}
            statusStartedAt={m.statusStartedAt}
            narration={m.narration}
            narrationKey={m.narrationKey}
            narrationLive={m.narrationLive}
          />
        </div>
      ) : null}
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
      {m.content ? <ChatMarkdown text={m.content} streaming={!!m.streaming || !!m.stopped} /> : null}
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
      {!m.streaming && m.content ? <MessageActions message={m} /> : null}
    </div>
  )
})

export default function ChatPage() {
  const mode = useChatStore((s) => s.mode)
  const activeChatId = useChatStore((s) => s.activeChatId)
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
  const [attachments, setAttachments] = useState<{ id: string; name: string; text: string }[]>([])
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
  const stickRef = useRef(true)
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

  // Auto-scroll while streaming unless the user scrolled away from the bottom.
  useEffect(() => {
    const el = scrollRef.current
    if (el && stickRef.current) el.scrollTop = el.scrollHeight
  }, [messages, isCompressing])

  // Reset the scroll stickiness per chat.
  useEffect(() => {
    stickRef.current = true
    setEditingTitle(false)
    setAttachments([])
    setInput('')
  }, [activeChatId, mode])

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
  const title = mode === 'temp' ? 'Temporary Chat' : (activeConv?.title ?? 'New Chat')
  const canEditTitle = mode === 'chat' && !!activeConv
  const isBusy = isStreaming || isCompressing
  const estimate = estimateHistoryTokens(messages)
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

  const onFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    const next: { id: string; name: string; text: string }[] = []
    for (const f of Array.from(files).slice(0, MAX_ATTACHMENTS - attachments.length)) {
      try {
        const raw = await f.text()
        next.push({ id: `${f.name}-${Date.now()}-${next.length}`, name: f.name, text: raw.slice(0, MAX_ATTACHMENT_CHARS) })
      } catch {
        // skip unreadable file
      }
    }
    setAttachments((prev) => [...prev, ...next].slice(0, MAX_ATTACHMENTS))
    if (fileRef.current) fileRef.current.value = ''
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
    let prompt = text
    if (attachments.length > 0) {
      const blocks = attachments.map((a) => `[Attached file: ${a.name}]\n${a.text}`)
      prompt = [text, ...blocks].filter(Boolean).join('\n\n')
    }
    setInput('')
    setAttachments([])
    stickRef.current = true
    await send(prompt)
  }

  const saveTitle = () => {
    setEditingTitle(false)
    if (activeChatId && titleDraft.trim() && titleDraft.trim() !== activeConv?.title) {
      void renameChat(activeChatId, titleDraft.trim())
    }
  }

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
    <div className="w-full">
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
      sendDisabled={isBusy || (!input.trim() && attachments.length === 0)}
      attachments={attachments}
      onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((x) => x.id !== id))}
      fileInputRef={fileRef}
      onFilesAdded={(files) => void onFiles(files)}
      usage={lastUsage}
      estimateTokens={estimate}
      window={contextWindow ?? DEFAULT_CONTEXT_WINDOW}
      onCompress={() => void compress()}
      focusSignal={composerFocus}
    />
    {notice ? (
      <div className={cn('-mt-2 flex items-start gap-1.5 px-7 pb-3 text-[13px] leading-relaxed', notice.kind === 'error' ? 'text-danger' : 'text-[var(--bone-70)]')}>
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
        <span className="flex-1">{notice.text}</span>
        <button type="button" onClick={clearNotice} className="shrink-0 text-[var(--bone-60)] hover:text-[var(--bone-100)]">
          Dismiss
        </button>
      </div>
    ) : null}
    </div>
  )

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col bg-background">
      {/* Header: title + actions (hidden on the empty landing screen) */}
      {!empty ? (
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 px-7">
        <div className="flex min-w-0 items-center gap-2">
          {canEditTitle ? (
            editingTitle ? (
              <input
                ref={titleInputRef}
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={saveTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveTitle()
                  if (e.key === 'Escape') setEditingTitle(false)
                }}
                className="h-8 w-[260px] rounded-[6px] border border-[var(--brand-blue)] bg-transparent px-2 text-[14px] font-medium tracking-wide text-[var(--bone-100)] outline-none"
              />
            ) : (
              <button
                type="button"
                onDoubleClick={() => {
                  if (!activeConv) return
                  setTitleDraft(activeConv.title)
                  setEditingTitle(true)
                }}
                title="Double-click to rename"
                className="max-w-[300px] truncate rounded-[6px] px-2 py-1 text-left text-[14px] font-medium tracking-wide text-[var(--bone-100)]"
              >
                {title}
              </button>
            )
          ) : (
            <span className="px-2 text-[14px] font-medium tracking-wide text-[var(--bone-70)]">{title}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {mode === 'temp' && !empty ? (
            <Tooltip content="Clear chat">
              <button
                type="button"
                aria-label="Clear chat"
                onClick={() => startTempChat()}
                className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-60 transition-colors hover:bg-[var(--hover-bg)] hover:opacity-100"
              >
                <Eraser className="h-4 w-4" strokeWidth={2} />
              </button>
            </Tooltip>
          ) : null}
          {!empty ? (
            <Tooltip content="Export transcript (.md)">
              <button
                type="button"
                aria-label="Export transcript"
                onClick={exportTranscript}
                className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-60 transition-colors hover:bg-[var(--hover-bg)] hover:opacity-100"
              >
                <Download className="h-4 w-4" strokeWidth={2} />
              </button>
            </Tooltip>
          ) : null}
        </div>
      </div>
      ) : null}

      {/* Thread */}
      <div
        ref={scrollRef}
        onMouseUp={handleSelection}
        onScroll={(e) => {
          const el = e.currentTarget
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
          if (selPopup) setSelPopup(null)
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {empty ? (
          <div className="flex min-h-full flex-col items-center justify-center px-0 pb-14 pt-6">
            <div className="flex w-full flex-col items-center">
              <div className="flex flex-col items-center px-7 text-center">
                {mode === 'temp' ? (
                  <>
                    <div className="flex items-center justify-center gap-2.5">
                      <MessageCircleDashed className="h-[30px] w-[30px] shrink-0 text-[var(--bone-45)]" strokeWidth={1.6} />
                      <h1 className="font-display text-[38px] font-normal leading-tight tracking-tight text-[var(--bone-100)]">
                        Temporary chat
                      </h1>
                    </div>
                    <p className="mt-2.5 max-w-[430px] text-[14px] leading-relaxed text-[var(--bone-55)]">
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
          <div className="mx-auto flex w-full max-w-[740px] flex-col gap-6 px-7 pb-4 pt-2">
            {messages.map((m, i) => (
              <div key={m.id} data-msg-id={m.id} data-msg-role={m.role}>
                <MessageRow
                  m={m}
                  settings={chatSettings}
                  isLast={i === messages.length - 1 && !isStreaming && !isCompressing}
                  isLatest={i === messages.length - 1}
                  agentPreset={effectiveAgentPreset}
                />
              </div>
            ))}
            {!isStreaming && pendingMine.length > 0 ? (
              <MemoryProposalChip proposals={pendingMine} onChanged={() => void loadPendingMine()} />
            ) : null}
            {isCompressing ? <CompressionPendingCard /> : null}
            <div className="h-1" />
          </div>
        )}
      </div>

      {/* Composer — on the empty landing it sits inside the centered hero above */}
      {!empty ? composer : null}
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
