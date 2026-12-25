/**
 * Server inbox (Slice 5i.5): a small snapshot of what is still alive on the server
 * so the sidebar activity island (and chat-row dots) survive a page refresh — turns
 * that keep running detached, and command approvals that are still waiting.
 */
import { listPendingApprovals, type ApprovalBridge } from './approvalBridge'
import type { TurnSessionRegistry } from './sessions'

export interface InboxSession {
  chatId: string
  /** queued | running | waiting_approval */
  status: string
  kind: 'local' | 'cloud'
  startedAt: number
}

export interface InboxApproval {
  id: string
  chatId: string | null
  command: string
  prefix: string
  description?: string
  reason?: string
  title?: string
  note?: string
  allowAlways?: boolean
}

/** A chat with an unfinished turn journal (app quit / crashed mid-turn). */
export interface InboxInterrupted {
  chatId: string
  prompt: string
  updatedAt: number
  textPreview?: string
}

export interface ServerInbox {
  sessions: InboxSession[]
  approvals: InboxApproval[]
  interrupted: InboxInterrupted[]
}

export function buildInbox(
  registry: TurnSessionRegistry,
  bridge: ApprovalBridge,
  interrupted: InboxInterrupted[] = [],
): ServerInbox {
  const live = registry.live()
  const chatByApproval = new Map<string, string>()
  const sessions: InboxSession[] = []
  for (const s of live) {
    if (!s.chatId) continue
    for (const id of s.approvalIds) chatByApproval.set(id, s.chatId)
    sessions.push({ chatId: s.chatId, status: s.status, kind: s.kind, startedAt: s.startedAt })
  }
  const approvals: InboxApproval[] = listPendingApprovals(bridge).map((req) => ({
    id: req.id,
    chatId: chatByApproval.get(req.id) ?? null,
    command: req.command,
    prefix: req.prefix,
    ...(req.description ? { description: req.description } : {}),
    ...(req.reason ? { reason: req.reason } : {}),
    ...(req.title ? { title: req.title } : {}),
    ...(req.note ? { note: req.note } : {}),
    ...(req.allowAlways === false ? { allowAlways: false } : {}),
  }))
  return { sessions, approvals, interrupted }
}
