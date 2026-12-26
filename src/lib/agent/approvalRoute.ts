import { getApprovalBridge, type ApprovalBridge } from './approvalBridge'
import type { ApprovalDecision } from './engine'

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' }

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: JSON_HEADERS })
}

export interface ApprovalRouteDeps {
  bridge?: ApprovalBridge
}

/**
 * POST /api/ai/chat/approval — { id, chatId, decision: 'allow_once' | 'allow_always' | 'deny' }
 * Resolves a pending approval requested by the chat stream. The request is bound to the chat
 * that raised it — a decision from another chat (or without a chatId) is refused (5o.5).
 */
export function createApprovalHandler(deps: ApprovalRouteDeps = {}) {
  return async function POST(req: Request): Promise<Response> {
    let body: unknown
    try {
      body = await req.json()
    } catch {
      return json({ error: 'Request body must be JSON.' }, 400)
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json({ error: 'Request body must be a JSON object.' }, 400)
    }
    const b = body as Record<string, unknown>
    const id = typeof b.id === 'string' ? b.id.trim() : ''
    const chatId = typeof b.chatId === 'string' ? b.chatId.trim() : ''
    const decision = b.decision
    if (!id) return json({ error: 'id is required.' }, 400)
    if (!chatId) return json({ error: 'chatId is required.' }, 400)
    if (decision !== 'allow_once' && decision !== 'allow_always' && decision !== 'deny') {
      return json({ error: 'decision must be allow_once, allow_always or deny.' }, 400)
    }
    const bridge = deps.bridge ?? getApprovalBridge()
    if (!bridge.resolve(id, decision as ApprovalDecision, chatId)) {
      return json({ error: 'No pending approval with that id for this chat (it may have been cancelled).' }, 404)
    }
    return json({ ok: true, id, decision })
  }
}
