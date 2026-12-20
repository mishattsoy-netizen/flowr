'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  Download,
  Eraser,
  MessageCircleDashed,
  Minimize2,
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
import { DeleteConfirmCard, parseDeleteConfirmation } from './DeleteConfirmCard'
import { Composer } from './Composer'
import { ChatMarkdown } from './ChatMarkdown'

const MAX_ATTACHMENT_CHARS = 20_000
const MAX_ATTACHMENTS = 5

function greeting(): string {
  const h = new Date().getHours()
  if (h >= 5 && h < 12) return 'Morning'
  if (h >= 12 && h < 17) return 'Afternoon'
  return 'Evening'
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
    <div className="w-fit max-w-full rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-3.5 py-3">
      <div className="mb-2.5 flex items-center gap-1.5 text-[12.5px] font-medium tracking-wide text-[var(--bone-100)]">
        <Minimize2 className="h-3.5 w-3.5 text-[var(--brand-blue)]" strokeWidth={2} />
        Context compressed
      </div>
      <div className="flex items-center gap-4 text-[11.5px]">
        <div className="flex flex-col gap-0.5">
          <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--bone-40)]">Before</span>
          <span className="font-medium tabular-nums text-[var(--bone-85)]">{tok(beforeTokens)} tokens</span>
          <span className="text-[var(--bone-50)]">{beforeMsgs} messages</span>
        </div>
        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
        <div className="flex flex-col gap-0.5">
          <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--bone-40)]">After</span>
          <span className="font-medium tabular-nums text-[var(--bone-85)]">{tok(afterTokens)} tokens</span>
          <span className="text-[var(--bone-50)]">{afterMsgs !== undefined ? `${afterMsgs} messages` : 'summarised'}</span>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--bone-50)] transition-colors hover:text-[var(--bone-90)]"
      >
        {open ? 'Hide summary' : 'Show summary'}
        <ChevronDown className={cn('h-3 w-3 transition-transform duration-200', open && 'rotate-180')} strokeWidth={2} />
      </button>
      {open ? (
        <div className="mt-2 rounded-[8px] bg-[var(--surface-nested)] px-3 py-2.5">
          <ChatMarkdown text={summary.text} />
        </div>
      ) : null}
    </div>
  )
}

function CompressOverlay() {
  return (
    <div className="pointer-events-auto fixed inset-0 z-[70] flex items-center justify-center bg-black/45">
      <div className="flex flex-col items-center gap-3 rounded-[var(--radius-regular)] border border-[var(--bone-12)] bg-[var(--color-panel)] px-7 py-6 shadow-[0_12px_40px_rgba(0,0,0,0.45)]">
        <div className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--brand-blue)] [animation-delay:-0.3s]" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--brand-blue)] [animation-delay:-0.15s]" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--brand-blue)]" />
        </div>
        <div className="text-center">
          <div className="text-[13.5px] font-medium tracking-wide text-[var(--bone-100)]">Compressing conversation</div>
          <div className="mt-0.5 text-[11.5px] text-[var(--bone-55)]">Summarising older rounds — this can take a moment.</div>
        </div>
      </div>
    </div>
  )
}

function MessageRow({ m, settings, isLast }: { m: UiMessage; settings: ChatDisplaySettings; isLast: boolean }) {
  if (m.summary) return <SummaryChip summary={m.summary} compression={m.compression} />
  if (m.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%] whitespace-pre-wrap break-words rounded-[16px] bg-[var(--surface-nested)] px-3.5 py-2.5 text-[14px] leading-[1.55] text-[var(--bone-100)]">
          {m.content}
        </div>
      </div>
    )
  }
  const hasSteps = !!m.reasoning || m.tools.length > 0
  const hideProcess = !m.streaming && settings.processAfter === 'hide'
  const showSteps = hasSteps && !hideProcess
  const showStatus = !showSteps && !!m.streaming && !!m.status && !m.content
  let deleteItems: ReturnType<typeof parseDeleteConfirmation> = []
  for (let i = m.tools.length - 1; i >= 0; i--) {
    if (m.tools[i].name === 'delete_vault_items') {
      const found = parseDeleteConfirmation(m.tools[i].detail)
      if (found.length) {
        deleteItems = found
        break
      }
    }
  }
  return (
    <div className="flex flex-col gap-2">
      {m.contextCompressed ? (
        <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--bone-60)]">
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
          durationMs={m.durationMs}
        />
      ) : null}
      {showStatus ? (
        <div className="flex items-center py-0.5">
          <StatusLine
            label={m.status as string}
            progress={!!m.statusProgress}
            pct={m.progressPct ?? null}
            startedAt={m.startedAt}
          />
        </div>
      ) : null}
      {isLast && !m.streaming && deleteItems.length > 0 ? <DeleteConfirmCard items={deleteItems} /> : null}
      {m.content ? <ChatMarkdown text={m.content} /> : null}
      {m.error ? (
        <div className="rounded-[10px] border border-danger/25 bg-danger/10 px-3 py-2 text-[13px] leading-relaxed text-danger">
          {m.error}
        </div>
      ) : null}
    </div>
  )
}

