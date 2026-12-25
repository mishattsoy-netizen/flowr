import * as fs from 'node:fs'
import * as path from 'node:path'
import type { ApprovalDecision } from './engine'
import type { PlanPhase, PlanState, PlanStep } from './plan'

/**
 * Durable turn journal (Slice 5d.1).
 * Every event of a streaming turn is appended synchronously to
 * `<vault>/.flowr/state/turns/<chatId>.jsonl` so a crash/quit mid-turn can be
 * recovered with partial text, completed tool steps and pending approvals.
 * Removed only after the transcript has been written.
 */

export type JournalEvent =
  | { type: 'start'; at: number; turnId: string; prompt: string; mode?: 'normal' | 'continue' | 'retry'; model?: string }
  | { type: 'user'; at: number; content: string }
  | { type: 'status'; at: number; label: string }
  | { type: 'text'; at: number; delta: string }
  | { type: 'narration'; at: number; text: string }
  | { type: 'thinking'; at: number; delta: string }
  | { type: 'tool_call'; at: number; id: string; name: string; args: unknown }
  | { type: 'tool_result'; at: number; id: string; name: string; ok: boolean; summary: string; detail?: string }
  | { type: 'plan'; at: number; steps?: PlanStep[]; phases?: PlanPhase[]; explanation?: string; change?: string }
  | { type: 'approval_request'; at: number; id: string; command: string; prefix: string; description?: string; reason?: string; title?: string; note?: string; allowAlways?: boolean }
  | { type: 'approval_resolved'; at: number; id: string; decision: ApprovalDecision }
  | { type: 'usage'; at: number; promptTokens: number; completionTokens: number; cachedPromptTokens?: number }
  | { type: 'compressed'; at: number; messagesCovered: number; tokensBefore: number; tokensAfter: number }
  | { type: 'error'; at: number; message: string; code?: string }
  | { type: 'done'; at: number; final: string; steps: number; aborted?: boolean; model?: string }

export type JournalEventInput = JournalEvent extends infer T ? (T extends { at: number } ? Omit<T, 'at'> : never) : never

export interface RecoveredToolCall {
  id: string
  name: string
  args: unknown
  ok: boolean
  summary?: string
  detail?: string
}

export interface RecoveredApproval {
  id: string
  command: string
  prefix: string
  description?: string
  reason?: string
  decision: ApprovalDecision | null
}

export interface RecoveredTurn {
  chatId: string
  turnId: string
  prompt: string
  /** Assistant text streamed so far (or final from done). */
  text: string
  reasoning: string
  tools: RecoveredToolCall[]
  approvals: RecoveredApproval[]
  status: string | null
  error: string | null
  usage: { promptTokens: number; completionTokens: number; cachedPromptTokens?: number } | null
  /** Last plan emitted by update_plan in this turn (if any). */
  plan: PlanState | null
  startedAt: number
  updatedAt: number
  aborted: boolean
  done: boolean
  steps: number
  model?: string
  mode: 'normal' | 'continue' | 'retry'
}

export const TURN_JOURNAL_DIR = path.join('.flowr', 'state', 'turns')

function safeName(chatId: string): string {
  return chatId.replace(/[^A-Za-z0-9_.-]+/g, '_')
}

export function turnJournalPath(vaultDir: string, chatId: string): string {
  return path.join(vaultDir, TURN_JOURNAL_DIR, `${safeName(chatId)}.jsonl`)
}

export function turnJournalExists(vaultDir: string, chatId: string): boolean {
  try {
    return fs.statSync(turnJournalPath(vaultDir, chatId)).isFile()
  } catch {
    return false
  }
}

/** Append one event to the journal; fsync-safe synchronous write so a kill right after keeps it. */
export function appendTurnEvent(vaultDir: string, chatId: string, event: JournalEvent): void {
  const file = turnJournalPath(vaultDir, chatId)
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
  } catch {
    // Journal failures must not break the chat; recovery is best-effort when disk is unavailable.
  }
}

export function readTurnJournalEvents(vaultDir: string, chatId: string): JournalEvent[] {
  let raw: string
  try {
    raw = fs.readFileSync(turnJournalPath(vaultDir, chatId), 'utf8')
  } catch {
    return []
  }
  const out: JournalEvent[] = []
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const ev = JSON.parse(trimmed) as JournalEvent
      if (ev && typeof ev === 'object' && typeof (ev as { type?: unknown }).type === 'string') {
        if (typeof (ev as { at?: unknown }).at !== 'number') (ev as { at: number }).at = 0
        out.push(ev)
      }
    } catch {
      // A truncated last line means the process died mid-write — keep everything before it.
    }
  }
  return out
}

