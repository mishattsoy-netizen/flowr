import { getApprovalBridge, type ApprovalBridge } from './approvalBridge'
import { getTurnSessionRegistry, type TurnSessionRegistry } from './sessions'
import { discardTurnJournal, listRecoveredTurns, readTurnJournalEvents, reconstructTurn, recoverTurnJournal, turnJournalExists } from './turnJournal'
import { parseChatTurns } from '@/lib/chat/transcript'
import { getVault as getVaultService, type VaultService } from '@/lib/vault/service'

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' }

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: JSON_HEADERS })
}

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = (await req.json()) as unknown
    return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export interface StopRouteDeps {
  sessions?: TurnSessionRegistry
  bridge?: ApprovalBridge
  getVault?: () => Promise<VaultService | null>
}

/** POST /api/ai/chat/stop — { chatId?, turnId? } aborts exactly that turn and denies its approvals. */
export function createStopHandler(deps: StopRouteDeps = {}) {
  return async function POST(req: Request): Promise<Response> {
    const body = await readJson(req)
    if (!body) return json({ error: 'Request body must be a JSON object.' }, 400)
    const chatId = typeof body.chatId === 'string' && body.chatId.trim() ? body.chatId.trim() : null
    const turnId = typeof body.turnId === 'string' && body.turnId.trim() ? body.turnId.trim() : null
    if (!chatId && !turnId) return json({ error: 'Pass chatId or turnId.' }, 400)
    const sessions = deps.sessions ?? getTurnSessionRegistry()
    const session = sessions.stop({ chatId, turnId })
    if (!session) return json({ ok: true, stopped: false })
    if (session.approvalIds.size) {
      const bridge = deps.bridge ?? getApprovalBridge()
      bridge.denyAll(session.approvalIds)
      session.approvalIds.clear()
    }
    // Wait briefly for the aborted turn to persist its stopped message and discard its journal.
    // The client uses this response as the cue to re-check interrupted notices, so returning
    // before cleanup would flash a false "interrupted reply" warning after a normal Stop.
    if (session.chatId) {
      try {
        const vault = await (deps.getVault ?? getVaultService)()
        if (vault) {
          const deadline = Date.now() + 2200
          while (turnJournalExists(vault.vaultDir, session.chatId) && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 40))
          }
        }
      } catch {
        /* cleanup wait is best-effort */
      }
    }
    return json({ ok: true, stopped: true, chatId: session.chatId, turnId: session.turnId })
  }
}

/** POST /api/ai/chat/steer — { chatId?, turnId?, text } queues a mid-turn note for the running reply. */
export function createSteerHandler(deps: StopRouteDeps = {}) {
  return async function POST(req: Request): Promise<Response> {
    const body = await readJson(req)
    if (!body) return json({ error: 'Request body must be a JSON object.' }, 400)
    const chatId = typeof body.chatId === 'string' && body.chatId.trim() ? body.chatId.trim() : null
    const turnId = typeof body.turnId === 'string' && body.turnId.trim() ? body.turnId.trim() : null
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    if (!chatId && !turnId) return json({ error: 'Pass chatId or turnId.' }, 400)
    if (!text) return json({ error: 'Pass text.' }, 400)
    const sessions = deps.sessions ?? getTurnSessionRegistry()
    const steered = sessions.steer({ chatId, turnId }, text)
    return json({ ok: true, steered })
  }
}

export interface ActiveTurnRouteDeps {
  getVault?: () => Promise<VaultService | null>
  sessions?: TurnSessionRegistry
}

/**
 * GET /api/ai/chat/active?chatId=… — lets the renderer re-attach to a turn that is still running
 * on the server after a page refresh (live status/narration/tools/approvals + journal snapshot).
 */