export default function ChatPage() {
  const mode = useChatStore((s) => s.mode)
  const activeChatId = useChatStore((s) => s.activeChatId)
  const conversations = useChatStore((s) => s.conversations)
  const messages = useChatStore((s) => s.messages)
  const isStreaming = useChatStore((s) => s.isStreaming)
  const isCompressing = useChatStore((s) => s.isCompressing)
  const notice = useChatStore((s) => s.notice)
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

  const [input, setInput] = useState('')
  const [attachments, setAttachments] = useState<{ id: string; name: string; text: string }[]>([])
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')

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
  }, [messages])

  // Reset the scroll stickiness per chat.
  useEffect(() => {
    stickRef.current = true
    setEditingTitle(false)
    setAttachments([])
  }, [activeChatId, mode])

  const activeConv = conversations.find((c) => c.id === activeChatId) ?? null
  const title = mode === 'temp' ? 'Temporary Chat' : (activeConv?.title ?? 'New Chat')
  const canEditTitle = mode === 'chat' && !!activeConv
  const isBusy = isStreaming || isCompressing
  const estimate = estimateHistoryTokens(messages)
  const empty = messages.length === 0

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

  const composer = (
    <div className="mx-auto w-full max-w-3xl">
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
    />
    {notice ? (
      <div className="-mt-2 flex items-start gap-1.5 px-6 pb-3 text-[12px] leading-relaxed text-danger">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
        <span className="flex-1">{notice.text}</span>
        <button type="button" onClick={clearNotice} className="shrink-0 text-[var(--bone-50)] hover:text-[var(--bone-100)]">
          Dismiss
        </button>
      </div>
    ) : null}
    </div>
  )

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col bg-background">
      {/* Header: title + actions */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 px-6">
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
                className="h-7 w-[260px] rounded-[6px] border border-[var(--brand-blue)] bg-transparent px-2 text-[13px] font-medium tracking-wide text-[var(--bone-100)] outline-none"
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
                className="max-w-[300px] truncate rounded-[6px] px-2 py-1 text-left text-[13px] font-medium tracking-wide text-[var(--bone-100)]"
              >
                {title}
              </button>
            )
          ) : (
            <span className="px-2 text-[13px] font-medium tracking-wide text-[var(--bone-70)]">{title}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {mode === 'temp' && !empty ? (
            <Tooltip content="Clear chat">
              <button
                type="button"
                aria-label="Clear chat"
                onClick={() => startTempChat()}
                className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-60 transition-colors hover:bg-[var(--hover-bg)] hover:opacity-100"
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
                className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--bone-100)] opacity-60 transition-colors hover:bg-[var(--hover-bg)] hover:opacity-100"
              >
                <Download className="h-4 w-4" strokeWidth={2} />
              </button>
            </Tooltip>
          ) : null}
        </div>
      </div>

      {/* Thread */}
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {empty ? (
          <div className="flex h-full flex-col items-center justify-center gap-5 px-6">
            <div className="pointer-events-none absolute left-1/2 top-1/2 h-[300px] w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-100 blur-[100px]" style={{ backgroundColor: mode === 'temp' ? 'color-mix(in srgb, var(--bone-100) 20%, transparent)' : 'color-mix(in srgb, var(--accent) 20%, transparent)', zIndex: 0 }} />
            <div className="relative z-10 flex flex-col items-center text-center">
              {mode === 'temp' ? (
                <>
                  <MessageCircleDashed className="mb-4 h-10 w-10 text-[var(--bone-40)]" strokeWidth={1.5} />
                  <h1 className="mb-1 font-display text-[32px] font-normal leading-tight tracking-tight text-[var(--bone-100)]">
                    {greeting()}
                  </h1>
                  <p className="text-[13px] leading-relaxed text-[var(--bone-60)]">
                    This chat is temporary. It disappears when you leave or start a new chat.
                  </p>
                </>
              ) : (
                <>
                  <AIAvatar className="mb-4 h-10 w-10 opacity-100" />
                  <h1 className="font-display text-[32px] font-normal leading-tight tracking-tight text-[var(--bone-100)]">
                    {greeting()}
                  </h1>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-6 pb-4 pt-2">
            {messages.map((m, i) => (
              <MessageRow
                key={m.id}
                m={m}
                settings={chatSettings}
                isLast={i === messages.length - 1 && !isStreaming && !isCompressing}
              />
            ))}
            <div className="h-1" />
          </div>
        )}
      </div>

      {/* Composer */}
      {composer}
      {isCompressing ? <CompressOverlay /> : null}
    </div>
  )
}