/** Reduce journal events into the state shown in the recovery card. */
export function reconstructTurn(chatId: string, events: JournalEvent[]): RecoveredTurn | null {
  if (!events.length) return null
  const start = events.find((e): e is Extract<JournalEvent, { type: 'start' }> => e.type === 'start')
  let prompt = start?.prompt ?? ''
  let text = ''
  let reasoning = ''
  let status: string | null = null
  let error: string | null = null
  let usage: { promptTokens: number; completionTokens: number; cachedPromptTokens?: number } | null = null
  let plan: PlanState | null = null
  let aborted = false
  let done = false
  let steps = 0
  let model = start?.model
  let updatedAt = events[0].at ?? 0
  const startedAt = start?.at ?? events[0].at ?? 0
  const tools = new Map<string, RecoveredToolCall>()
  const approvals = new Map<string, RecoveredApproval>()

  for (const ev of events) {
    if (typeof ev.at === 'number' && ev.at > updatedAt) updatedAt = ev.at
    switch (ev.type) {
      case 'start':
        prompt = ev.prompt || prompt
        if (ev.model) model = ev.model
        break
      case 'user':
        prompt = ev.content
        break
      case 'status':
        status = ev.label
        break
      case 'text':
        text += ev.delta
        status = null
        break
      case 'narration':
        // Pre-tool narration is live-only; the recovered answer keeps only the actual answer text.
        text = ''
        status = null
        break
      case 'thinking':
        reasoning += ev.delta
        status = null
        break
      case 'tool_call':
        tools.set(ev.id, { id: ev.id, name: ev.name, args: ev.args, ok: false })
        status = null
        break
      case 'tool_result': {
        const cur = tools.get(ev.id)
        tools.set(ev.id, {
          id: ev.id,
          name: ev.name || cur?.name || 'tool',
          args: cur?.args ?? {},
          ok: ev.ok,
          summary: ev.summary,
          ...(typeof ev.detail === 'string' ? { detail: ev.detail } : {}),
        })
        break
      }
      case 'approval_request':
        approvals.set(ev.id, {
          id: ev.id,
          command: ev.command,
          prefix: ev.prefix,
          ...(ev.description ? { description: ev.description } : {}),
          ...(ev.reason ? { reason: ev.reason } : {}),
          ...(ev.title ? { title: ev.title } : {}),
          ...(ev.note ? { note: ev.note } : {}),
          ...(ev.allowAlways === false ? { allowAlways: false } : {}),
          decision: null,
        })
        break
      case 'approval_resolved': {
        const cur = approvals.get(ev.id)
        if (cur) approvals.set(ev.id, { ...cur, decision: ev.decision })
        break
      }
      case 'plan': {
        const hasSteps = Array.isArray(ev.steps) && ev.steps.length > 0
        const hasPhases = Array.isArray(ev.phases) && ev.phases.length > 0
        if (hasSteps || hasPhases) {
          plan = {
            ...(hasPhases ? { phases: ev.phases } : { steps: ev.steps }),
            ...(ev.explanation ? { explanation: ev.explanation } : {}),
            ...(ev.change ? { change: ev.change } : {}),
          }
        }
        break
      }
      case 'usage':
        usage = {
          promptTokens: ev.promptTokens,
          completionTokens: ev.completionTokens,
          ...(ev.cachedPromptTokens ? { cachedPromptTokens: ev.cachedPromptTokens } : {}),
        }
        break
      case 'error':
        error = ev.message
        status = null
        break
      case 'done':
        done = true
        steps = ev.steps
        aborted = ev.aborted === true
        if (ev.model) model = ev.model
        if (ev.final) text = ev.final
        status = null
        break
      case 'compressed':
        break
    }
  }

  return {
    chatId,
    turnId: start?.turnId ?? '',
    prompt,
    text,
    reasoning,
    tools: [...tools.values()].map((t) => ({
      ...t,
      // Tools still running at crash time are interrupted, not silently successful.
      ...(t.summary === undefined && !t.ok ? { summary: 'Interrupted before finishing.' } : {}),
    })),
    approvals: [...approvals.values()].map((a) => (a.decision === null ? { ...a, decision: 'deny' as const } : a)),
    status,
    error,
    usage,
    plan,
    startedAt,
    updatedAt,
    aborted,
    done,
    steps,
    ...(model ? { model } : {}),
    mode: start?.mode ?? 'normal',
  }
}

export function recoverTurnJournal(vaultDir: string, chatId: string): RecoveredTurn | null {
  return reconstructTurn(chatId, readTurnJournalEvents(vaultDir, chatId))
}

/** Chat IDs that still have an unfinalized journal (dirty turns after a crash/quit). */
export function listDirtyJournals(vaultDir: string): string[] {
  const dir = path.join(vaultDir, TURN_JOURNAL_DIR)
  let names: string[]
  try {
    names = fs.readdirSync(dir)
  } catch {
    return []
  }
  return names
    .filter((n) => n.endsWith('.jsonl'))
    .map((n) => n.replace(/\.jsonl$/, ''))
    .sort()
}

export function listRecoveredTurns(vaultDir: string): RecoveredTurn[] {
  const out: RecoveredTurn[] = []
  for (const chatId of listDirtyJournals(vaultDir)) {
    const rec = recoverTurnJournal(vaultDir, chatId)
    if (rec) out.push(rec)
  }
  return out
}

export function discardTurnJournal(vaultDir: string, chatId: string): boolean {
  try {
    fs.unlinkSync(turnJournalPath(vaultDir, chatId))
    return true
  } catch {
    return false
  }
}
