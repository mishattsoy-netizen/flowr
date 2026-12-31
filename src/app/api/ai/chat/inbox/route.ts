import { buildInbox } from '@/lib/agent/inbox'
import { getApprovalBridge } from '@/lib/agent/approvalBridge'
import { getTurnSessionRegistry } from '@/lib/agent/sessions'
import { listPendingRecoveredTurns } from '@/lib/agent/interruptedTurns'
import { getVault } from '@/lib/vault/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/ai/chat/inbox — live server-side turns + pending approvals.
 * Used by the activity island to recover state after a refresh (and to keep
 * the sidebar chat-list dots honest while a turn runs detached).
 */
export async function GET(): Promise<Response> {
  let interrupted: Array<{ chatId: string; prompt: string; updatedAt: number; textPreview?: string }> = []
  try {
    const svc = await getVault()
    if (svc) {
      interrupted = (await listPendingRecoveredTurns(svc.repo, svc.vaultDir)).map((t) => ({
        chatId: t.chatId,
        prompt: t.prompt,
        updatedAt: t.updatedAt,
        ...(t.text ? { textPreview: t.text.slice(0, 200) } : {}),
      }))
    }
  } catch {
    /* interrupted journals are best-effort */
  }
  const inbox = buildInbox(getTurnSessionRegistry(), getApprovalBridge(), interrupted)
  return new Response(JSON.stringify(inbox), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
