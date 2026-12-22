import { buildInbox } from '@/lib/agent/inbox'
import { getApprovalBridge } from '@/lib/agent/approvalBridge'
import { getTurnSessionRegistry } from '@/lib/agent/sessions'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/ai/chat/inbox — live server-side turns + pending approvals.
 * Used by the activity island to recover state after a refresh (and to keep
 * the sidebar chat-list dots honest while a turn runs detached).
 */
export async function GET(): Promise<Response> {
  const inbox = buildInbox(getTurnSessionRegistry(), getApprovalBridge())
  return new Response(JSON.stringify(inbox), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