export function createActiveTurnHandler(deps: ActiveTurnRouteDeps = {}) {
  const getVault = deps.getVault ?? getVaultService
  return async function GET(req: Request): Promise<Response> {
    const chatId = new URL(req.url).searchParams.get('chatId')?.trim() ?? ''
    if (!chatId) return json({ error: 'chatId is required.' }, 400)
    const sessions = deps.sessions ?? getTurnSessionRegistry()
    const session = sessions.findByChat(chatId)
    if (!session) return json({ ok: true, active: false })
    const vault = await getVault()
    if (!vault) return json({ ok: true, active: false })
    const events = readTurnJournalEvents(vault.vaultDir, chatId)
    const turn = reconstructTurn(chatId, events)
    let liveStatus: string | null = null
    let statusAt: number | null = null
    let lastStatusLabel: string | null = null
    let lastStatusAt: number | null = null
    let narration = ''
    const pending = new Map<
      string,
      { id: string; command: string; prefix: string; description?: string; reason?: string; decision: null }
    >()
    for (const ev of events) {
      if (ev.type === 'status') {
        liveStatus = ev.label
        statusAt = ev.at
        lastStatusLabel = ev.label
        lastStatusAt = ev.at
      } else if (ev.type === 'narration') {
        narration = ev.text
        liveStatus = null
        statusAt = null
      } else if (ev.type === 'done' || ev.type === 'error') {
        liveStatus = null
        statusAt = null
      } else if (ev.type === 'approval_request') {
        // tool_call / thinking / text keep the last status label, like the live stream does
        // (progress steps and the answer stream under the same header until the next status).
        pending.set(ev.id, {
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
      } else if (ev.type === 'approval_resolved') {
        pending.delete(ev.id)
      }
    }
    // While a command approval is pending, the tool_call / thinking events around it clear
    // liveStatus — restore the last label so a refreshed chat still shows its status line
    // (and the steps disclosure) above the approval card.
    if (session.status === 'waiting_approval' && !liveStatus && lastStatusLabel) {
      liveStatus = lastStatusLabel
      statusAt = lastStatusAt
    }
    return json({
      ok: true,
      active: true,
      session: {
        turnId: session.turnId,
        status: session.status,
        kind: session.kind,
        startedAt: session.startedAt,
      },
      turn,
      live: { status: liveStatus, statusAt, narration: narration || null },
      approvals: [...pending.values()],
    })
  }
}

export interface JournalRouteDeps {
  getVault?: () => Promise<VaultService | null>
  sessions?: TurnSessionRegistry
}

/** GET /api/ai/chat/journal?chatId=… (or ?all=1) — dirty/partial turns for recovery cards. */
export function createJournalGetHandler(deps: JournalRouteDeps = {}) {
  const getVault = deps.getVault ?? getVaultService
  return async function GET(req: Request): Promise<Response> {
    const vault = await getVault()
    if (!vault) return json({ error: 'No vault is open — open a vault first.' }, 400)
    const { repo, vaultDir } = vault
    const url = new URL(req.url)
    if (url.searchParams.get('all') === '1') {
      return json({ turns: listRecoveredTurns(vaultDir) })
    }
    const chatId = url.searchParams.get('chatId')?.trim() ?? ''
    if (!chatId) return json({ error: 'chatId is required.' }, 400)
    const turn = recoverTurnJournal(vaultDir, chatId)
    if (!turn) return json({ turn: null })
    // Crash after the transcript was written but before the journal file was removed: not dirty.
    if (turn.done) {
      try {
        const chat = await repo.getChat(chatId)
        if (chat) {
          const turns = parseChatTurns(chat.body)
          const lastAssistant = [...turns].reverse().find((t) => t.role === 'assistant')
          if (lastAssistant && lastAssistant.content.trim() === turn.text.trim()) {
            discardTurnJournal(vaultDir, chatId)
            return json({ turn: null })
          }
        }
      } catch {
        // keep the recovered turn
      }
    }
    return json({ turn })
  }
}

/** DELETE /api/ai/chat/journal?chatId=… or POST { chatId } — discard a recovered turn. */
export function createJournalDiscardHandler(deps: JournalRouteDeps = {}) {
  const getVault = deps.getVault ?? getVaultService
  const run = async (chatId: string): Promise<Response> => {
    if (!chatId) return json({ error: 'chatId is required.' }, 400)
    // A live turn owns its journal: discarding it here would only make it reappear on the next
    // streamed event. Stop the reply first.
    const live = (deps.sessions ?? getTurnSessionRegistry()).findByChat(chatId)
    if (live && !['done', 'error', 'aborted'].includes(live.status)) {
      return json({ error: 'A reply is still running for this chat — stop it before discarding.' }, 409)
    }
    const vault = await getVault()
    if (!vault) return json({ error: 'No vault is open — open a vault first.' }, 400)
    discardTurnJournal(vault.vaultDir, chatId)
    return json({ ok: true })
  }
  return {
    async DELETE(req: Request): Promise<Response> {
      const chatId = new URL(req.url).searchParams.get('chatId')?.trim() ?? ''
      return run(chatId)
    },
    async POST(req: Request): Promise<Response> {
      const body = await readJson(req)
      const chatId = typeof body?.chatId === 'string' ? body.chatId.trim() : ''
      return run(chatId)
    },
  }
}
