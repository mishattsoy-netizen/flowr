import type { ApprovalDecision, ApprovalRequest } from './engine'

/**
 * In-process approval bridge for guarded tools (Slice 5b.3).
 * The chat route registers a pending request, emits an `approval_request` SSE frame,
 * and awaits the user's decision posted to /api/ai/chat/approval.
 */

interface Pending {
  req: ApprovalRequest
  /** Chat that raised this request (5o.5) — decisions must come from that chat. */
  chatId?: string
  finish: (decision: ApprovalDecision) => void
}

export class ApprovalBridge {
  private pending = new Map<string, Pending>()

  /** Wait for a decision. Aborts (or denyAll) resolve as `deny`. */
  request(req: ApprovalRequest, signal?: AbortSignal, chatId?: string): Promise<ApprovalDecision> {
    return new Promise<ApprovalDecision>((resolve) => {
      if (signal?.aborted) {
        resolve('deny')
        return
      }
      const p: Pending = {
        req,
        ...(chatId ? { chatId } : {}),
        finish: (decision) => {
          if (!this.pending.has(req.id)) return
          this.pending.delete(req.id)
          signal?.removeEventListener('abort', onAbort)
          resolve(decision)
        },
      }
      const onAbort = () => p.finish('deny')
      this.pending.set(req.id, p)
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  }

  /**
   * Resolve a pending approval. Returns false when the id is unknown / already settled, or when
   * the request is bound to a chat and the decision comes from a different (or missing) chat.
   */
  resolve(id: string, decision: ApprovalDecision, chatId?: string): boolean {
    const p = this.pending.get(id)
    if (!p) return false
    if (p.chatId && p.chatId !== chatId) return false
    p.finish(decision)
    return true
  }

  /** Deny every pending approval (or only the listed ids, e.g. one turn's requests). */
  denyAll(only?: Iterable<string>): void {
    const ids = only ? [...only] : [...this.pending.keys()]
    for (const id of ids) {
      const p = this.pending.get(id)
      if (p) p.finish('deny')
    }
  }

  has(id: string): boolean {
    return this.pending.has(id)
  }

  /** Every still-waiting approval request (for the server inbox after a refresh). */
  listPending(): ApprovalRequest[] {
    return [...this.pending.values()].map((p) => p.req)
  }

  pendingCount(): number {
    return this.pending.size
  }
}

/** Read the pending requests without relying on the instance's prototype (dev HMR can keep an older
 *  bridge instance alive on globalThis, which would lack newer methods). */
export function listPendingApprovals(bridge: ApprovalBridge): ApprovalRequest[] {
  const pending = (bridge as unknown as { pending?: Map<string, { req: ApprovalRequest }> }).pending
  return pending ? [...pending.values()].map((p) => p.req) : []
}

const GLOBAL_KEY = '__flowrApprovalBridge__'
type GlobalWithBridge = typeof globalThis & { [GLOBAL_KEY]?: ApprovalBridge }

/**
 * Shared bridge across Next route handlers (the chat stream route and the approval route
 * can be bundled separately, so this lives on globalThis in the server process).
 */
export function getApprovalBridge(): ApprovalBridge {
  const g = globalThis as GlobalWithBridge
  if (!g[GLOBAL_KEY]) g[GLOBAL_KEY] = new ApprovalBridge()
  return g[GLOBAL_KEY]
}
